// What a reader marks in a book: the list that the browser keeps.

import assert from "node:assert/strict";
import { test } from "node:test";
import { asMarkdown } from "../assets/js/lib/reader/markdown.ts";
import { keepMarks, type Mark } from "../assets/js/lib/reader/marks.ts";
import { openPage } from "./test-support/page.ts";

const HEAT = "Heat\nThe heat of the sun.\nIt is warm.\n";
const LIGHT = "Light\nThe light of the moon.\nIt is bright.\n";

/** The marks of a book with these chapters, and shorter ways to make and to read them. */
function openMarks(texts = [HEAT, LIGHT], names = ["heat", "light"], book = "physics") {
  const state = { changes: 0 };
  const marks = keepMarks(book, names, texts, () => (state.changes += 1));
  const highlight = (chapter: number, words: string): Mark => {
    const from = texts[chapter]?.indexOf(words) ?? -1;
    assert.ok(from >= 0, `The chapter does not have "${words}"`);
    return marks.highlight(chapter, { from, to: from + words.length });
  };
  const quotes = (): string[] => marks.list().map(({ chapter, quote }) => `${chapter}: ${quote}`);
  return { marks, highlight, quotes, state };
}

const refuse = (): never => {
  throw new DOMException("Storage is blocked", "SecurityError");
};

test("the marks of a book are in its order, and are there at the next visit", (t) => {
  openPage(t, "");
  const { marks, highlight, quotes, state } = openMarks();
  highlight(1, "the moon");
  marks.bookmark(1, 0);
  const sun = highlight(0, "the sun");
  const start = "1: Light The light of the moon. It is bright.";
  assert.deepEqual(quotes(), ["0: the sun", start, "1: the moon"]);
  assert.equal(state.changes, 3);

  assert.deepEqual(openMarks().quotes(), quotes());
  assert.deepEqual(openMarks([HEAT, LIGHT], ["heat", "light"], "music").quotes(), [], "another book");
  marks.remove([sun]);
  assert.deepEqual(openMarks().quotes(), [start, "1: the moon"]);
});

test("a mark is found again by its words when the chapter has changed", (t) => {
  openPage(t, "");
  openMarks().highlight(0, "heat of the sun");
  const text = "Heat\nThis comes first. The heat\nof the sun.\nIt is warm.\n";
  const [mark] = openMarks([text], ["heat"]).marks.list();
  assert.equal(mark?.isThere, true);
  assert.equal(mark?.quote, "heat of the sun");
  assert.equal(text.slice(mark?.from, mark?.to), "heat\nof the sun");
});

test("a mark stays in the list when its words or its chapter are gone", (t) => {
  openPage(t, "");
  const { marks, highlight } = openMarks();
  highlight(0, "the sun");
  marks.bookmark(0, 5);
  highlight(1, "the moon");
  marks.bookmark(1, 6);
  const found = openMarks(["Heat\nIt is cold.\n"], ["heat"]).marks.list();
  assert.deepEqual(found.map(({ chapter, quote, isThere }) => [chapter, quote, isThere]), [
    [0, "It is cold.", true],
    [0, "the sun", false],
    [1, "The light of the moon. It is bright.", false],
    [1, "the moon", false],
  ]);
});

test("a highlight takes in the ones that it touches, with their notes", (t) => {
  openPage(t, "");
  const { marks, highlight, quotes } = openMarks();
  marks.bookmark(0, 0);
  marks.write(highlight(0, "The heat"), "About heat");
  marks.write(highlight(0, "the sun"), "About the sun\n");
  highlight(0, "It is");
  highlight(0, "heat of the");
  assert.deepEqual(quotes(), ["0: Heat The heat of the sun. It is warm.", "0: The heat of the sun", "0: It is"]);
  assert.deepEqual(marks.list().map(({ mark }) => mark.note), ["", "About heat\n\nAbout the sun", ""]);
});

test("nothing that was marked in another tab is lost", (t) => {
  openPage(t, "");
  const here = openMarks();
  const there = openMarks();
  const sun = here.highlight(0, "the sun");
  there.highlight(1, "the moon");
  assert.deepEqual(there.quotes(), ["0: the sun", "1: the moon"]);
  assert.deepEqual(here.quotes(), ["0: the sun"]);
  window.dispatchEvent(Object.assign(new Event("storage"), { key: "hf-marks:physics" }));
  assert.deepEqual(here.quotes(), there.quotes());
  assert.equal(here.state.changes, 2);

  there.marks.remove([sun]);
  here.marks.write(sun, "The note that I am writing");
  assert.deepEqual(here.marks.list().map(({ mark }) => mark.note), ["The note that I am writing", ""]);
});

test("a browser that keeps nothing has the marks until the page is left", (t) => {
  openPage(t, "");
  Object.defineProperty(globalThis, "localStorage", { get: refuse, configurable: true });
  const { marks, highlight, quotes } = openMarks([HEAT, LIGHT], ["heat", "light"], "refused");
  assert.equal(marks.areKept(), true);
  highlight(0, "the sun");
  assert.equal(marks.areKept(), false);
  assert.deepEqual(quotes(), ["0: the sun"]);
});

test("the marks become Markdown, in which the text of the book has no meaning of its own", (t) => {
  openPage(t, "");
  const { marks, highlight } = openMarks(["Heat\n# 1 of `sun` and *moon*\n- warm <b>\n", LIGHT]);
  marks.write(highlight(0, "# 1 of `sun` and *moon*"), "\nIt is *important*.\n");
  highlight(0, "- warm <b>");
  marks.bookmark(1, 0);
  const chapters = [
    { title: "Heat_1", address: "https://example.com/read/?book=physics&chapter=heat" },
    { title: "Light", address: "" },
  ];
  assert.equal(
    asMarkdown("Physics", chapters, marks.list()),
    `# Notes on Physics

## Heat\\_1

<https://example.com/read/?book=physics&chapter=heat>

> \\# 1 of \\\`sun\\\` and \\*moon\\*

It is *important*.

> \\- warm \\<b>

## Light

Bookmark: Light The light of the moon. It is bright.
`,
  );
});
