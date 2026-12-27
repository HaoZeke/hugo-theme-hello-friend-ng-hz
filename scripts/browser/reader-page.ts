// What the tests of the reader share: the books of a site, and the questions that they ask the page of an open
// book. These tests fit any site with this theme. They run in Chrome, or in the engine that ENGINE names:
// firefox, or webkit, which is the one of Safari.

import assert from "node:assert/strict";
import { type TestContext, after, test } from "node:test";
import { type Point, startChrome } from "./chrome.ts";
import { type Tab, startEngine } from "./playwright.ts";
import { openSite } from "./site.ts";

declare global {
  interface Window {
    /** How far one page is from the next. The browser rounds the width of columns, so the boxes in them tell it. */
    pageStep(): number;
    /** The column that a box stands in, counted from the first page of the chapter. */
    columnOf(box: DOMRect): number;
    /** The page that is in view, or a fraction while the view stands between two pages. */
    pageInView(): number;
    /** Whether a place begins in the part of the window that shows a book. While that stands between two pages, none does. */
    isInView(place?: Range | Element | null): boolean;
    /** The letter that keepLetter() has found. */
    letter?: Range;
    /** Selects the next place with these words, as the search of the browser does. */
    find(words: string): boolean;
    /** What a test has found in the text, to look for it later. */
    found?: Range | Element;
  }
}

export const site = await openSite();
export const { ENGINE } = process.env;
const browser = ENGINE ? await startEngine(ENGINE, site.origin) : await startChrome(site.origin);
after(async () => {
  await browser.close();
  site.close();
});

/** Errors in the scripts, each with the test that has met it. */
const problems: string[] = [];

/** Opens a tab for a test. */
export async function openTab(t: TestContext, width = 1280, height = 800): Promise<Tab> {
  const tab = await browser.openTab();
  t.after(async () => {
    await tab.close();
    problems.push(...tab.problems.map((problem) => `${t.fullName}: ${problem}`));
  });
  await tab.resize(width, height);
  return tab;
}

/**
 * Expects that no script has failed. Node counts a test as skipped even when something fails after it, so this is
 * a test of its own, and the last one of its file.
 */
export function expectNoProblems(): void {
  test("no script has failed on the page of the reader", () => assert.deepEqual(problems, []));
}

export interface Book {
  /** What the address calls it. */
  name: string;
  title: string;
  /** The page with the posts of the series. */
  posts: string;
}

/** The books on the shelf of the site. */
async function findBooks(): Promise<Book[]> {
  const tab = await browser.openTab();
  await tab.go("/read/");
  const books = await tab.run(() =>
    [...document.querySelectorAll<HTMLElement>("[data-reader-book]")].map(({ dataset }) => ({
      name: dataset.readerBook ?? "",
      title: dataset.title ?? "",
      posts: dataset.posts ?? "",
    })),
  );
  await tab.close();
  return books;
}
export const books = await findBooks();

export async function openBook(tab: Tab, name: string): Promise<void> {
  await tab.go(`/read/?book=${encodeURIComponent(name)}`);
  await waitForBook(tab);
}

/** Waits for the book that the page opens, and gives the page what the tests need. */
export async function waitForBook(tab: Tab): Promise<void> {
  await tab.until(() => document.querySelector('[data-reader][data-state="open"]') !== null);
  await tab.run(settle);
  await tab.run(() => {
    const partOf = (name: string): Element => {
      const part = document.querySelector(`[data-reader-${name}]`);
      if (!part) throw new Error(`The page has no data-reader-${name}`);
      return part;
    };
    window.pageStep = () => {
      const { columnCount, columnGap } = getComputedStyle(partOf("text"));
      const boxes = [...(partOf("text").firstElementChild?.getClientRects() ?? [])];
      const [first] = boxes;
      const last = boxes.at(-1);
      if (!first || !last || boxes.length < 2) {
        return partOf("text").getBoundingClientRect().width + (Number.parseFloat(columnGap) || 0);
      }
      return ((last.left - first.left) / (boxes.length - 1)) * Number.parseInt(columnCount, 10);
    };
    window.columnOf = ({ left }) => {
      const view = partOf("view");
      const step = window.pageStep() / Number.parseInt(getComputedStyle(partOf("text")).columnCount, 10);
      return Math.floor((left - view.getBoundingClientRect().left + view.scrollLeft + 1) / step);
    };
    /** Whether a line begins in the part of a wide table that can be seen. */
    const isInTable = ({ left, top }: DOMRect, place: Range | Element): boolean => {
      const node = place instanceof Range ? place.startContainer : place;
      const element = node instanceof Element ? node : node.parentElement;
      const table = element?.closest(".table-scroll")?.getBoundingClientRect();
      if (!table) return true;
      return left > table.left - 2 && left < table.right && top > table.top - 2 && top < table.bottom;
    };
    window.pageInView = () => {
      const { scrollLeft } = partOf("view");
      const step = window.pageStep();
      const page = Math.round(scrollLeft / step);
      return Math.abs(scrollLeft - page * step) > 1 ? scrollLeft / step : page;
    };
    window.isInView = (place) => {
      const box = place?.getClientRects()[0];
      if (!place || !box || !isInTable(box, place) || !Number.isInteger(window.pageInView())) return false;
      const view = partOf("view").getBoundingClientRect();
      const middle = (box.top + box.bottom) / 2;
      const isBetweenBars =
        middle > partOf("bar").getBoundingClientRect().bottom && middle < partOf("foot").getBoundingClientRect().top;
      return isBetweenBars && box.left > view.left - 2 && box.left < view.right;
    };
  });
}

export interface Place {
  chapter: number;
  chapters: number;
  /** The page of the chapter, or 0 when the text scrolls. */
  page: number;
  pages: number;
}

/** Where the reader is. The line below the text says it. */
export const findPlace = (): Place => {
  const numbersIn = (part: string): number[] =>
    (document.querySelector(`.reader__place-${part}`)?.textContent?.match(/\d+/g) ?? []).map(Number);
  const [chapter = 0, chapters = 0] = numbersIn("chapter");
  const [page = 0, pages = 0] = numbersIn("page");
  return { chapter, chapters, page, pages };
};

/** Goes through all chapters until one is open that has what a test needs. */
export async function findChapter(
  tab: Tab,
  isWanted: (place: Place) => boolean | Promise<boolean>,
): Promise<(Place & Book) | undefined> {
  for (const book of books) {
    await openBook(tab, book.name);
    const { chapters } = await tab.run(findPlace);
    for (let chapter = 1; chapter <= chapters; chapter += 1) {
      const place = await tab.run(findPlace);
      if (await isWanted(place)) return { ...place, ...book };
      await tab.press("n");
      await tab.run(settle);
    }
  }
  return undefined;
}

/**
 * Waits until the fonts and formulas of a chapter have come, and all of its pictures if wanted, and its
 * pages have been counted. A formula stays as TeX when the site has no MathJax of its own.
 */
export const settle = async (withPictures = false): Promise<void> => {
  const frames = async (count: number): Promise<void> => {
    for (let frame = 0; frame < count; frame += 1) await new Promise(requestAnimationFrame);
  };
  const pictures = withPictures ? [...document.querySelectorAll<HTMLImageElement>("[data-reader-text] img")] : [];
  for (const picture of pictures) picture.loading = "eager";
  await Promise.all(pictures.map((picture) => picture.decode().catch(() => {})));
  const math = document.querySelector<HTMLTemplateElement>("template[data-reader-math]")?.content;
  if (math?.querySelector('#MathJax-script[src^="/"]')) {
    while (document.querySelector(".reader-tex:not(:has(mjx-container))")) await frames(1);
  }
  await frames(2); // The browser asks for the fonts of a text or a formula when it has that on the page.
  while (document.fonts.status === "loading") await frames(1); // Older versions of Safari are "ready" all the time.
  await frames(3);
};

/**
 * Keeps the first letter in view, to look for it later. Returns the text from there on. The label of
 * a code block does not count: the reader leaves it out, and a narrow window does not show all of them.
 */
export const keepLetter = (): string => {
  const texts = document.createTreeWalker(
    document.querySelector("[data-reader-text]") ?? document.body,
    NodeFilter.SHOW_TEXT,
  );
  while (texts.nextNode()) {
    const text = texts.currentNode as Text;
    if (text.parentElement?.closest(".code-block__header")) continue;
    for (const { index } of text.data.matchAll(/\S/g)) {
      const letter = document.createRange();
      letter.setStart(text, index);
      letter.setEnd(text, index + 1);
      if (!window.isInView(letter)) continue;
      window.letter = letter;
      return text.data.slice(index, index + 40);
    }
  }
  throw new Error("No text is in view");
};

/**
 * Opens what is folded away. Some browsers give it a place on a page also when nobody can see it, or call it visible
 * and tell a color that it does not have.
 */
export const openFolds = (): void => {
  for (const fold of document.querySelectorAll("details")) fold.open = true;
};

/** Lets the text scroll, and scrolls it a little. */
export async function scrollText(tab: Tab): Promise<void> {
  await tab.press("o");
  await tab.click('[name="flow"][value="scroll"]');
  await tab.press("Escape");
  await tab.run(() => window.scrollBy({ top: 1000, behavior: "instant" }));
  await tab.run(settle, true);
}

/** Moves the slider for the size of the letters. */
export const chooseSize = (size: number): void => {
  const slider = document.querySelector<HTMLInputElement>('[data-reader-form] [name="size"]');
  if (!slider) throw new Error("The size of the letters has no slider");
  slider.value = String(size);
  slider.dispatchEvent(new Event("input", { bubbles: true }));
};

/** Chooses something in the options that has a button for each value. */
export const chooseValue = (name: string, value: string): void => {
  const button = document.querySelector<HTMLInputElement>(`[data-reader-form] [name="${name}"][value="${value}"]`);
  if (!button) throw new Error(`The options have no ${value} for ${name}`);
  button.checked = true;
  button.dispatchEvent(new Event("input", { bubbles: true }));
};

/** The number of a footnote in a chapter. */
export const NUMBER = "[data-reader-text] article .footnote-popover__btn";

export const isThere = (selector: string): boolean => document.querySelector(selector) !== null;
export const isShown = (selector: string): boolean => document.querySelector(selector)?.checkVisibility() ?? false;

/** Gives the focus to a button, and keeps it for hasFocus(). */
export const focusButton = (selector: string): void => {
  const button = document.querySelector<HTMLElement>(selector);
  button?.focus();
  window.found = button ?? undefined;
};

/** Gives the focus to what stands before a button, so that the Tab key leads to it, and keeps it for hasFocus(). */
export const focusBefore = (selector: string): void => {
  const parts = [...document.querySelectorAll<HTMLElement>('a[href], button:enabled, summary, [tabindex="0"]')];
  const seen = parts.filter((part) => part.checkVisibility());
  const index = seen.findIndex((part) => part.matches(selector));
  seen[index - 1]?.focus();
  window.found = seen[index];
};

export const hasFocus = (): boolean => window.found !== undefined && document.activeElement === window.found;

/** Three words that stand side by side in view, and the points of the window where they begin and end. */
export const findWords = (): { words: string; from: Point; to: Point } => {
  const texts = document.createTreeWalker(
    document.querySelector("[data-reader-text] .chapter-body") ?? document.body,
    NodeFilter.SHOW_TEXT,
  );
  const range = document.createRange();
  while (texts.nextNode()) {
    const text = texts.currentNode as Text;
    if (!text.parentElement?.matches("p, li, dd")) continue;
    for (const { 0: words, index } of text.data.matchAll(/\S+ \S+ \S+/g)) {
      range.setStart(text, index);
      range.setEnd(text, index + words.length);
      const [box, ...others] = range.getClientRects();
      if (!box || others.length || !window.isInView(range)) continue;
      const y = (box.top + box.bottom) / 2;
      return { words, from: { x: box.left + 1, y }, to: { x: box.right - 1, y } };
    }
  }
  throw new Error("No three words stand side by side in view");
};

/** Turns pages until three words stand side by side in view. In a low window, a page can have a formula only. */
export async function turnToWords(tab: Tab): Promise<void> {
  for (let page = 0; page < 20; page += 1) {
    if (await tab.run(findWords).then(() => true, () => false)) return;
    await tab.press("ArrowRight");
    await tab.run(settle);
  }
}

/** The word that the paragraphs of a chapter have most often. */
export const findCommonWord = (): string => {
  const counts = new Map<string, number>();
  for (const { textContent } of document.querySelectorAll("[data-reader-text] p")) {
    for (const word of textContent?.toLowerCase().match(/\b[a-z]{5,}\b/g) ?? []) {
      counts.set(word, (counts.get(word) ?? 0) + 1);
    }
  }
  return [...counts].sort(([, a], [, b]) => b - a)[0]?.[0] ?? "";
};

/** Selects words in view with the mouse, and waits for the buttons beside them. */
export async function selectWords(tab: Tab): Promise<string> {
  const { words, from, to } = await tab.run(findWords);
  await tab.drag(from, to);
  await tab.until(isShown, "[data-reader-marker]");
  assert.equal(await tab.run(() => String(getSelection())), words);
  return words;
}

/** Gives the browser two voices, which start and never end. It has none where these tests run. */
export const addVoices = (): void => {
  const { lang } = document.documentElement;
  const voiceCalled = (name: string): SpeechSynthesisVoice => ({
    name,
    lang,
    voiceURI: name,
    localService: true,
    default: name === "Ada",
  });
  const voices = ["Ada", "Grace"].map(voiceCalled);
  SpeechSynthesis.prototype.getVoices = () => voices;
  SpeechSynthesis.prototype.speak = (utterance) => {
    utterance.dispatchEvent(new SpeechSynthesisEvent("start", { utterance }));
  };
  speechSynthesis.dispatchEvent(new Event("voiceschanged"));
};
