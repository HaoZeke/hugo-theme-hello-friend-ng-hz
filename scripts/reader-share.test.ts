// Shareable links for selected words, quotations with source, and full books of highlights and notes
// carried after "#" in the address without touching any server.

import assert from "node:assert/strict";
import { test } from "node:test";
import { readAddress, writeAddress } from "../assets/js/lib/reader/address.ts";
import type { HighlightColor } from "../assets/js/lib/reader/colors.ts";
import type { PlacedMark } from "../assets/js/lib/reader/marks.ts";
import {
  decodeQuoteHash,
  decodeSharedNotesHash,
  encodeQuoteHash,
  encodeSharedNotesHash,
  findQuoteInBook,
  formatQuoteWithSource,
  isShareHash,
  NOTES_PREFIX,
  placeSharedMarks,
  QUOTE_PREFIX,
} from "../assets/js/lib/reader/share.ts";
import type { TestChapter } from "./test-support/epub.ts";
import { click, find, openPage, press, settle, textsOf, type, until } from "./test-support/page.ts";
import { linesOf, openReader, select } from "./test-support/reader.ts";

const SITE = "https://example.com";

const CH0 =
  "Heat\nThe heat of the sun warms the water in the lake. " +
  "Later the heat of the fire warms the cold stone. " +
  "At dusk the air cools again over the still water.\n";
const CH1 =
  "Light\nThe light of the moon crosses the dark water. " +
  "Stars rise above the ridge where the path turns east. " +
  "Every step carries a faint echo through the valley.\n";

test("writeAddress and readAddress preserve quote= and notes= fragments without encoding =", (t) => {
  openPage(t, "", `${SITE}/read/`);
  const quote = writeAddress({ book: "physics", chapter: "heat", id: "quote=WzEsImhlYXQiXQ" });
  assert.equal(quote, "?book=physics&chapter=heat#quote=WzEsImhlYXQiXQ");
  assert.deepEqual(readAddress(`${SITE}/read/${quote}`), {
    book: "physics",
    chapter: "heat",
    id: "quote=WzEsImhlYXQiXQ",
  });
  const notes = writeAddress({ book: "physics", chapter: "", id: "notes=AQID" });
  assert.equal(notes, "?book=physics#notes=AQID");
  assert.deepEqual(readAddress(`${SITE}/read/${notes}`), {
    book: "physics",
    chapter: "",
    id: "notes=AQID",
  });
  assert.equal(isShareHash("#quote=abc"), true);
  assert.equal(isShareHash("notes=abc"), true);
  assert.equal(isShareHash("#fn:1"), false);
});

test("a short quote link disambiguates repeated words and survives edits around it", () => {
  const first = CH0.indexOf("heat of the");
  const second = CH0.indexOf("heat of the", first + 1);
  assert.ok(first > 0 && second > first);

  const hash = encodeQuoteHash(CH0, { from: second, to: second + "heat of the".length });
  assert.ok(hash.startsWith(QUOTE_PREFIX));
  const anchor = decodeQuoteHash(hash);
  assert.ok(anchor);
  assert.equal(anchor.end, undefined);

  const exact = findQuoteInBook([CH0, CH1], 0, anchor);
  assert.deepEqual(exact, { chapter: 0, from: second, to: second + "heat of the".length });

  // Insert a whole new paragraph before the passage and rewrap whitespace inside it.
  const edited =
    "Heat\nA long new opening paragraph shifts every character offset forward by many words.\n\n" +
    CH0.replace("the heat of the fire", "the heat\nof  the fire");
  const afterEdit = findQuoteInBook([edited, CH1], 0, anchor);
  assert.ok(afterEdit);
  assert.equal(afterEdit.chapter, 0);
  assert.equal(edited.slice(afterEdit.from, afterEdit.to), "heat\nof  the");

  // Move the sentence into the second chapter.
  const moved0 = CH0.replace("Later the heat of the fire warms the cold stone. ", "");
  const moved1 = `${CH1}Later the heat of the fire warms the cold stone.\n`;
  const moved = findQuoteInBook([moved0, moved1], 0, anchor);
  assert.ok(moved);
  assert.equal(moved.chapter, 1);
  assert.equal(moved1.slice(moved.from, moved.to), "heat of the");
});

test("a long quote link stores start and end and survives edits inside the passage", () => {
  const longText =
    "Intro before the passage. " +
    "Alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu " +
    "MIDDLE SENTENCE THAT WILL BE REVISED LATER BY THE AUTHOR " +
    "nu xi omicron pi rho sigma tau upsilon phi chi psi omega final words. " +
    "Outro after the passage.";
  const from = longText.indexOf("Alpha beta");
  const to = longText.indexOf(" Outro");
  const hash = encodeQuoteHash(longText, { from, to });
  const anchor = decodeQuoteHash(`#${hash}`);
  assert.ok(anchor?.end);

  const exact = findQuoteInBook([longText], 0, anchor);
  assert.deepEqual(exact, { chapter: 0, from, to });

  const revised =
    "New preface added at the top. " +
    longText.replace("MIDDLE SENTENCE THAT WILL BE REVISED LATER BY THE AUTHOR", "A completely rewritten core claim");
  const found = findQuoteInBook([revised], 0, anchor);
  assert.ok(found);
  assert.equal(revised.slice(found.from, found.to).startsWith("Alpha beta"), true);
  assert.equal(revised.slice(found.from, found.to).endsWith("final words."), true);
});

test("decodeQuoteHash rejects malformed or oversized hashes", () => {
  assert.equal(decodeQuoteHash(""), undefined);
  assert.equal(decodeQuoteHash("#notes=abc"), undefined);
  assert.equal(decodeQuoteHash("#quote=!!!"), undefined);
  assert.equal(decodeQuoteHash(`#quote=${"A".repeat(30_000)}`), undefined);
  assert.equal(decodeQuoteHash("#quote=WzJd"), undefined);
  assert.equal(decodeQuoteHash("#quote=WzEsIiJd"), undefined);
});

test("formatQuoteWithSource includes words, author, title, date, and link", () => {
  const link = `${SITE}/read/?book=physics&chapter=heat#quote=abc`;
  assert.equal(
    formatQuoteWithSource({
      words: "The  heat\uFFFC of the sun.\n\n\nIt warms.",
      author: "Ada Example",
      chapter: "Heat",
      book: "Physics",
      date: "2026-03-15",
      link,
    }),
    `“The heat of the sun.\n\nIt warms.”\n— Ada Example, “Heat”, Physics (2026-03-15)\n${link}`,
  );
  assert.equal(
    formatQuoteWithSource({
      words: "Standalone chapter",
      author: "",
      chapter: "Physics",
      book: "Physics",
      date: "",
      link,
    }),
    `“Standalone chapter”\n— Physics\n${link}`,
  );
});

test("a shared-notes link round-trips 50 marks with colors, notes, and bookmarks cleanly and compactly", async () => {
  const chapters = ["heat", "light"];
  const big0 = Array.from({ length: 30 }, (_, i) => `Sentence ${i} about heat transfer number ${i * 7}.`).join(" ");
  const big1 = Array.from({ length: 30 }, (_, i) => `Sentence ${i} about light refraction number ${i * 11}.`).join(" ");
  const texts = [big0, big1];
  const shades: HighlightColor[] = ["green", "yellow", "blue", "pink"];
  const marks: PlacedMark[] = [];

  for (let i = 0; i < 50; i += 1) {
    const chapter = i % 2;
    const text = texts[chapter] ?? "";
    const needle = chapter === 0 ? `heat transfer number ${(i % 25) * 7}` : `light refraction number ${(i % 25) * 11}`;
    const from = text.indexOf(needle);
    assert.ok(from >= 0);
    const isBookmark = i % 10 === 9;
    marks.push({
      mark: {
        at: 1_700_000_000_000 + i * 1000,
        kind: isBookmark ? "page" : "words",
        chapter: chapters[chapter] ?? "",
        offset: from,
        words: isBookmark ? text.slice(from, from + 30) : needle,
        note: i % 3 === 0 ? `Note ${i} explaining why this passage matters.` : "",
        ...(isBookmark ? {} : { color: shades[i % shades.length] }),
      },
      chapter,
      from,
      to: isBookmark ? from : from + needle.length,
      isThere: true,
      quote: isBookmark ? text.slice(from, from + 30) : needle,
    });
  }

  const hash = await encodeSharedNotesHash(chapters, texts, marks, { yellow: "Evidence", pink: "Open question" });
  assert.ok(hash.startsWith(NOTES_PREFIX));
  assert.ok(hash.length < 4000, `50-mark link hash was ${hash.length} chars`);

  const decoded = await decodeSharedNotesHash(`#${hash}`);
  assert.ok(decoded);
  assert.equal(decoded.marks.length, 50);
  assert.deepEqual(decoded.colors, { yellow: "Evidence", pink: "Open question" });

  // Relocate shared marks after inserting a preface into both chapters.
  const shifted = texts.map((text) => `Preface inserted after sharing. ${text}`);
  const placed = placeSharedMarks(decoded, chapters, shifted);
  assert.equal(placed.length, 50);
  assert.equal(placed.every((each) => each.isThere), true);
  for (const each of placed) {
    if (each.mark.kind === "words") {
      assert.equal(shifted[each.chapter]?.slice(each.from, each.to), each.mark.words);
    }
  }
});

test("shared-notes link falls back cleanly without CompressionStream and rejects corrupt payloads", async (t) => {
  const { CompressionStream: original } = globalThis;
  t.after(() => Object.assign(globalThis, { CompressionStream: original }));
  Object.assign(globalThis, { CompressionStream: undefined });

  const mark: PlacedMark = {
    mark: { at: 1000, kind: "words", chapter: "heat", offset: 5, words: "The heat of the sun", note: "Warm", color: "blue" },
    chapter: 0,
    from: 5,
    to: 24,
    isThere: true,
    quote: "The heat of the sun",
  };
  const hash = await encodeSharedNotesHash(["heat"], [CH0], [mark]);
  const decoded = await decodeSharedNotesHash(hash);
  assert.equal(decoded?.marks.length, 1);
  assert.equal(decoded?.marks[0]?.mark.color, "blue");
  assert.equal(decoded?.marks[0]?.mark.note, "Warm");

  assert.equal(await decodeSharedNotesHash("#quote=abc"), undefined);
  assert.equal(await decodeSharedNotesHash("#notes=!!!"), undefined);
  assert.equal(await decodeSharedNotesHash("#notes=AQ"), undefined);
  assert.equal(await decodeSharedNotesHash("#notes=AgAA"), undefined);
});

const CHAPTERS: TestChapter[] = [
  { post: `${SITE}/posts/heat/`, title: "Heat", date: "2026-03-15", body: `<p>${linesOf(20)}</p>` },
  { post: `${SITE}/posts/light/`, title: "Light", date: "2026-04-01", body: `<p>${linesOf(12)}</p>` },
];

const message = (): string | null => find("[data-reader-status]").textContent;

test("Copy link and Copy with source copy a working direct quote link and formatted source", async (t) => {
  await openReader(t, CHAPTERS);
  press(document.body, "ArrowRight");
  select(t, "0003 text");
  click(find("[data-reader-copy-link]"));
  await settle();
  assert.equal(message(), "Link to selected words copied");
  const link = await navigator.clipboard.readText();
  assert.match(link, /^https:\/\/example\.com\/read\/\?book=physics&chapter=heat#quote=/);

  click(find("[data-reader-copy-source]"));
  await settle();
  assert.equal(message(), "Quotation with source copied");
  const quoted = await navigator.clipboard.readText();
  assert.equal(quoted, `“0003 text”\n— Ada Example, “Heat”, Physics (2026-03-15)\n${link}`);

  const url = new URL(link);
  const visited = await openReader(t, CHAPTERS, { query: `${url.search}${url.hash}` });
  assert.deepEqual(visited.colored("reader-linked"), ["0003 text"]);
  assert.match(visited.inView(), /0003 text/);
  assert.equal(message(), "Linked passage shown");

  // Missing words in a stale quote link announce cleanly without crashing.
  const staleHash = encodeQuoteHash("Words that were removed long ago", { from: 0, to: 20 });
  const stale = await openReader(t, CHAPTERS, { query: `?book=physics&chapter=heat#${staleHash}` });
  assert.deepEqual(stale.colored("reader-linked"), []);
  assert.equal(message(), "The linked words are no longer in this book.");
});

test("Copy link to notes opens shared highlights separately and merges only when added", async (t) => {
  await openReader(t, CHAPTERS);
  select(t, "0000 text");
  click(find('[data-reader-color="yellow"]'));
  press(document.body, "ArrowRight");
  select(t, "0003 text");
  press(document.body, "a");
  const fields = document.querySelectorAll<HTMLTextAreaElement>("[data-reader-marks] textarea");
  assert.equal(fields.length, 2);
  type(fields[1]!, "Important line");
  type(find<HTMLInputElement>('[data-reader-color-name="yellow"]'), "Key idea");
  await settle();

  const share = find("[data-reader-share]");
  assert.equal(share.hidden, false);
  click(share);
  await until(() => message() === "Link to notes copied");
  const sharedUrl = await navigator.clipboard.readText();
  assert.match(sharedUrl, /^https:\/\/example\.com\/read\/\?book=physics#notes=/);

  // Open the shared link in a fresh reader with one existing highlight of the reader's own.
  const ownMarks = JSON.stringify({
    marks: [{ at: 1, kind: "words", chapter: "light", offset: 41, words: "0000 text", note: "Mine", color: "blue" }],
  });
  const url = new URL(sharedUrl);
  const visited = await openReader(t, CHAPTERS, { query: `${url.search}${url.hash}`, marks: ownMarks });
  await until(() => !find("[data-reader-shared]").hidden);

  assert.equal(find("#reader-notes").hidden, false);
  assert.equal(find("[data-reader-shared-title]").textContent, "Shared notes (2)");
  assert.deepEqual(visited.colored("reader-shared"), ["0000 text", "0003 text"]);
  assert.equal(document.querySelectorAll("[data-reader-marks] .reader__mark").length, 1, "own notes stay separate");
  assert.equal(document.querySelectorAll("[data-reader-shared-list] .reader__shared-mark").length, 2);
  assert.deepEqual(textsOf("[data-reader-shared-list] .reader__shared-note"), ["Important line"]);
  assert.equal(localStorage.getItem("hf-marks:physics"), ownMarks, "opening link does not modify localStorage");

  // Adding one shared mark moves only that mark and its custom color name into own notes.
  const addButtons = document.querySelectorAll<HTMLButtonElement>("[data-reader-shared-list] .reader__shared-one");
  assert.equal(addButtons.length, 2);
  click(addButtons[0]!);
  await settle();
  assert.equal(document.querySelectorAll("[data-reader-marks] .reader__mark").length, 2);
  assert.equal(document.querySelectorAll("[data-reader-shared-list] .reader__shared-mark").length, 1);
  assert.equal(find<HTMLInputElement>('[data-reader-color-name="yellow"]').value, "Key idea");
  assert.deepEqual(visited.colored("reader-mark-yellow"), ["0000 text"]);
  assert.deepEqual(visited.colored("reader-shared"), ["0003 text"]);

  // Adding the rest clears the shared section, the shared highlight layer, and the #notes= fragment.
  click(find("[data-reader-shared-add]"));
  await settle();
  assert.equal(find("[data-reader-shared]").hidden, true);
  assert.deepEqual(visited.colored("reader-shared"), []);
  assert.equal(document.querySelectorAll("[data-reader-marks] .reader__mark").length, 3);
  assert.equal(location.hash, "");

  // Dismissing a shared link leaves own notes and storage untouched.
  const dismissed = await openReader(t, CHAPTERS, { query: `${url.search}${url.hash}` });
  await until(() => !find("[data-reader-shared]").hidden);
  click(find("[data-reader-shared-dismiss]"));
  await settle();
  assert.equal(find("[data-reader-shared]").hidden, true);
  assert.deepEqual(dismissed.colored("reader-shared"), []);
  assert.equal(localStorage.getItem("hf-marks:physics"), null);
  assert.equal(location.hash, "");
});
