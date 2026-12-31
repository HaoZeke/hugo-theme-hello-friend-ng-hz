// Additional note export formats for the book reader: Obsidian Markdown with YAML frontmatter,
// Readwise CSV (RFC 4180), and W3C Web Annotation Data Model JSON-LD.

import { uuidFor } from "../uuid.ts";
import { defaultColorName, displayColor } from "./colors.ts";
import type { NotedChapter } from "./markdown.ts";
import { idOf, type PlacedMark, withoutBreaks } from "./marks.ts";
import { inOneLine } from "./text.ts";

/** Number of surrounding code points kept in W3C TextQuoteSelector prefix and suffix. */
const QUOTE_CONTEXT = 32;
const W3C_ANNO_CONTEXT = "http://www.w3.org/ns/anno.jsonld";

export interface ExportBookMeta {
  title: string;
  /** Book slug used for deterministic annotation IDs. */
  name: string;
  authors?: readonly string[] | undefined;
  /** Publication date (YYYY-MM-DD) when known. */
  date?: string | undefined;
  /** Canonical web URL of the book in the reader. */
  source?: string | undefined;
  /** EPUB/book identifier when present. */
  identifier?: string | undefined;
  /** Full plain text of each chapter (used for TextQuoteSelector prefix/suffix). */
  texts?: readonly string[] | undefined;
  /** Export timestamp in milliseconds (defaults to Date.now()). */
  exportedAt?: number | undefined;
}

type ColorNameFn = (color: string | undefined) => string;

const defaultName: ColorNameFn = (color) => defaultColorName(displayColor(color));

/** Exports marks as Obsidian-ready Markdown with YAML frontmatter, color tags, and callouts. */
export function asObsidianMarkdown(
  meta: ExportBookMeta,
  chapters: readonly NotedChapter[],
  marks: readonly PlacedMark[],
  nameOfColor: ColorNameFn = defaultName,
): string {
  const exportedIso = isoDate(meta.exportedAt ?? Date.now());
  const authors = (meta.authors ?? []).map((each) => each.trim()).filter(Boolean);
  const colorTags = new Set<string>();
  for (const { mark } of marks) {
    if (mark.kind === "words") {
      const slug = tagSlug(nameOfColor(mark.color)) || displayColor(mark.color);
      colorTags.add(`highlight/${slug}`);
    }
  }

  const fm: string[] = ["---", `title: ${yamlString(meta.title)}`];
  if (authors.length === 1 && authors[0]) {
    fm.push(`author: ${yamlString(authors[0])}`);
  } else if (authors.length > 1) {
    fm.push("author:");
    for (const author of authors) fm.push(`  - ${yamlString(author)}`);
  }
  if (meta.source) fm.push(`source: ${yamlString(meta.source)}`);
  if (meta.date) fm.push(`published: ${yamlString(meta.date)}`);
  if (meta.identifier) fm.push(`identifier: ${yamlString(meta.identifier)}`);
  fm.push(`exported: ${yamlString(exportedIso)}`);
  fm.push("tags:", "  - reading-notes");
  for (const tag of [...colorTags].sort()) fm.push(`  - ${tag}`);
  fm.push("---");

  const blocks: string[] = [fm.join("\n"), `# ${meta.title}`];
  let lastChapter: number | undefined;

  for (const placed of marks) {
    const { mark, chapter, quote } = placed;
    const { title = "", address = "" } = chapters[chapter] ?? {};
    if (chapter !== lastChapter) {
      if (title) blocks.push(`## ${title}`);
      if (address) blocks.push(`[${title || address}](${address})`);
      lastChapter = chapter;
    }

    const stamp = isoDate(mark.at);
    const quoteLines = quote
      .split(/\r?\n/)
      .map((line) => `> ${line}`)
      .join("\n");

    if (mark.kind === "page") {
      blocks.push(`> [!bookmark] ${stamp}\n${quoteLines}`);
    } else {
      const colorName = nameOfColor(mark.color);
      const slug = tagSlug(colorName) || displayColor(mark.color);
      blocks.push(`> [!quote] ${colorName} (${stamp}) #highlight/${slug}\n${quoteLines}`);
    }

    const note = mark.note.trim();
    if (note) blocks.push(note);
  }

  return `${blocks.join("\n\n")}\n`;
}

/** Exports marks as RFC 4180 CSV formatted for Readwise CSV import. */
export function asReadwiseCsv(
  meta: ExportBookMeta,
  chapters: readonly NotedChapter[],
  marks: readonly PlacedMark[],
): string {
  const header = "Highlight,Title,Author,URL,Note,Location,Color,Date";
  const author = (meta.authors ?? []).map((each) => each.trim()).filter(Boolean).join(", ");
  const rows: string[] = [header];

  for (const placed of marks) {
    const { mark, chapter, quote } = placed;
    const highlight = (quote || inOneLine(mark.words)).trim();
    if (!highlight) continue;
    const url = chapters[chapter]?.address || meta.source || "";
    const location = String(placed.isThere ? placed.from : mark.offset);
    const color = mark.kind === "words" ? displayColor(mark.color) : "";
    const date = new Date(mark.at).toISOString();
    rows.push(
      [highlight, meta.title, author, url, mark.note.trim(), location, color, date]
        .map(csvCell)
        .join(","),
    );
  }

  return `${rows.join("\r\n")}\r\n`;
}

/** Exports marks as a W3C Web Annotation Data Model JSON-LD AnnotationPage. */
export function asWebAnnotationsJsonLd(
  meta: ExportBookMeta,
  chapters: readonly NotedChapter[],
  marks: readonly PlacedMark[],
  nameOfColor: ColorNameFn = defaultName,
): string {
  const exportedAt = meta.exportedAt ?? Date.now();
  const flatTexts = (meta.texts ?? []).map(withoutBreaks);
  const pageId = meta.source ? `${meta.source}#annotations` : uuidFor(exportedAt, meta.name);

  const items = marks.map((placed) => {
    const { mark, chapter, quote } = placed;
    const source = chapters[chapter]?.address || meta.source || mark.chapter;
    const exact = (quote || inOneLine(mark.words)).trim();
    const start = placed.isThere ? placed.from : mark.offset;
    const end = placed.isThere ? placed.to : mark.kind === "page" ? start : start + mark.words.length;

    const selectors: Record<string, unknown>[] = [];
    if (exact) {
      let prefix = "";
      let suffix = "";
      if (placed.isThere) {
        const chapterText = flatTexts[chapter] ?? "";
        if (chapterText) {
          prefix = [...chapterText.slice(Math.max(0, start - 2 * QUOTE_CONTEXT), start)]
            .slice(-QUOTE_CONTEXT)
            .join("");
          suffix = [...chapterText.slice(end, end + 2 * QUOTE_CONTEXT)]
            .slice(0, QUOTE_CONTEXT)
            .join("");
        }
      }
      selectors.push({
        type: "TextQuoteSelector",
        exact,
        prefix,
        suffix,
      });
    }
    selectors.push({
      type: "TextPositionSelector",
      start,
      end,
    });

    const bodies: Record<string, unknown>[] = [];
    const note = mark.note.trim();
    if (note) {
      bodies.push({
        type: "TextualBody",
        value: note,
        format: "text/plain",
        purpose: "commenting",
      });
    }
    if (mark.kind === "words") {
      bodies.push({
        type: "TextualBody",
        value: nameOfColor(mark.color),
        format: "text/plain",
        purpose: "tagging",
      });
    }

    const motivation =
      mark.kind === "page" ? "bookmarking" : note ? "commenting" : "highlighting";

    return {
      id: idOf(meta.name, mark),
      type: "Annotation",
      motivation,
      created: new Date(mark.at).toISOString(),
      ...(mark.changed && { modified: new Date(mark.changed).toISOString() }),
      ...(bodies.length && { body: bodies }),
      target: {
        type: "SpecificResource",
        source,
        selector: selectors,
      },
    };
  });

  const doc = {
    "@context": W3C_ANNO_CONTEXT,
    id: pageId,
    type: "AnnotationPage",
    label: meta.title,
    generated: new Date(exportedAt).toISOString(),
    items,
  };

  return `${JSON.stringify(doc, null, 2)}\n`;
}

function isoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function yamlString(value: string): string {
  return JSON.stringify(value.replace(/\r?\n/g, " "));
}

function tagSlug(label: string): string {
  return label
    .trim()
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}_/-]+/gu, "-")
    .replace(/^-+|-+$/g, "");
}

function csvCell(value: string): string {
  const escaped = value.replaceAll('"', '""');
  return /[",\r\n]/.test(value) ? `"${escaped}"` : escaped;
}
