// The table of contents, on a page whose headings have a place.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { type Device, find, openPage, resize, textsOf, until } from "./test-support/page.ts";

const PAGE = `
  <details id="toc" class="article-contents"><summary>Contents</summary><nav id="TableOfContents"><ul>
    <li><a href="#one">One</a></li>
    <li><a href="#two">Two</a><ul><li><a href="#two-a">Two A</a></li></ul></li>
    <li><a href="#%C3%BCber">Über</a></li>
    <li><a href="#missing">Missing</a></li>
  </ul></nav></details>
  <h2 id="one">One</h2><h2 id="two">Two</h2><h3 id="two-a">Two A</h3><h2 id="über">Über</h2>`;

/** How far down the page the headings are. It is 3000 pixels high, and the window shows 768 of them. */
const PLACES = { one: 500, two: 1000, "two-a": 1100, über: 2500 };
const END = 3000 - 768;

async function openArticle(t: TestContext, device: Partial<Device> = {}) {
  const page = openPage(t, PAGE);
  page.change({ width: 1400, ...device });
  resize(document.documentElement, { scrollHeight: 3000 });
  moveHeadings(0);
  await page.run("toc-scrollspy.ts");
  return page;
}

/** Puts the headings this much further down than usual. */
function moveHeadings(distance: number): void {
  for (const [id, place] of Object.entries(PLACES)) {
    put(find(`#${id}`), () => ({ top: place + distance - document.documentElement.scrollTop }));
  }
}

function put(element: Element, rect: () => Partial<DOMRect>): void {
  element.getBoundingClientRect = () => rect() as DOMRect;
}

/** Shows 300 of the 600 pixels of the table, from the middle. Returns the list of steps by which it scrolls. */
function followSteps(contents: Element): unknown[] {
  const steps: unknown[] = [];
  put(contents, () => ({ top: 16, bottom: 316 }));
  resize(contents, { scrollHeight: 600, clientHeight: 300 });
  contents.scrollTop = 150;
  contents.scrollBy = (options) => void steps.push(options);
  return steps;
}

/** The section that the table marks. */
const marked = () => textsOf('#toc [aria-current="location"]').join();

/** The same, when the page has been scrolled to this place. */
function markedAt(top: number): string {
  document.documentElement.scrollTop = top;
  document.dispatchEvent(new Event("scroll"));
  return marked();
}

test("the table marks the section that has begun in the upper part of the window", async (t) => {
  await openArticle(t);
  assert.equal(markedAt(0), "");
  assert.equal(markedAt(300), "One");
  assert.equal(markedAt(700), "One");
  assert.equal(markedAt(990), "Two"); // "Two A" is a little further down.
  assert.equal(markedAt(1010), "Two A");
  assert.equal(markedAt(0), "");
});

test("the section is marked at once on a page that opens further down", async (t) => {
  const page = openPage(t, PAGE);
  put(find("#one"), () => ({ top: -100 }));
  for (const id of ["two", "two-a", "über"]) put(find(`#${id}`), () => ({ top: 900 }));
  await page.run("toc-scrollspy.ts");
  assert.equal(marked(), "One");
});

test("the section is right after a jump over all headings", async (t) => {
  await openArticle(t);
  assert.equal(markedAt(1800), "Two A");
  assert.equal(markedAt(0), "");
});

test("on the last screen, the section that the reader has chosen is marked", async (t) => {
  await openArticle(t);
  assert.equal(markedAt(END), "Two A");
  location.hash = "#%C3%BCber"; // Its heading cannot come any higher.
  await until(() => marked() === "Über");
  assert.equal(markedAt(1800), "Two A");
  assert.equal(markedAt(END), "Über");
});

test("the section is right when the headings move and the reader does not", async (t) => {
  await openArticle(t);
  assert.equal(markedAt(990), "Two");
  moveHeadings(300); // An image above them has loaded.
  resize(document.body, { clientHeight: 3300 });
  await until(() => marked() === "One");

  window.innerHeight = 1200;
  window.dispatchEvent(new Event("resize"));
  assert.equal(marked(), "Two");
});

test("a heading that is not shown does not count", async (t) => {
  await openArticle(t);
  find("#two-a").style.display = "none";
  put(find("#two-a"), () => ({ top: 0 }));
  assert.equal(markedAt(1800), "Two");
});

test("the table scrolls when the marked link is not well inside it", async (t) => {
  const page = await openArticle(t);
  const steps = followSteps(find("#toc"));
  put(find('[href="#one"]'), () => ({ top: 100, bottom: 120 }));
  put(find('[href="#two"]'), () => ({ top: 400, bottom: 420 }));
  put(find('[href="#two-a"]'), () => ({ top: 10, bottom: 30 }));

  markedAt(300);
  assert.deepEqual(steps, []);
  markedAt(990);
  assert.deepEqual(steps, [{ top: 120, behavior: "smooth" }]);
  markedAt(991); // The same section.
  page.change({ prefersReducedMotion: "reduce" });
  markedAt(1010);
  assert.deepEqual(steps.slice(1), [{ top: -22, behavior: "auto" }]);
});

test("the table scrolls further when the styles say that its edges are covered", async (t) => {
  await openArticle(t);
  const contents = find("#toc");
  const steps = followSteps(contents);
  Object.assign(contents.style, { scrollPaddingTop: "60px", scrollPaddingBottom: "40px" });
  put(find('[href="#one"]'), () => ({ top: 70, bottom: 90 }));
  put(find('[href="#two"]'), () => ({ top: 290, bottom: 310 }));

  markedAt(300);
  markedAt(990);
  assert.deepEqual(steps, [
    { top: -6, behavior: "smooth" },
    { top: 34, behavior: "smooth" },
  ]);
});

test("the table stays while the keyboard is in it, and shows the mark when the focus leaves it", async (t) => {
  await openArticle(t);
  const steps = followSteps(find("#toc"));
  put(find('[href="#two"]'), () => ({ top: 400, bottom: 420 }));
  const heading = find("#two");
  heading.tabIndex = -1;

  find('[href="#one"]').focus();
  assert.equal(markedAt(990), "Two");
  find('[href="#missing"]').focus();
  assert.deepEqual(steps, []);
  heading.focus();
  assert.deepEqual(steps, [{ top: 120, behavior: "smooth" }]);
});

test("the table is open while the window is wide", async (t) => {
  const page = await openArticle(t);
  assert.equal(find<HTMLDetailsElement>("#toc").open, true);
  page.change({ width: 800 });
  assert.equal(find<HTMLDetailsElement>("#toc").open, false);
});
