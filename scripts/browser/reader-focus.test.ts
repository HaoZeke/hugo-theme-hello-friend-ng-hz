// Where a reader is who uses the keyboard, a screen reader or the search of the browser. The pages of an open book
// follow what has the focus and what the browser scrolls to, and the focus follows the pages.

import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import {
  expectNoProblems,
  findChapter,
  findCommonWord,
  findPlace,
  findWords,
  openTab,
  selectWords,
  settle,
} from "./reader-page.ts";
import { skip } from "./site.ts";

test("a page is whole again after the browser has moved the text, to a place that it shows or to the focus", async (t) => {
  const tab = await openTab(t);
  if (!(await findChapter(tab, ({ pages }) => pages > 2))) return skip(t, "chapter of several pages");
  /** The last paragraph of the chapter that has a few words, all on one page. */
  const findParagraph = (): void => {
    const paragraphs = [...document.querySelectorAll<HTMLElement>("[data-reader-text] p")];
    const isWhole = (each: HTMLElement): boolean => each.checkVisibility() && each.getClientRects().length === 1;
    const last = paragraphs.filter((each) => isWhole(each) && each.innerText.length > 30).at(-1);
    if (!last) throw new Error("The chapter has no paragraph");
    last.id = "last-paragraph";
    last.tabIndex = -1;
  };
  await tab.run(findParagraph);
  /** The line below the text follows a little later than the text, once that stands still. */
  const isPastFirst = (): boolean => !document.querySelector(".reader__place-page")?.textContent?.startsWith("Page 1 ");

  // The browser shows a place as well when it has found words there, or when a screen reader is there.
  await tab.run(() => document.querySelector("#last-paragraph")?.scrollIntoView({ block: "center", inline: "center" }));
  await tab.until(() => window.isInView(document.querySelector("#last-paragraph")));
  await tab.until(isPastFirst);

  await tab.press("Home");
  assert.equal((await tab.run(findPlace)).page, 1);
  await tab.run(() => document.querySelector<HTMLElement>("#last-paragraph")?.focus());
  await tab.until(() => window.isInView(document.activeElement));
  await tab.until(isPastFirst);
});

/**
 * Lets the browser scroll to a part of the chapter, then to another one far from it, and so on, as it does for a
 * screen reader. Returns those that are not on a whole page when the browser draws it.
 */
const findMissed = async (): Promise<{ missed: string[]; count: number }> => {
  const article = document.querySelector("[data-reader-text] article");
  const inLine = ":is(a, code, em, strong):not(pre *)";
  // Safari looks for a part of a line in the wrong column, unless that is a box of its own.
  for (const words of article?.querySelectorAll<HTMLElement>(inLine) ?? []) words.style.display = "inline-block";
  article?.dispatchEvent(new Event("load")); // The reader counts the pages again, as when a picture has come.
  const all = [...(article?.querySelectorAll(`p, li, h2, h3, pre, ${inLine}`) ?? [])];
  const whole = all.filter((part) => {
    return part.checkVisibility() && !part.closest(".table-scroll") && part.getClientRects().length === 1;
  });
  const parts = whole.filter((_, index) => index % Math.ceil(whole.length / 30) === 0);
  const order = parts.map((_, index) => (index % 2 ? parts.length - Math.ceil(index / 2) : index / 2));
  const missed: string[] = [];
  for (const inline of ["start", "center", "end", "nearest"] as const) {
    for (const index of order) {
      parts[index]?.scrollIntoView({ block: "nearest", inline });
      await new Promise(requestAnimationFrame); // This comes after the events of scrolling, and before the drawing.
      if (!window.isInView(parts[index])) missed.push(`${inline}: ${parts[index]?.textContent?.slice(0, 40)}`);
    }
  }
  return { missed, count: parts.length };
};

/** Scrolls by a part of what is in view, as a screen reader on a phone does it. Returns how many pages that turns. */
const scrollBy = async (share: number): Promise<number> => {
  const view = document.querySelector("[data-reader-view]");
  const before = view?.scrollLeft ?? 0;
  view?.scrollBy({ left: share * view.clientWidth, behavior: "instant" });
  await new Promise(requestAnimationFrame);
  return Math.round((((view?.scrollLeft ?? 0) - before) / window.pageStep()) * 100) / 100;
};

test("the page with what a screen reader reads is whole before the browser draws it", async (t) => {
  const tab = await openTab(t);
  if (!(await findChapter(tab, ({ pages }) => pages > 3))) return skip(t, "chapter of several pages");
  for (const [width, height] of [[1280, 800], [900, 800], [390, 844]] as const) {
    await tab.resize(width, height);
    await tab.run(settle);
    const { missed, count } = await tab.run(findMissed);
    t.diagnostic(`${width} px: ${count} parts`);
    assert.ok(count > 9, `${width} px: only ${count} parts`);
    assert.deepEqual(missed, [], `${width} px`);
    await tab.press("Home");
    for (const share of [0.8, 1, -0.8, -1]) {
      assert.equal(await tab.run(scrollBy, share), Math.sign(share), `${width} px, by ${share}`);
    }
  }
});

/** Gives the focus to the links of a chapter, one far from the other. Returns those that are not in view then. */
const findLinksOutOfView = async (): Promise<string[]> => {
  const all = [...document.querySelectorAll<HTMLElement>("[data-reader-text] article a[href]")];
  const links = all.filter((link) => link.checkVisibility() && link.getClientRects().length === 1).slice(0, 40);
  const missed: string[] = [];
  for (const index of links.keys()) {
    const link = links[index % 2 ? links.length - Math.ceil(index / 2) : index / 2];
    link?.focus();
    // Safari scrolls a little later.
    for (let frame = 0; frame < 5; frame += 1) await new Promise(requestAnimationFrame);
    if (!window.isInView(link)) missed.push(link?.textContent ?? "");
  }
  return missed;
};

test("a link that gets the focus is in view", async (t) => {
  const tab = await openTab(t);
  const countLinks = (): number => document.querySelectorAll("[data-reader-text] article a[href]").length;
  const hasLinks = async ({ pages }: { pages: number }): Promise<boolean> =>
    pages > 2 && (await tab.run(countLinks)) > 5;
  if (!(await findChapter(tab, hasLinks))) return skip(t, "chapter with links");
  assert.deepEqual(await tab.run(findLinksOutOfView), []);
});

test("the text stands still below a mouse that selects words, and goes on when the mouse leaves it", async (t) => {
  const tab = await openTab(t);
  if (!(await findChapter(tab, ({ pages }) => pages > 3))) return skip(t, "chapter of several pages");
  await tab.press("ArrowRight");
  const findScroll = (): number => document.querySelector("[data-reader-view]")?.scrollLeft ?? 0;
  const before = await tab.run(findScroll);
  const { from, to } = await tab.run(findWords);
  await tab.drag(from, to, async () => {
    await pause(300);
    assert.equal(await tab.run(findScroll), before);
  });

  // The buttons beside the words would lie over the text, and a mouse that begins on selected words drags these.
  await tab.press("Escape");
  await tab.run(() => getSelection()?.removeAllRanges());
  const findRight = (): number => document.querySelector("[data-reader-view]")?.getBoundingClientRect().right ?? 0;
  const beside = { x: Math.min((await tab.run(findRight)) + 30, 1279), y: from.y };
  const isPast = (last: number): boolean => (document.querySelector("[data-reader-view]")?.scrollLeft ?? 0) > last + 50;
  await tab.drag(from, beside, () => tab.until(isPast, before));
  const showsSelected = (): boolean => {
    const { left, right } = document.querySelector("[data-reader-view]")?.getBoundingClientRect() ?? new DOMRect();
    const pages = (document.querySelector("[data-reader-view]")?.scrollLeft ?? 0) / window.pageStep();
    const lines = [...(getSelection()?.getRangeAt(0).getClientRects() ?? [])];
    const isWhole = Math.abs(pages - Math.round(pages)) < 0.01;
    return isWhole && lines.some((line) => line.left > left - 2 && line.left < right);
  };
  assert.equal(await tab.run(showsSelected), true);
});

/**
 * Lets the browser look for a word, as its own search does. Returns the matches that are out of view when it draws the
 * page. A busy browser can draw the last page a few times more, before it tells of a match or scrolls to it.
 */
const findUnseen = async (word: string): Promise<{ unseen: string[]; count: number }> => {
  const text = document.querySelector("[data-reader-text] article");
  const mostFrames = 60;
  const unseen: string[] = [];
  let count = 0;
  let isTold = false;
  getSelection()?.removeAllRanges();
  document.addEventListener("selectionchange", () => {
    isTold = true; // The reader listens for this as well, and hears it first.
  });
  let page = window.pageInView();
  while (count < 40) {
    isTold = false;
    if (!window.find(word)) break;
    const match = getSelection()?.getRangeAt(0);
    if (!match || !text?.contains(match.startContainer)) continue;
    count += 1;
    const before = page;
    let frame = 0;
    do {
      await new Promise(requestAnimationFrame);
      page = window.pageInView();
      frame += 1;
    } while (!window.isInView(match) && !isTold && page === before && frame < mostFrames);
    if (window.isInView(match)) continue;
    const words = match.startContainer.textContent?.slice(0, 40);
    unseen.push(`${count}: ${words}, but page ${page + 1} in frame ${frame}`);
  }
  return { unseen, count };
};

test("the page with the words that the browser has found is whole before the browser draws it", async (t) => {
  for (const width of [1280, 900]) {
    const tab = await openTab(t, width);
    if (!(await findChapter(tab, ({ pages }) => pages > 3))) return skip(t, "chapter of several pages");
    const word = await tab.run(findCommonWord);
    const { unseen, count } = await tab.run(findUnseen, word);
    t.diagnostic(`${width} px: ${word}, ${count} times`);
    assert.ok(count > 3, `${width} px: "${word}" was found only ${count} times`);
    assert.deepEqual(unseen, [], `${width} px, "${word}"`);
  }
});

/** Keeps the link that the Tab key leads to, if it stands on the page in view. Returns whether there is one. */
const findNextLink = (): boolean => {
  const here = document.activeElement;
  const isAfter = (part: Element): boolean =>
    here !== null && (here.compareDocumentPosition(part) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  const parts = document.querySelectorAll('[data-reader-text] :is(a[href], button, summary, [tabindex="0"])');
  const next = [...parts].find((part) => isAfter(part) && part.checkVisibility());
  window.found = next;
  return next?.localName === "a" && window.isInView(next);
};

const hasFocus = (): boolean => window.found !== undefined && document.activeElement === window.found;

test("the Tab key goes on from the page in view", async (t) => {
  const tab = await openTab(t);
  const countLinks = (): number => document.querySelectorAll("[data-reader-text] article a[href]").length;
  const hasLinks = async ({ pages }: { pages: number }): Promise<boolean> =>
    pages > 2 && (await tab.run(countLinks)) > 5;
  const chapter = await findChapter(tab, hasLinks);
  if (!chapter) return skip(t, "chapter with links");
  let count = 0;
  for (let page = 2; page <= chapter.pages; page += 1) {
    await tab.press("ArrowRight");
    if (!(await tab.run(findNextLink))) continue;
    count += 1;
    await tab.press("Tab");
    assert.equal(await tab.run(hasFocus), true, `page ${page}`);
    assert.equal((await tab.run(findPlace)).page, page);
  }
  t.diagnostic(`${count} of ${chapter.pages} pages have a link`);
  assert.ok(count > 0);
});

/** Keeps the first paragraph that begins in view and has nothing but words. Returns whether there is one. */
const findParagraph = (): boolean => {
  const paragraphs = [...document.querySelectorAll<HTMLElement>("[data-reader-text] .chapter-body p")];
  const isPlain = (each: HTMLElement): boolean => each.innerText.length > 30 && !each.querySelector("a, button, img");
  const found = paragraphs.find((each) => window.isInView(each) && isPlain(each));
  if (found) found.id = "next-paragraph";
  return found !== undefined;
};

test("words stay selected when the page is turned, and a click with the Shift key selects from there on", async (t) => {
  const tab = await openTab(t);
  const hasParagraph = async ({ pages }: { pages: number }): Promise<boolean> => {
    if (pages < 3) return false;
    await tab.press("ArrowRight");
    const isThere = await tab.run(findParagraph);
    await tab.press("ArrowLeft");
    return isThere;
  };
  if (!(await findChapter(tab, hasParagraph))) return skip(t, "chapter of several pages");
  const words = await selectWords(tab);
  await tab.press("ArrowRight");
  const findSelected = (): string => String(getSelection());
  assert.equal(await tab.run(findSelected), words);
  await tab.click("#next-paragraph", { shiftKey: true });
  // Firefox indents the words of a quote as soon as others after it are selected too.
  const selected = (await tab.run(findSelected)).trimStart();
  assert.ok(selected.startsWith(words) && selected.length > words.length + 20, selected.slice(0, 80));
  assert.equal((await tab.run(findPlace)).page, 2);
});

test("the focus comes back to its place in the text from a panel, a menu and a dialog", async (t) => {
  for (const [width, height] of [[1280, 800], [390, 844]] as const) {
    const tab = await openTab(t, width, height);
    if (!(await findChapter(tab, ({ pages }) => pages > 2))) return skip(t, "chapter of several pages");
    await tab.press("ArrowRight");
    const isInText = (): boolean => document.activeElement?.matches("[data-reader-text] article *") ?? false;
    await tab.run(() => {
      window.found = document.activeElement ?? undefined;
    });
    assert.equal(await tab.run(isInText), true);
    for (const key of ["c", "/", "m", "o", "?"] as const) {
      await tab.press(key);
      assert.equal(await tab.run(isInText), false, `${width} px, "${key}"`);
      await tab.press("Escape");
      await tab.until(hasFocus);
      assert.equal((await tab.run(findPlace)).page, 2, `${width} px, "${key}"`);
    }
  }
});

const NUMBER = "[data-reader-text] article .footnote-popover__btn";
const isThere = (selector: string): boolean => document.querySelector(selector) !== null;

/** Gives the focus to a button, and keeps it for hasFocus(). */
const focusButton = (selector: string): void => {
  const button = document.querySelector<HTMLElement>(selector);
  button?.focus();
  window.found = button ?? undefined;
};

test("the focus comes back from what opens over a menu or a footnote", async (t) => {
  const tab = await openTab(t);
  if (!(await findChapter(tab, () => tab.run(isThere, NUMBER)))) return skip(t, "chapter with a footnote");
  const isInPopover = (wanted: boolean): boolean =>
    Boolean(document.activeElement?.closest("#reader-menu, .footnote-popover")) === wanted;
  const openWith = async (opener: string): Promise<void> => {
    await tab.run(focusButton, opener);
    await tab.press("Enter");
    await tab.until(isInPopover, true);
  };

  for (const opener of ['[popovertarget="reader-menu"]', NUMBER]) {
    for (const key of ["o", "c", "/", "m", "?"] as const) {
      await openWith(opener);
      await tab.press(key);
      assert.equal(await tab.run(isInPopover, false), true, `${opener}, "${key}"`);
      await tab.press("Escape");
      await tab.until(hasFocus);
    }
  }
  await openWith('[popovertarget="reader-menu"]');
  await tab.click("#reader-menu [data-shortcuts-open]");
  await tab.until(isThere, "dialog[open]");
  await tab.press("Escape");
  await tab.until(hasFocus);
});

/** Gives the focus to what stands before a button, so that the Tab key leads to it, and keeps it for hasFocus(). */
const focusBefore = (selector: string): void => {
  const parts = [...document.querySelectorAll<HTMLElement>('a[href], button:enabled, summary, [tabindex="0"]')];
  const seen = parts.filter((part) => part.checkVisibility());
  const index = seen.findIndex((part) => part.matches(selector));
  seen[index - 1]?.focus();
  window.found = seen[index];
};

test("what opens has the ring of the focus after a key, and not after a click", async (t) => {
  const tab = await openTab(t);
  if (!(await findChapter(tab, () => true))) return skip(t, "book");
  const isInside = (id: string): boolean => Boolean(document.activeElement?.closest(`#${id}`));
  const findRing = (): string[] => {
    const focused = document.activeElement ?? document.body;
    return [getComputedStyle(focused).outlineStyle, focused.outerHTML.slice(0, 120)];
  };
  const expectRing = async (wanted: string, when: string): Promise<void> => {
    const [ring, focused] = await tab.run(findRing);
    assert.equal(ring, wanted, `${when}: ${focused}`);
  };
  for (const [button, id] of [
    ['[popovertarget="reader-menu"]', "reader-menu"],
    ['[popovertarget="reader-options"]', "reader-options"],
    ['.reader__bar [aria-controls="reader-contents"]', "reader-contents"],
  ] as const) {
    await tab.click(button);
    await tab.until(isInside, id);
    await expectRing("none", `${id} after a click`);
    await tab.press("Escape");
    // Safari 17 leaves the ring away while the last focus that no script has moved came from a click.
    await tab.run(focusBefore, button);
    await tab.press("Tab");
    assert.equal(await tab.run(hasFocus), true, button);
    await tab.press("Enter");
    await tab.until(isInside, id);
    await expectRing("solid", `${id} after a key`);
    await tab.press("Escape");
  }
});

test("Escape brings the focus back from the options and from a footnote when nothing in them has it", async (t) => {
  const tab = await openTab(t);
  if (!(await findChapter(tab, () => tab.run(isThere, NUMBER)))) return skip(t, "chapter with a footnote");
  // Chrome does this when a screen reader comes to plain words.
  const loseFocus = (): void => (document.activeElement as HTMLElement).blur();
  for (const [opener, key] of [["[data-reader-text] article [data-reader-here]", "o"], [NUMBER, "Enter"]] as const) {
    await tab.run(focusButton, opener);
    assert.equal(await tab.run(hasFocus), true, opener);
    await tab.press(key);
    await tab.until(() => document.activeElement?.closest(":popover-open") !== null);
    await tab.run(loseFocus);
    await tab.press("Escape");
    await tab.until(hasFocus);
  }
});

test("the focus goes to the words that the search has found, beside the text and over it", async (t) => {
  for (const [width, height] of [[1280, 800], [390, 844]] as const) {
    const tab = await openTab(t, width, height);
    if (!(await findChapter(tab, ({ pages }) => pages > 3))) return skip(t, "chapter of several pages");
    const word = await tab.run(findCommonWord);
    await tab.press("ArrowRight");
    await tab.press("/");
    await tab.type(word);
    await tab.until(() => document.querySelector(".reader__match") !== null);
    await tab.press("Enter");
    await tab.run(() => {
      const [match] = CSS.highlights.get("reader-match-current") ?? [];
      window.found = match instanceof Range ? match : undefined;
    });
    await tab.press("Escape"); // Over the text, the search has made way for the match.
    const isAtMatch = (): boolean =>
      window.found instanceof Range &&
      window.isInView(window.found) &&
      document.activeElement?.closest("article") !== null &&
      document.activeElement?.contains(window.found.startContainer) === true;
    assert.equal(await tab.run(isAtMatch), true, `${width} px, "${word}"`);
  }
});

test("a link keeps the focus when the letters get another size", async (t) => {
  const tab = await openTab(t);
  const focusLink = (): boolean => {
    const link = document.querySelector<HTMLElement>("[data-reader-text] article a[href]");
    link?.focus();
    return link !== null && document.activeElement === link;
  };
  if (!(await findChapter(tab, () => tab.run(focusLink)))) return skip(t, "chapter with a link");
  await tab.press("+");
  await tab.run(settle);
  assert.equal(await tab.run(() => document.activeElement?.matches("[data-reader-text] a[href]")), true);
});

expectNoProblems();
