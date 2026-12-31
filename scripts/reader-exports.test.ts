// Obsidian Markdown, Readwise CSV, and W3C Web Annotation JSON-LD note exports in the reader.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  asObsidianMarkdown,
  asReadwiseCsv,
  asWebAnnotationsJsonLd,
  type ExportBookMeta,
} from "../assets/js/lib/reader/exports.ts";
import { idOf, keepMarks } from "../assets/js/lib/reader/marks.ts";
import type { TestChapter } from "./test-support/epub.ts";
import { choose, click, find, openPage, press, settle } from "./test-support/page.ts";
import { openReader, select } from "./test-support/reader.ts";

const HEAT = "Heat\nThe heat of the sun warms the earth.\nIt is \"bright\" and, warm.\n";
const LIGHT = "Light\nThe light of the moon guides ships.\n";

function sampleBook() {
  const texts = [HEAT, LIGHT];
  const marks = keepMarks("physics", ["heat", "light"], texts, () => {});
  const from1 = HEAT.indexOf("heat of the sun");
  const m1 = marks.highlight(0, { from: from1, to: from1 + "heat of the sun".length }, "yellow");
  marks.write(m1, "Key thermal source");

  const from2 = HEAT.indexOf('"bright" and, warm');
  const m2 = marks.highlight(0, { from: from2, to: from2 + '"bright" and, warm'.length }, "blue");
  marks.write(m2, 'Contains "quotes", commas\nand a newline');

  const bm = marks.bookmark(1, 0);
  marks.write(bm, "Start of optics");

  const chapters = [
    { title: "Heat", address: "https://example.com/read/?book=physics&chapter=heat" },
    { title: "Light", address: "https://example.com/read/?book=physics&chapter=light" },
  ];
  const meta: ExportBookMeta = {
    title: 'Physics: "Wave" & Heat',
    name: "physics",
    authors: ["Ada Lovelace", "Noether, Emmy"],
    date: "2026-04-10",
    identifier: "urn:example:physics-v1",
    source: "https://example.com/read/?book=physics",
    texts,
    exportedAt: Date.UTC(2026, 11, 29, 12, 0, 0),
  };
  return { meta, chapters, marks, m1, m2, bm };
}

test("asObsidianMarkdown writes YAML frontmatter, highlight color tags, and callouts", (t) => {
  openPage(t, "");
  const { meta, chapters, marks } = sampleBook();
  const out = asObsidianMarkdown(meta, chapters, marks.list(), (color) =>
    color === "yellow" ? "Key Ideas" : color === "blue" ? "Evidence" : "Green",
  );

  assert.match(out, /^---\n/);
  assert.match(out, /title: "Physics: \\"Wave\\" & Heat"/);
  assert.match(out, /author:\n  - "Ada Lovelace"\n  - "Noether, Emmy"/);
  assert.match(out, /source: "https:\/\/example\.com\/read\/\?book=physics"/);
  assert.match(out, /published: "2026-04-10"/);
  assert.match(out, /identifier: "urn:example:physics-v1"/);
  assert.match(out, /exported: "2026-12-29"/);
  assert.match(out, /tags:\n  - reading-notes\n  - highlight\/evidence\n  - highlight\/key-ideas/);
  assert.match(out, /## Heat\n\n\[Heat\]\(https:\/\/example\.com\/read\/\?book=physics&chapter=heat\)/);
  assert.match(out, /> \[!quote\] Key Ideas \(\d{4}-\d{2}-\d{2}\) #highlight\/key-ideas\n> heat of the sun/);
  assert.match(out, /Key thermal source/);
  assert.match(out, /> \[!bookmark\] \d{4}-\d{2}-\d{2}\n> Light The light of the moon guides ships\./);
  assert.match(out, /Start of optics/);
});

test("asReadwiseCsv emits RFC 4180 CSV with escaped quotes, commas, newlines, and Readwise colors", (t) => {
  openPage(t, "");
  const { meta, chapters, marks } = sampleBook();
  const csv = asReadwiseCsv(meta, chapters, marks.list());

  assert.ok(csv.startsWith("Highlight,Title,Author,URL,Note,Location,Color,Date\r\n"));
  assert.ok(csv.endsWith("\r\n"));
  // Escaped double quotes and embedded commas/newlines stay RFC 4180 valid.
  assert.match(csv, /heat of the sun,"Physics: ""Wave"" & Heat","Ada Lovelace, Noether, Emmy"/);
  assert.match(csv, /"""bright"" and, warm"/);
  assert.match(csv, /"Contains ""quotes"", commas\nand a newline"/);
  assert.match(csv, /,yellow,\d{4}-\d{2}-\d{2}T/);
  assert.match(csv, /,blue,\d{4}-\d{2}-\d{2}T/);
  // Bookmarks leave the Color column empty.
  assert.match(csv, /Start of optics,0,,\d{4}-\d{2}-\d{2}T/);
});

test("asWebAnnotationsJsonLd emits a W3C Web Annotation Data Model AnnotationPage", (t) => {
  openPage(t, "");
  const { meta, chapters, marks, m1, bm } = sampleBook();
  const parsed = JSON.parse(
    asWebAnnotationsJsonLd(meta, chapters, marks.list(), (color) =>
      color === "yellow" ? "Key Ideas" : "Blue",
    ),
  ) as {
    "@context": string;
    id: string;
    type: string;
    label: string;
    generated: string;
    items: Array<{
      id: string;
      type: string;
      motivation: string;
      created: string;
      modified?: string;
      body?: Array<{ type: string; value: string; purpose: string }>;
      target: {
        type: string;
        source: string;
        selector: Array<Record<string, unknown>>;
      };
    }>;
  };

  assert.equal(parsed["@context"], "http://www.w3.org/ns/anno.jsonld");
  assert.equal(parsed.id, "https://example.com/read/?book=physics#annotations");
  assert.equal(parsed.type, "AnnotationPage");
  assert.equal(parsed.label, 'Physics: "Wave" & Heat');
  assert.equal(parsed.generated, "2026-12-29T12:00:00.000Z");
  assert.equal(parsed.items.length, 3);

  const first = parsed.items[0]!;
  assert.equal(first.id, idOf("physics", m1));
  assert.equal(first.type, "Annotation");
  assert.equal(first.motivation, "commenting");
  assert.ok(first.modified);
  assert.equal(first.target.type, "SpecificResource");
  assert.equal(first.target.source, "https://example.com/read/?book=physics&chapter=heat");
  const quoteSel = first.target.selector.find((s) => s.type === "TextQuoteSelector");
  assert.equal(quoteSel?.exact, "heat of the sun");
  assert.equal(quoteSel?.prefix, "Heat The ");
  assert.equal(quoteSel?.suffix, ' warms the earth. It is "bright"');
  const posSel = first.target.selector.find((s) => s.type === "TextPositionSelector");
  assert.equal(posSel?.start, HEAT.indexOf("heat of the sun"));
  assert.equal(posSel?.end, HEAT.indexOf("heat of the sun") + "heat of the sun".length);
  assert.deepEqual(
    first.body?.map(({ value, purpose }) => [value, purpose]),
    [
      ["Key thermal source", "commenting"],
      ["Key Ideas", "tagging"],
    ],
  );

  const third = parsed.items[2]!;
  assert.equal(third.id, idOf("physics", bm));
  assert.equal(third.motivation, "bookmarking");
  assert.equal(third.target.source, "https://example.com/read/?book=physics&chapter=light");
});

test("notes panel downloads Obsidian, Readwise, and W3C files respecting the active filter", async (t) => {
  const chapters: TestChapter[] = [
    {
      post: "https://example.com/posts/heat/",
      title: "Heat",
      body: "<p>The heat of the sun warms the earth. Cold winds blow.</p>",
    },
  ];
  const contents = new Map<string, Blob>();
  const downloads: Array<{ name: string; content: Blob }> = [];

  await openReader(t, chapters);
  const origCreate = URL.createObjectURL;
  const origRevoke = URL.revokeObjectURL;
  Object.assign(URL, {
    createObjectURL: (blob: Blob): string => {
      const href = `blob:export-${contents.size}`;
      contents.set(href, blob);
      return href;
    },
    revokeObjectURL: () => {},
  });
  t.after(() => {
    Object.assign(URL, { createObjectURL: origCreate, revokeObjectURL: origRevoke });
  });
  Object.assign(window.HTMLAnchorElement.prototype, {
    click(this: HTMLAnchorElement): void {
      downloads.push({ name: this.download, content: contents.get(this.href) ?? new Blob() });
    },
  });

  const exportsBox = find("[data-reader-exports]");
  assert.equal(exportsBox.hidden, true);

  select(t, "heat of the sun");
  click(find('[data-reader-color="yellow"]'));
  select(t, "Cold winds");
  click(find('[data-reader-color="blue"]'));
  await settle();

  press(document.body, "m");
  assert.equal(exportsBox.hidden, false);

  // Filter to yellow only: all three exports must include only "heat of the sun".
  choose(find<HTMLSelectElement>("[data-reader-filter]"), "yellow");
  await settle();

  click(find("[data-reader-export-obsidian]"));
  await settle();
  assert.equal(find("[data-reader-status]").textContent, "Notes downloaded for Obsidian");

  click(find("[data-reader-export-readwise]"));
  await settle();
  assert.equal(find("[data-reader-status]").textContent, "Notes downloaded as Readwise CSV");

  click(find("[data-reader-export-w3c]"));
  await settle();
  assert.equal(find("[data-reader-status]").textContent, "Notes downloaded as Web Annotations");

  assert.deepEqual(
    downloads.map((d) => d.name),
    ["Physics-obsidian.md", "Physics-readwise.csv", "Physics-annotations.jsonld"],
  );
  const obsidianText = await downloads[0]!.content.text();
  const readwiseText = await downloads[1]!.content.text();
  const w3cText = await downloads[2]!.content.text();

  assert.match(obsidianText, /heat of the sun/);
  assert.doesNotMatch(obsidianText, /Cold winds/);
  assert.match(readwiseText, /heat of the sun/);
  assert.doesNotMatch(readwiseText, /Cold winds/);
  const jsonld = JSON.parse(w3cText) as { "@context": string; items: unknown[] };
  assert.equal(jsonld["@context"], "http://www.w3.org/ns/anno.jsonld");
  assert.equal(jsonld.items.length, 1);
});
