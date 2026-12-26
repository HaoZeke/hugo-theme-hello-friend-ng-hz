// What a reader marks in a book: the list that the browser keeps, and the buttons and keys that change it.

import assert from "node:assert/strict";
import { test } from "node:test";
import { asMarkdown } from "../assets/js/lib/reader/markdown.ts";
import { idOf, keepMarks, type Mark, type Marks } from "../assets/js/lib/reader/marks.ts";
import type { TestChapter } from "./test-support/epub.ts";
import { answerFetches } from "./test-support/network.ts";
import { click, expectElement, find, openPage, press, settle, textsOf, type } from "./test-support/page.ts";
import { linesOf, openReader, point, select, selectWords } from "./test-support/reader.ts";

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

/** The marks as a file has them, where each one has its name. */
const filed = (marks: Marks): Mark[] => marks.list().map(({ mark }) => ({ ...mark, id: idOf("physics", mark) }));

/** A mark in the first chapter from a file. */
const fromFile = (words: string, mark: Partial<Mark> = {}): Mark => ({
  at: 1,
  id: `urn:example:${words}`,
  kind: "words",
  chapter: "heat",
  offset: 0,
  words,
  note: "",
  ...mark,
});

test("the marks of a file are added once, and keep their names and times", (t) => {
  openPage(t, "");
  const there = openMarks();
  there.highlight(1, "the moon");
  there.marks.bookmark(0, 5);
  const others = filed(there.marks).map((mark) => ({ ...mark, at: mark.at - 1000 })); // No two have the same time.

  openPage(t, "");
  const { marks, highlight, quotes, state } = openMarks();
  highlight(0, "the sun");
  assert.deepEqual(marks.merge(others), { added: 2, gone: 0, changed: 0 });
  assert.deepEqual(quotes(), ["0: The heat of the sun. It is warm.", "0: the sun", "1: the moon"]);
  assert.deepEqual(marks.merge(others), { added: 0, gone: 0, changed: 0 });
  assert.equal(state.changes, 2, "a file with nothing new changes nothing");
  assert.deepEqual(filed(openMarks().marks).filter(({ words }) => words !== "the sun"), others);
});

test("of two versions of a note the newer one stays, and an empty one takes no text away", (t) => {
  openPage(t, "");
  const { marks, highlight } = openMarks();
  const sun = highlight(0, "the sun");
  const noteAfter = (note: string, changed: number): string[] => {
    marks.merge([{ ...sun, id: idOf("physics", sun), note, changed }]);
    return marks.list().map(({ mark }) => mark.note);
  };
  assert.deepEqual(noteAfter("From a file", 1), ["From a file"], "there was no note");
  marks.write(sun, "Mine");
  assert.deepEqual(noteAfter("Older", 1), ["Mine"]);
  assert.deepEqual(noteAfter(" ", Date.now() + 1000), ["Mine"]);
  assert.deepEqual(noteAfter("Newer", Date.now() + 1000), ["Newer"]);
});

test("a mark from a file that says no more than another one is not added", (t) => {
  openPage(t, "");
  const { marks, highlight, quotes } = openMarks();
  highlight(0, "heat of the sun");
  assert.equal(marks.merge([fromFile("the sun")]).added, 0);
  assert.equal(marks.merge([fromFile("The heat of the sun")]).added, 1);
  assert.deepEqual(quotes(), ["0: The heat of the sun"], "the longer one takes its place");
  assert.equal(marks.merge([fromFile("the sun", { note: "About the sun" })]).added, 1);
  assert.deepEqual(quotes(), ["0: The heat of the sun", "0: the sun"], "no note is lost");
  assert.deepEqual(marks.merge([fromFile("It burns", { chapter: "fire" })]), { added: 1, gone: 1, changed: 0 });
});

test("no two marks have the same time, and none is from the future", (t) => {
  openPage(t, "");
  const { marks } = openMarks();
  const later = Date.now() + 1_000_000;
  marks.merge([fromFile("sun"), fromFile("warm"), fromFile("Heat", { at: later }), fromFile("heat", { at: later })]);
  const times = marks.list().map(({ mark }) => mark.at).sort((one, other) => one - other);
  assert.deepEqual(times.slice(0, 2), [1, 2]);
  assert.equal(new Set(times).size, 4);
  assert.ok(times.every((at) => at <= Date.now() + 1));
});

test("the marks are in files until one of them changes, also when the clock of another device is ahead", (t) => {
  openPage(t, "");
  const { marks, highlight } = openMarks();
  const others = [fromFile("sun", { note: "Warm", changed: Date.now() + 1_000_000 })];
  assert.equal(marks.areFiled(), true, "there are none");
  marks.merge(others);
  assert.equal(marks.areFiled(), true, "the reader has this file");
  highlight(1, "the moon");
  assert.equal(marks.areFiled(), false, "a change here comes after the file");
  marks.merge([fromFile("warm")]);
  assert.equal(marks.areFiled(), false, "the moon is in no file");
  marks.setFiled();
  assert.equal(marks.areFiled(), true);
  assert.equal(openMarks().marks.areFiled(), true, "at the next visit");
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

const SITE = "https://example.com";
/** Each page has five lines. "0000 text" is the last line of the first page, "0001" to "0005" are on the next one. */
const CHAPTERS: TestChapter[] = [
  { post: `${SITE}/posts/heat/`, title: "Heat", body: `<p>${linesOf(20)}</p>` },
  { post: `${SITE}/posts/light/`, title: "Light", body: `<p>${linesOf(12)}</p>` },
];

/** What the browser has kept: highlights with these words, in this chapter. */
function keptMarks(...marks: Partial<Mark>[]): string {
  const usual = { kind: "words", chapter: "heat", offset: 0, note: "" };
  return JSON.stringify({ marks: marks.map((mark, index) => ({ at: index + 1, ...usual, ...mark })) });
}

const marker = (): HTMLElement => find("[data-reader-marker]");
/** The buttons beside the words, while they are on the page. */
const buttons = (): string[] => (marker().hidden ? [] : textsOf("button:not([hidden])", marker()));
const isBookmarked = (): boolean => find("[data-reader-bookmark]").getAttribute("aria-pressed") === "true";
const message = (): string | null => find("[data-reader-status]").textContent;

/** The parts of every entry in the list. */
const entries = () =>
  [...document.querySelectorAll("[data-reader-marks] .reader__mark")].map((item) => ({
    link: find<HTMLButtonElement>(".reader__match", item),
    cross: find(".reader__close", item),
    field: find<HTMLTextAreaElement>("textarea", item),
  }));
const labels = (): (string | null)[] => entries().map(({ link }) => link.textContent);

test("selected words can be highlighted, and have their color at the next visit", async (t) => {
  const { colored } = await openReader(t, CHAPTERS);
  assert.deepEqual(buttons(), []);
  select(t, "0000 text");
  assert.deepEqual(buttons(), ["Highlight", "Note"]);
  const add = find("[data-reader-highlight]");
  add.focus();
  click(add);
  await settle();
  assert.equal(message(), "Highlighted");
  assert.deepEqual(colored("reader-mark"), ["0000 text"]);
  assert.equal(getSelection()?.isCollapsed, true, "their own color can be seen");
  assert.deepEqual(buttons(), []);
  expectElement(document.activeElement, find(".chapter-body > p")); // The words are there.

  press(document.body, "ArrowRight");
  select(t, "0003");
  assert.equal(press(document.body, "h").defaultPrevented, true);
  assert.deepEqual(colored("reader-mark"), ["0000 text", "0003"]);

  const next = await openReader(t, CHAPTERS, { marks: localStorage.getItem("hf-marks:physics") ?? "" });
  assert.deepEqual(next.colored("reader-mark"), ["0000 text", "0003"]);
  press(document.body, "n");
  assert.deepEqual(next.colored("reader-mark"), [], "the other chapter has the same words");
});

test("the key for a highlight says when no words are selected", async (t) => {
  await openReader(t, CHAPTERS);
  press(document.body, "h");
  await settle();
  assert.equal(message(), "Select words in the text first");
  assert.deepEqual(labels(), []);
});

test("the buttons stand below the words, above them, or where the page has room", async (t) => {
  await openReader(t, CHAPTERS);
  press(document.body, "ArrowRight");
  const placeFor = (words: string, pointerType?: string): string => {
    select(t, words, pointerType);
    return ["--left", "--top"].map((name) => marker().style.getPropertyValue(name)).join(" ");
  };
  assert.equal(placeFor("0001"), "90px 78px");
  assert.equal(placeFor("0002"), "90px 98px");
  assert.equal(placeFor("0003"), "90px 112px", "neither fits between the bar and the line below the text");
  assert.equal(placeFor("0004"), "90px 72px");
  assert.equal(placeFor("0005"), "90px 92px");
  assert.equal(placeFor("0001", "touch"), "90px 112px", "the browser has buttons of its own beside the words");
});

test("the buttons come only for words that the reader has selected himself", async (t) => {
  await openReader(t, CHAPTERS);
  selectWords("0000"); // The search of the browser selects what it has found.
  t.mock.timers.tick(250);
  assert.deepEqual(buttons(), []);
  press(document.body, "ArrowRight", { shiftKey: true });
  selectWords("0000 text");
  assert.deepEqual(buttons(), [], "he can still be selecting");
  t.mock.timers.tick(250);
  assert.deepEqual(buttons(), ["Highlight", "Note"]);
});

test("a tap on a button counts for the words, even when it clears the selection", async (t) => {
  const { colored } = await openReader(t, CHAPTERS);
  select(t, "0000", "touch");
  const add = find("[data-reader-highlight]");
  point("pointerdown", add, "touch");
  getSelection()?.removeAllRanges();
  t.mock.timers.tick(250);
  const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
  add.dispatchEvent(down);
  assert.equal(down.defaultPrevented, true, "the focus stays where it is");
  click(add);
  assert.deepEqual(colored("reader-mark"), ["0000"]);
});

test("the buttons go with the words, and when the reader presses Escape or clicks somewhere else", async (t) => {
  await openReader(t, CHAPTERS);
  press(document.body, "c");
  select(t, "0000");
  press(document.body, "ArrowRight");
  assert.deepEqual(buttons(), []);
  press(document.body, "ArrowLeft");
  assert.deepEqual(buttons(), ["Highlight", "Note"]);
  press(document.body, "Escape");
  assert.deepEqual(buttons(), []);
  assert.equal(find("#reader-contents").hidden, false, "Escape closes one thing at a time");

  select(t, "0000");
  assert.deepEqual(buttons(), ["Highlight", "Note"]);
  point("pointerdown", find("[data-reader-bar]"));
  assert.deepEqual(buttons(), []);
});

test("in a narrow window, the buttons make way for a panel", async (t) => {
  const { change } = await openReader(t, CHAPTERS);
  change({ width: 400 });
  select(t, "0000");
  press(document.body, "c");
  assert.deepEqual(buttons(), []);
  press(document.body, "c");
  assert.deepEqual(buttons(), ["Highlight", "Note"]);
});

test("a click on highlighted words shows their note, and lets the reader remove both", async (t) => {
  const marks = keptMarks({ offset: 41, words: "0000 text", note: "About zero" });
  const { colored } = await openReader(t, CHAPTERS, { marks });
  const article = find("[data-reader-text] > article");
  assert.deepEqual(colored("reader-note"), ["0000 text"]);
  assert.deepEqual(colored("reader-mark"), []);
  click(article, { clientX: 10, clientY: 100 });
  assert.deepEqual(buttons(), []);
  click(article, { clientX: 10, clientY: 135 });
  assert.deepEqual(buttons(), ["Remove the highlight", "Note"]);
  assert.equal(find("[data-reader-marked-note]").textContent, "About zero");

  const questions: string[] = [];
  const answers = [false, true];
  const confirm = (question: string): boolean | undefined => {
    questions.push(question);
    return answers.shift();
  };
  Object.assign(window, { confirm });
  click(find("[data-reader-remove]"));
  assert.deepEqual(colored("reader-note"), ["0000 text"]);
  assert.deepEqual(buttons(), ["Remove the highlight", "Note"]);
  click(find("[data-reader-remove]"));
  await settle();
  assert.deepEqual(colored("reader-note"), []);
  assert.deepEqual(buttons(), []);
  assert.equal(message(), "Highlight removed");
  assert.deepEqual(questions, ["The note is removed as well.", "The note is removed as well."]);
});

test("a click in an open footnote is not one on the highlighted words behind it", async (t) => {
  const number = '<sup><a href="#fn:1" class="footnote-ref">1</a></sup>';
  const body = `<p>0000 text${number}</p><ol><li id="fn:1"><p>A note</p></li></ol>`;
  const marks = keptMarks({ chapter: "fire", offset: 41, words: "0000 text" });
  const { colored, popover } = await openReader(t, [{ post: `${SITE}/posts/fire/`, title: "Fire", body }], { marks });
  const place = { clientX: 10, clientY: 135 };
  assert.deepEqual(colored("reader-mark"), ["0000 text"]);

  click(find("[data-reader-text] sup button"));
  await settle();
  click(find(".footnote-popover__body p", popover()), place);
  assert.deepEqual(buttons(), []);
  click(find("[data-reader-text] > article"), place);
  assert.deepEqual(buttons(), ["Remove the highlight", "Note"]);
});

test("a bookmark belongs to its page", async (t) => {
  await openReader(t, CHAPTERS);
  press(document.body, "ArrowRight");
  assert.equal(isBookmarked(), false);
  press(document.body, "b");
  assert.equal(isBookmarked(), true);
  assert.match(labels()[0] ?? "", /^Bookmark · \d+ % 0001 text .* 0009 text…$/);
  press(document.body, "ArrowLeft");
  assert.equal(isBookmarked(), false);
  press(document.body, "ArrowRight");
  assert.equal(isBookmarked(), true);
  click(find("[data-reader-bookmark]"));
  await settle();
  assert.equal(isBookmarked(), false);
  assert.equal(message(), "Bookmark removed");
  assert.deepEqual(labels(), []);
});

test("a key writes a note for the selected words, or for the page", async (t) => {
  const { colored } = await openReader(t, CHAPTERS);
  const panel = find("#reader-notes");
  select(t, "0000");
  press(document.body, "a");
  assert.equal(panel.hidden, false);
  const field = entries()[0]?.field;
  assert.ok(field);
  expectElement(document.activeElement, field);
  type(field, "About zero");
  assert.deepEqual(colored("reader-note"), ["0000"]);
  assert.deepEqual(colored("reader-mark"), []);
  press(field, "b");
  assert.equal(isBookmarked(), false, "the keys write letters");
  press(field, "Escape");
  assert.equal(panel.hidden, true);
  expectElement(document.activeElement, find(".chapter-body > p")); // The words are there.

  press(document.body, "ArrowRight");
  press(document.body, "a");
  assert.equal(isBookmarked(), true);
  expectElement(document.activeElement, entries()[1]?.field);
  press(find("[data-reader-notes] [data-reader-close]"), "Escape");
  press(document.body, "a");
  assert.equal(entries().length, 2, "the page has its bookmark already");
  expectElement(document.activeElement, entries()[1]?.field);
  assert.equal(entries()[0]?.field.value, "About zero");
});

test("an entry of the list leads to its place, and the Back button leads back", async (t) => {
  const marks = keptMarks({ offset: 111, words: "0007" }, { chapter: "light", offset: 92, words: "0005" });
  const { inView, change } = await openReader(t, CHAPTERS, { marks });
  const panel = find("#reader-notes");
  press(document.body, "m");
  assert.deepEqual(textsOf("[data-reader-marks] .reader__group"), ["Heat", "Light"]);
  click(entries()[0]?.link ?? panel);
  assert.match(inView(), /0007/);
  assert.equal(panel.hidden, false);
  history.back();
  await settle();
  assert.match(inView(), /^\s*Heat/);

  change({ width: 400 });
  click(entries()[1]?.link ?? panel);
  assert.equal(find("[data-reader-chapter]").textContent, "Light");
  assert.match(inView(), /0005/);
  assert.equal(panel.hidden, true, "the panel lay over the text");
  expectElement(document.activeElement, find(".chapter-body > p"));
});

test("the list has what is no longer in the book, so that no note is lost", async (t) => {
  const marks = keptMarks(
    { offset: 60, words: "9999", note: "About nines" },
    { chapter: "fire", words: "It burns", note: "About fire" },
  );
  const { colored } = await openReader(t, CHAPTERS, { marks });
  assert.deepEqual(textsOf("[data-reader-marks] .reader__group"), ["Heat", "No longer in this book"]);
  assert.deepEqual(labels(), [
    "Highlight · no longer in the text 9999",
    "Highlight · no longer in the text It burns",
  ]);
  assert.deepEqual(entries().map(({ link }) => link.disabled), [false, true]);
  assert.deepEqual(entries().map(({ field }) => field.value), ["About nines", "About fire"]);
  assert.deepEqual(colored("reader-note"), []);
});

test("the focus stays in the list when an entry is removed", async (t) => {
  const marks = keptMarks(...["0000", "0002", "0004"].map((words, index) => ({ offset: 41 + 20 * index, words })));
  await openReader(t, CHAPTERS, { marks });
  press(document.body, "m");
  const remove = (index: number): void => {
    const cross = entries()[index]?.cross;
    cross?.focus();
    click(cross ?? document.body);
  };
  assert.deepEqual(entries().map(({ cross }) => cross.getAttribute("aria-label")), [
    "Remove the highlight: 0000",
    "Remove the highlight: 0002",
    "Remove the highlight: 0004",
  ]);
  remove(1);
  assert.match(labels()[1] ?? "", /0004$/);
  expectElement(document.activeElement, entries()[1]?.link);
  remove(1);
  expectElement(document.activeElement, entries()[0]?.link);
  remove(0);
  assert.deepEqual(labels(), []);
  expectElement(document.activeElement, find("#reader-notes"));
});

test("everything can be copied as Markdown", async (t) => {
  await openReader(t, CHAPTERS, { marks: keptMarks({ offset: 41, words: "0000 text", note: "It is *hot*" }) });
  const copy = find("[data-reader-copy]");
  assert.equal(copy.hidden, false);
  click(copy);
  await settle();
  assert.equal(copy.textContent, "Copied");
  assert.equal(message(), "The notes are copied");
  assert.equal(
    await navigator.clipboard.readText(),
    `# Notes on Physics\n\n## Heat\n\n<${SITE}/read/?book=physics&chapter=heat>\n\n> 0000 text\n\nIt is *hot*\n`,
  );
  t.mock.timers.tick(2500);
  assert.equal(copy.textContent, "Copy all as Markdown");

  t.mock.method(navigator.clipboard, "writeText", () => Promise.reject(new Error("Not allowed")));
  Object.assign(document, { execCommand: () => false });
  click(copy);
  await settle();
  assert.equal(copy.textContent, "Not copied");
  assert.equal(message(), "The browser did not copy the notes");
});

test("a book without marks has nothing to copy", async (t) => {
  await openReader(t, CHAPTERS);
  assert.equal(find("[data-reader-copy]").hidden, true);
  press(document.body, "b");
  assert.equal(find("[data-reader-copy]").hidden, false);
});

test("the reader is told when the browser refuses to keep his marks", async (t) => {
  await openReader(t, CHAPTERS, { query: "?book=art" });
  const warning = find("[data-reader-unkept]");
  assert.equal(warning.hidden, true);
  press(document.body, "b");
  const { localStorage: storage } = globalThis;
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: (name: string) => storage.getItem(name), setItem: refuse }, // It is full.
  });
  select(t, "0000");
  press(document.body, "h");
  assert.equal(warning.hidden, false);
  assert.equal(find("[data-reader-passing]").hidden, true);
  assert.equal(entries().length, 2);
});

/** The page of a post. "Cite this page" stands at its end. */
const postCalled = (title: string): string => `<!DOCTYPE html><title>${title}</title><article>Text</article>
  <details class="cite-this-page">
    <summary>Cite this page</summary>
    <p class="cite-this-page__plain">Example, Ada (2026). <cite>${title}</cite>.</p>
    <button type="button" class="cite-this-page__copy" hidden>Copy BibTeX</button>
    <pre class="cite-this-page__bibtex"><code>@online{${title}}</code></pre>
  </details>`;

const citation = (): string[] => textsOf("[data-reader-citation] cite");
const cite = async (): Promise<void> => {
  click(find("[data-reader-cite-open]"));
  await settle();
};

test("a chapter has the citation of its post", async (t) => {
  await openReader(t, CHAPTERS);
  const requests = answerFetches(t, ({ pathname }) => new Response(postCalled(pathname.split("/").at(-2) ?? "")));
  const dialog = find<HTMLDialogElement>("[data-reader-cite]");
  const close = find("[data-dialog-close]", dialog);
  await cite();
  assert.equal(dialog.open, true);
  assert.deepEqual(citation(), ["heat"]);
  assert.deepEqual(textsOf("summary", dialog), [], "nothing is folded here");
  const copy = find(".cite-this-page__copy", dialog);
  assert.equal(copy.hidden, false);
  click(copy);
  await settle();
  assert.equal(await navigator.clipboard.readText(), "@online{heat}");
  assert.equal(copy.textContent, "Copied");
  click(close);
  assert.equal(dialog.open, false);
  expectElement(document.activeElement, find('[popovertarget="reader-menu"]'));

  await cite();
  click(close);
  assert.equal(requests.length, 1, "it is here already");
  press(document.body, "n");
  await cite();
  assert.deepEqual(citation(), ["light"]);
  assert.deepEqual(requests.map(({ url }) => url), [`${SITE}/posts/heat/`, `${SITE}/posts/light/`]);
});

test("a citation that does not come leads to the post, and the next click tries again", async (t) => {
  await openReader(t, CHAPTERS);
  const answers = [
    () => Promise.reject(new TypeError("Failed to fetch")),
    () => new Response("<!DOCTYPE html><title>Heat</title>"),
    () => new Response(postCalled("Heat")),
  ];
  answerFetches(t, () => answers.shift()?.() ?? Response.error());
  const box = find("[data-reader-citation]");
  for (const reason of ["the server does not answer", "the page has none"]) {
    await cite();
    assert.equal(box.textContent, "The citation could not be loaded. Open the post", reason);
    assert.equal(find<HTMLAnchorElement>("a", box).href, `${SITE}/posts/heat/`);
    click(find("[data-reader-cite] [data-dialog-close]"));
  }
  await cite();
  assert.deepEqual(citation(), ["Heat"]);
});
