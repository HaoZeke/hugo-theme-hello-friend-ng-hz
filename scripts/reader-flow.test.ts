// How the reader moves through a chapter: page by page, or by scrolling it.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { type Flow, pagedFlow, scrollingFlow } from "../assets/js/lib/reader/flow.ts";
import type { ChapterText } from "../assets/js/lib/reader/text.ts";
import { mountTurning } from "../assets/js/lib/reader/turning.ts";
import { click, expectElement, find, loadFont, openPage, press, resize, settle } from "./test-support/page.ts";
import { BAR, frameOf, LINE, linesOf, PAGE, READER_PAGE, setInLines, showChapter } from "./test-support/reader.ts";

interface OpenFlow {
  flow: Flow;
  text: ChapterText;
  /** The places that the flow has told about. */
  moves: number[];
}

/** Shows a chapter in pages, or as a text that scrolls. Each page begins so many pixels after the one before. */
function openFlow(t: TestContext, kind: "pages" | "scroll", markup: string, step?: number): OpenFlow {
  openPage(t, READER_PAGE);
  find("[data-reader]").dataset.flow = kind;
  setInLines(step);
  const text = showChapter(markup);
  const moves: number[] = [];
  const mount = kind === "pages" ? pagedFlow : scrollingFlow;
  const flow: Flow = mount(frameOf(), () => moves.push(flow.place()));
  return { flow, text, moves };
}

/** Makes the letters twice as large, so that every line has half as many, or as large as they were. */
function enlarge(size = 2): void {
  find("[data-reader]").style.setProperty("--reader-size", String(size));
}

/** Waits until the browser has told of a move, and the flow has answered it. */
async function rest(): Promise<void> {
  await settle();
  await new Promise((resolve) => setTimeout(resolve, 150));
}

test("a chapter is turned page by page, from one end to the other", (t) => {
  const { flow, text, moves } = openFlow(t, "pages", `<p>${linesOf(23)}</p>`);
  flow.open(text, "start");
  assert.deepEqual(flow.page(), { at: 0, count: 5 });
  assert.equal(flow.turn(-1), false, "nothing comes before the first page");
  assert.equal(flow.turn(1), true);
  assert.deepEqual(flow.page(), { at: 1, count: 5 });
  assert.equal(flow.place(), 50);
  assert.equal(frameOf().view.scrollLeft, PAGE.width);
  assert.equal(flow.isAtEnd(), false);
  flow.goTo("end");
  assert.deepEqual(flow.page(), { at: 4, count: 5 });
  assert.equal(flow.isAtEnd(), true);
  assert.equal(flow.turn(1), false, "nothing comes after the last page");
  assert.deepEqual(moves, [0, 50, 200]);
});

test("a chapter opens at a place in its text, on the page that has it", (t) => {
  const { flow, text } = openFlow(t, "pages", `<p>${linesOf(23)}</p>`);
  flow.open(text, 117);
  assert.deepEqual(flow.page(), { at: 2, count: 5 });
  assert.equal(flow.place(), 117, "the place stays as it was asked for");
  flow.goTo("start");
  assert.equal(flow.page()?.at, 0);
});

test("a page is found where it is, also when the browser has made the columns a little narrower", (t) => {
  const { flow, text } = openFlow(t, "pages", `<p>${linesOf(43)}</p>`, PAGE.width - 0.5);
  flow.open(text, 400);
  assert.deepEqual(flow.page(), { at: 8, count: 9 });
  assert.equal(frameOf().view.scrollLeft, 8 * (PAGE.width - 0.5));
  flow.turn(-1);
  assert.equal(flow.place(), 350);
});

test("larger letters make more pages, and the first words in view stay there", (t) => {
  const { flow, text } = openFlow(t, "pages", `<p>${linesOf(23)}</p>`);
  flow.open(text, "start");
  flow.turn(1);
  enlarge();
  flow.refresh();
  assert.deepEqual(flow.page(), { at: 2, count: 10 });
  assert.equal(flow.place(), 50);
});

test("a page that begins with the rest of a formula stays in view", (t) => {
  const formula = `<span class="reader-tex" data-tex="\\(${"x".repeat(26)}\\)">drawn</span>`;
  const { flow, text } = openFlow(t, "pages", `<p>${"abcdefghi ".repeat(4)}${formula} ${linesOf(5)}</p>`);
  flow.open(text, "start");
  flow.turn(1);
  flow.refresh();
  assert.deepEqual(flow.page(), { at: 1, count: 3 });
  flow.open(text, flow.place());
  assert.equal(flow.page()?.at, 1, "the chapter opens on this page again");
  flow.turn(-1);
  flow.refresh();
  assert.equal(flow.page()?.at, 0);
});

test("a chapter is laid out afresh when its letters or its pages have another size", (t) => {
  const { flow, text } = openFlow(t, "pages", `<h2>A title</h2><blockquote>${linesOf(23)}</blockquote>`);
  const { view, text: box } = frameOf();
  const [title, quote] = [find("h2", box), find("blockquote", box)];
  /** Whether the browser had to lay the page out without the text, and without what the reader had found out. */
  let isAfresh = false;
  Object.defineProperty(box, "offsetHeight", {
    get() {
      assert.equal(box.style.display, "none");
      isAfresh = !quote.dataset.whole && !title.style.getPropertyValue("--below");
      return 0;
    },
  });
  const refresh = (): boolean => {
    isAfresh = false;
    quote.dataset.whole = "no";
    title.style.setProperty("--below", "7px");
    flow.refresh();
    assert.equal(box.style.display, "", "the text is there again");
    assert.deepEqual([flow.page()?.at, flow.place()], [2, 117]);
    return isAfresh;
  };
  flow.open(text, 117);
  assert.equal(refresh(), false, "everything has the same size");
  box.style.fontSize = "30px";
  assert.equal(refresh(), true, "the letters are larger");
  assert.equal(refresh(), false);
  Object.defineProperty(view, "clientHeight", { value: view.clientHeight + 1, configurable: true });
  assert.equal(refresh(), true, "the pages are higher");
  assert.equal(refresh(), false);
  isAfresh = false;
  quote.dataset.whole = "no";
  title.style.setProperty("--below", "7px");
  Object.defineProperty(view, "clientHeight", { value: view.clientHeight - 40, configurable: true });
  flow.goTo(117);
  assert.equal(isAfresh, true, "a jump after the view changes height lays the chapter out afresh first");
});

test("a wide table stays where the reader has scrolled it when the chapter is laid out afresh", (t) => {
  const { flow, text } = openFlow(t, "pages", `<div class="table-scroll">${linesOf(3)}</div>`);
  const { text: box } = frameOf();
  const table = find(".table-scroll", box);
  Object.defineProperty(box, "offsetHeight", {
    get() {
      table.scrollLeft = 0; // A browser forgets it when the table is gone.
      return 0;
    },
  });
  flow.open(text, "start");
  table.scrollLeft = 40;
  box.style.fontSize = "30px";
  flow.refresh();
  assert.equal(table.scrollLeft, 40);
});

test("the pages are counted again when something in the text has got another size", (t) => {
  const { flow, text } = openFlow(t, "pages", `<p>${linesOf(23)}</p>`);
  flow.open(text, "start");
  for (const [type, size, count] of [["load", 2, 10], ["error", 1, 5], ["toggle", 2, 10]] as const) {
    enlarge(size);
    frameOf().text.firstElementChild?.dispatchEvent(new Event(type)); // It does not bubble.
    assert.deepEqual(flow.page(), { at: 0, count }, type);
  }
});

test("the pages are counted again when the fonts of the text have come", async (t) => {
  const { flow, text, moves } = openFlow(t, "pages", `<p>${linesOf(23)}</p>`);
  const fonts = [loadFont(), loadFont()];
  flow.open(text, "start");
  flow.turn(1);
  await settle(); // The pages are also counted when the browser tells the size of the view for the first time.
  enlarge(); // The letters of the web font are larger than those that stand in for them.
  await fonts[0]?.come();
  assert.deepEqual(flow.page(), { at: 1, count: 5 }, "one of the fonts is still missing");
  await fonts[1]?.come();
  assert.deepEqual(flow.page(), { at: 2, count: 10 });
  assert.equal(flow.place(), 50, "the first words in view stay there");

  const late = loadFont();
  flow.refresh();
  const before = moves.length;
  flow.stop();
  await late.come();
  assert.equal(moves.length, before, "the reader wants to scroll now");
});

test("a heading begins the next page when what it stands above does, whenever the pages are counted", (t) => {
  const figure = `<figure style="break-inside: avoid">${linesOf(2)}</figure>`;
  const { flow, text } = openFlow(t, "pages", `<p>${linesOf(3)}</p><h2>a heading </h2>${figure}<p>${linesOf(9)}</p>`);
  const isFirst = (): boolean => find("[data-reader-text] h2").getClientRects()[0]?.top === BAR;
  flow.open(text, 30);
  assert.deepEqual(flow.page(), { at: 1, count: 4 }, "one line is free below the heading on the first page");
  assert.equal(isFirst(), true);

  enlarge(0.5);
  flow.refresh();
  assert.deepEqual(flow.page(), { at: 0, count: 2 }, "the first page has room for the figure now");
  assert.equal(isFirst(), false);

  enlarge(1.25);
  flow.refresh();
  assert.deepEqual(flow.page(), { at: 1, count: 5 }, "the figure is three lines high, and the heading two");
  assert.equal(isFirst(), true);
});

test("the title of a fold stays in view when it moves because the reader opens or closes the fold", (t) => {
  const figure = `<figure style="break-inside: avoid">${linesOf(2)}</figure>`;
  for (const [kind, folded] of [["figure", figure], ["note", linesOf(2)]] as const) {
    const markup = `<p>${linesOf(4)}</p><details><summary>The title </summary>${folded}</details><p>${linesOf(9)}</p>`;
    const { flow, text } = openFlow(t, "pages", markup);
    const fold = find<HTMLDetailsElement>("[data-reader-text] details");
    const title = find("summary", fold);
    const isInView = (): boolean => title.getClientRects()[0]?.left === 0;
    // A note stays whole while it is open. The browser moves it before the page hears of that.
    const layOut = (): void => {
      if (kind === "note") fold.style.setProperty("break-inside", fold.open ? "auto" : "avoid");
    };
    fold.addEventListener("click", layOut);

    flow.open(text, "start");
    assert.deepEqual([flow.page()?.at, isInView()], [0, true], "one line is free for the title on the first page");
    click(title);
    assert.deepEqual([flow.page()?.at, isInView()], [1, true], `the ${kind} has no room there`);
    assert.equal(flow.place(), 40);
    click(title);
    assert.deepEqual([flow.page()?.at, isInView()], [0, true]);

    flow.goTo("end");
    fold.open = true;
    assert.equal(isInView(), false, "the reader is somewhere else");
    flow.stop();
  }
});

test("another place in view can be the one that stays there", (t) => {
  const pages = openFlow(t, "pages", `<p>${linesOf(23)}</p>`);
  pages.flow.open(pages.text, "start");
  pages.flow.turn(1);
  pages.flow.hold(90);
  enlarge();
  pages.flow.refresh();
  assert.deepEqual(pages.flow.page(), { at: 3, count: 10 });
  assert.equal(pages.flow.place(), 90);
  pages.flow.stop();

  const scroll = openFlow(t, "scroll", `<p>${linesOf(40)}</p>`);
  scroll.flow.open(scroll.text, 100);
  const top = window.scrollY;
  scroll.flow.hold(120);
  enlarge();
  resize(frameOf().text, {});
  assert.equal(window.scrollY, top + 12 * LINE, "twice as many lines are above the place now");
  assert.equal(scroll.flow.place(), 120);
});

test("a page is turned from where the reader is, also right after the view has got another size", (t) => {
  const { flow, text } = openFlow(t, "pages", `<p>${linesOf(23)}</p>`);
  flow.open(text, "start");
  flow.turn(1);
  enlarge();
  Object.defineProperty(frameOf().view, "clientWidth", { value: PAGE.width / 2 });
  flow.turn(1);
  assert.deepEqual(flow.page(), { at: 3, count: 10 });
  assert.equal(flow.place(), 75);
});

test("what gets the focus is in view, also right after the view has got another size", (t) => {
  const { flow, text } = openFlow(t, "pages", `<p>${linesOf(13)}<a href="/">link</a></p><p>${linesOf(14)}</p>`);
  flow.open(text, "start");
  enlarge();
  Object.defineProperty(frameOf().view, "clientWidth", { value: PAGE.width / 2 });
  find("[data-reader-text] a").focus();
  assert.deepEqual(flow.page(), { at: 5, count: 11 });
});

test("when the browser has moved the text, a whole page is in view again", async (t) => {
  const { flow, text } = openFlow(t, "pages", `<p>${linesOf(23)}</p>`);
  const { view, text: box } = frameOf();
  flow.open(text, "start");
  await settle();
  view.scrollTo({ left: 1.4 * PAGE.width });
  box.dispatchEvent(new Event("load")); // An image has come, and the text is laid out again.
  await rest();
  assert.equal(view.scrollLeft, PAGE.width);
  assert.equal(flow.place(), 50);

  // The search of the browser marks the word that it has found.
  const [piece] = text.pieces;
  assert.ok(piece);
  getSelection()?.setBaseAndExtent(piece.node, 150, piece.node, 154);
  view.scrollTo({ left: 2.4 * PAGE.width });
  await rest();
  assert.equal(flow.page()?.at, 3);

  // The mouse selects words up to the next page.
  getSelection()?.setBaseAndExtent(piece.node, 170, piece.node, 205);
  view.scrollTo({ left: 3.6 * PAGE.width });
  await rest();
  assert.equal(flow.page()?.at, 4);
});

/** Scrolls the view as a browser does it in one step, to show something. */
function scrollView(left: number, events = ["scroll", "scrollend"]): void {
  const { view } = frameOf();
  view.scrollLeft = left;
  for (const type of events) view.dispatchEvent(new Event(type));
}
/** How much of the view the browser leaves free around what it scrolls to. */
const padding = (): string => frameOf().view.style.getPropertyValue("scroll-padding-inline");

test("the page that has what a screen reader reads is whole before the browser draws it", (t) => {
  for (const events of [["scroll", "scrollend"], ["scroll"]]) {
    const { flow, text, moves } = openFlow(t, "pages", `<p>${linesOf(23)}</p>`);
    const { view } = frameOf();
    flow.stop();
    if (events.length > 1) Object.assign(view, { onscrollend: null }); // Not every browser says when it is done.
    const pages: Flow = pagedFlow(frameOf(), () => moves.push(pages.place()));
    pages.open(text, 117);
    assert.equal(padding(), "calc(50% - 1px)", "the browser scrolls to the middle of the view");

    scrollView(2.4 * PAGE.width, events);
    assert.equal(view.scrollLeft, 2 * PAGE.width);
    assert.equal(pages.place(), 117, "the reader has not left this page");
    scrollView(2.6 * PAGE.width, events);
    assert.equal(view.scrollLeft, 3 * PAGE.width);
    assert.equal(pages.place(), 150);
    scrollView(2.2 * PAGE.width, events); // Back by four fifths of a page, as a screen reader on a phone does it.
    assert.equal(pages.page()?.at, 2);
    assert.deepEqual(moves.slice(-3), [117, 150, 100]);

    pages.stop();
    assert.equal(padding(), "");
  }
});

test("the text does not run away from the mouse, or from a finger, that selects words", async (t) => {
  const { flow, text } = openFlow(t, "pages", `<p>${linesOf(23)}</p>`);
  const { view, text: box } = frameOf();
  const [piece] = text.pieces;
  assert.ok(piece);
  const select = (from: number, to: number): void => getSelection()?.setBaseAndExtent(piece.node, from, piece.node, to);
  flow.open(text, "start");
  await settle();

  point("pointerdown", 10, 60, { pointerType: "mouse" });
  assert.equal(padding(), "", "the browser scrolls only when the mouse comes to the edge");
  select(30, 70);
  scrollView(0.6 * PAGE.width);
  await rest();
  assert.equal(view.scrollLeft, 0.6 * PAGE.width, "the text goes along with the mouse");
  point("pointerup", 10, 60, { pointerType: "mouse" });
  assert.equal(view.scrollLeft, PAGE.width);
  assert.equal(padding(), "calc(50% - 1px)");
  scrollView(1.6 * PAGE.width);
  assert.equal(flow.page()?.at, 2, "a screen reader goes on, although some of the words are in view");

  for (const init of [{ pointerType: "touch" }, { pointerType: "mouse", button: 2 }]) {
    point("pointerdown", 10, 60, init);
    assert.equal(padding(), "calc(50% - 1px)", "this selects nothing yet");
  }

  // The browser does not tell when the finger has let go of the words.
  point("pointerdown", 10, 60);
  select(120, 170);
  document.dispatchEvent(new Event("selectionchange"));
  assert.equal(padding(), "");
  scrollView(2.4 * PAGE.width);
  assert.equal(view.scrollLeft, 2.4 * PAGE.width);
  await rest();
  assert.equal(view.scrollLeft, 2 * PAGE.width);
  press(box, "ArrowDown");
  assert.equal(padding(), "calc(50% - 1px)", "a key ends this as well");
});

test("on Android Chrome, touch selection pins the view to the active column when the browser overscrolls", async (t) => {
  const { flow, text } = openFlow(t, "pages", `<p>${linesOf(23)}</p>`);
  Object.defineProperty(navigator, "userAgent", {
    value: "Mozilla/5.0 (Linux; Android 15; Pixel 7) AppleWebKit/537.36 Chrome/124.0.0.0 Mobile Safari/537.36",
    configurable: true,
  });
  const { view } = frameOf();
  const [piece] = text.pieces;
  assert.ok(piece);
  flow.open(text, "start");
  await settle();
  flow.turn(1);
  flow.turn(1);
  assert.equal(flow.page()?.at, 2);

  point("pointerdown", 10, 60, { pointerType: "touch" });
  getSelection()?.setBaseAndExtent(piece.node, 117, piece.node, 125);
  document.dispatchEvent(new Event("selectionchange"));
  scrollView(0.4 * PAGE.width);
  assert.equal(view.scrollLeft, 2 * PAGE.width, "spurious scroll toward an adjacent column is undone at once");
  assert.equal(flow.page()?.at, 2);
  assert.equal(view.style.overflow, "", "Android stays in scrollable overflow mode");
});

test("on iOS WebKit, touch pages past the first use relative offset and clip-path so split paragraphs keep selection handles", async (t) => {
  const { flow, text } = openFlow(t, "pages", `<p>${linesOf(23)}</p>`);
  Object.defineProperty(navigator, "userAgent", {
    value:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5 Mobile/15E148 Safari/604.1",
    configurable: true,
  });
  const { view, text: box } = frameOf();
  const end = find<HTMLElement>(".reader__end", view);
  const [piece] = text.pieces;
  assert.ok(piece);

  flow.open(text, "start");
  await settle();
  assert.equal(view.style.overflow, "", "first page needs no unclip");

  // Without a touch gesture (e.g. VoiceOver or initial restore), overflow scrolling stays active.
  flow.turn(1);
  assert.equal(view.scrollLeft, PAGE.width);
  assert.equal(view.style.overflow, "");
  assert.equal(box.style.insetInlineStart, "");

  // Touching the page switches pages past the first to relative offset + clip-path + layout containment.
  point("pointerdown", 10, 60, { pointerType: "touch" });
  point("pointerup", 10, 60, { pointerType: "touch" });
  assert.equal(view.scrollLeft, 0);
  assert.equal(view.style.overflow, "visible");
  assert.equal(view.style.clipPath, "inset(0)");
  assert.equal(view.style.contain, "layout");
  assert.equal(box.style.position, "relative");
  assert.equal(box.style.insetInlineStart, `-${PAGE.width}px`);
  assert.equal(end.hidden, true);

  // Turning forward and querying places keep exact column geometry.
  flow.turn(1);
  assert.deepEqual(flow.page(), { at: 2, count: 5 });
  assert.equal(flow.place(), 100);
  assert.equal(flow.shows(100), true);
  assert.equal(flow.shows(50), false);
  assert.equal(box.style.insetInlineStart, `-${2 * PAGE.width}px`);
  assert.equal(view.scrollLeft, 0);

  // Selecting words on the current page stays put; Find-on-Page on another page turns to it.
  getSelection()?.setBaseAndExtent(piece.node, 110, piece.node, 120);
  document.dispatchEvent(new Event("selectionchange"));
  assert.equal(flow.page()?.at, 2);

  getSelection()?.setBaseAndExtent(piece.node, 210, piece.node, 214);
  document.dispatchEvent(new Event("selectionchange"));
  assert.equal(flow.page()?.at, 4);
  assert.equal(box.style.insetInlineStart, `-${4 * PAGE.width}px`);

  // Refresh re-measures cleanly and re-applies the offset for the kept place.
  getSelection()?.removeAllRanges();
  flow.goTo(100);
  enlarge();
  flow.refresh();
  assert.deepEqual(flow.page(), { at: 4, count: 10 });
  assert.equal(flow.place(), 100);
  assert.equal(view.style.overflow, "visible");
  assert.equal(box.style.insetInlineStart, `-${4 * PAGE.width}px`);

  // Returning to page 1 restores standard overflow clipping.
  flow.goTo("start");
  assert.equal(flow.page()?.at, 0);
  assert.equal(view.style.overflow, "");
  assert.equal(view.style.clipPath, "");
  assert.equal(view.style.contain, "");
  assert.equal(box.style.position, "");
  assert.equal(box.style.insetInlineStart, "");
  assert.equal(end.hidden, false);
});

test("on iPadOS and cold-restored iOS pages, keyboard, mouse, selection, and stop toggle unclip cleanly", async (t) => {
  const { flow, text } = openFlow(t, "pages", `<p>${linesOf(23)}</p>`);
  Object.defineProperty(navigator, "userAgent", {
    value: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5 Safari/605.1.15",
    configurable: true,
  });
  Object.defineProperty(navigator, "maxTouchPoints", { value: 5, configurable: true });
  const { view, text: box } = frameOf();
  const [piece] = text.pieces;
  assert.ok(piece);

  // Cold-restored on page 2, an immediate touch long-press unclips on selectionchange.
  flow.open(text, 100);
  await settle();
  assert.equal(view.scrollLeft, 2 * PAGE.width);
  assert.equal(view.style.overflow, "");

  point("pointerdown", 10, 60, { pointerType: "touch" });
  getSelection()?.setBaseAndExtent(piece.node, 110, piece.node, 120);
  document.dispatchEvent(new Event("selectionchange"));
  assert.equal(view.style.overflow, "visible");
  assert.equal(view.style.contain, "layout");
  assert.equal(box.style.insetInlineStart, `-${2 * PAGE.width}px`);
  assert.equal(view.scrollLeft, 0);
  assert.equal(flow.page()?.at, 2);

  // Switching to a hardware keyboard restores overflow scrolling at the same page.
  press(box, "ArrowDown");
  assert.equal(view.style.overflow, "");
  assert.equal(view.style.contain, "");
  assert.equal(box.style.insetInlineStart, "");
  assert.equal(view.scrollLeft, 2 * PAGE.width);

  // Touch re-enables unclip; mouse restores scrolling; stop clears all inline styles.
  point("pointerdown", 10, 60, { pointerType: "touch" });
  point("pointerup", 10, 60, { pointerType: "touch" });
  assert.equal(view.style.overflow, "visible");
  assert.equal(view.style.contain, "layout");

  point("pointerdown", 10, 60, { pointerType: "mouse", button: 0 });
  assert.equal(view.style.overflow, "");
  assert.equal(view.style.contain, "");
  assert.equal(view.scrollLeft, 2 * PAGE.width);

  point("pointerdown", 10, 60, { pointerType: "touch" });
  point("pointerup", 10, 60, { pointerType: "touch" });
  assert.equal(view.style.overflow, "visible");
  assert.equal(view.style.contain, "layout");

  flow.stop();
  assert.equal(view.style.overflow, "");
  assert.equal(view.style.clipPath, "");
  assert.equal(view.style.contain, "");
  assert.equal(box.style.position, "");
  assert.equal(box.style.insetInlineStart, "");
  assert.equal(view.scrollLeft, 0);
});

test("words that the browser has found are shown, although it has missed their page", async (t) => {
  const { flow, text } = openFlow(t, "pages", `<p>${linesOf(23)}</p>`);
  const [piece] = text.pieces;
  assert.ok(piece);
  const select = (from: number, to: number): void => getSelection()?.setBaseAndExtent(piece.node, from, piece.node, to);
  flow.open(text, "start");
  await settle();

  select(117, 121);
  assert.equal(flow.page()?.at, 2, "Safari 17 does not always scroll to them");
  scrollView(1.2 * PAGE.width);
  assert.equal(flow.page()?.at, 2);
  await rest();
  scrollView(3.2 * PAGE.width);
  assert.equal(flow.page()?.at, 3, "the browser shows something else now, and the words are still selected");

  // With the Shift key, the words can go on to the next page.
  select(190, 205);
  assert.equal(flow.page()?.at, 3, "some of them are on this page");
  scrollView(3.7 * PAGE.width);
  assert.equal(flow.page()?.at, 4);

  getSelection()?.selectAllChildren(document.body);
  assert.equal(flow.page()?.at, 4, "all of the page is no place to go to");
});

test("the browser can scroll to the words that it has found before it tells of them", async (t) => {
  const { flow, text } = openFlow(t, "pages", `<p>${linesOf(23)}</p>`);
  const [piece] = text.pieces;
  assert.ok(piece);
  const select = (from: number, to: number): void => getSelection()?.setBaseAndExtent(piece.node, from, piece.node, to);
  flow.open(text, "start");
  await settle();
  select(10, 14);

  const { mock } = t.mock.method(document, "dispatchEvent", () => true);
  select(117, 121);
  assert.ok(mock.callCount(), "the browser has not told of these");
  mock.restore();
  scrollView(1.2 * PAGE.width);
  assert.equal(flow.page()?.at, 2, "the browser has missed their page");
  document.dispatchEvent(new Event("selectionchange"));
  assert.equal(flow.page()?.at, 2);
});

test("words that are still selected do not bring their page back", async (t) => {
  const { flow, text } = openFlow(t, "pages", `<p>${linesOf(23)}</p>`);
  const [piece] = text.pieces;
  assert.ok(piece);
  const select = (from: number, to: number): void => getSelection()?.setBaseAndExtent(piece.node, from, piece.node, to);
  flow.open(text, "start");
  await settle();

  select(10, 14);
  flow.turn(1);
  select(10, 14); // Safari tells of them again when the focus has gone elsewhere.
  document.dispatchEvent(new Event("selectionchange"));
  assert.equal(flow.page()?.at, 1);
  getSelection()?.removeAllRanges();
  select(10, 14);
  assert.equal(flow.page()?.at, 0, "the browser has found them again");
});

test("selected words stay in view when the text is laid out again", async (t) => {
  const { flow, text } = openFlow(t, "pages", `<p>${linesOf(23)}</p>`);
  const [piece] = text.pieces;
  assert.ok(piece);
  flow.open(text, "start");
  await settle();
  getSelection()?.setBaseAndExtent(piece.node, 42, piece.node, 46);
  enlarge();
  flow.refresh();
  assert.deepEqual(flow.page(), { at: 1, count: 10 });
  assert.equal(flow.place(), 25);

  flow.turn(1);
  enlarge(1);
  flow.refresh();
  assert.deepEqual(flow.page(), { at: 1, count: 5 }, "the selected words are not in view any more");
  assert.equal(flow.place(), 50);

  // The browser goes to words that it has found, and its search bar takes room from the page.
  getSelection()?.setBaseAndExtent(piece.node, 142, piece.node, 146);
  frameOf().view.scrollTo({ left: 1.9 * PAGE.width });
  await settle();
  enlarge();
  flow.refresh();
  await rest();
  assert.equal(flow.page()?.at, 5);
});

test("the page with the control that gets the focus is shown", async (t) => {
  const markup = `<p>${linesOf(13)}<a href="/">link</a></p><pre tabindex="0">${linesOf(14)}</pre>`;
  const { flow, text } = openFlow(t, "pages", markup);
  flow.open(text, "start");
  await settle();
  find("[data-reader-text] a").focus();
  assert.equal(flow.page()?.at, 2);
  flow.goTo("start");
  frameOf().text.focus();
  assert.equal(flow.page()?.at, 0, "the focus on the whole text moves nothing");

  flow.goTo(210);
  find("[data-reader-text] pre").focus();
  assert.equal(flow.page()?.at, 4, "a part of the listing is on this page");
});

test("a footnote that is open over the page does not turn it", async (t) => {
  const { flow, text } = openFlow(t, "pages", `<p>${linesOf(23)}</p>`);
  const { text: box } = frameOf();
  flow.open(text, 100);
  await settle();
  box.insertAdjacentHTML("beforeend", '<aside popover tabindex="-1">A note<button>Close</button></aside>');
  const note = find("[popover]", box);
  const close = find("button", note);
  const [words] = note.childNodes;
  assert.ok(words);

  // It is wider than the page: it begins on the left of it, and has its button on the right of it.
  const put = (element: Element, left: number, width: number): void => {
    element.getClientRects = () => [new DOMRect(left, BAR, width, LINE)] as unknown as DOMRectList;
  };
  put(note, -5, PAGE.width + 30);
  put(close, PAGE.width + 5, 20);
  for (const part of [note, close]) {
    part.focus();
    assert.equal(flow.page()?.at, 2, `the focus is on the ${part.localName}`);
  }
  getSelection()?.setBaseAndExtent(words, 0, words, 6);
  assert.equal(flow.page()?.at, 2, "the reader has selected its words");
});

test("Safari scrolls to the focus a little later, and its page stays in view when that misses it", async (t) => {
  const { flow, text } = openFlow(t, "pages", `<p>${linesOf(13)}<a href="/">link</a></p><p>${linesOf(14)}</p>`);
  const { view } = frameOf();
  flow.open(text, "start");
  await settle();
  find("[data-reader-text] a").focus();
  assert.equal(flow.page()?.at, 2);
  scrollView(3.2 * PAGE.width);
  assert.equal(view.scrollLeft, 2 * PAGE.width);

  await rest();
  scrollView(3.2 * PAGE.width);
  assert.equal(flow.page()?.at, 3, "the browser shows something else now, and the link still has the focus");
});

test("a busy Safari scrolls to the focus after some frames, and its page stays in view all the same", async (t) => {
  const { flow, text } = openFlow(t, "pages", `<p>${linesOf(13)}<a href="/">link</a></p><p>${linesOf(14)}</p>`);
  const { view } = frameOf();
  flow.open(text, "start");
  await settle();
  // On a busy computer, all frames come before the timers have their turn. Safari scrolls from one that starts
  // with the focus, and tells of the scroll in the next frame.
  t.mock.method(globalThis, "requestAnimationFrame", (run: FrameRequestCallback) => {
    queueMicrotask(() => run(performance.now()));
    return 0;
  });
  find("[data-reader-text] a").focus();
  setTimeout(() => {
    view.scrollLeft = 3.2 * PAGE.width;
  });
  await rest();
  for (const type of ["scroll", "scrollend"]) view.dispatchEvent(new Event(type));
  assert.equal(view.scrollLeft, 2 * PAGE.width);
  assert.equal(flow.page()?.at, 2);
});

test("the page of the focus stays in view when Safari tells of its scroll before the flow has put it right", async (t) => {
  const { flow, text } = openFlow(t, "pages", `<p>${linesOf(13)}<a href="/">link</a></p><p>${linesOf(14)}</p>`);
  flow.open(text, "start");
  await settle();
  t.mock.method(globalThis, "requestAnimationFrame", (run: FrameRequestCallback) => {
    queueMicrotask(() => run(performance.now()));
    return 0;
  });
  find("[data-reader-text] a").focus();
  setTimeout(() => scrollView(3.2 * PAGE.width));
  await rest();
  assert.equal(frameOf().view.scrollLeft, 2 * PAGE.width);
  assert.equal(flow.page()?.at, 2);
});

test("the page of a wide table is shown when something in it gets the focus that the table hides", async (t) => {
  const table = `<div class="table-scroll">${linesOf(2)}<a href="/">link</a></div>`;
  const { flow, text } = openFlow(t, "pages", `<p>${linesOf(7)}</p>${table}<p>${linesOf(9)}</p>`);
  flow.open(text, "start");
  await settle();
  const link = find("[data-reader-text] a");
  link.getClientRects = () => [new DOMRect(4.5 * PAGE.width, 60, 40, 20)] as unknown as DOMRectList;
  link.focus();
  assert.equal(flow.page()?.at, 1);
});

test("the images of the next page are loaded before it is turned", (t) => {
  const image = '<img src="/a.png" alt="" loading="lazy">';
  const { flow, text } = openFlow(t, "pages", `<p>${linesOf(7)}${image}</p><p>${linesOf(7)}${image}</p>`);
  const loading = (): string[] => [...document.querySelectorAll("img")].map((each) => each.loading);
  flow.open(text, "start");
  assert.deepEqual(loading(), ["eager", "lazy"]);
  flow.turn(1);
  assert.deepEqual(loading(), ["eager", "eager"]);
});

test("a place that is folded away is opened first", (t) => {
  for (const kind of ["pages", "scroll"] as const) {
    const { flow, text } = openFlow(t, kind, `<p>${linesOf(9)}</p><details><summary>More</summary><p>hidden</p></details>`);
    flow.open(text, text.text.indexOf("hidden"));
    assert.equal(find<HTMLDetailsElement>("[data-reader-text] details").open, true, kind);
    flow.stop();
  }
});

test("jumping within an open chapter skips re-measuring when layout inputs are unchanged", (t) => {
  const { flow, text } = openFlow(
    t,
    "pages",
    `<p>${linesOf(23)}</p><details><summary>More</summary><p>hidden</p></details>`,
  );
  const end = find(".reader__end");
  let measures = 0;
  let hiddenValue = end.hidden;
  Object.defineProperty(end, "hidden", {
    get: () => hiddenValue,
    set: (value: boolean) => {
      if (value) measures += 1;
      hiddenValue = value;
    },
    configurable: true,
  });

  flow.open(text, "start");
  assert.equal(measures, 1, "open measures once instead of measuring again inside goTo");
  flow.goTo(60);
  flow.goTo(110);
  flow.goTo(160);
  assert.equal(flow.page()?.at, 3);
  assert.equal(measures, 1, "unchanged goTo jumps skip re-measuring");
  flow.goTo(text.text.indexOf("hidden"));
  assert.equal(find<HTMLDetailsElement>("[data-reader-text] details").open, true);
  assert.equal(measures, 2, "opening a fold during goTo re-measures once");
  click(find("[data-reader-text] summary"));
  assert.equal(find<HTMLDetailsElement>("[data-reader-text] details").open, false);
  assert.equal(measures, 3, "a subsequent user fold toggle still re-measures");
});

test("sized image loads skip refresh while unsized image load bursts coalesce onto one frame", async (t) => {
  const { flow, text } = openFlow(
    t,
    "pages",
    `<p>${linesOf(23)}<img id="sized" src="/a.png" alt=""><img id="late1" src="/b.png" alt=""><img id="late2" src="/c.png" alt=""></p>`,
  );
  const sized = find<HTMLImageElement>("#sized");
  const late1 = find<HTMLImageElement>("#late1");
  const late2 = find<HTMLImageElement>("#late2");
  sized.getBoundingClientRect = () => new DOMRect(0, 0, 200, 150);
  late1.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
  late2.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);

  const end = find(".reader__end");
  let measures = 0;
  let hiddenValue = end.hidden;
  Object.defineProperty(end, "hidden", {
    get: () => hiddenValue,
    set: (value: boolean) => {
      if (value) measures += 1;
      hiddenValue = value;
    },
    configurable: true,
  });

  flow.open(text, "start");
  assert.equal(measures, 1);

  sized.dispatchEvent(new Event("load"));
  await new Promise(requestAnimationFrame);
  assert.equal(measures, 1, "an image whose rendered box did not change skips refresh");

  enlarge(2);
  late1.getBoundingClientRect = () => new DOMRect(0, 0, 200, 150);
  late2.getBoundingClientRect = () => new DOMRect(0, 0, 200, 150);
  late1.dispatchEvent(new Event("load"));
  late2.dispatchEvent(new Event("load"));
  assert.equal(measures, 1, "image load refreshes are coalesced until the next animation frame");
  await new Promise(requestAnimationFrame);
  assert.equal(measures, 2, "multiple image loads in the same frame run one refresh");
  assert.equal(flow.page()?.count, 10);
});

test("pages leave nothing behind when the reader wants to scroll", async (t) => {
  const { flow, text, moves } = openFlow(t, "pages", `<p>${linesOf(23)}</p>`);
  const { view, text: box } = frameOf();
  flow.open(text, 100);
  await settle();
  const before = moves.length;
  flow.stop();
  assert.equal(view.scrollLeft, 0);
  expectElement(document.querySelector(".reader__end"), null);
  box.dispatchEvent(new Event("load"));
  resize(view, {});
  view.scrollTo({ left: 200 });
  await rest();
  assert.equal(moves.length, before);
});

test("a place is in view while its line stands between the bar and the line below the text", (t) => {
  const isShown = (flow: Flow, ...places: number[]): boolean[] => places.map((place) => flow.shows(place));
  const pages = openFlow(t, "pages", `<p>${linesOf(23)}</p>`);
  pages.flow.open(pages.text, 75);
  assert.deepEqual(isShown(pages.flow, 49, 50, 99, 100), [false, true, true, false]);
  pages.flow.stop();

  const scroll = openFlow(t, "scroll", `<p>${linesOf(40)}</p>`);
  scroll.flow.open(scroll.text, "start");
  window.scrollTo({ top: 10 * LINE + 4 });
  assert.deepEqual(isShown(scroll.flow, 99, 100, 149, 150), [false, true, true, false]);
  assert.equal(scroll.flow.shows(4000), false, "the end has no line of its own");
});

test("a chapter without a word is one page", (t) => {
  const { flow, text } = openFlow(t, "pages", "");
  flow.open(text, "end");
  assert.deepEqual(flow.page(), { at: 0, count: 1 });
  assert.equal(flow.place(), 0);
});

test("a text that scrolls starts at the top, or a little above the line that is asked for", (t) => {
  const { flow, text } = openFlow(t, "scroll", `<p>${linesOf(40)}</p>`);
  flow.open(text, "start");
  assert.equal(window.scrollY, 0);
  assert.equal(flow.page(), null);
  assert.equal(flow.turn(1), false, "there are no pages to turn");
  flow.goTo(100);
  assert.equal(window.scrollY, 10 * LINE - 24);
  assert.equal(flow.place(), 100);
  assert.equal(flow.isAtEnd(), false);
  flow.goTo("end");
  assert.equal(window.scrollY, 40 * LINE - PAGE.lines * LINE);
  assert.equal(flow.isAtEnd(), true);
  assert.equal(flow.place(), 350);
});

test("the place follows the reader while he scrolls", async (t) => {
  const { flow, text, moves } = openFlow(t, "scroll", `<p>${linesOf(40)}</p>`);
  flow.open(text, "start");
  await settle();
  const before = moves.length;
  window.scrollTo({ top: 10 * LINE + 4 });
  await settle();
  assert.equal(flow.place(), 100, "a line counts while more than half of it is in view");
  window.scrollTo({ top: 10 * LINE + 14 });
  await settle();
  assert.equal(flow.place(), 110);
  assert.equal(moves.length, before + 2);
});

test("only the reader moves a text that scrolls", async (t) => {
  const { flow, text, moves } = openFlow(t, "scroll", `<p>${linesOf(40)}</p>`);
  flow.open(text, 100);
  await settle();
  const before = moves.length;
  const top = (): number | undefined => {
    const [piece] = text.pieces;
    const range = document.createRange();
    if (piece) range.setStart(piece.node, 100);
    if (piece) range.setEnd(piece.node, 101);
    return range.getClientRects()[0]?.top;
  };
  assert.equal(top(), BAR + 24);
  enlarge();
  resize(frameOf().text, {});
  assert.equal(top(), BAR + 24, "the line is where it was");
  assert.equal(window.scrollY, 20 * LINE - 24);
  await settle();
  assert.equal(flow.place(), 100);
  assert.equal(moves.length, before);

  flow.stop();
  window.scrollTo({ top: 0 });
  await settle();
  assert.equal(moves.length, before);
});

// While the browser lays it out, the page can be shorter for a moment than it is in the end.
for (const [name, rest] of [["", 0], [", and was even shorter for a moment", 9]] as const) {
  test(`a text stays at its end when it gets shorter${name}`, async (t) => {
    const { flow, text } = openFlow(t, "scroll", `<p>${linesOf(40)}</p>`);
    flow.open(text, "end");
    await settle();
    enlarge(0.5);
    window.scrollTo({ top: window.scrollY }); // The browser scrolls back to the new end.
    window.scrollTo({ top: window.scrollY - rest });
    resize(frameOf().text, {});
    assert.equal(flow.isAtEnd(), true);
    assert.equal(flow.place(), 350, "the reader has not moved");
    await settle();

    enlarge(1);
    resize(frameOf().text, {});
    assert.equal(window.scrollY, 33 * LINE, "two lines were above the place, and still are");
    assert.equal(flow.place(), 350);
  });
}

/** Lets a list tell how the pages are turned. */
function openPages(t: TestContext): { turns: (number | string)[]; stage: HTMLElement; stop: AbortController } {
  openPage(t, READER_PAGE);
  showChapter(`<p>Text <a href="/">link</a></p><details><summary>More</summary></details>
    <div id="table" style="overflow-x: auto; overflow-y: auto" tabindex="0"><table></table></div>`);
  const { view } = frameOf();
  view.style.overflowX = "auto";
  resize(view, { scrollWidth: 5000, clientWidth: 900 });
  const stage = find("[data-reader-stage]");
  stage.getBoundingClientRect = () => ({ left: 100, width: 1000 }) as DOMRect;
  const turns: (number | string)[] = [];
  const stop = new AbortController();
  mountTurning({ stage, view }, { turn: (by) => turns.push(by), goTo: (end) => turns.push(end) }, stop.signal);
  return { turns, stage, stop };
}

test("the keys of a book turn its pages", (t) => {
  const { turns, stop } = openPages(t);
  const { body } = document;
  for (const key of ["ArrowRight", "ArrowDown", "PageDown", " "]) assert.ok(press(body, key).defaultPrevented, key);
  assert.deepEqual(turns.splice(0), [1, 1, 1, 1]);
  for (const key of ["ArrowLeft", "ArrowUp", "PageUp"]) press(body, key);
  press(body, " ", { shiftKey: true });
  assert.deepEqual(turns.splice(0), [-1, -1, -1, -1]);
  press(body, "Home");
  press(body, "End");
  assert.deepEqual(turns.splice(0), ["start", "end"]);
  press(frameOf().view, "ArrowRight");
  press(frameOf().text, "ArrowRight");
  assert.deepEqual(turns.splice(0), [1, 1]);

  stop.abort();
  press(body, "ArrowRight");
  assert.deepEqual(turns, []);
});

test("keys that mean something else turn no page", (t) => {
  const { turns } = openPages(t);
  const { body } = document;
  press(body, "ArrowRight", { shiftKey: true });
  press(body, "ArrowRight", { altKey: true });
  press(body, "x");
  press(find("[data-reader-text] a"), " ");
  press(find("[data-reader-text] summary"), " ");
  press(find("[data-reader-query]"), "ArrowRight");
  press(find("[data-reader-slider]"), "ArrowRight");
  press(find("[data-reader-entries]"), "PageDown");
  press(find('#reader-options [type="reset"]'), "ArrowDown");
  assert.deepEqual(turns, []);

  resize(find("#table"), { scrollWidth: 900, clientWidth: 300 });
  press(find("#table"), "ArrowRight");
  assert.deepEqual(turns, [], "a table that is too wide scrolls");
  press(find("#table"), "PageDown");
  assert.deepEqual(turns.splice(0), [1], "it does not scroll in this direction");
  find("#table").setAttribute("data-reader-here", "");
  press(find("#table"), "ArrowRight");
  press(find("#table"), " ");
  assert.deepEqual(turns.splice(0), [1, 1], "the focus has only gone along with the reader");
  find("#table").removeAttribute("data-reader-here");
  resize(find("#table"), { scrollWidth: 300 });
  press(find("#table"), "ArrowRight");
  assert.deepEqual(turns.splice(0), [1]);

  body.insertAdjacentHTML("beforeend", "<dialog open>Search</dialog>");
  press(body, "ArrowRight");
  assert.deepEqual(turns, [], "a dialog has the keys");
});

function turnWheel(target: Element, deltaY: number, { deltaX = 0, ctrlKey = false } = {}): Event {
  const event = new MouseEvent("wheel", { bubbles: true, cancelable: true, ctrlKey });
  target.dispatchEvent(Object.assign(event, { deltaX, deltaY }));
  return event;
}

test("one turn of the wheel is one page, however many events it sends", async (t) => {
  const { turns } = openPages(t);
  const { text } = frameOf();
  for (const delta of [1, 40, 90, 20, 3]) assert.ok(turnWheel(text, delta).defaultPrevented);
  assert.deepEqual(turns.splice(0), [1]);
  await new Promise((resolve) => setTimeout(resolve, 200));
  turnWheel(text, -2, { deltaX: -60 });
  assert.deepEqual(turns.splice(0), [-1]);

  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(turnWheel(text, 100, { ctrlKey: true }).defaultPrevented, false, "zooms");
  resize(find("#table"), { scrollHeight: 900, clientHeight: 300 });
  assert.equal(turnWheel(find("table"), 100).defaultPrevented, false, "scrolls the table");
  assert.deepEqual(turns, []);
  turnWheel(find("table"), 3, { deltaX: 60 });
  assert.deepEqual(turns, [1], "the table is not too wide");
});

const point = (type: string, x: number, y: number, init: PointerEventInit = {}, target?: Element): PointerEvent => {
  const event = new PointerEvent(type, {
    bubbles: true,
    clientX: x,
    clientY: y,
    pointerId: 1,
    pointerType: "touch",
    isPrimary: true,
    ...init,
  });
  (target ?? frameOf().text).dispatchEvent(event);
  return event;
};
/** Whether a click would follow when the finger is lifted. */
const isClick = (): boolean => frameOf().text.dispatchEvent(new Event("touchend", { bubbles: true, cancelable: true }));

test("a finger that moves sideways turns the page", (t) => {
  const { turns } = openPages(t);
  const swipe = (x: number, y: number, init?: PointerEventInit): void => {
    point("pointerdown", 500, 300, init);
    point("pointerup", 500 + x, 300 + y, init);
  };
  swipe(-120, 10);
  swipe(120, -10);
  assert.deepEqual(turns.splice(0), [1, -1]);
  assert.equal(isClick(), false);
  swipe(-30, 0);
  swipe(-60, 200);
  swipe(-120, 0, { pointerType: "mouse" });
  swipe(-120, 0, { isPrimary: false, pointerId: 2 });
  point("pointerdown", 500, 300);
  point("pointercancel", 400, 300);
  point("pointerup", 300, 300);
  assert.deepEqual(turns, []);

  getSelection()?.selectAllChildren(find("article"));
  swipe(-120, 0);
  assert.deepEqual(turns, [], "the finger has selected text");

  // Starting a touch gesture while words are selected never turns a page, even if the selection collapses mid-gesture.
  getSelection()?.selectAllChildren(find("article"));
  point("pointerdown", 500, 300);
  getSelection()?.removeAllRanges();
  point("pointerup", 620, 300);
  assert.deepEqual(turns, [], "a touch begun over selected words does not swipe the page");
});

test("the reader claims only a one-finger page swipe before the next tap", (t) => {
  const { turns } = openPages(t);
  const { text } = frameOf();
  const move = (x: number, y: number, fingers = 1, target: Element = text): boolean => {
    const event = new Event("touchmove", { bubbles: true, cancelable: true });
    const touches = Array.from({ length: fingers }, () => ({ clientX: 500 + x, clientY: 300 + y }));
    target.dispatchEvent(Object.assign(event, { touches }));
    return event.defaultPrevented;
  };
  for (const dx of [-120, 120]) {
    point("pointerdown", 500, 300);
    assert.equal(move(8, 1), false);
    assert.equal(move(40, 0), false);
    assert.equal(move(dx, 160), false);
    assert.equal(move(dx, 10, 2), false);
    assert.equal(move(dx, 10), true);
    assert.deepEqual(turns, []);
    point("pointerup", 500 + dx, 310);
    assert.deepEqual(turns.splice(0), [dx < 0 ? 1 : -1]);
    assert.equal(isClick(), false);
    assert.equal(move(dx, 10), false);
  }
  point("pointerdown", 500, 300);
  getSelection()?.selectAllChildren(find("article"));
  assert.equal(move(120, 0), false);
  point("pointercancel", 500, 300);
  getSelection()?.removeAllRanges();
  assert.equal(move(120, 0), false);
  resize(find("#table"), { scrollWidth: 900, clientWidth: 300 });
  point("pointerdown", 500, 300, {}, find("table"));
  assert.equal(move(-120, 0, 1, find("table")), false);
  point("pointercancel", 500, 300);
  assert.deepEqual(turns, []);
});

test("a tap beside the text turns the page, and one in the middle does not", (t) => {
  const { turns } = openPages(t);
  const tap = (target: Element, x: number, init?: PointerEventInit): void => {
    point("pointerdown", x, 300, init, target);
    point("pointerup", x + 2, 298, init, target);
  };
  const { text } = frameOf();
  tap(text, 1050);
  assert.equal(isClick(), false, "a click would go to something on the new page");
  tap(text, 120);
  assert.deepEqual(turns.splice(0), [1, -1]);
  tap(text, 600);
  assert.equal(isClick(), true);
  tap(find("[data-reader-text] summary"), 1050);
  tap(text, 1050, { pointerType: "mouse" });
  assert.deepEqual(turns, []);

  const down = point("pointerdown", 1050, 300);
  Object.defineProperty(down, "timeStamp", { value: down.timeStamp - 500 });
  point("pointerup", 1050, 300);
  assert.deepEqual(turns, [], "a finger that rests selects a word");
});

test("a tap in the middle invokes onCenterTap without preventing the click", (t) => {
  openPage(t, READER_PAGE);
  const { view } = frameOf();
  const stage = find("[data-reader-stage]");
  stage.getBoundingClientRect = () => ({ left: 0, width: 1200 }) as DOMRect;
  let centers = 0;
  const stop = new AbortController();
  mountTurning({ stage, view }, { turn: () => {}, goTo: () => {}, onCenterTap: () => (centers += 1) }, stop.signal);
  stage.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: 600, clientY: 300, pointerId: 1, pointerType: "touch", isPrimary: true }));
  stage.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: 601, clientY: 300, pointerId: 1, pointerType: "touch", isPrimary: true }));
  const end = new Event("touchend", { bubbles: true, cancelable: true });
  stage.dispatchEvent(end);
  assert.equal(centers, 1);
  assert.equal(end.defaultPrevented, false);
  stop.abort();
});
