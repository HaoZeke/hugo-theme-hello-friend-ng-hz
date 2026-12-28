// The page of the reader as a whole: its shelf, and an open book with its address, its history and
// the place that the browser keeps.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import type { Progress } from "../assets/js/lib/reader/progress.ts";
import { bookFiles, type TestChapter, zip } from "./test-support/epub.ts";
import { click, expectElement, find, press, resize, settle, textsOf, type } from "./test-support/page.ts";
import { frameOf, linesOf, openReader, PAGE } from "./test-support/reader.ts";
import { type Browser, addWorker } from "./test-support/worker.ts";

const SITE = "https://example.com";
const CHAPTERS: TestChapter[] = [
  {
    post: `${SITE}/posts/heat/`,
    title: "Heat",
    body: `<p>${linesOf(20)}</p><h2 id="sun">The sun</h2><p>It is warm. See <a href="ch02.xhtml#moon">the moon</a>.</p>`,
    headings: { sun: "The sun" },
  },
  {
    post: `${SITE}/posts/light/`,
    title: "Light",
    body: `<p>${linesOf(12)}</p><h2 id="moon">The moon</h2>
      <p>It is bright. <img src="images/curve.png" data-src="/images/curve.png" alt="A curve" /></p>`,
    headings: { moon: "The moon" },
  },
];

const chapterOnPage = (): string | null => find("[data-reader-chapter]").textContent;
/** What a screen reader has heard last about the place in the book. */
const status = (): string => find("[data-reader-status]").textContent ?? "";
/** Fails unless a part of the chapter has the focus. */
const expectFocus = (selector: string): void =>
  expectElement(document.activeElement, find(`[data-reader-text] article ${selector}`));
const keptPlace = (): Progress => JSON.parse(localStorage.getItem("hf-book:physics") ?? "{}");

function linkCalled(text: string): HTMLAnchorElement {
  const links = [...document.querySelectorAll<HTMLAnchorElement>("[data-reader-text] a")];
  const link = links.find(({ textContent }) => textContent === text);
  assert.ok(link, `No link is called ${text}`);
  return link;
}

async function goBack(): Promise<void> {
  history.back();
  await settle();
}

test("without a book in the address, the page shows its shelf", async (t) => {
  const { requests } = await openReader(t, CHAPTERS, { query: "" });
  assert.equal(document.documentElement.dataset.reading, undefined);
  assert.equal(document.documentElement.dataset.paper, undefined);
  assert.equal(find("[data-reader-unknown]").hidden, true);
  assert.deepEqual(requests, []);
});

test("a book that is not on the shelf is not looked for", async (t) => {
  const { requests } = await openReader(t, CHAPTERS, { query: "?book=gone" });
  assert.equal(document.documentElement.dataset.reading, undefined);
  assert.equal(find("[data-reader-unknown]").hidden, false);
  assert.deepEqual(requests, []);
});

test("a book opens at its start", async (t) => {
  const { requests, inView } = await openReader(t, CHAPTERS);
  assert.deepEqual(requests.map(({ url }) => url), [`${SITE}/epub/series-physics.epub`]);
  assert.equal(find("[data-reader]").dataset.state, "open");
  assert.equal(document.title, "Heat · Physics :: Example — A site");
  assert.deepEqual(textsOf("[data-reader-bar] p span"), ["Physics", "Heat"]);
  const file = find("a[data-reader-epub]");
  assert.equal(file.getAttribute("href"), "/epub/series-physics.epub");
  assert.equal(file.getAttribute("type"), "application/epub+zip");
  assert.equal(file.getAttribute("download"), "");
  assert.equal(find("a[data-reader-posts]").getAttribute("href"), "/series/physics/");
  assert.match(inView(), /^\s*Heat/);
  assert.equal(location.search, "?book=physics&chapter=heat");
});

/** Opens the page in a browser with a service worker, which the page starts with a script of these settings. */
async function openWithWorker(t: TestContext, query: string, settings: string): Promise<Browser> {
  let browser: Browser | undefined;
  await openReader(t, CHAPTERS, {
    query,
    prepare: () => {
      document.body.insertAdjacentHTML("beforeend", `<script ${settings}></script>`);
      browser = addWorker(t, [`${SITE}/reader.css`, `${SITE}/epub/series-physics.epub`]);
    },
  });
  assert.ok(browser);
  return browser;
}
const KEEPS_BOOKS = 'data-worker="/sw.js" data-list-page="/offline/" data-max-pages="60" data-keeps-books';

test("the whole page has the colors that the reader has chosen, before the book has come", async (t) => {
  const styles = `<style>
      body { --bg-header: #fafafa; }
      html[data-paper="sepia"] > body { --bg-header: #f3e9d5; }
    </style>
    <meta name="theme-color" content="#111">`;
  const choices = `<input type="radio" name="paper" value="usual" checked>
    <input type="radio" name="paper" value="sepia">`;
  const paper = (): string | undefined => document.documentElement.dataset.paper;
  const open = async (kept: string): Promise<string | undefined> => {
    let before: string | undefined;
    await openReader(t, CHAPTERS, {
      prepare: () => {
        document.head.insertAdjacentHTML("beforeend", styles);
        find("[data-reader-form]").insertAdjacentHTML("beforeend", choices);
        localStorage.setItem("hf-reader", JSON.stringify({ paper: kept }));
      },
      answer: () => {
        before = paper();
        return new Response(zip(bookFiles("Physics", CHAPTERS)));
      },
    });
    return before;
  };
  const colorOfBars = (): string => find<HTMLMetaElement>('meta[name="theme-color"]').content;

  assert.equal(await open("sepia"), "sepia");
  assert.deepEqual([paper(), colorOfBars()], ["sepia", "#f3e9d5"]);
  const usual = find<HTMLInputElement>('[name="paper"][value="usual"]');
  usual.checked = true;
  usual.dispatchEvent(new Event("input", { bubbles: true }));
  assert.deepEqual([paper(), colorOfBars()], ["usual", "#fafafa"]);

  await open("gone");
  assert.deepEqual([paper(), colorOfBars()], ["usual", "#fafafa"], "colors that the site does not have");
});

test("the browser can keep an open book, with what has come of its file", async (t) => {
  const { visits, load } = await openWithWorker(t, "?book=physics&chapter=light#moon", KEEPS_BOOKS);
  const [{ book, ...visit } = assert.fail("The worker was told nothing"), ...others] = visits;
  assert.deepEqual(visit, {
    address: `${SITE}/read/?book=physics`,
    title: "Physics",
    language: document.documentElement.lang,
    files: [`${SITE}/reader.css`, `${SITE}/images/curve.png`], // The picture is one of this chapter.
    isNew: true,
    listPage: `${SITE}/offline/`,
    maxPages: 60,
  });
  assert.equal(book?.address, `${SITE}/epub/series-physics.epub`);
  assert.match((await book?.text.text()) ?? "", /^PK/);
  assert.deepEqual(others, []);
  // Later it only hears which files have come since.
  load(`${SITE}/images/wave.png`);
  assert.deepEqual(visits.slice(1).map(({ address, files, isNew, book }) => ({ address, files, isNew, book })), [
    { address: `${SITE}/read/?book=physics`, files: [`${SITE}/images/wave.png`], isNew: false, book: undefined },
  ]);
});

test("the browser stops keeping a book that the site no longer has", async (t) => {
  const { visits } = await openWithWorker(t, "?book=gone", KEEPS_BOOKS);
  assert.deepEqual(visits.map(({ address, title, isNew }) => ({ address, title, isNew })), [
    { address: `${SITE}/read/?book=gone`, title: undefined, isNew: true },
  ]);
});

test("a site can do without books in the browser", async (t) => {
  const { visits } = await openWithWorker(t, "?book=physics", 'data-worker="/sw.js" data-max-pages="60"');
  assert.equal(find("[data-reader]").dataset.state, "open");
  assert.deepEqual(visits, []);
});

test("a book opens where the reader has left it", async (t) => {
  const first = await openReader(t, CHAPTERS);
  assert.equal(keptPlace().offset, 0);
  for (let page = 0; page < 3; page += 1) press(document.body, "ArrowRight");
  const left = first.inView();
  assert.equal(keptPlace().offset, 0, "the place is not kept while he turns the pages");
  t.mock.timers.tick(500);
  assert.equal(keptPlace().offset, 150);

  const next = await openReader(t, CHAPTERS, { kept: JSON.stringify(keptPlace()) });
  assert.equal(next.inView(), left);
});

test("the place is kept at once when the reader leaves the page", async (t) => {
  await openReader(t, CHAPTERS);
  press(document.body, "ArrowRight");
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(keptPlace().offset, 0);
  Object.defineProperty(document, "visibilityState", { value: "hidden" });
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(keptPlace().offset, 50);
});

test("an address leads to a chapter, or to a place in it", async (t) => {
  const kept = JSON.stringify({ chapter: "light", offset: 100, words: "", share: 0.6, at: 1 });
  const visit = async (query: string): Promise<string> => {
    const { inView } = await openReader(t, CHAPTERS, { query, kept });
    return `${chapterOnPage()}: ${inView()}`;
  };
  const left = await visit("?book=physics");
  assert.match(left, /^Light: .*0006/);
  assert.equal(await visit("?book=physics&chapter=light"), left);
  assert.equal(await visit("?book=physics&chapter=gone"), left);
  assert.match(await visit("?book=physics&chapter=light#moon"), /^Light: [^]*The moon/);
  assert.match(await visit("?book=physics&chapter=heat"), /^Heat: \s*Heat/);
  assert.match(await visit("?book=physics&chapter=heat#sun"), /^Heat: [^]*The sun/);
});

test("a link in the book leads to its place, and the Back button leads back", async (t) => {
  const { inView } = await openReader(t, CHAPTERS, { query: "?book=physics&chapter=heat#sun" });
  const before = inView();
  assert.equal(click(linkCalled("the moon")).defaultPrevented, true);
  assert.equal(chapterOnPage(), "Light");
  assert.match(inView(), /The moon/);
  assert.equal(location.search + location.hash, "?book=physics&chapter=light#moon");
  expectElement(document.activeElement, find("#moon"));

  await goBack();
  assert.equal(chapterOnPage(), "Heat");
  assert.equal(inView(), before);
  assert.equal(document.title, "Heat · Physics :: Example — A site");
  assert.equal(location.search + location.hash, "?book=physics&chapter=heat#sun");
});

test("the browser follows links that lead out of the book, or into another tab", async (t) => {
  await openReader(t, CHAPTERS);
  assert.equal(click(linkCalled("the moon"), { ctrlKey: true }).defaultPrevented, false);
  assert.equal(click(linkCalled("Open the post")).defaultPrevented, false);
  assert.equal(chapterOnPage(), "Heat");
});

test("the pages of the next chapter follow the last one, and leave no steps for the Back button", async (t) => {
  const { inView } = await openReader(t, CHAPTERS);
  const steps = history.length;
  press(document.body, "End");
  const last = inView();
  assert.match(last, /Light\n$/, "the last line leads to the next chapter");

  press(document.body, "ArrowRight");
  assert.match(inView(), /^\s*Light/);
  press(document.body, "ArrowRight");
  press(document.body, "ArrowLeft");
  press(document.body, "ArrowLeft");
  assert.equal(inView(), last);
  assert.equal(history.length, steps);
});

test("the focus goes along with the reader, and a screen reader hears where he is", async (t) => {
  await openReader(t, CHAPTERS);
  const [first, last] = [".chapter-body > p:first-child", ".chapter-body > p:last-child"];
  const go = async (...keys: string[]): Promise<string> => {
    for (const key of keys) press(document.body, key);
    await settle();
    return status();
  };
  expectFocus("h1");
  assert.equal(status(), "Heat, Page 1 of 6");
  assert.equal(await go("ArrowRight"), "Page 2 of 6");
  expectFocus(first);
  assert.equal(await go("ArrowRight", "ArrowRight", "ArrowRight"), "Page 5 of 6");
  expectFocus("#sun");
  assert.equal(await go("End"), "Page 6 of 6");
  expectFocus(last);
  assert.equal(await go("Home"), "Page 1 of 6");
  expectFocus("h1");
  assert.match(await go("n"), /^Light, Page 1 of \d$/);
  expectFocus("h1");
  await goBack();
  assert.equal(status(), "Heat, Page 1 of 6");
  expectFocus("h1");

  const next = find("[data-reader-next]");
  next.focus();
  click(next);
  await settle();
  assert.equal(status(), "Page 2 of 6");
  expectElement(document.activeElement, next); // It turns one page after the other.
  find("[data-reader-bookmark]").focus();
  await go("ArrowRight");
  expectFocus(first);
});

test("a finger that turns the page leaves no focus on the text block, while keys bring it back", async (t) => {
  await openReader(t, CHAPTERS);
  const heading = find("[data-reader-text] article h1");
  const first = find("[data-reader-text] article .chapter-body > p:first-child");
  expectElement(document.activeElement, heading);
  assert.equal(heading.getAttribute("tabindex"), "-1");
  assert.equal(heading.hasAttribute("data-reader-here"), true);

  const touch = (type: string, x: number, target: Element = frameOf().text): void => {
    target.dispatchEvent(
      new PointerEvent(type, { bubbles: true, clientX: x, clientY: 120, pointerId: 1, pointerType: "touch", isPrimary: true }),
    );
  };
  touch("pointerdown", 240);
  assert.equal(heading.hasAttribute("tabindex"), false, "touching the screen releases the standing block");
  assert.equal(heading.hasAttribute("data-reader-here"), false);
  touch("pointerup", 80);
  await settle();
  assert.equal(status(), "Page 2 of 6", "screen readers still hear the page turn");
  assert.equal(first.hasAttribute("tabindex"), false, "the prose block gets no tabindex after a finger swipe");
  assert.equal(first.hasAttribute("data-reader-here"), false);
  assert.notEqual(document.activeElement, first);

  // Typing in a panel input with a software keyboard stays in touch mode; closing with a finger leaves prose plain.
  const searchBtn = find('[aria-controls="reader-search"]');
  touch("pointerdown", 40, searchBtn);
  click(searchBtn);
  const query = find<HTMLInputElement>("[data-reader-query]");
  press(query, "a");
  type(query, "a");
  const closeSearch = find("#reader-search [data-reader-close]");
  touch("pointerdown", 40, closeSearch);
  click(closeSearch);
  assert.equal(first.hasAttribute("tabindex"), false);
  assert.equal(first.hasAttribute("data-reader-here"), false);

  // Returning to the keyboard restores focus tracking on the active block.
  press(document.body, "ArrowRight");
  await settle();
  assert.equal(status(), "Page 3 of 6");
  expectElement(document.activeElement, first);
  assert.equal(first.getAttribute("tabindex"), "-1");
  assert.equal(first.hasAttribute("data-reader-here"), true);

  // Even on a coarse-pointer environment (such as a touch-capable desktop or screen reader), initial load keeps the
  // standing block until an actual touch arrives, at which point pointerdown clears tabindex before long-press fires.
  await openReader(t, CHAPTERS, {
    prepare: () => {
      const realMatchMedia = globalThis.matchMedia;
      globalThis.matchMedia = ((q: string) =>
        q === "(pointer: coarse)"
          ? ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} } as unknown as MediaQueryList)
          : realMatchMedia(q)) as typeof matchMedia;
    },
  });
  const coarseHeading = find("[data-reader-text] article h1");
  assert.equal(status(), "Heat, Page 1 of 6");
  expectElement(document.activeElement, coarseHeading);
  assert.equal(coarseHeading.getAttribute("tabindex"), "-1");
  assert.equal(coarseHeading.hasAttribute("data-reader-here"), true);
  coarseHeading.dispatchEvent(
    new PointerEvent("pointerdown", { bubbles: true, clientX: 80, clientY: 80, pointerId: 2, pointerType: "touch" }),
  );
  assert.equal(coarseHeading.hasAttribute("tabindex"), false);
  assert.equal(coarseHeading.hasAttribute("data-reader-here"), false);
  assert.notEqual(document.activeElement, coarseHeading);
});

test("the focus goes on from where the reader is when he closes a panel", async (t) => {
  await openReader(t, CHAPTERS);
  const words = ".chapter-body > p:first-child";
  press(document.body, "ArrowRight");
  press(document.body, "c");
  expectElement(document.activeElement, find("#reader-contents [aria-current]"));
  press(document.body, "Escape");
  expectFocus(words); // He was there before.

  press(document.body, "c");
  press(document.body, "End");
  expectElement(document.activeElement?.closest("aside"), find("#reader-contents"));
  press(document.body, "c");
  expectFocus(".chapter-body > p:last-child"); // This page is in view now.

  linkCalled("the moon").focus();
  press(document.body, "m");
  press(document.body, "m");
  expectElement(document.activeElement, linkCalled("the moon"));

  const next = find("[data-reader-next]");
  next.focus();
  press(document.body, "m");
  press(document.body, "n");
  press(document.body, "m");
  expectElement(document.activeElement, next); // It is for every chapter.

  click(find("[data-reader-skip]"));
  press(document.body, "m");
  press(document.body, "p");
  press(document.body, "m");
  assert.equal(chapterOnPage(), "Heat");
  expectFocus("h1"); // The one that had the focus before is gone.
});

test("the focus goes back to a block that an open panel has moved to another page", async (t) => {
  const { inView } = await openReader(t, CHAPTERS, { panelsTakeRoom: true });
  for (let page = 1; page < 5; page += 1) press(document.body, "ArrowRight");
  expectFocus("#sun");
  const lines = inView();
  press(document.body, "c");
  resize(frameOf().view, {}); // The browser tells of the room that the panel has left.
  assert.doesNotMatch(inView(), /The sun/);
  press(document.body, "Escape");
  assert.equal(inView(), lines);
  expectFocus("#sun");
});

test("the focus goes to what the reader has found when he closes the search", async (t) => {
  const { inView } = await openReader(t, CHAPTERS);
  const field = find<HTMLInputElement>("[data-reader-query]");
  const search = (words: string): void => {
    press(document.body, "/");
    type(field, words);
    press(field, "Enter");
  };
  search("bright");
  assert.equal(find("#reader-search").hidden, false);
  expectElement(document.activeElement, field);
  press(field, "Escape");
  assert.match(inView(), /bright/);
  expectFocus("#moon + p");

  search("0001");
  assert.equal(chapterOnPage(), "Heat");
  press(document.body, "End");
  press(field, "Escape");
  expectFocus(".chapter-body > p:last-child"); // He has turned the pages since.
});

test("nothing is written around the text while the browser scrolls within a page", async (t) => {
  await openReader(t, CHAPTERS);
  const { bar, foot, view } = frameOf();
  let changes = 0;
  const observer = new MutationObserver((records) => (changes += records.length));
  for (const part of [bar, foot]) observer.observe(part, { attributes: true, childList: true, subtree: true });
  const countChanges = async (scrollBy: number): Promise<number> => {
    changes = 0;
    view.scrollLeft += scrollBy;
    view.dispatchEvent(new Event("scroll"));
    await settle();
    return changes + observer.takeRecords().length;
  };
  assert.equal(await countChanges(40), 0); // As for each part of it that a screen reader reads.
  assert.equal(view.scrollLeft, 0);
  assert.ok(await countChanges(PAGE.width - 40));
  assert.equal(view.scrollLeft, PAGE.width);
  observer.disconnect();
});

test("a reader who is somewhere else on the page when the book opens stays there", async (t) => {
  await openReader(t, CHAPTERS, { prepare: () => find("[data-reader-skip]").focus() });
  expectElement(document.activeElement, find("[data-reader-skip]"));
  await openReader(t, CHAPTERS, { query: "?book=physics&chapter=light#moon", prepare: () => frameOf().view.focus() });
  expectFocus("#moon");
});

test("the book ends on its last page, which leads to the shelf", async (t) => {
  const { inView } = await openReader(t, CHAPTERS, { query: "?book=physics&chapter=light" });
  press(document.body, "End");
  assert.equal(find(".reader__place-share").textContent, "100 %");
  expectElement(document.activeElement, find(".reader__last")); // This page has nothing else.
  const last = inView();
  click(find("[data-reader-next]"));
  assert.equal(inView(), last);
  t.mock.timers.tick(500);
  assert.equal(keptPlace().share, 1);
  assert.equal(linkCalled("All books").getAttribute("href"), "/read/");
  assert.equal(click(linkCalled("All books")).defaultPrevented, false);
});

test("keys lead from chapter to chapter", async (t) => {
  await openReader(t, CHAPTERS);
  press(document.body, "p");
  assert.equal(chapterOnPage(), "Heat");
  press(document.body, "n");
  press(document.body, "n");
  assert.equal(chapterOnPage(), "Light");
  press(document.body, "p");
  assert.equal(chapterOnPage(), "Heat");
  await goBack();
  assert.equal(chapterOnPage(), "Light");
});

test("jumping to another part shows a jump-back chip that returns to the prior place or dismisses", async (t) => {
  await openReader(t, CHAPTERS);
  const chip = find("[data-reader-jump-back]");
  const go = find<HTMLButtonElement>("[data-reader-jump-back-go]");
  const dismiss = find<HTMLButtonElement>("[data-reader-jump-back-dismiss]");
  assert.equal(chip.hidden, true);

  press(document.body, "ArrowRight");
  press(document.body, "n");
  assert.equal(chapterOnPage(), "Light");
  assert.equal(chip.hidden, false);
  assert.equal(go.textContent, "Back to Heat, page 2");

  click(go);
  await settle();
  assert.equal(chapterOnPage(), "Heat");
  assert.equal(chip.hidden, true);
  assert.equal(status(), "Returned to Heat, page 2");

  press(document.body, "n");
  assert.equal(chip.hidden, false);
  click(dismiss);
  await settle();
  assert.equal(chip.hidden, true);
  assert.equal(status(), "Jump back dismissed");
});

test("contents asset tabs jump directly to a figure or equation in another chapter and offer jump-back", async (t) => {
  await openReader(t, [
    { post: `${SITE}/posts/heat/`, title: "Heat", body: `<p>${linesOf(10)}</p>` },
    {
      post: `${SITE}/posts/waves/`,
      title: "Waves",
      body: `<p>${linesOf(5)}</p><figure><figcaption>Wave profile</figcaption></figure><p>${linesOf(5)}</p><p>$$\\omega = 2\\pi f$$</p>`,
    },
  ]);
  press(document.body, "c");
  expectElement(document.activeElement, find("#reader-contents [aria-current]"));

  const figuresTab = find<HTMLButtonElement>("#reader-contents-tab-figures");
  click(figuresTab);
  const figureBtn = find<HTMLButtonElement>('#reader-contents-panel-figures [data-reader-asset-target="figure-1"]');
  click(figureBtn);
  assert.equal(chapterOnPage(), "Waves");
  assert.equal(find("[data-reader-jump-back]").hidden, false);

  click(find("[data-reader-jump-back-go]"));
  assert.equal(chapterOnPage(), "Heat");
});

test("keys open the parts of the reader, and change the size of the letters", async (t) => {
  const { popover } = await openReader(t, CHAPTERS);
  const contents = find("#reader-contents");
  press(document.body, "c");
  assert.equal(contents.hidden, false);
  press(document.body, "c");
  assert.equal(contents.hidden, true);
  press(document.body, "/");
  expectElement(document.activeElement, find("[data-reader-query]"));
  press(find("[data-reader-query]"), "o"); // This writes a letter.
  expectElement(popover(), undefined);
  press(document.body, "o");
  assert.equal(popover()?.id, "reader-options");
  press(find("#reader-size"), "o"); // The slider has the focus now.
  expectElement(popover(), undefined);

  const { dataset } = find("[data-reader]");
  press(document.body, "+");
  assert.equal(dataset.size, "110");
  press(document.body, "-");
  press(document.body, "-");
  assert.equal(dataset.size, "90");
});

test("the focus comes back from what has opened over a footnote or a menu", async (t) => {
  const body = `<p>It burns.<sup><a href="#fn:1" class="footnote-ref">1</a></sup></p><ol><li id="fn:1">Hot.</li></ol>`;
  const { popover, inView } = await openReader(t, [{ post: `${SITE}/posts/fire/`, title: "Fire", body }]);
  assert.match(inView(), /It burns\.$/, "the text after the number is on the next page");
  const options = find("#reader-options");
  const [footnote, epub] = [find(".footnote-popover"), find("#reader-menu [data-reader-epub]")];
  for (const [opener, first] of [
    [find("[data-reader-text] sup button"), footnote],
    [find('[popovertarget="reader-menu"]'), epub],
  ] as const) {
    for (const key of ["o", "c", "/", "m"]) {
      opener.focus();
      click(opener);
      await settle();
      expectElement(document.activeElement, first);
      press(document.activeElement ?? document, key);
      expectElement(popover(), key === "o" ? options : undefined);
      press(document.activeElement ?? document, "Escape");
      expectElement(document.activeElement, opener);
    }
  }
});

test("Escape brings the focus back from the options, also when a screen reader has taken it away", async (t) => {
  const { popover } = await openReader(t, CHAPTERS);
  press(document.body, "ArrowRight");
  const block = document.activeElement;
  for (const isTaken of [false, true]) {
    press(document.body, "o");
    expectElement(document.activeElement, find("#reader-size"));
    if (isTaken) find("#reader-size").blur();
    press(document.activeElement ?? document, "Escape");
    expectElement(popover(), undefined);
    expectElement(document.activeElement, block);
  }
});

test("a formula scrolls in a box of its own while it is wider than its line", async (t) => {
  await openReader(t, [{ post: `${SITE}/posts/heat/`, title: "Heat", body: "<p>Let <mjx-container /> be.</p>" }]);
  const formula = find("mjx-container");
  const isBox = (): boolean => formula.classList.contains("is-wide");
  resize(formula, { clientWidth: 300, scrollWidth: 330 });
  press(document.body, "+");
  assert.equal(isBox(), true, "the letters are larger");
  resize(formula, { scrollWidth: 300 });
  press(document.body, "-");
  assert.equal(isBox(), false);
  resize(formula, { clientWidth: 250 });
  press(document.body, "c");
  assert.equal(isBox(), true, "the contents stand beside the text");
});

test("the words in view stay there when the text begins to scroll", async (t) => {
  const { inView } = await openReader(t, CHAPTERS);
  press(document.body, "ArrowRight");
  press(document.body, "ArrowRight");
  const words = inView().slice(0, 20);
  const scroll = find<HTMLInputElement>('[name="flow"][value="scroll"]');
  scroll.checked = true;
  scroll.dispatchEvent(new Event("input", { bubbles: true }));
  assert.ok(inView().includes(words), inView());
  assert.equal(find(".reader__place-page").textContent, "");
  assert.equal(press(document.body, "ArrowDown").defaultPrevented, false, "the browser scrolls");

  const { scrollY } = window;
  click(find("[data-reader-next]"));
  assert.equal(chapterOnPage(), "Light");
  assert.equal(window.scrollY, 0);
  await goBack();
  assert.equal(chapterOnPage(), "Heat");
  assert.equal(window.scrollY, scrollY);
});

test("the slider leads to every part of the book", async (t) => {
  await openReader(t, CHAPTERS);
  const slider = find<HTMLInputElement>("[data-reader-slider]");
  slider.focus();
  for (const place of ["700", "900"]) {
    type(slider, place);
    slider.dispatchEvent(new Event("change"));
  }
  assert.equal(chapterOnPage(), "Light");
  await goBack();
  assert.equal(chapterOnPage(), "Heat", "one step back for both moves");
});

test("on a phone, the match that the reader has chosen takes the place of the search", async (t) => {
  const { change, inView } = await openReader(t, CHAPTERS);
  change({ width: 400 });
  press(document.body, "/");
  const field = find<HTMLInputElement>("[data-reader-query]");
  type(field, "bright");
  press(field, "Enter");
  assert.equal(find("#reader-search").hidden, true);
  assert.match(inView(), /bright/);
  expectFocus("#moon + p");
  await goBack();
  assert.match(inView(), /^\s*Heat/);
});

test("the formulas of a footnote are drawn in the text and beside its number", async (t) => {
  const body = `<p>It burns.<sup><a href="#fn:1" class="footnote-ref">1</a></sup></p><ol><li id="fn:1">See \\(E\\).</li></ol>`;
  await openReader(t, [...CHAPTERS, { post: `${SITE}/posts/fire/`, title: "Fire", body }]);
  const drawn: string[] = [];
  const typesetPromise = async (formulas: Element[]): Promise<void> => {
    drawn.push(...formulas.map((formula) => `${formula.textContent} in ${formula.closest("aside, article")?.localName}`));
  };
  Object.assign(window, { MathJax: { startup: {}, typesetPromise } });
  press(document.body, "n");
  press(document.body, "n");
  await settle();
  assert.deepEqual(drawn, ["\\(E\\) in article", "\\(E\\) in aside"]);
});

test("an image that is open closes when the Back button leads to another place", async (t) => {
  await openReader(t, CHAPTERS);
  press(document.body, "n");
  click(find("[data-reader-text] img"));
  const viewer = find<HTMLDialogElement>("#article-lightbox");
  assert.equal(viewer.open, true);
  await goBack();
  assert.equal(chapterOnPage(), "Heat");
  assert.equal(viewer.open, false);
});

test("the reader can skip the bar, and print a chapter", async (t) => {
  await openReader(t, CHAPTERS);
  find("[data-reader-skip]").focus();
  click(find("[data-reader-skip]"));
  expectFocus("h1");
  let prints = 0;
  Object.assign(window, { print: () => (prints += 1) });
  click(find("[data-reader-print]"));
  assert.equal(prints, 1);
});

test("a browser that takes no more addresses does not stop the reader", async (t) => {
  const { inView } = await openReader(t, CHAPTERS);
  history.replaceState = () => {
    throw new Error("Attempt to use history.replaceState() more than 100 times per 30 seconds");
  };
  press(document.body, "ArrowRight");
  t.mock.timers.tick(500);
  assert.equal(keptPlace().offset, 50);
  assert.match(inView(), /0001/);
});

test("a book that does not load says why, and can be tried again", async (t) => {
  await openReader(t, CHAPTERS, { answer: () => new Response("", { status: 503 }) });
  assert.equal(find("[data-reader]").dataset.state, "failed");
  assert.equal(find("[data-reader-reason]").textContent, "The server answered with 503.");
  assert.equal(find("a[data-reader-epub]").getAttribute("href"), "/epub/series-physics.epub");
  let reloads = 0;
  location.reload = () => void (reloads += 1);
  click(find("[data-reader-retry]"));
  assert.equal(reloads, 1);
});

test("a browser that cannot unpack a book says so", async (t) => {
  const { DecompressionStream } = globalThis;
  t.after(() => Object.assign(globalThis, { DecompressionStream }));
  Object.assign(globalThis, { DecompressionStream: undefined });
  const { requests } = await openReader(t, CHAPTERS);
  assert.equal(find("[data-reader-reason]").textContent, "It needs a newer browser.");
  assert.deepEqual(requests, []);
});
