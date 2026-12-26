// Places in the text of a chapter, and the search that finds them.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { mountImages } from "../assets/js/lib/article-images.ts";
import { mountCopyButtons } from "../assets/js/lib/copy-buttons.ts";
import { mountFootnotes } from "../assets/js/lib/footnotes.ts";
import { findInBook, inContext } from "../assets/js/lib/reader/search.ts";
import {
  boxAt,
  type ChapterText,
  firstInView,
  lineOf,
  offsetOf,
  partIn,
  rangeOf,
  readText,
  reveal,
} from "../assets/js/lib/reader/text.ts";
import { find, openPage } from "./test-support/page.ts";
import { addPopovers } from "./test-support/popover.ts";

/** Lines of ten characters, each 20 pixels high. The first one starts at the top of the window. */
const LINE = 20;

/** Lays a text out in such lines, and says where the lines of an element or a range are. */
function setInLines({ pieces }: ChapterText): void {
  const boxes = (node: Node, from: number, to: number): DOMRect[] => {
    const start = pieces.find((piece) => piece.node === node)?.start ?? 0;
    const first = Math.floor((start + from) / 10);
    const last = Math.floor((start + to - 1) / 10);
    return Array.from({ length: last - first + 1 }, (_, index) => {
      const top = (first + index) * LINE;
      return { top, bottom: top + LINE } as DOMRect;
    });
  };
  Object.assign(Range.prototype, {
    getClientRects(this: Range) {
      return boxes(this.startContainer, this.startOffset, this.endOffset);
    },
  });
  Object.assign(Element.prototype, {
    getClientRects(this: Element) {
      return boxes(this, 0, 1);
    },
  });
}

function openChapter(t: TestContext, markup: string): ChapterText {
  openPage(t, `<article>${markup}</article>`);
  return readText(find("article"));
}

const BLOCK = `<div class="highlight-wrapper code-block"><div class="code-block__header"><span class="code-block__lang">R</span></div>
  <div class="highlight"><pre><code><span class="line"><span class="ln">1</span><span class="cl">x &lt;- 1
</span></span><span class="line"><span class="ln">2</span><span class="cl">y
</span></span></code></pre></div></div>`;

test("the text of a chapter has a line break around every block, and none within a line", (t) => {
  const { text } = openChapter(
    t,
    `<h2>Heat</h2><p>It is <em>warm</em>er H<sub>2</sub>O.<br>And <code>x</code></p><ul><li>one</li><li>two</li></ul>
     <table><tr><td>a</td><td>b</td></tr></table><dl><dt>Term</dt><dd>Meaning</dd></dl>`,
  );
  assert.equal(text.replace(/\s*\n\s*/g, "|"), "Heat|It is warmer H2O.|And x|one|two|a|b|Term|Meaning|");
});

test("an empty element between two blocks changes no place", (t) => {
  const chapterWith = (between: string): string => `<article><p>a</p>${between}${BLOCK}<p>b</p></article>`;
  openPage(t, chapterWith("") + chapterWith('<div class="reader__room"></div>'));
  const [plain, spaced] = [...document.querySelectorAll("article")].map((chapter) => readText(chapter).text);
  assert.equal(spaced, plain);
});

test("a picture is one sign, and a formula is its TeX", (t) => {
  const { text } = openChapter(
    t,
    `<p>See <img src="a.png" alt="A"> and <span class="reader-tex" data-tex="\\(x_1\\)"><i>drawn</i></span></p>`,
  );
  assert.equal(text, "See \uFFFC and \\(x_1\\)\n");
});

test("what stands around the text is no part of it", (t) => {
  const { text } = openChapter(
    t,
    `<header><h1>Heat</h1><p class="chapter-meta">Ada Example</p></header>${BLOCK}
     <p>The heat<sup id="fnref:1"><a href="#fn:1" class="footnote-ref">1</a></sup> of the sun</p>
     <ol><li id="fn:1">A note <a href="#fnref:1" class="footnote-backref">↩</a></li></ol>`,
  );
  assert.equal(text.replace(/\s*\n\s*/g, "|"), "Heat|x <- 1|y|The heat of the sun|A note ");
});

test("the scripts that work on a chapter leave its text as it is", (t) => {
  const page = `${BLOCK}<div class="highlight"><pre><code>z</code></pre></div>
    <p>A note<sup id="fnref:1"><a href="#fn:1" class="footnote-ref">1</a></sup> <img src="/a.png" alt="A"></p>
    <ol><li id="fn:1">The note <a class="footnote-backref" href="#fnref:1">↩</a></li></ol>`;
  const before = openChapter(t, page);
  addPopovers(t);
  const article = find("article");
  mountFootnotes(article, document.body);
  mountCopyButtons(article, document.body);
  mountImages(article, () => {});
  assert.equal(document.querySelectorAll(".footnote-popover__btn, .copy-code-button").length, 3);
  const after = readText(article);
  assert.equal(after.text, before.text);
  assert.deepEqual(after.pieces.map(({ start, end }) => [start, end]), before.pieces.map(({ start, end }) => [start, end]));
});

test("the first place in view leads back to its line", (t) => {
  const chapter = openChapter(t, `<p>${"abcdefghi ".repeat(9)}</p><p><img src="a.png" alt=""></p><p>${"klmnopqrs ".repeat(9)}</p>`);
  setInLines(chapter);
  const placeAfter = (y: number): number => firstInView(chapter, ({ bottom }) => bottom <= y);
  assert.equal(placeAfter(0), 0);
  assert.equal(placeAfter(3 * LINE), 30);
  assert.equal(placeAfter(3 * LINE - 1), 20);
  assert.equal(boxAt(chapter, 30)?.top, 3 * LINE);
  assert.equal(boxAt(chapter, 37)?.top, 3 * LINE);

  const picture = chapter.text.indexOf("\uFFFC");
  assert.equal(placeAfter(9 * LINE), picture);
  assert.equal(boxAt(chapter, picture)?.top, 9 * LINE);
  assert.equal(boxAt(chapter, placeAfter(100 * LINE)), undefined, "the end has no line of its own");
});

test("each line of a long formula has its share of the places", (t) => {
  const tex = `\\(${"x".repeat(16)}\\)`;
  const chapter = openChapter(t, `<p>abcdefghi <span class="reader-tex" data-tex="${tex}">drawn</span> klm</p>`);
  setInLines(chapter);
  const lines = [1, 2].map((line) => new DOMRect(0, line * LINE, 100, LINE));
  Object.assign(find(".reader-tex"), { getClientRects: () => lines });
  const start = chapter.text.indexOf(tex);
  const lineAt = (offset: number): number => (boxAt(chapter, offset)?.top ?? 0) / LINE;
  const placeAfter = (line: number): number => firstInView(chapter, ({ bottom }) => bottom <= line * LINE);
  assert.deepEqual([start - 1, start, start + 9, start + 10, start + 19, start + 20].map(lineAt), [0, 1, 1, 2, 2, 3]);
  assert.deepEqual([1, 2, 3].map(placeAfter), [start, start + 10, start + 20]);
});

test("an element is where its text begins, and the number of a footnote where it stands itself", (t) => {
  const number = "<sup><button>1</button></sup>";
  const chapter = openChapter(t, `<p>${"abcdefghi ".repeat(3)}${number}</p><p>klmnopqrs <a href="/">tuv</a></p>`);
  setInLines(chapter);
  Object.assign(find("button"), { getClientRects: () => [new DOMRect(90, 2 * LINE, 10, LINE)] });
  const lines = [...document.querySelectorAll("p, a, button")].map((element) => lineOf(chapter, element)?.top);
  assert.deepEqual(lines, [0, 2 * LINE, 3 * LINE, 4 * LINE]);
});

test("what is folded away counts as what comes after it", (t) => {
  const chapter = openChapter(
    t,
    `<p>${"abcdefghi ".repeat(2)}</p><details><summary>More</summary><div style="display: none"><p id="a">hidden</p><p>and this</p></div></details><p>${"klmnopqrs ".repeat(4)}</p>`,
  );
  setInLines(chapter);
  const hidden = chapter.text.indexOf("hidden");
  const next = chapter.text.indexOf("klm");
  assert.equal(boxAt(chapter, hidden)?.top, boxAt(chapter, next)?.top);
  assert.equal(firstInView(chapter, ({ bottom }) => bottom <= 6 * LINE), 60);
  reveal(chapter, chapter.text.indexOf("More"));
  assert.equal(find("details").hasAttribute("open"), false, "the title is in view");
  reveal(chapter, hidden);
  assert.equal(find("details").hasAttribute("open"), true);
});

test("a word that a wide table hides is on the page of the table, which scrolls to it", (t) => {
  const row = "<table><tr><td>near</td><td>far</td></tr></table>";
  const chapter = openChapter(t, `<div class="table-scroll">${row}</div><p>after</p>`);
  const table = find(".table-scroll");
  /** Where the words are, in pixels from the left. The page has room for 200 of them. */
  const columns: Record<string, number> = { near: 0, far: 400, after: 0 };
  Object.assign(Range.prototype, {
    getClientRects(this: Range) {
      const { startContainer: words } = this;
      const left = (columns[words.textContent ?? ""] ?? 0) - (table.contains(words) ? table.scrollLeft : 0);
      return [new DOMRect(left, 0, 50, LINE)];
    },
  });
  Object.assign(Element.prototype, { getBoundingClientRect: () => new DOMRect(0, 0, 200, 2 * LINE) });
  const placeOf = (words: string): number => chapter.text.indexOf(words);
  const lefts = (): (number | undefined)[] =>
    ["near", "far", "after"].map((words) => boxAt(chapter, placeOf(words))?.left);

  assert.deepEqual(lefts(), [0, 150, 0]);
  assert.equal(firstInView(chapter, ({ left }) => left < 0), placeOf("near"));
  reveal(chapter, placeOf("after"));
  assert.equal(table.scrollLeft, 0);
  reveal(chapter, placeOf("far"));
  assert.equal(table.scrollLeft, 250);
  assert.deepEqual(lefts(), [0, 150, 0]);
  assert.equal(firstInView(chapter, ({ left }) => left < 0), placeOf("near"), "it has not left the page");
  reveal(chapter, placeOf("near"));
  assert.equal(table.scrollLeft, 0);
});

test("a row below the part of a table in view is found by its place in the table", (t) => {
  const words = ["one", "two", "three", "four"];
  const rows = words.map((word) => `<tr><td>${word}</td></tr>`).join("");
  const chapter = openChapter(t, `<div class="table-scroll"><table>${rows}</table></div>`);
  const table = find(".table-scroll");
  // There is room for two rows. Safari gives the ones below them a box in the next column of the page.
  const height = 2 * LINE;
  Object.defineProperties(table, { clientWidth: { value: 200 }, clientHeight: { value: height } });
  for (const [row, cell] of [...table.querySelectorAll("td")].entries()) {
    const sizes = { offsetParent: table, offsetTop: row * LINE, offsetWidth: 50, offsetHeight: LINE };
    for (const [name, value] of Object.entries(sizes)) Object.defineProperty(cell, name, { value });
  }
  Object.assign(Range.prototype, {
    getClientRects(this: Range) {
      const top = words.indexOf(this.startContainer.textContent ?? "") * LINE - table.scrollTop;
      return [top < height ? new DOMRect(0, top, 50, LINE) : new DOMRect(240, top - height, 50, LINE)];
    },
  });
  Object.assign(Element.prototype, { getBoundingClientRect: () => new DOMRect(0, 0, 200, height) });
  const scrolledTo = (word: string): number[] => {
    reveal(chapter, chapter.text.indexOf(word));
    return [table.scrollLeft, table.scrollTop];
  };
  assert.deepEqual(scrolledTo("four"), [0, 2 * LINE]);
  assert.deepEqual(scrolledTo("three"), [0, 2 * LINE], "this row is in view already");
  assert.deepEqual(scrolledTo("one"), [0, 0]);
});

test("a chapter without text has one place", (t) => {
  const chapter = openChapter(t, "");
  assert.equal(firstInView(chapter, () => true), 0);
  assert.equal(boxAt(chapter, 0), undefined);
  assert.equal(offsetOf(chapter, find("article")), 0);
});

test("an element of a chapter is a place in its text", (t) => {
  const chapter = openChapter(
    t,
    `<h2 id="one">One</h2><p>Text</p><h2 id="two"><span>Two</span></h2><p>More<a id="empty"></a> text
     <span class="reader-tex" data-tex="\\[y\\]"><i id="drawn">y</i></span></p><a id="end"></a>`,
  );
  const placeOf = (id: string): string => chapter.text.slice(offsetOf(chapter, find(`#${id}`))).slice(0, 4).trim();
  assert.equal(placeOf("one"), "One");
  assert.equal(placeOf("two"), "Two");
  assert.equal(placeOf("empty"), "tex");
  assert.equal(placeOf("drawn"), "\\[y\\");
  assert.equal(placeOf("end"), "\\[y\\");
});

test("a part of the text is marked out on the page", (t) => {
  const chapter = openChapter(t, `<p>One <b>two</b> three</p><p>four <span class="reader-tex" data-tex="\\(x\\)">x</span></p>`);
  const { text } = chapter;
  const marked = (from: string, to: string): string =>
    rangeOf(chapter, text.indexOf(from), text.indexOf(to) + to.length).toString();
  assert.equal(marked("One", "One"), "One");
  assert.equal(marked("e two", "three"), "e two three");
  assert.equal(marked("two", "th"), "two th");
  assert.equal(marked("three", "four"), "threefour");
  assert.equal(marked("four", "\\(x\\)"), "four x");
});

test("what is marked out on the page is a part of the text again", (t) => {
  const chapter = openChapter(
    t,
    `<p>One <b>two</b> three </p><p><img src="a.png" alt=""></p>
     <p> four <span class="reader-tex" data-tex="\\(x\\)"><i id="drawn">x</i></span>.</p>`,
  );
  const { text } = chapter;
  for (const words of ["One", "o three", "four \\(x\\)"]) {
    const from = text.indexOf(words);
    const to = from + words.length;
    assert.deepEqual(partIn(chapter, rangeOf(chapter, from, to)), { from, to }, words);
  }

  const range = document.createRange();
  const found = (): string | undefined => {
    const part = partIn(chapter, range);
    return part && text.slice(part.from, part.to);
  };
  range.selectNodeContents(find("article"));
  assert.equal(found(), text.trim(), "white space at the ends does not belong to it");
  range.selectNodeContents(find("#drawn"));
  assert.equal(found(), "\\(x\\)", "a formula counts as a whole");
  range.selectNode(find("img"));
  assert.equal(found(), undefined, "a picture alone has no words");
  range.setStart(find("b"), 0);
  range.collapse(true);
  assert.equal(found(), undefined);
});

test("the search finds words that stand side by side, in the order of the book", () => {
  const texts = ["The heat of the sun.\nHeat\nof the day", "No match", "Preheat  of it"];
  assert.deepEqual(
    findInBook(texts, " heat OF ").map(({ chapter, from, to }) => [chapter, texts[chapter]?.slice(from, to)]),
    [[0, "heat of"], [0, "Heat\nof"], [2, "heat  of"]],
  );
  assert.deepEqual(findInBook(texts, "sun heat").map(({ from }) => from), []);
});

test("the search knows the signs of a well-set text, and takes every other sign as it is", () => {
  const finds = (text: string, query: string): boolean => findInBook([text], query).length > 0;
  assert.ok(finds("It doesn’t “work”", "doesn't \"work\""));
  assert.ok(finds("print('a')", "print(‘a’)"));
  assert.ok(finds("pages 3–5", "3-5"));
  assert.ok(finds("a.b*c [x] {1} (a|b) $5 ^ \\ / ?", "a.b*c [x] {1} (a|b) $5 ^ \\ / ?"));
  assert.ok(!finds("axb", "a.b"));
  assert.ok(finds("GRÜSSE und Straße", "grüsse"));
});

test("a single letter finds nothing, but a single sign can be a word", () => {
  assert.equal(findInBook(["a b c"], "a").length, 0);
  assert.equal(findInBook(["a b c"], "").length, 0);
  assert.equal(findInBook(["a b c"], "a b").length, 1);
  assert.equal(findInBook(["熱と光"], "熱").length, 1);
});

test("a match is shown with the words around it", () => {
  const text = `${"one two three ".repeat(20)}\n  found\nit \uFFFC ${"four five six ".repeat(20)}`;
  const [match] = findInBook([text], "found it");
  assert.ok(match);
  const { before, found, after } = inContext(text, match);
  assert.match(before, /^…(?:one|two|three) .* two three $/);
  assert.equal(found, "found it");
  assert.match(after, /^ four five six .* (?:four|five|six)…$/);
  assert.ok(before.length <= 61 && after.length <= 91, `${before.length} and ${after.length}`);
  assert.deepEqual(inContext("  short text", { chapter: 0, from: 2, to: 7 }), { before: "", found: "short", after: " text" });
});
