// Footnotes that open next to their numbers, on a page as Hugo renders it.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { click, expectElement, find, openPage, press, settle, textsOf } from "./test-support/page.ts";
import { addPopovers } from "./test-support/popover.ts";

const PAGE = `
  <article><div class="post-content">
    <p>Water boils at 373 K.<sup id="fnref:1"><a href="#fn:1" class="footnote-ref" role="doc-noteref">1</a></sup>
    Ice floats.<sup id="fnref:2"><a href="#fn:2" class="footnote-ref" role="doc-noteref">2</a></sup>
    <a class="footnote-ref" href="#fn:9">9</a></p>
    <div class="footnotes" role="doc-endnotes"><hr><ol>
      <li id="fn:1"><p id="pressure">At <em>one</em> atmosphere.
        <a href="#fnref:1" class="footnote-backref" role="doc-backlink">↩︎</a></p></li>
      <li id="fn:2"><p>Its density is lower.
        <a href="#fnref:2" class="footnote-backref" role="doc-backlink">↩︎</a></p></li>
    </ol></div>
  </div></article>`;

/** Opens the page. The timers stand still until a test moves them. */
async function openFootnotes(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const page = openPage(t, PAGE);
  const openPopover = addPopovers(t);
  await page.run("footnotes.ts");
  const [first, second] = document.querySelectorAll<HTMLButtonElement>("sup > button");
  const [firstNote, secondNote] = document.querySelectorAll<HTMLElement>("body > aside");
  assert.ok(first && second && firstNote && secondNote);
  return { page, openPopover, first, second, firstNote, secondNote };
}

function point(type: "pointerenter" | "pointerleave", element: Element, pointerType = "mouse"): void {
  element.dispatchEvent(new PointerEvent(type, { pointerType }));
}

/** Gives an element its place in the window. */
function put(element: Element, rect: Partial<DOMRect>): void {
  element.getBoundingClientRect = () => rect as DOMRect;
}

test("a footnote opens as a copy of its entry in the list", async (t) => {
  const { first, firstNote } = await openFootnotes(t);
  assert.equal(first.closest("sup")?.id, "fnref:1");
  assert.equal(first.getAttribute("aria-label"), "Footnote 1");
  assert.equal(first.getAttribute("role"), "link");
  const copy = find(".footnote-popover__body", firstNote).innerHTML.trim().replace(/\s+/g, " ");
  assert.equal(copy, "<p>At <em>one</em> atmosphere. </p>");
  assert.equal(textsOf("#pressure").length, 1);
  assert.equal(document.querySelectorAll(".footnotes .footnote-backref").length, 2);
});

test("a number opens its footnote and closes it again", async (t) => {
  const { openPopover, first, firstNote } = await openFootnotes(t);
  assert.equal(first.getAttribute("aria-expanded"), "false");

  click(first);
  await settle();
  expectElement(openPopover(), firstNote);
  assert.equal(first.getAttribute("aria-expanded"), "true");
  expectElement(document.activeElement, firstNote);

  click(first);
  await settle();
  expectElement(openPopover(), undefined);
  assert.equal(first.getAttribute("aria-expanded"), "false");
  expectElement(document.activeElement, first);
});

test("the close button gives the focus back to the number", async (t) => {
  const { openPopover, first, firstNote } = await openFootnotes(t);
  click(first);
  await settle();
  const close = find<HTMLButtonElement>('[aria-label="Close footnote 1"]', firstNote);
  close.focus();
  click(close);
  await settle();
  expectElement(openPopover(), undefined);
  expectElement(document.activeElement, first);
});

test("Escape gives the focus back to the number, also when a screen reader has taken it away", async (t) => {
  const { openPopover, first, firstNote } = await openFootnotes(t);
  for (const isTaken of [false, true]) {
    click(first);
    await settle();
    if (isTaken) firstNote.blur();
    press(document.activeElement ?? document, "Escape");
    await settle();
    expectElement(openPopover(), undefined);
    expectElement(document.activeElement, first);
  }
});

test("Escape leaves the focus alone when only the mouse has been on the number", async (t) => {
  const { openPopover, first } = await openFootnotes(t);
  let moves = 0;
  document.addEventListener("focusin", () => (moves += 1));
  point("pointerenter", first);
  t.mock.timers.tick(220);
  press(document.body, "Escape");
  await settle();
  expectElement(openPopover(), undefined);
  assert.equal(moves, 0);
});

test("a footnote stays closed after Escape while the mouse is on its number", async (t) => {
  const { openPopover, first } = await openFootnotes(t);
  click(first);
  await settle();
  point("pointerenter", first);
  press(document.activeElement ?? document, "Escape");
  t.mock.timers.tick(1000);
  expectElement(openPopover(), undefined);
});

test("the mouse shows a footnote after a moment, and hides it after another", async (t) => {
  const { openPopover, first, firstNote } = await openFootnotes(t);
  point("pointerenter", first);
  t.mock.timers.tick(219);
  expectElement(openPopover(), undefined);
  t.mock.timers.tick(1);
  await settle();
  expectElement(openPopover(), firstNote);
  assert.equal(first.getAttribute("aria-expanded"), "true");
  expectElement(document.activeElement, document.body);

  point("pointerleave", first);
  t.mock.timers.tick(279);
  expectElement(openPopover(), firstNote);
  t.mock.timers.tick(1);
  expectElement(openPopover(), undefined);
});

test("a mouse that only passes over a number opens nothing", async (t) => {
  const { openPopover, first } = await openFootnotes(t);
  point("pointerenter", first);
  t.mock.timers.tick(100);
  point("pointerleave", first);
  t.mock.timers.tick(1000);
  expectElement(openPopover(), undefined);
});

test("a footnote stays open while the mouse is on it", async (t) => {
  const { openPopover, first, firstNote } = await openFootnotes(t);
  point("pointerenter", first);
  t.mock.timers.tick(220);
  point("pointerleave", first);
  t.mock.timers.tick(200);
  point("pointerenter", firstNote);
  t.mock.timers.tick(1000);
  expectElement(openPopover(), firstNote);
  point("pointerleave", firstNote);
  t.mock.timers.tick(280);
  expectElement(openPopover(), undefined);
});

test("a click keeps a footnote open that the mouse has opened", async (t) => {
  const { openPopover, first, firstNote } = await openFootnotes(t);
  point("pointerenter", first);
  t.mock.timers.tick(220);
  await settle();
  click(first);
  await settle();
  expectElement(openPopover(), firstNote);
  assert.equal(first.getAttribute("aria-expanded"), "true");
  expectElement(document.activeElement, firstNote);
  point("pointerleave", first);
  t.mock.timers.tick(1000);
  expectElement(openPopover(), firstNote);
});

test("another footnote takes the place of the open one", async (t) => {
  const { openPopover, first, second, firstNote, secondNote } = await openFootnotes(t);
  click(first);
  await settle();
  click(second);
  await settle();
  expectElement(openPopover(), secondNote);
  assert.deepEqual([first, second].map((number) => number.getAttribute("aria-expanded")), ["false", "true"]);
  expectElement(document.activeElement, secondNote);

  point("pointerenter", first);
  t.mock.timers.tick(220);
  point("pointerleave", first);
  await settle();
  expectElement(openPopover(), firstNote);
  t.mock.timers.tick(280);
  expectElement(openPopover(), undefined);
});

test("a finger opens a footnote only with a tap", async (t) => {
  const { openPopover, first, firstNote } = await openFootnotes(t);
  point("pointerenter", first, "touch");
  t.mock.timers.tick(1000);
  expectElement(openPopover(), undefined);
  click(first);
  point("pointerleave", first, "touch");
  t.mock.timers.tick(1000);
  expectElement(openPopover(), firstNote);
});

test("a footnote stands above its number, or below it, and always inside the window", async (t) => {
  const { page, first, firstNote } = await openFootnotes(t);
  page.change({ width: 1000 }); // It is 768 pixels high.
  const place = () => ["--fn-left", "--fn-top"].map((name) => firstNote.style.getPropertyValue(name));
  const scrollTo = (rect: Partial<DOMRect>): void => {
    put(first, rect);
    window.dispatchEvent(new Event("scroll"));
  };

  put(first, { left: 500, top: 400, bottom: 420, width: 20 });
  put(firstNote, { width: 300, height: 100 });
  click(first);
  await settle();
  assert.deepEqual(place(), ["360px", "290px"]);

  scrollTo({ left: 5, top: 50, bottom: 70, width: 20 });
  assert.deepEqual(place(), ["12px", "80px"]);
  scrollTo({ left: 970, top: 50, bottom: 70, width: 20 });
  assert.deepEqual(place(), ["688px", "80px"]);
  put(firstNote, { width: 300, height: 700 });
  scrollTo({ left: 500, top: 400, bottom: 420, width: 20 });
  assert.deepEqual(place(), ["360px", "12px"]);
});

test("a link without a footnote stays a link", async (t) => {
  await openFootnotes(t);
  assert.deepEqual(textsOf("a.footnote-ref"), ["9"]);
});

test("without popovers, all numbers stay links to the list", async (t) => {
  const page = openPage(t, PAGE);
  await page.run("footnotes.ts");
  assert.deepEqual(textsOf("a.footnote-ref"), ["1", "2", "9"]);
  expectElement(document.querySelector("aside"), null);
});

test("scrolling cancels a pending hover footnote and keyboard focus dismisses an unpinned one", async (t) => {
  const { openPopover, first, firstNote } = await openFootnotes(t);
  const other = document.createElement("button");
  document.body.append(other);

  point("pointerenter", first);
  t.mock.timers.tick(100);
  window.dispatchEvent(new Event("scroll"));
  t.mock.timers.tick(500);
  expectElement(openPopover(), undefined);

  point("pointerenter", first);
  t.mock.timers.tick(220);
  await settle();
  expectElement(openPopover(), firstNote);

  other.focus();
  await settle();
  expectElement(openPopover(), undefined);
});
