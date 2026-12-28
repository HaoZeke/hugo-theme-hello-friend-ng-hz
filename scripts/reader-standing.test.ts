// Where the focus stands in the text of a book, and what the browser keeps when it goes along with the reader.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { append } from "../assets/js/lib/dom.ts";
import { type Flow, pagedFlow, scrollingFlow } from "../assets/js/lib/reader/flow.ts";
import { blockAt, blockHere, focusOn, HERE, leaveHere, standAt } from "../assets/js/lib/reader/standing.ts";
import { expectElement, find, openPage } from "./test-support/page.ts";
import { frameOf, linesOf, READER_PAGE, selectWords, setInLines, showChapter } from "./test-support/reader.ts";

/** Each page has five lines. The title of the fold is the last line but three. */
const CHAPTER = [
  `<p id="long">${linesOf(7)}</p>`,
  `<ul><li id="item">${linesOf(1)}<em>${linesOf(1)}</em></li></ul>`,
  `<p id="longer">${linesOf(12)}</p>`,
  `<details id="fold"><summary>${linesOf(1)}</summary><p id="folded">${linesOf(3)}</p></details>`,
].join("");

/** Opens a chapter, with a line below it. Returns also a function that tells which block the reader is at. */
function openFlow(
  t: TestContext,
  kind: "pages" | "scroll",
  markup = CHAPTER,
): { flow: Flow; here(): string | undefined } {
  openPage(t, READER_PAGE);
  append(document.head, "style", "", "details:not([open]) > :not(summary) { display: none }");
  find("[data-reader]").dataset.flow = kind;
  setInLines();
  const text = showChapter(markup);
  const end = append(frameOf().text, "p", "", linesOf(1));
  end.id = "end";
  const flow = (kind === "pages" ? pagedFlow : scrollingFlow)(frameOf(), () => {});
  flow.open(text, "start");
  return { flow, here: () => blockHere({ text, end }, flow)?.id };
}

test("the reader is at the first block that begins in view, or else at the one that goes on there", (t) => {
  const { flow, here } = openFlow(t, "pages");
  const found = [here()];
  while (flow.turn(1)) found.push(here());
  assert.deepEqual(found, ["long", "item", "longer", "longer", "fold", "end"]);
  flow.goTo(70 + 15);
  assert.equal(here(), "item");
  flow.stop();

  const scroll = openFlow(t, "scroll");
  const idAfter = (place: number): string | undefined => {
    scroll.flow.goTo(place);
    return scroll.here();
  };
  assert.deepEqual([0, 30, 50, 130].map(idAfter), ["long", "long", "item", "longer"]);
});

test("a block within another one counts for itself, and does not hide what follows it", (t) => {
  const markup = `<ul><li id="outer">${linesOf(1)}<ul><li id="inner">${linesOf(6)}</li></ul>${linesOf(1)}</li></ul>`;
  const { flow, here } = openFlow(t, "pages", `${markup}<p id="after">${linesOf(1)}</p>`);
  assert.equal(here(), "outer");
  flow.goTo(20);
  assert.equal(here(), "inner");
  flow.turn(1);
  assert.equal(flow.place(), 50, "the inner one goes on here, and so does the outer one after it");
  assert.equal(here(), "after");
});

test("what is folded away is passed over", (t) => {
  const { flow, here } = openFlow(t, "pages", `${CHAPTER}<p id="after">${linesOf(1)}</p>`);
  flow.goTo(220); // This opens the fold.
  assert.equal(here(), "folded");
  find<HTMLDetailsElement>("#fold").open = false;
  assert.equal(flow.page()?.at, 5, "what follows is on the next page");
  assert.equal(here(), "after");
  flow.turn(-1);
  assert.equal(here(), "fold");
});

test("a place is in a block, and the title of a fold is in the fold", (t) => {
  openPage(t, READER_PAGE);
  const markup = `<h1 id="title">Heat</h1><p id="words">Some <a href="/"><em>linked</em></a> words</p>
    <details id="fold"><summary>More</summary><p id="folded">Hidden</p></details>`;
  const text = showChapter(markup);
  const idAt = (words: string): string | undefined => blockAt(text, text.text.indexOf(words))?.id;
  const found = ["Heat", "linked", "words", "More", "Hidden"].map(idAt);
  assert.deepEqual(found, ["title", "words", "words", "fold", "folded"]);
  expectElement(blockAt(text, text.text.length), undefined); // Nothing comes after the end.
});

test("a block can have the focus while the reader is there, and no longer", (t) => {
  openPage(t, READER_PAGE);
  showChapter('<p id="one">One</p><p id="two">Two</p><pre id="listing" tabindex="0">Three</pre>');
  const { text: box } = frameOf();
  const [one, two, listing] = [find("#one"), find("#two"), find("#listing")];
  const look = (): string[] =>
    [one, two, listing, box].map((each) => `${each.getAttribute("tabindex")}${each.hasAttribute(HERE) ? " here" : ""}`);

  standAt(one);
  expectElement(document.activeElement, one);
  assert.deepEqual(look(), ["-1 here", "null", "0", "-1"]);
  standAt(two);
  assert.deepEqual(look(), ["null", "-1 here", "0", "-1"]);
  standAt(listing);
  assert.deepEqual(look(), ["null", "null", "0 here", "-1"]);
  standAt(box);
  expectElement(document.activeElement, box);
  assert.deepEqual(look(), ["null", "null", "0", "-1 here"]);

  focusOn(one);
  expectElement(document.activeElement, one);
  assert.deepEqual(look(), ["-1", "null", "0", "-1"], "the reader has asked for it, and sees that it has the focus");
  standAt(one);
  assert.deepEqual(look(), ["-1", "null", "0", "-1"]);
  focusOn(two);
  assert.deepEqual(look(), ["null", "-1", "0", "-1"]);
});

test("the focus can come back to a block from a panel, a menu, a dialog and another window", (t) => {
  openPage(t, READER_PAGE);
  showChapter('<p id="one">One</p><p id="two">Two <a href="/">link</a></p>');
  const [one, two] = [find("#one"), find("#two")];
  const look = (): string[] =>
    [one, two].map((each) => ["tabindex", HERE].filter((name) => each.hasAttribute(name)).join(" "));

  standAt(one);
  for (const away of [
    "[data-reader-query]",
    "#reader-size",
    "[data-reader-cite] [data-dialog-close]",
    "[data-reader-card-front]",
    "[data-reader-review-done-close]",
  ]) {
    find(away).focus();
    assert.deepEqual(look(), ["tabindex data-reader-here", ""], away);
    one.focus(); // The browser does this when a dialog closes.
    expectElement(document.activeElement, one);
  }
  one.blur();
  assert.deepEqual(look(), ["tabindex data-reader-here", ""], "the reader has gone to another window");
  find("#two a").focus();
  assert.deepEqual(look(), ["", ""]);

  standAt(two);
  find("[data-reader-query]").focus();
  focusOn(two);
  assert.deepEqual(look(), ["", "tabindex"], "an entry of the panel leads to it");
});

test("what is selected stays selected when the focus moves, also in Safari", (t) => {
  openPage(t, READER_PAGE);
  showChapter('<p id="one">One two</p><p id="other">Three</p>');
  const words = find("#one").firstChild;
  assert.ok(words);
  const { focus } = HTMLElement.prototype;
  HTMLElement.prototype.focus = function (this: HTMLElement, options?: FocusOptions): void {
    getSelection()?.removeAllRanges(); // As Safari does it.
    focus.call(this, options);
  };
  const state = (): unknown[] => {
    const { anchorOffset, focusOffset, rangeCount } = getSelection() ?? assert.fail("There is no selection");
    return [String(getSelection()), anchorOffset, focusOffset, rangeCount];
  };

  standAt(find("#other"));
  assert.deepEqual(state(), ["", 0, 0, 0]);
  selectWords("two");
  standAt(find("#one"));
  assert.deepEqual(state(), ["two", 4, 7, 1]);
  getSelection()?.setBaseAndExtent(words, 7, words, 4);
  standAt(find("#other"));
  assert.deepEqual(state(), ["two", 7, 4, 1], "it goes on in the direction in which the reader has selected");
  getSelection()?.collapse(words, 2);
  focusOn(find("#one"));
  assert.deepEqual(state(), ["", 2, 2, 1], "a click with the Shift key selects from here on");
});

test("leaveHere releases a standing block without disturbing native tabindex or explicit focus", (t) => {
  openPage(t, READER_PAGE);
  showChapter('<p id="one">One</p><p id="two">Two</p><pre id="listing" tabindex="0">Three</pre>');
  const [one, two, listing] = [find("#one"), find("#two"), find("#listing")];

  standAt(one);
  expectElement(document.activeElement, one);
  leaveHere();
  assert.equal(one.hasAttribute("tabindex"), false);
  assert.equal(one.hasAttribute(HERE), false);
  assert.notEqual(document.activeElement, one);

  // Cleanups from the released standAt do not linger and strip a later tabindex.
  one.tabIndex = -1;
  two.tabIndex = -1;
  two.focus();
  assert.equal(one.getAttribute("tabindex"), "-1");
  one.removeAttribute("tabindex");
  two.removeAttribute("tabindex");

  standAt(listing);
  leaveHere();
  assert.equal(listing.getAttribute("tabindex"), "0", "native tabindex stays intact");
  assert.equal(listing.hasAttribute(HERE), false);
  assert.notEqual(document.activeElement, listing);

  focusOn(one);
  leaveHere();
  expectElement(document.activeElement, one);
  assert.equal(one.getAttribute("tabindex"), "-1", "explicit focusOn is untouched by leaveHere");
});
