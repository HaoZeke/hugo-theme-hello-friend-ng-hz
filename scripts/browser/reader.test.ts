// The books of the series, read in the browser. Only a browser knows which line stands on which page,
// and where the text is after something has moved it. These tests fit any site with this theme. They
// run in Chrome, or in the engine that ENGINE names: firefox, or webkit, which is the one of Safari.

import assert from "node:assert/strict";
import { type TestContext, after, test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { type Point, startChrome } from "./chrome.ts";
import { type Tab, startEngine } from "./playwright.ts";
import { openSite, skip, without } from "./site.ts";
import { escapedTwice, joinedWords, lostTexts, strayMarks } from "./texts.ts";

declare global {
  interface Window {
    /** How far one page is from the next. The browser rounds the width of columns, so the boxes in them tell it. */
    pageStep(): number;
    /** The column that a box stands in, counted from the first page of the chapter. */
    columnOf(box: DOMRect): number;
    /** Whether a place begins in the part of the window that shows a book. While that stands between two pages, none does. */
    isInView(place?: Range | Element | null): boolean;
    /** The letter that keepLetter() has found. */
    letter?: Range;
  }
}

const site = await openSite();
const { ENGINE } = process.env;
const browser = ENGINE ? await startEngine(ENGINE, site.origin) : await startChrome(site.origin);
after(async () => {
  await browser.close();
  site.close();
});

/** Errors in the scripts, each with the test that has met it. */
const problems: string[] = [];

/** Opens a tab for a test. */
async function openTab(t: TestContext, width = 1280, height = 800): Promise<Tab> {
  const tab = await browser.openTab();
  t.after(async () => {
    await tab.close();
    problems.push(...tab.problems.map((problem) => `${t.fullName}: ${problem}`));
  });
  await tab.resize(width, height);
  return tab;
}

interface Book {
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
const books = await findBooks();

async function openBook(tab: Tab, name: string): Promise<void> {
  await tab.go(`/read/?book=${encodeURIComponent(name)}`);
  await waitForBook(tab);
}

/** Waits for the book that the page opens, and gives the page what the tests need. */
async function waitForBook(tab: Tab): Promise<void> {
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
        return partOf("view").getBoundingClientRect().width + (Number.parseFloat(columnGap) || 0);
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
    window.isInView = (place) => {
      const box = place?.getClientRects()[0];
      if (!place || !box || !isInTable(box, place)) return false;
      const { scrollLeft } = partOf("view");
      const view = partOf("view").getBoundingClientRect();
      const step = window.pageStep();
      if (Math.abs(scrollLeft - Math.round(scrollLeft / step) * step) > 1) return false;
      const middle = (box.top + box.bottom) / 2;
      const isBetweenBars =
        middle > partOf("bar").getBoundingClientRect().bottom && middle < partOf("foot").getBoundingClientRect().top;
      return isBetweenBars && box.left > view.left - 2 && box.left < view.right;
    };
  });
}

interface Place {
  chapter: number;
  chapters: number;
  /** The page of the chapter, or 0 when the text scrolls. */
  page: number;
  pages: number;
}

/** Where the reader is. The line below the text says it. */
const findPlace = (): Place => {
  const numbersIn = (part: string): number[] =>
    (document.querySelector(`.reader__place-${part}`)?.textContent?.match(/\d+/g) ?? []).map(Number);
  const [chapter = 0, chapters = 0] = numbersIn("chapter");
  const [page = 0, pages = 0] = numbersIn("page");
  return { chapter, chapters, page, pages };
};

const isOnPage = (page: number): boolean =>
  document.querySelector(".reader__place-page")?.textContent?.startsWith(`Page ${page} of `) ?? false;

const isAt = (place: string): boolean => document.querySelector("[data-reader-place]")?.textContent === place;

/** Goes through all chapters until one is open that has what a test needs. */
async function findChapter(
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
const settle = async (withPictures = false): Promise<void> => {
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
const keepLetter = (): string => {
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

/** Lets the text scroll, and scrolls it a little. */
async function scrollText(tab: Tab): Promise<void> {
  await tab.press("o");
  await tab.click('[name="flow"][value="scroll"]');
  await tab.press("Escape");
  await tab.run(() => window.scrollBy({ top: 1000, behavior: "instant" }));
  await tab.run(settle, true);
}

/** Finds the last heading in the contents of the book. Returns its ID in the text. */
const findLastEntry = (): string => {
  const link = [...document.querySelectorAll<HTMLAnchorElement>('#reader-contents a[href*="#"]')].at(-1);
  if (!link) return "";
  link.id = "last-entry";
  return decodeURIComponent(link.hash.slice(1));
};

const isAtHeading = (id: string): boolean =>
  document.activeElement?.id === id && window.isInView(document.activeElement);

/** The words in the titles on the shelf that are cut in two, although a row has room for as many letters. */
const findCutWords = (): string[] => {
  const range = document.createRange();
  return [...document.querySelectorAll(".reader-book__title")].flatMap(({ firstChild: title }) =>
    [...(title?.textContent ?? "").matchAll(/[\p{L}\p{N}]+/gu)]
      .filter(({ 0: word, index }) => {
        if (!title || word.length > 13) return false;
        range.setStart(title, index);
        range.setEnd(title, index + word.length);
        return range.getClientRects().length > 1;
      })
      .map(({ 0: word }) => word),
  );
};

test("the titles on the shelf are cut only between words", async (t) => {
  if (!books.length) return skip(t, "book to read");
  const writeLongWord = (): void => {
    for (const title of document.querySelectorAll(".reader-book__title")) title.textContent = "Documentation";
  };
  for (const width of [1280, 390, 320]) {
    const tab = await openTab(t, width);
    await tab.go("/read/");
    await tab.run(settle);
    assert.deepEqual(await tab.run(findCutWords), [], `${width} px`);
    await tab.run(writeLongWord);
    assert.deepEqual(await tab.run(findCutWords), [], `${width} px, with a long word`);
  }
});

/** The covers that have no picture, or not the sides of a book. */
const findBadCovers = async (covers: string): Promise<string[]> => {
  const findings: string[] = [];
  for (const cover of document.querySelectorAll(covers)) {
    const picture = cover.querySelector("img");
    if (picture) picture.loading = "eager";
    const hasCome = await picture?.decode().then(() => true, () => false);
    const { width, height } = cover.getBoundingClientRect();
    if (!hasCome || Math.abs(height / width - 1.5) > 0.01) findings.push(`${picture?.src}: ${width} x ${height}`);
  }
  return findings;
};

test("every book on the shelf has its cover, with its title below", async (t) => {
  if (!books.length) return skip(t, "book to read");
  for (const width of [1280, 390, 320]) {
    const tab = await openTab(t, width);
    await tab.go("/read/");
    if (!(await tab.run(() => document.querySelector(".reader-book__cover img") !== null))) return skip(t, "covers");
    assert.deepEqual(await tab.run(findBadCovers, ".reader-book__cover:has(img)"), [], `${width} px`);
    const hidden = await tab.run(() =>
      [...document.querySelectorAll(".reader-book__open:has(img)")].flatMap((book) => {
        const [cover, title] = [...book.children].map((part) => part.getBoundingClientRect());
        return cover && title && title.height > 0 && title.top >= cover.bottom ? [] : [book.textContent?.trim()];
      }),
    );
    assert.deepEqual(hidden, [], `${width} px`);
  }
});

test("the cover of a series is beside its posts, or beside its caption on a phone, and opens the book", async (t) => {
  const [book] = books;
  if (!book) return skip(t, "book to read");
  const tab = await openTab(t);
  await tab.go(book.posts);
  if (!(await tab.run(() => document.querySelector(".series-cover figcaption") !== null))) return skip(t, "covers");
  assert.deepEqual(await tab.run(findBadCovers, ".series-cover__book"), []);
  const findBoxes = (): Record<"title" | "cover" | "caption" | "posts", DOMRect> => {
    const boxOf = (part: string): DOMRect => {
      const element = document.querySelector(part);
      if (!element) throw new Error(`The page has no ${part}`);
      return element.getBoundingClientRect().toJSON();
    };
    const [title, cover] = [boxOf("h1"), boxOf(".series-cover__book")];
    return { title, cover, caption: boxOf(".series-cover figcaption"), posts: boxOf(".series-parts") };
  };
  const wide = await tab.run(findBoxes);
  assert.ok(wide.cover.left >= Math.max(wide.title.right, wide.posts.right), "the cover is beside the text");
  assert.ok(wide.caption.top >= wide.cover.bottom, "the caption is below the cover");
  await tab.resize(390, 844);
  const narrow = await tab.run(findBoxes);
  assert.ok(narrow.cover.top >= narrow.title.bottom, "the cover is below the title");
  assert.ok(narrow.cover.bottom <= narrow.posts.top, "the cover is above the posts");
  assert.ok(narrow.caption.left >= narrow.cover.right, "the caption is beside the cover");
  await tab.click(".series-cover__book");
  await waitForBook(tab);
});

test("a book opens from the shelf, and a post leads to its own chapter", async (t) => {
  const [book] = books;
  if (!book) return skip(t, "book to read");
  const tab = await openTab(t);
  await tab.go("/read/");
  await tab.click(".reader-book__cover");
  await waitForBook(tab);
  const textOf = (part: string): string => document.querySelector(`[data-reader-${part}]`)?.textContent?.trim() ?? "";
  assert.equal(await tab.run(textOf, "title"), book.title);
  assert.equal(await tab.run(() => window.isInView(document.querySelector("[data-reader-text] h1"))), true);
  const { chapter, page } = await tab.run(findPlace);
  assert.deepEqual([chapter, page], [1, 1]);

  const post = await site.postWith(/href="?[^\s">]*\/read\/\?book=/);
  if (!post) return skip(t, "post in a series");
  await tab.go(post);
  const title = await tab.run(() => document.querySelector("main h1")?.textContent?.trim());
  await tab.click('a[href*="/read/?book="]');
  await waitForBook(tab);
  assert.equal(await tab.run(textOf, "chapter"), title);
});

interface Look {
  width: number;
  height: number;
  /** The size of the letters when a chapter opens, in percent. */
  size: number;
  /** The size that the reader chooses then. */
  next?: number;
}

/**
 * A phone, a window with one column, one with two, the same with larger letters, a phone on its side with
 * larger letters and with the largest, a phone whose reader wants larger letters in every chapter, and a window
 * whose reader wants smaller ones.
 */
const LOOKS: Look[] = [
  { width: 390, height: 844, size: 100 },
  { width: 900, height: 800, size: 110 },
  { width: 1280, height: 800, size: 100 },
  { width: 1700, height: 800, size: 160 },
  { width: 844, height: 390, size: 140 },
  { width: 844, height: 390, size: 220 },
  { width: 390, height: 844, size: 100, next: 160 },
  { width: 1280, height: 800, size: 220, next: 100 },
];

/** Moves the slider for the size of the letters. */
const chooseSize = (size: number): void => {
  const slider = document.querySelector<HTMLInputElement>('[data-reader-form] [name="size"]');
  if (!slider) throw new Error("The size of the letters has no slider");
  slider.value = String(size);
  slider.dispatchEvent(new Event("input", { bubbles: true }));
};

/** Opens what is folded away. Some browsers give it a place on a page also when nobody can see it. */
const openFolds = (): void => {
  for (const fold of document.querySelectorAll<HTMLDetailsElement>("[data-reader-text] details")) fold.open = true;
};

/**
 * The lines and pictures that are not whole on one page, the headings that stand alone at the end of
 * a column, and the number of the last page that has something.
 */
const lookAtPages = (): { cut: string[]; alone: string[]; last: number } => {
  const view = document.querySelector("[data-reader-view]");
  const text = document.querySelector("[data-reader-text]");
  if (!view || !text) throw new Error("No book is open");
  const page = view.getBoundingClientRect();
  const { columnCount, columnGap } = getComputedStyle(text);
  const columns = Number.parseInt(columnCount, 10);
  const gap = Number.parseFloat(columnGap);
  const step = window.pageStep() / columns; // From one column to the next one.
  const leftOf = (box: DOMRect): number => box.left - page.left + view.scrollLeft;
  const columnOf = (box: DOMRect): number => Math.floor((leftOf(box) + 1) / step);

  const cut: string[] = [];
  let last = 0;
  const check = (box: DOMRect, name: string): void => {
    if (!box.width) return;
    const column = columnOf(box);
    last = Math.max(last, Math.floor(column / columns) + 1);
    const over = {
      right: leftOf(box) + box.width - ((column + 1) * step - gap),
      top: page.top - box.top,
      bottom: box.bottom - page.bottom,
    };
    // The letters of some fonts are a little higher than their line.
    const isWhole = over.right < 1 && Math.max(over.top, over.bottom) < 1 + box.height / 10;
    const sides = Object.entries(over).map(([side, pixels]) => `${side} ${pixels.toFixed(1)}`);
    if (!isWhole) cut.push(`${name} (${sides.join(", ")})`);
  };

  // What scrolls in a box of its own can be read there, also when it is higher than the page.
  const boxes = [...text.querySelectorAll("*")].filter((part) => /auto|scroll/.test(getComputedStyle(part).overflow));
  for (const part of [...boxes, ...text.querySelectorAll("img, svg, video, iframe")]) {
    if (boxes.some((box) => box !== part && box.contains(part))) continue;
    const { x, y, width, height } = part.getBoundingClientRect();
    // The box of a formula in the text has empty room at its edges, which reaches over those of the line.
    const room = part.matches(".is-wide") ? Number.parseFloat(getComputedStyle(part).paddingLeft) : 0;
    check(new DOMRect(x + room, y + room, width - 2 * room, height - 2 * room), part.outerHTML.slice(0, 80));
  }
  // A formula in the text can go on in the next line, as words do. Its letters and lines are what is seen
  // of it. It also has empty room, such as the one after an index, and a hidden copy of its text.
  const formulas = [...text.querySelectorAll("mjx-container")];
  for (const formula of formulas) {
    if (boxes.some((box) => box.contains(formula))) continue;
    const parts = formula.querySelectorAll("mjx-math :not(:has(*), mjx-break, mjx-mspace)");
    for (const part of parts) check(part.getBoundingClientRect(), formula.parentElement?.dataset.tex ?? "A formula");
  }
  const texts = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  while (texts.nextNode()) {
    const node = texts.currentNode as Text;
    const isRead = node.parentElement?.checkVisibility() && !node.parentElement.closest(".screen-reader-text");
    if (!isRead || [...boxes, ...formulas].some((box) => box.contains(node))) continue;
    // The spaces at the end of a line of code hang over its edge, where nobody sees them.
    const words = node.parentElement?.closest("pre") ? /\S+/g : /\S.*/gs;
    for (const { 0: part, index } of node.data.matchAll(words)) {
      range.setStart(node, index);
      range.setEnd(node, index + part.length);
      for (const box of range.getClientRects()) check(box, part.slice(0, 40));
    }
  }

  const HEADINGS = "h2, h3, h4, h5, h6, dt, summary, .chapter-header, .code-tabs__label, .table-caption";
  const ABOVE = `${HEADINGS}, .code-block__header, .alert__title, .alert-heading`;
  const BOXES = ".code-block, .highlight, pre, blockquote, .alert, .sidenote";
  const boxesOf = (node: Node): DOMRect[] => {
    range.selectNode(node);
    return [...range.getClientRects()].filter(({ width, height }) => width && height);
  };
  /** The first line or picture below a heading. Another heading does not count, nor does a button. */
  const firstBelow = (heading: Element): { box: DOMRect; parent: Element } | undefined => {
    const around = heading.parentElement ?? text;
    const nodes = document.createTreeWalker(around, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    nodes.currentNode = heading;
    for (let node = nodes.nextSibling(); node; node = nodes.nextNode()) {
      const parent = node.parentElement ?? text;
      const isWord = node instanceof Text && /\S/.test(node.data);
      const isPicture = node instanceof Element && node.matches("img, svg, video, iframe, mjx-container");
      if ((!isWord && !isPicture) || parent.closest(`${ABOVE}, button, .screen-reader-text`)) continue;
      const [box] = boxesOf(node);
      if (box) return { box, parent };
    }
    return undefined;
  };
  /** How much of a column a heading needs together with that. A copy which stands in no column tells. */
  const heightWithFirst = (heading: Element, end: Element): number => {
    // The title of a fold has its marker in a fold only, and can need another line for that.
    const copy = document.createElement(heading.matches("summary") ? "details" : "div");
    copy.setAttribute("open", "");
    copy.style.cssText = `position: absolute; inline-size: ${step - gap}px;`;
    // A box that begins with its title has its upper edge in the same column.
    let start = heading;
    while (!start.previousElementSibling && start.parentElement?.matches(BOXES)) start = start.parentElement;
    for (let part: Element | null = start; part; part = part.nextElementSibling) {
      copy.append(part.cloneNode(true));
      if (part.contains(end)) break;
    }
    start.parentElement?.append(copy);
    const first = firstBelow(copy.querySelector(ABOVE) ?? copy);
    let bottom = first?.box.bottom ?? Number.POSITIVE_INFINITY;
    // The first lines of a text are needed together. Firefox lets a column end below a single one.
    let block = first?.parent ?? copy;
    while (getComputedStyle(block).display.startsWith("inline")) block = block.parentElement ?? copy;
    const { orphans, lineHeight } = getComputedStyle(block);
    const line = Number.parseFloat(lineHeight);
    const lines = bottom + ((Number(orphans) || 1) - 1) * line;
    bottom = Math.max(bottom, Math.min(lines, block.getBoundingClientRect().bottom));
    // All of something is needed when it stays whole, and the lower edge of what ends with these lines. The
    // words in a box have such an edge in every column.
    for (let around = first?.parent ?? copy; around !== copy; around = around.parentElement ?? copy) {
      const { breakInside, paddingBottom, borderBottomWidth } = getComputedStyle(around);
      const end = around.getBoundingClientRect().bottom;
      if (breakInside === "avoid" || end < bottom + 0.9 * line) bottom = Math.max(bottom, end);
      else if (around.matches(BOXES)) {
        bottom += Number.parseFloat(paddingBottom) + Number.parseFloat(borderBottomWidth);
      }
    }
    const height = bottom - (copy.firstElementChild ?? copy).getBoundingClientRect().top;
    copy.remove();
    return height;
  };
  const alone: string[] = [];
  for (const heading of text.querySelectorAll(ABOVE)) {
    range.selectNodeContents(heading);
    const end = [...range.getClientRects()].filter(({ width, height }) => width && height).at(-1);
    const first = firstBelow(heading);
    if (!end || !first || columnOf(end) === columnOf(first.box)) continue;
    // A low page has no room for some of them together. A line is a few pixels higher than its letters.
    const room = Math.round(page.height - heightWithFirst(heading, first.parent));
    if (room > 10) alone.push(`${heading.textContent?.trim().slice(0, 40)}, with room for ${room} pixels`);
  }
  return { cut, alone, last };
};

for (const { name, title } of books) {
  // A long book with large pictures takes up to 2.5 GB in Firefox, for each look.
  test(`every line of "${title}" is whole on one page`, { concurrency: 3 }, async (t) => {
    const checkLook = async (t: TestContext, { width, height, size, next }: Look): Promise<void> => {
      const tab = await openTab(t, width, height);
      await tab.go("/read/");
      await tab.run((choices) => localStorage.setItem("hf-reader", choices), JSON.stringify({ size }));
      await openBook(tab, name);
      const { chapters } = await tab.run(findPlace);
      const findings: string[] = [];
      let count = 0;
      for (let chapter = 1; chapter <= chapters; chapter += 1) {
        await tab.run(settle, true);
        await tab.run(openFolds);
        await tab.run(settle, true);
        if (next) {
          await tab.run(chooseSize, next);
          await tab.run(settle);
        }
        const { pages } = await tab.run(findPlace);
        const { cut, alone, last } = await tab.run(lookAtPages);
        if (last !== pages) cut.push(`${pages} pages are counted, and page ${last} is the last one with text`);
        cut.push(...alone.map((heading) => `${heading} (alone at the end of a column)`));
        cut.push(...(await tab.run(strayMarks)).map((words) => `${words} (not beside each other)`));
        findings.push(...cut.map((line) => `chapter ${chapter}: ${line}`));
        count += pages;
        if (next) await tab.run(chooseSize, size);
        await tab.press("n");
      }
      t.diagnostic(`${count} pages`);
      assert.deepEqual(findings, []);
    };
    const checks = LOOKS.map((look) => {
      const { width, size, next } = look;
      return t.test(`${width} px, ${size} %${next ? `, then ${next} %` : ""}`, (t) => checkLook(t, look));
    });
    await Promise.all(checks);
  });
}

/** The first words of each text in a chapter, and the column that they stand in. */
const findColumns = (): [string, number][] => {
  const texts = document.createTreeWalker(
    document.querySelector("[data-reader-text]") ?? document.body,
    NodeFilter.SHOW_TEXT,
  );
  const range = document.createRange();
  const columns: [string, number][] = [];
  while (texts.nextNode()) {
    const { data, parentElement } = texts.currentNode as Text;
    if (!/\S/.test(data) || !parentElement?.checkVisibility()) continue;
    range.selectNodeContents(texts.currentNode);
    const box = [...range.getClientRects()].find(({ width }) => width > 0);
    if (box) columns.push([data.trim().slice(0, 40), window.columnOf(box)]);
  }
  return columns;
};

/** The window of a phone, and one that shows two columns. */
const WINDOWS = [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
];

/** Code of four to nine rows. */
const CODE = [4, 5, 6, 7, 8, 9]
  .map((rows) => `<div class="code-block" data-rows="${rows}"><pre><code>${"code\n".repeat(rows)}</code></pre></div>`)
  .join("");

/** Which boxes of a chapter have to be whole in one column. The styles tell it, by the size of the letters. */
const findWhole = (): string[] => {
  const boxes = document.querySelectorAll<HTMLElement>(
    "[data-reader-text] :is(figure, blockquote, .alert, .sidenote, .code-block)",
  );
  return [...boxes].map((box, index) => {
    const name = `${index}: ${box.localName}.${box.classList[0] ?? ""}, ${box.dataset.rows ?? "no"} rows`;
    return `${name}, ${getComputedStyle(box).breakInside}`;
  });
};

test("a chapter has the same pages whatever size its letters or the window had before", async (t) => {
  if (!books.length) return skip(t, "book to read");
  const checkWindow = async (width: number, height: number): Promise<void> => {
    const tab = await openTab(t, width, height);
    for (const { name, title } of books.slice(0, 2)) {
      await openBook(tab, name);
      // Whether code stays whole depends on the size of the letters. Nobody opens the fold.
      await tab.run(beginWith, `<details><summary>Code</summary>${CODE}</details>${CODE}`);
      await tab.run(moveDown, 0);
      const { chapters } = await tab.run(findPlace);
      for (let chapter = 1; chapter <= chapters; chapter += 1) {
        await tab.run(settle, true);
        const whole = await tab.run(findWhole);
        const columns = await tab.run(findColumns);
        const compare = async (change: string): Promise<void> => {
          const look = `${width} x ${height}, "${title}", chapter ${chapter}, after ${change}`;
          const others = (await tab.run(findWhole)).filter((box, index) => box !== whole[index]);
          assert.deepEqual(others.slice(0, 3), [], look);
          const moved = (await tab.run(findColumns)).filter(([, column], index) => column !== columns[index]?.[1]);
          assert.deepEqual(moved.slice(0, 3), [], look);
        };
        for (const size of [160, 220, 80]) {
          for (const next of [size, 100]) {
            await tab.run(chooseSize, next);
            await tab.run(settle);
          }
          await compare(`${size} %`);
        }
        await tab.resize(height, width);
        await tab.run(settle);
        await tab.resize(width, height);
        await tab.run(settle);
        await compare("a turn of the window");
        await tab.press("n");
      }
    }
  };
  await Promise.all([checkWindow(390, 844), checkWindow(844, 390), checkWindow(1280, 800)]);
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

/** Begins a chapter with this, and with an empty box above it. */
const beginWith = (markup: string): void => {
  const body = document.querySelector("[data-reader-text] .chapter-body");
  if (!body) throw new Error("The chapter has no body");
  body.insertAdjacentHTML("afterbegin", `<div id="empty"></div>${markup}`);
};

/** Repeats a sentence in the paragraph of a box until the box is this high, compared with a page. */
const fill = (box: string, sentence: string, share: number): void => {
  const element = document.querySelector(box);
  const page = document.querySelector("[data-reader-view]")?.clientHeight ?? 0;
  const heightOf = (part: Element): number =>
    [...part.getClientRects()].reduce((sum, { height }) => sum + height, 0);
  while (element && heightOf(element) < share * page) element.querySelector("p")?.append(sentence);
};

/** Makes the empty box this high, compared with a page, and lets the reader count the pages. */
const moveDown = (share: number): void => {
  const empty = document.querySelector<HTMLElement>("#empty");
  const page = document.querySelector("[data-reader-view]")?.clientHeight ?? 0;
  if (empty) empty.style.blockSize = `${share * page}px`;
  document.dispatchEvent(new Event("mathjax:typeset"));
};

test("a quote that is higher than a page begins below its heading, and stays there", async (t) => {
  for (const { width, height } of WINDOWS) {
    const tab = await openTab(t, width, height);
    if (!(await findChapter(tab, ({ pages }) => pages > 2))) return skip(t, "chapter of several pages");
    await tab.run(
      beginWith,
      '<h2>The heading</h2><div class="reader__room"></div><blockquote id="quote"><p></p></blockquote>',
    );
    await tab.run(fill, "#quote", "These are the words of a quote. ", 1.3);
    for (let share = 0; share < 1; share += 0.15) {
      const look = `${width} px, with ${share.toFixed(2)} of a page above the heading`;
      await tab.run(moveDown, share);
      const columns = await tab.run(findColumns);
      const columnOf = (words: string): number | undefined => columns.find(([text]) => text === words)?.[1];
      assert.equal(columnOf("These are the words of a quote."), columnOf("The heading"), look);
      await tab.run(moveDown, share); // Nothing moves when the pages are counted again.
      assert.deepEqual(await tab.run(findColumns), columns, look);
    }
  }
});

test("a picture stays with its caption when a heading above it goes to the next page", async (t) => {
  /** The columns that have some of the figure's picture or words. */
  const findFigure = (): number[] => {
    const figure = document.createRange();
    figure.selectNodeContents(document.querySelector("#figure") ?? document.body);
    const boxes = [...figure.getClientRects()].filter(({ width }) => width > 0);
    return [...new Set(boxes.map((box) => window.columnOf(box)))];
  };
  /** Makes the picture this high, compared with a page. */
  const sizePicture = (share: number): void => {
    const page = document.querySelector("[data-reader-view]")?.clientHeight ?? 0;
    const picture = document.querySelector<SVGElement>("#figure svg");
    if (picture) picture.style.cssText = `display: block; inline-size: 50%; block-size: ${share * page}px;`;
  };
  const caption = "<figcaption><p>The first line<br>The second line<br>The third line</p></figcaption>";
  const figure = `<figure id="figure"><svg viewBox="0 0 1 1"></svg>${caption}</figure>`;
  const checkWindow = async ({ width, height }: (typeof WINDOWS)[number]): Promise<void> => {
    const tab = await openTab(t, width, height);
    if (!(await findChapter(tab, ({ pages }) => pages > 2))) return skip(t, "chapter of several pages");
    await tab.run(beginWith, `<h2>A heading</h2><div id="text"><p></p></div>${figure}`);
    await tab.run(sizePicture, 0.8);
    // With the heading at the top of a page, two lines of the text go to the next one. That has room for the
    // picture below them, but not for the caption as well. The heading is there at most of these places.
    await tab.run(fill, "#text", "These are the words below it. ", 0.96);
    for (let share = 0.3; share < 0.75; share += 0.05) {
      await tab.run(moveDown, share);
      // A heading is measured anew for letters of another size, and can move all that comes after it.
      for (const size of [160, 100]) {
        await tab.run(chooseSize, size);
        await tab.run(settle);
      }
      const columns = await tab.run(findFigure);
      assert.equal(columns.length, 1, `${width} px, with ${share.toFixed(2)} of a page above the heading`);
    }
  };
  await Promise.all(WINDOWS.map(checkWindow));
});

test("a picture is in one piece, and with its caption when a page has room for both", async (t) => {
  /** Makes the picture half as high as a page, or so many pixels less. */
  const sizePicture = (less = 0): void => {
    const page = document.querySelector("[data-reader-view]")?.clientHeight ?? 0;
    const picture = document.querySelector<SVGElement>("#figure svg");
    if (picture) picture.style.cssText = `display: block; inline-size: 50%; block-size: ${page / 2 - less}px;`;
  };
  /** Puts a copy in the place of the figure. The browser does not know how high that is. */
  const renew = (): void => {
    const figure = document.querySelector("#figure");
    figure?.replaceWith(figure.cloneNode(true));
  };
  /** The columns with a part of the picture, and those with a part of the picture or of its caption. */
  const lookAtFigure = (): { picture: number[]; all: number[] } => {
    const columnsOf = (parts: Iterable<Element | Range>): number[] => {
      const boxes = [...parts].flatMap((part) => [...part.getClientRects()]).filter(({ width }) => width > 0);
      return [...new Set(boxes.map((box) => window.columnOf(box)))];
    };
    const caption = document.createRange();
    caption.selectNodeContents(document.querySelector("#figure p") ?? document.body);
    const pictures = document.querySelectorAll("#figure svg");
    return { picture: columnsOf(pictures), all: columnsOf([...pictures, caption]) };
  };
  for (const { width, height } of WINDOWS) {
    const tab = await openTab(t, width, height);
    if (!(await findChapter(tab, ({ pages }) => pages > 2))) return skip(t, "chapter of several pages");
    await tab.run(
      beginWith,
      '<figure id="figure"><svg viewBox="0 0 1 1"></svg><figcaption><p></p></figcaption></figure>',
    );
    await tab.run(sizePicture);
    await tab.run(fill, "#figure", "These are the words of a caption. ", 0.93);
    for (let share = 0; share < 1; share += 0.05) {
      await tab.run(renew);
      await tab.run(moveDown, share);
      const { all } = await tab.run(lookAtFigure);
      assert.equal(all.length, 1, `${width} px, with ${share.toFixed(2)} of a page above the picture`);
    }
    for (let share = 0; share < 1; share += 0.2) {
      const look = `${width} px, with ${share.toFixed(2)} of a page above the picture`;
      await tab.run(moveDown, share);
      for (const size of [160, 100]) {
        await tab.run(chooseSize, size);
        await tab.run(settle);
        // The browser lays the figure out once more for each of these sizes, and has to find the same place.
        for (const less of [0, 1, 2]) {
          await tab.run(sizePicture, less);
          const { picture, all } = await tab.run(lookAtFigure);
          assert.equal(picture.length, 1, `${look}, ${size} %, ${less} px less`);
          if (size === 100) assert.equal(all.length, 1, `${look}, ${less} px less, with its caption`);
        }
      }
    }
  }
});

test("the last letters of a line with code in it are not cut", async (t) => {
  /** Fills a chapter with code. Each paragraph begins a little further in, so a line ends at every place of it. */
  const writeCode = (): void => {
    const body = document.querySelector("[data-reader-text] .chapter-body");
    if (!body) throw new Error("The chapter has no body");
    const names = "<code>a_name</code>. ".repeat(9);
    body.innerHTML = `<p>${names}<code>/a/long/path/that/goes/on/in/the/next/line.txt</code></p>`.repeat(80);
    for (const [index, paragraph] of body.querySelectorAll("p").entries()) {
      paragraph.style.textIndent = `${1.5 * index}px`;
    }
  };
  const tab = await openTab(t, 390, 844);
  if (!(await findChapter(tab, ({ pages }) => pages > 2))) return skip(t, "chapter of several pages");
  await tab.run(writeCode);
  for (const size of [100, 160, 220]) {
    await tab.run(chooseSize, size);
    await tab.run(settle);
    const { cut } = await tab.run(lookAtPages);
    assert.deepEqual(cut.slice(0, 5), [], `${size} %, ${cut.length} lines`);
  }
});

test("a formula and the number of a footnote stay beside what belongs to them, whatever the width", async (t) => {
  const tab = await openTab(t);
  const hasBoth = (): boolean =>
    [".footnote-ref, .footnote-popover__btn", "mjx-container"].every(
      (part) => document.querySelector(`[data-reader-text] :is(${part})`) !== null,
    );
  const chapter = await findChapter(tab, () => tab.run(hasBoth));
  if (!chapter) return skip(t, "chapter with formulas and footnotes");
  t.diagnostic(`${chapter.title}, chapter ${chapter.chapter}`);
  const found: string[] = [];
  for (let width = 320; width <= 1280; width += 20) {
    await tab.resize(width, 800);
    await tab.run(settle);
    found.push(...(await tab.run(strayMarks)).map((words) => `${width} px: ${words}`));
  }
  assert.deepEqual(found, []);
});

test("the number of a footnote in a heading is whole at the top of a page", async (t) => {
  const NUMBER = "[data-reader-text] :is(h2, h3) :is(.footnote-ref, .footnote-popover__btn)";
  const tab = await openTab(t);
  const isThere = (part: string): boolean => document.querySelector(part) !== null;
  if (!(await findChapter(tab, () => tab.run(isThere, NUMBER)))) return skip(t, "heading with a footnote");
  /** Fills the page above the heading. Returns where each part of its number begins on the next page. */
  const measureNumber = (part: string): number[] => {
    const number = document.querySelector(part);
    const page = document.querySelector("[data-reader-view]")?.getBoundingClientRect();
    if (!number || !page) throw new Error("The chapter has no such heading");
    const room = document.createElement("div");
    room.style.blockSize = "1px";
    number.closest("h2, h3")?.before(room);
    // Too little for a line is left below it.
    room.style.blockSize = `${page.bottom - room.getBoundingClientRect().top - 2}px`;
    return [...number.getClientRects()].map(({ top }) => top - page.top);
  };
  const [top, ...others] = await tab.run(measureNumber, NUMBER);
  assert.deepEqual(others, [], "the number is in one piece");
  assert.ok(top !== undefined && top >= 0 && top < 10, `the number begins ${top} px below the edge of the page`);
});

test("a narrow page has a width for its column, without which Safari before 26.2 makes no pages", async (t) => {
  const [book] = books;
  if (!book) return skip(t, "book to read");
  const tab = await openTab(t, 390, 844);
  await openBook(tab, book.name);
  const { columnCount, columnWidth } = await tab.run(() => {
    const { columnCount, columnWidth } = getComputedStyle(document.querySelector("[data-reader-text]") ?? document.body);
    return { columnCount, columnWidth };
  });
  assert.equal(columnCount, "1");
  assert.notEqual(columnWidth, "auto");
});

/** The places in a chapter and the links to places in the book, each as the name of a chapter and an ID. */
const findLinks = (): { places: string[]; links: string[] } => {
  const chapterIn = (address: string): string => new URL(address).searchParams.get("chapter") ?? "";
  const here = chapterIn(location.href);
  const ids = [...document.querySelectorAll("[data-reader-text] [id]")].map(({ id }) => `${here}#${id}`);
  const links = document.querySelectorAll<HTMLAnchorElement>('.reader__body :is(a[href^="?book="], a[href^="#"])');
  return {
    places: [`${here}#`, ...ids],
    links: [...links].map(({ href, hash }) => `${chapterIn(href)}#${decodeURIComponent(hash.slice(1))}`),
  };
};

test("every link within a book leads to a place in it", async (t) => {
  if (!books.length) return skip(t, "book to read");
  const tab = await openTab(t);
  for (const { name, title } of books) {
    await openBook(tab, name);
    const { chapters } = await tab.run(findPlace);
    const places = new Set<string>();
    const links = new Set<string>();
    for (let chapter = 1; chapter <= chapters; chapter += 1) {
      const found = await tab.run(findLinks);
      for (const place of found.places) places.add(place);
      for (const link of found.links) links.add(link);
      await tab.press("n");
    }
    assert.deepEqual([...links].filter((link) => !places.has(link)), [], title);
    t.diagnostic(`${title}: ${links.size} links`);
  }
});

test("keys, the wheel, a finger and the buttons turn the pages, also from chapter to chapter", async (t) => {
  const tab = await openTab(t, 900);
  const start = await findChapter(tab, ({ chapter, chapters, pages }) => chapter < chapters && pages > 3);
  if (!start) return skip(t, "book with several chapters");
  const { chapter, chapters, pages } = start;
  const expectPage = async (page: number): Promise<void> =>
    assert.deepEqual(await tab.run(findPlace), { chapter, chapters, page, pages });

  await expectPage(1);
  await tab.press("ArrowRight");
  await expectPage(2);
  await tab.press(" ");
  await expectPage(3);
  await tab.press("PageUp");
  await expectPage(2);
  await tab.click("[data-reader-next]");
  await expectPage(3);
  await tab.click("[data-reader-back]");
  await expectPage(2);

  await tab.wheel("[data-reader-stage]", 120);
  await tab.until(isOnPage, 3);
  await pause(300); // The wheel has to rest before it turns another page.
  await tab.wheel("[data-reader-stage]", -120);
  await tab.until(isOnPage, 2);
  await tab.swipe({ x: 600, y: 400 }, -200);
  await tab.until(isOnPage, 3);
  await tab.swipe({ x: 300, y: 400 }, 200);
  await tab.until(isOnPage, 2);
  await tab.swipe({ x: 880, y: 400 }, 0); // A tap beside the text. Right after a swipe, it is no click for Chrome.
  await tab.until(isOnPage, 3);
  await tab.press("o");
  await tab.swipe({ x: 20, y: 400 }, 0); // This one closes the options, and does nothing else.
  await tab.until(() => document.querySelector(":popover-open") === null);
  await expectPage(3);

  await tab.press("Home");
  for (let page = 1; page <= pages; page += 1) {
    await expectPage(page);
    await tab.run(keepLetter); // Fails when the page has no text, or the view stands between two pages.
    await tab.press("ArrowRight");
  }
  const next = await tab.run(findPlace);
  assert.deepEqual([next.chapter, next.page], [chapter + 1, 1]);
  assert.equal(await tab.run(() => window.isInView(document.querySelector("[data-reader-text] h1"))), true);
  await tab.press("ArrowLeft");
  await expectPage(pages);
  await tab.press("Home");
  await tab.press("End");
  await expectPage(pages);
});

test("the first words in view stay there when the window, the letters or the flow change", async (t) => {
  const tab = await openTab(t);
  if (!(await findChapter(tab, ({ pages }) => pages > 4))) return skip(t, "chapter of several pages");
  for (let page = 1; page < 4; page += 1) await tab.press("ArrowRight");
  const words = await tab.run(keepLetter);
  const chooseFlow = (flow: string): Promise<void> =>
    tab.run((value) => document.querySelector<HTMLElement>(`[name="flow"][value="${value}"]`)?.click(), flow);
  const changes = {
    "on a phone": () => tab.resize(390, 844),
    "on a phone that lies on its side": () => tab.resize(844, 390),
    "in a wide window": () => tab.resize(1700, 900),
    "beside the contents": () => tab.press("c"),
    "in larger letters": () => tab.press("+"),
    "in a text that scrolls": () => chooseFlow("scroll"),
    "in pages again": () => chooseFlow("pages"),
  };
  for (const [name, change] of Object.entries(changes)) {
    await change();
    await tab.run(settle, true);
    assert.equal(await tab.run(() => window.isInView(window.letter)), true, `"${words}" ${name}`);
  }
});

test("a page is whole again after the browser has moved the text, to a place that it shows or to the focus", async (t) => {
  const tab = await openTab(t);
  if (!(await findChapter(tab, ({ pages }) => pages > 2))) return skip(t, "chapter of several pages");
  /** The last paragraph of the chapter that has a few words. */
  const findParagraph = (): void => {
    const paragraphs = [...document.querySelectorAll<HTMLElement>("[data-reader-text] p")];
    const last = paragraphs.filter((each) => each.checkVisibility() && each.innerText.length > 30).at(-1);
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

test("the contents lead to a heading, the Back button leads back, and the shelf knows the last place", async (t) => {
  const tab = await openTab(t);
  const book = await findChapter(tab, ({ pages }) => pages > 3);
  if (!book) return skip(t, "chapter of several pages");
  await tab.press("c");
  await tab.click("[data-reader-next]");
  const words = await tab.run(keepLetter);
  const place = await tab.run(() => document.querySelector("[data-reader-place]")?.textContent ?? "");

  const id = await tab.run(findLastEntry);
  if (!id) return skip(t, "heading in the contents of a book");
  await tab.click("#last-entry");
  await tab.until(isAtHeading, id);
  const isMarked = (): boolean => document.querySelector("#last-entry")?.getAttribute("aria-current") === "location";
  assert.equal(await tab.run(isMarked), true);
  assert.equal(await tab.run(isAt, place), false);

  await tab.back();
  await tab.until(isAt, place);
  assert.equal(await tab.run(keepLetter), words);

  await tab.press("c");
  await tab.press("ArrowRight");
  const last = await tab.run(keepLetter);
  await tab.go("/read/");
  const [first, progress = ""] = await tab.run(() => {
    const first = document.querySelector<HTMLElement>("[data-reader-book]");
    return [first?.dataset.readerBook, first?.querySelector("[data-reader-progress]:not([hidden])")?.textContent];
  });
  assert.equal(first, book.name);
  assert.match(progress ?? "", /^\d+ % read$/);
  await tab.click(".reader-book__cover");
  await waitForBook(tab);
  assert.equal(await tab.run(keepLetter), last);
});

test("a heading that the keyboard leads to is underlined, and the lines below it are not framed", async (t) => {
  const tab = await openTab(t);
  if (!(await findChapter(tab, ({ pages }) => pages > 3))) return skip(t, "chapter of several pages");
  await tab.press("c");
  const id = await tab.run(findLastEntry);
  if (!id) return skip(t, "heading in the contents of a book");
  await tab.run(() => document.querySelector<HTMLElement>("#last-entry")?.focus());
  await tab.press("Enter");
  await tab.until(isAtHeading, id);
  const marks = await tab.run(() => {
    const { outlineStyle, textDecorationLine } = getComputedStyle(document.activeElement ?? document.body);
    return { outlineStyle, textDecorationLine };
  });
  assert.deepEqual(marks, { outlineStyle: "none", textDecorationLine: "underline" });
});

test("what keeps a heading on the page of its text takes no room", async (t) => {
  const tab = await openTab(t);
  if (!(await findChapter(tab, ({ pages }) => pages > 2))) return skip(t, "chapter of several pages");
  /** Begins the chapter with a table. The caption is a paragraph, as in a book from Org. */
  const addTable = (): void => {
    document.querySelector("[data-reader-text] .chapter-body")?.insertAdjacentHTML(
      "afterbegin",
      `<div class="table-caption"><p>The caption</p></div>
       <div class="table-scroll"><table><tbody><tr><td>The table</td></tr></tbody></table></div>`,
    );
    document.dispatchEvent(new Event("mathjax:typeset")); // The pages are counted again then.
  };
  /** How far below its words the next element stands. It says nothing about one that begins another column. */
  const measureGaps = (): Record<string, number> => {
    const headings = document.querySelectorAll(
      "[data-reader-text] :is(h2, h3, h4, h5, h6, dt, summary, .code-tabs__label, .table-caption)",
    );
    const words = document.createRange();
    const gaps = [...headings].flatMap((heading, index): [string, number][] => {
      words.selectNodeContents(heading);
      const line = [...words.getClientRects()].filter(({ width }) => width).at(-1);
      const next = heading.nextElementSibling?.getClientRects()[0];
      if (!line || !next || next.left > line.right) return [];
      return [[`${index}: ${heading.textContent?.trim()}`, next.top - line.bottom]];
    });
    return Object.fromEntries(gaps);
  };
  const removeBoxes = (): void => {
    const headings = document.querySelectorAll<HTMLElement>("[data-reader-text] [style*='--below']:not(.reader__room)");
    for (const { style } of headings) style.setProperty("--below", "0px");
  };
  await tab.run(addTable);
  const kept = await tab.run(measureGaps);
  await tab.run(removeBoxes);
  const free = await tab.run(measureGaps);
  const both = Object.entries(kept).flatMap(([name, gap]) => (name in free ? [{ name, gap, other: free[name] }] : []));
  assert.ok(both.some(({ name }) => name.endsWith(": The caption")), "the caption and its table stand in one column");
  assert.deepEqual(both.filter(({ gap, other = 0 }) => Math.abs(gap - other) > 1), []);
});

test("the title of a fold stays in view when it moves because the reader opens or closes the fold", async (t) => {
  const tab = await openTab(t, 900);
  const countFolds = (): number => document.querySelectorAll("[data-reader-text] summary").length;
  if (!(await findChapter(tab, async () => (await tab.run(countFolds)) > 0))) return skip(t, "fold in a book");
  await tab.run(settle, true);
  /** Puts a fold at the end of its page, and shows its title. What it folds away has no room there. */
  const putAtEnd = (index: number): string => {
    const title = document.querySelectorAll<HTMLElement>("[data-reader-text] summary")[index];
    const fold = title?.closest("details");
    const page = document.querySelector("[data-reader-view]")?.getBoundingClientRect();
    if (!title || !fold || !page) throw new Error("The chapter has no such fold");
    // The empty element that keeps the start of a note in one column stays right before the note.
    const room = fold.previousElementSibling;
    const above = document.createElement("div");
    above.style.blockSize = "1px";
    (room?.matches(".reader__room") ? room : fold).before(above);
    title.focus();
    // The fold can begin at the end of the page before, with nothing in it. Its title is in the last part.
    const end = [...fold.getClientRects()].at(-1)?.bottom ?? page.bottom;
    // The empty element can be a pixel higher than the title.
    above.style.blockSize = `${Math.floor(page.bottom - end - 1)}px`;
    return title.innerText;
  };
  for (let index = (await tab.run(countFolds)) - 1; index >= 0; index -= 1) {
    const title = await tab.run(putAtEnd, index);
    await tab.run(settle);
    const { page } = await tab.run(findPlace);
    for (const next of [page + 1, page]) {
      await tab.press("Enter");
      await tab.run(settle);
      const isShown = await tab.run(() => window.isInView(document.activeElement));
      assert.deepEqual([(await tab.run(findPlace)).page, isShown], [next, true], title);
    }
  }
});

test("the book is still open at its page when the reader comes back from the posts", async (t) => {
  const tab = await openTab(t);
  const book = await findChapter(tab, ({ pages }) => pages > 2);
  if (!book) return skip(t, "chapter of several pages");
  await tab.press("ArrowRight");
  const words = await tab.run(keepLetter);
  await tab.go(book.posts);
  await tab.back();
  await waitForBook(tab);
  assert.equal(await tab.run(keepLetter), words);
  // A site that is online can have widgets for which the browser does not keep its pages.
  if (without) assert.deepEqual(tab.reloads, []);
});

/** The word that the paragraphs of a chapter have most often. */
const findCommonWord = (): string => {
  const counts = new Map<string, number>();
  for (const { textContent } of document.querySelectorAll("[data-reader-text] p")) {
    for (const word of textContent?.toLowerCase().match(/\b[a-z]{5,}\b/g) ?? []) {
      counts.set(word, (counts.get(word) ?? 0) + 1);
    }
  }
  return [...counts].sort(([, a], [, b]) => b - a)[0]?.[0] ?? "";
};

test("the search marks its matches in the text, and leads from one to the next", async (t) => {
  const tab = await openTab(t);
  if (!(await findChapter(tab, ({ pages }) => pages > 2))) return skip(t, "chapter of several pages");
  const word = await tab.run(findCommonWord);
  await tab.press("/");
  assert.equal(await tab.run(() => document.activeElement?.matches("[data-reader-query]")), true);
  await tab.type(word);
  await tab.until(() => document.querySelector(".reader__match") !== null);
  const marks = await tab.run(() => [...(CSS.highlights.get("reader-match") ?? [])].map(String));
  t.diagnostic(`${word}: ${marks.length} in this chapter`);
  assert.ok(marks.length > 1);
  assert.deepEqual(marks.filter((mark) => mark.toLowerCase() !== word), []);

  const isMatchInView = (): boolean => {
    const [current] = CSS.highlights.get("reader-match-current") ?? [];
    return current instanceof Range && window.isInView(current);
  };
  for (let match = 1; match <= 5; match += 1) {
    await tab.press("Enter");
    assert.equal(await tab.run(isMatchInView), true, `match ${match}`);
  }
  await tab.press("Escape");
  assert.equal(await tab.run(() => CSS.highlights.get("reader-match")?.size), 0);
  assert.equal(await tab.run(() => document.activeElement?.getAttribute("aria-controls")), "reader-search");
});

/** The first words of a cell that a table hides because it is too wide for the page, or nothing. */
const findHiddenWords = (): string => {
  const cells = document.querySelectorAll<HTMLElement>("[data-reader-text] :is(td, th):last-child");
  const hidden = [...cells].filter((cell) => {
    const table = cell.closest(".table-scroll");
    return table && cell.offsetLeft > table.clientWidth; // Older versions of Safari have no box for a hidden cell.
  });
  const texts = hidden.map(({ textContent }) => (textContent ?? "").trim().split(/\s+/).slice(0, 3).join(" "));
  return texts.reduce((longest, next) => (next.length > longest.length ? next : longest), "");
};

test("the search shows a word that a wide table hides", async (t) => {
  const tab = await openTab(t, 390, 844);
  if (!(await findChapter(tab, async () => (await tab.run(findHiddenWords)) !== ""))) return skip(t, "wide table");
  const words = await tab.run(findHiddenWords);
  await tab.press("/");
  await tab.type(words);
  await tab.until(() => document.querySelector(".reader__match") !== null);
  /** Undefined until the search has come to the table. The words can stand somewhere else as well. */
  const isInView = (): boolean | undefined => {
    const [match] = [...(CSS.highlights.get("reader-match-current") ?? [])] as Range[];
    return match?.startContainer.parentElement?.closest(".table-scroll") ? window.isInView(match) : undefined;
  };
  let found: boolean | undefined;
  for (let match = 0; match < 20 && found === undefined; match += 1) {
    if (match) await tab.press("/"); // On a phone, the search has made way for the match before.
    await tab.press("Enter");
    await tab.run(settle);
    found = await tab.run(isInView);
  }
  assert.equal(found, true, words);
});

/** Three words that stand side by side in view, and the points of the window where they begin and end. */
const findWords = (): { words: string; from: Point; to: Point } => {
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

/** Selects words in view with the mouse, and waits for the buttons beside them. */
async function selectWords(tab: Tab): Promise<string> {
  const { words, from, to } = await tab.run(findWords);
  await tab.drag(from, to);
  await tab.until(() => document.querySelector("[data-reader-marker]")?.checkVisibility() ?? false);
  assert.equal(await tab.run(() => String(getSelection())), words);
  return words;
}

/** Whether the buttons beside the selected words are whole in the window, and leave the words free. */
const areButtonsFree = (): boolean => {
  const buttons = document.querySelector("[data-reader-marker]")?.getBoundingClientRect();
  const words = getSelection()?.getRangeAt(0).getBoundingClientRect();
  if (!buttons || !words) return false;
  const isInWindow =
    buttons.left >= 0 && buttons.top >= 0 && buttons.right <= innerWidth && buttons.bottom <= innerHeight;
  return isInWindow && (buttons.top >= words.bottom || buttons.bottom <= words.top);
};

/** The highlighted words of a chapter that have this color, and whether the first of them are in view. */
const findHighlights = (name: string): { words: string[]; isInView: boolean } => {
  const ranges = [...(CSS.highlights.get(name) ?? [])] as Range[];
  return { words: ranges.map(String), isInView: window.isInView(ranges[0]) };
};

test("selected words can be highlighted, and have their color at the next visit", async (t) => {
  for (const isScrolled of [false, true]) {
    const tab = await openTab(t);
    const book = await findChapter(tab, ({ pages }) => pages > 3);
    if (!book) return skip(t, "chapter of several pages");
    if (isScrolled) await scrollText(tab);
    else await tab.press("ArrowRight");
    const words = await selectWords(tab);
    assert.equal(await tab.run(areButtonsFree), true);
    await tab.click("[data-reader-highlight]");
    const wanted = { words: [words], isInView: true };
    assert.deepEqual(await tab.run(findHighlights, "reader-mark"), wanted);
    assert.equal(await tab.run(() => document.querySelector("[data-reader-marker]")?.checkVisibility()), false);

    await openBook(tab, book.name);
    assert.deepEqual(await tab.run(findHighlights, "reader-mark"), wanted);
  }
});

test("the words stay in view while the reader writes about them, and the list leads back to them", async (t) => {
  for (const width of [1280, 390]) {
    const tab = await openTab(t, width);
    const book = await findChapter(tab, ({ chapter, chapters, pages }) => chapter < chapters && pages > 3);
    if (!book) return skip(t, "book with several chapters");
    await tab.press("ArrowRight");
    await tab.press("ArrowRight");
    const words = await selectWords(tab);
    await tab.press("a");
    await tab.type("I have read this.");
    await tab.run(settle);
    const wanted = { words: [words], isInView: true };
    assert.deepEqual(await tab.run(findHighlights, "reader-note"), wanted, `${width} px, beside or below the notes`);
    await tab.press("Escape");
    await tab.run(settle);
    assert.deepEqual(await tab.run(findHighlights, "reader-note"), wanted, `${width} px, without them`);
    assert.equal(await tab.run(() => document.querySelector("#reader-notes")?.checkVisibility()), false);

    await tab.press("n");
    assert.equal((await tab.run(findPlace)).chapter, book.chapter + 1);
    const next = await tab.run(() => document.querySelector("[data-reader-chapter]")?.textContent ?? "");
    await tab.press("m");
    const notes = await tab.run(() => [...document.querySelectorAll("textarea")].map(({ value }) => value));
    assert.deepEqual(notes, ["I have read this."]);
    await tab.click(".reader__mark .reader__match");
    await tab.run(settle);
    assert.deepEqual(await tab.run(findHighlights, "reader-note"), wanted, `${width} px, from the list`);
    await tab.back();
    await tab.until((title) => document.querySelector("[data-reader-chapter]")?.textContent === title, next);
  }
});

test("a bookmark belongs to its page, and leads back to it", async (t) => {
  const tab = await openTab(t);
  if (!(await findChapter(tab, ({ pages }) => pages > 3))) return skip(t, "chapter of several pages");
  const isBookmarked = (): boolean =>
    document.querySelector("[data-reader-bookmark]")?.getAttribute("aria-pressed") === "true";
  await tab.press("ArrowRight");
  const words = await tab.run(keepLetter);
  assert.equal(await tab.run(isBookmarked), false);
  await tab.press("b");
  assert.equal(await tab.run(isBookmarked), true);
  await tab.press("ArrowRight");
  assert.equal(await tab.run(isBookmarked), false);

  await tab.press("m");
  await tab.click(".reader__mark .reader__match");
  await tab.run(settle);
  assert.equal(await tab.run(() => window.isInView(window.letter)), true, `"${words}" beside the notes`);
  assert.equal(await tab.run(isBookmarked), true);
  await tab.press("m");
  await tab.run(settle);
  assert.equal(await tab.run(() => window.isInView(window.letter)), true, `"${words}" without them`);
  assert.equal(await tab.run(isBookmarked), true);
});

/** Opens the notes, and what takes them to another device. */
async function openTransfer(tab: Tab): Promise<void> {
  await tab.press("m");
  await tab.click(".reader__transfer summary");
}

/** Opens a file with notes, and waits until the page says what has come of it. */
async function openNotesFile(tab: Tab, path: string): Promise<string> {
  await openTransfer(tab);
  await tab.chooseFile("[data-reader-open]", path);
  await tab.until(() => Boolean(document.querySelector("[data-reader-filed]")?.textContent));
  return tab.run(() => document.querySelector("[data-reader-filed]")?.textContent ?? "");
}

/** Whether an element is in the part of the notes that can be seen. */
const isInNotes = (selector: string): boolean => {
  const box = document.querySelector(selector)?.getBoundingClientRect();
  const notes = document.querySelector("#reader-notes")?.getBoundingClientRect();
  return Boolean(box?.height && notes && box.top >= notes.top && box.bottom <= notes.bottom);
};

/** Whether these words begin in view, at one of the places where the chapter has them. */
const areInView = (words: string): boolean => {
  const texts = document.createTreeWalker(
    document.querySelector("[data-reader-text]") ?? document.body,
    NodeFilter.SHOW_TEXT,
  );
  const letter = document.createRange();
  while (texts.nextNode()) {
    const { data } = texts.currentNode as Text;
    for (let at = data.indexOf(words); at >= 0; at = data.indexOf(words, at + 1)) {
      letter.setStart(texts.currentNode, at);
      letter.setEnd(texts.currentNode, at + 1);
      if (window.isInView(letter)) return true;
    }
  }
  return false;
};

test("the notes and the place in a book go to another device in a file", async (t) => {
  const here = await openTab(t);
  const book = await findChapter(here, ({ pages }) => pages > 3);
  if (!book) return skip(t, "chapter of several pages");
  await here.press("ArrowRight");
  const words = await selectWords(here);
  await here.press("a");
  await here.type("I have read this.");
  await here.press("Escape");
  await here.press("ArrowRight");
  await here.press("b");
  const place = await here.run(keepLetter);
  await openTransfer(here);
  const { name, path } = await here.download("[data-reader-save]");
  assert.match(name, /\.annotations$/);

  for (const [width, height] of [[1280, 800], [667, 375]] as const) {
    const there = await openTab(t, width, height);
    await openBook(there, book.name);
    assert.equal(await openNotesFile(there, path), "2 marks added.");
    await there.until(isInNotes, "[data-reader-there]");
    const notes = await there.run(() => [...document.querySelectorAll("textarea")].map(({ value }) => value));
    assert.deepEqual(notes, ["I have read this.", ""]);
    await there.click("[data-reader-there]");
    await there.run(settle);
    assert.equal((await there.run(findPlace)).chapter, book.chapter);
    assert.equal(await there.run(areInView, place), true, `"${place}" at ${width} px`);
    assert.deepEqual((await there.run(findHighlights, "reader-note")).words, [words]);
    assert.deepEqual(there.questions, []);
  }

  const other = books.find((each) => each.name !== book.name);
  if (!other) return;
  const elsewhere = await openTab(t);
  await openBook(elsewhere, other.name);
  assert.match(await openNotesFile(elsewhere, path), /^2 marks added\./);
  assert.equal(elsewhere.questions.length, 1);
  assert.ok(elsewhere.questions[0]?.includes(book.title), elsewhere.questions[0]);
});

/** Gives the browser two voices, which start and never end. It has none where these tests run. */
const addVoices = (): void => {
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

/**
 * Lets a voice say everything from the page in view to the end of the book, as fast as the page can
 * follow. Returns how many sentences that are, and which of them began or ended out of view.
 */
const sayAll = async (): Promise<{ count: number; hidden: string[] }> => {
  const spoken: SpeechSynthesisUtterance[] = [];
  SpeechSynthesis.prototype.speak = (utterance) => void spoken.push(utterance);
  document.querySelector<HTMLElement>("[data-reader-aloud]")?.click();
  const view = document.querySelector("[data-reader-view]");
  const placeOfView = (): string => `${view?.scrollLeft} ${window.scrollY}`;
  const isShown = (name: string): boolean => {
    const [part] = [...(CSS.highlights.get(name) ?? [])] as Range[];
    return window.isInView(part);
  };
  /**
   * Waits until the browser is about to draw the page. What a frame calls runs before that: formulas can
   * have moved the text then, and the reader puts it back when the page has its new size.
   */
  const drawn = (): Promise<void> =>
    new Promise((resolve) => {
      const sizes = new ResizeObserver(() => {
        sizes.disconnect();
        resolve();
      });
      sizes.observe(document.body);
    });

  const hidden: string[] = [];
  let place = placeOfView();
  const finish = async (utterance: SpeechSynthesisUtterance): Promise<void> => {
    const { text } = utterance;
    const say = (type: string, more: Partial<SpeechSynthesisEventInit> = {}): void =>
      void utterance.dispatchEvent(new SpeechSynthesisEvent(type, { utterance, ...more }));
    say("start");
    if (!isShown("reader-spoken")) hidden.push(`the start of "${text}"`);
    const lastWord = text.search(/\S+$/);
    say("boundary", { name: "word", charIndex: lastWord, charLength: text.length - lastWord });
    if (place !== placeOfView()) {
      place = placeOfView();
      // The browser tells the page that it has moved with the next frame.
      for (let frame = 0; frame < 2; frame += 1) await new Promise(requestAnimationFrame);
      await drawn();
    }
    if (!isShown("reader-spoken-word")) hidden.push(`the end of "${text}"`);
    say("end");
  };
  let count = 0;
  for (let next = spoken.shift(); next; next = spoken.shift()) {
    count += 1;
    await finish(next);
  }
  return { count, hidden };
};

test("a voice reads every book to its end, and the page shows what it says", async (t) => {
  if (!books.length) return skip(t, "book to read");
  const listen = async (width: number, flow: "pages" | "scroll"): Promise<string[]> => {
    const tab = await openTab(t, width);
    await tab.go("/read/");
    await tab.run((choices) => localStorage.setItem("hf-reader", choices), JSON.stringify({ flow }));
    const findings: string[] = [];
    for (const { name, title } of books) {
      await openBook(tab, name);
      await tab.run(addVoices);
      const { count, hidden } = await tab.run(sayAll);
      const { chapter, chapters } = await tab.run(findPlace);
      if (chapter !== chapters || count <= chapters) hidden.push(`the end is chapter ${chapter} after ${count} sentences`);
      findings.push(...hidden.map((words) => `${width} px, ${flow}, ${title}: ${words}`));
      t.diagnostic(`${width} px, ${flow}, ${title}: ${count} sentences`);
    }
    return findings;
  };
  const findings = await Promise.all([listen(1280, "pages"), listen(390, "pages"), listen(390, "scroll")]);
  assert.deepEqual(findings.flat(), []);
});

test("on a phone, the menu opens the controls of the voice, and the sentence stays in view above them", async (t) => {
  const [book] = books;
  if (!book) return skip(t, "book to read");
  const tab = await openTab(t, 390, 844);
  await openBook(tab, book.name);
  await tab.run(addVoices);
  await tab.press("ArrowRight");
  await tab.click('[popovertarget="reader-menu"]');
  await tab.click("#reader-menu [data-reader-aloud]");
  assert.equal(await tab.run(() => document.activeElement?.matches("[data-reader-play]")), true);
  await tab.run(settle);
  assert.equal((await tab.run(findHighlights, "reader-spoken")).isInView, true);
  await tab.click("[data-reader-stop]");
  assert.equal(await tab.run(() => document.querySelector("[data-reader-voice]")?.checkVisibility()), false);
  assert.deepEqual((await tab.run(findHighlights, "reader-spoken")).words, []);
});

/** The controls around the text that are not whole in the window, too small for a finger, or lie over another one. */
const findMisplaced = (): string[] => {
  const controls = [...document.querySelectorAll(".reader__tool, .reader__voice :is(select, .reader__close)")];
  const tools = controls
    .filter((control) => control.checkVisibility())
    .map((control) => ({
      name: control.getAttribute("aria-label") ?? control.textContent?.trim() ?? "",
      box: control.getBoundingClientRect(),
    }));
  const isOver = (one: DOMRect, other: DOMRect): boolean =>
    one.left < other.right - 1 && one.right > other.left + 1 && one.top < other.bottom - 1 && one.bottom > other.top + 1;
  return tools
    .filter(({ box }, index) => {
      const isWhole = box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight;
      const isLarge = Math.min(box.width, box.height) >= 43.5;
      return !isWhole || !isLarge || tools.slice(0, index).some((other) => isOver(box, other.box));
    })
    .map(({ name }) => name);
};

/** Whether the line below the text has room for the chapter and the page. */
const isPlaceWhole = (): boolean => {
  const chapter = document.querySelector("[data-reader-place] > :first-child");
  return chapter !== null && chapter.scrollWidth <= chapter.clientWidth + 1;
};

test("the controls around the text, and the line below it, have room in a window of every size", async (t) => {
  const [book] = books;
  if (!book) return skip(t, "book to read");
  const tab = await openTab(t);
  await openBook(tab, book.name);
  await tab.run(addVoices);
  for (const look of ["silent", "with a voice"]) {
    for (const width of [1700, 1280, 1000, 844, 768, 480, 390, 360, 320]) {
      await tab.resize(width, width === 844 ? 390 : 800); // A phone that lies on its side.
      await tab.run(settle);
      assert.deepEqual(await tab.run(findMisplaced), [], `${width} px, ${look}`);
      assert.equal(await tab.run(isPlaceWhole), true, `${width} px, ${look}, the line below the text`);
    }
    await tab.press("r");
  }
});

test("a chapter has the citation of its post", async (t) => {
  const [book] = books;
  if (!book) return skip(t, "book to read");
  const tab = await openTab(t);
  await openBook(tab, book.name);
  if (!(await tab.run(() => document.querySelector("[data-reader-cite]") !== null))) return skip(t, "citation");
  await tab.click('[popovertarget="reader-menu"]');
  await tab.click("[data-reader-cite-open]");
  await tab.until(() => document.querySelector("[data-reader-cite] .cite-this-page__copy")?.checkVisibility() ?? false);
  const { bibtex, file, path } = await tab.run(() => ({
    bibtex: document.querySelector("[data-reader-cite] .cite-this-page__bibtex")?.textContent ?? "",
    file: document.querySelector<HTMLAnchorElement>("[data-reader-cite] .cite-this-page__file")?.href ?? "",
    path: document.querySelector<HTMLAnchorElement>("[data-reader-text] .chapter-meta a")?.pathname ?? "none",
  }));
  assert.match(bibtex, /^@online\{/);
  assert.ok(bibtex.includes(path), `${bibtex} does not name ${path}`);
  // The address of the file holds the same entry for other programs. Hugo writes the shorter one of its two notations.
  const address = (await (await fetch(file)).text()).split("\r\n").find((line) => line.startsWith("UR  - "));
  assert.equal(address?.slice(6), /^ {2}url = \{(.*)\},$/m.exec(bibtex)?.[1]);

  await tab.press("Escape");
  await tab.until(() => document.querySelector("dialog[open]") === null);
  assert.equal(await tab.run(() => document.activeElement?.getAttribute("popovertarget")), "reader-menu");
});

test("a footnote opens beside its number, and closes when the reader turns the page", async (t) => {
  const tab = await openTab(t);
  const number = ".footnote-popover__btn";
  const book = await findChapter(tab, () => tab.run((wanted) => document.querySelector(wanted) !== null, number));
  if (!book) return skip(t, "book with footnotes");
  await tab.run((wanted) => document.querySelector<HTMLElement>(wanted)?.focus(), number);
  await tab.until((wanted) => window.isInView(document.querySelector(wanted)), number);
  await tab.click(number);
  await tab.until(() => {
    const note = document.querySelector(":popover-open")?.getBoundingClientRect();
    return note !== undefined && note.left >= 0 && note.top > 0 && note.right <= innerWidth && note.bottom <= innerHeight;
  });
  const place = await tab.run(findPlace);
  await tab.click("[data-reader-next]");
  assert.equal(await tab.run(() => document.querySelector(":popover-open") === null), true);
  assert.notDeepEqual(await tab.run(findPlace), place);
});

test("on a phone, the contents lie over the text until the reader chooses a place or taps beside them", async (t) => {
  const tab = await openTab(t, 390, 844);
  if (!(await findChapter(tab, ({ pages }) => pages > 2))) return skip(t, "chapter of several pages");
  const id = await tab.run(findLastEntry);
  if (!id) return skip(t, "heading in the contents of a book");
  const isCovered = (wanted: boolean): boolean =>
    document.querySelector("#reader-contents")?.checkVisibility() === wanted &&
    document.querySelector<HTMLElement>("[data-reader-stage]")?.inert === wanted;

  const button = '[aria-controls="reader-contents"]';
  await tab.click(button);
  assert.equal(await tab.run(isCovered, true), true);
  await tab.swipe({ x: 380, y: 400 }, 0);
  await tab.until(isCovered, false);
  await tab.click(button);
  await tab.click("#last-entry");
  await tab.until(isAtHeading, id);
  assert.equal(await tab.run(isCovered, false), true);
});

test("a picture has come before the reader turns to its page", async (t) => {
  const tab = await openTab(t, 390, 844);
  /** How many pages after the one in view the last picture of the chapter is. */
  const pagesToPicture = (): number => {
    const picture = [...document.querySelectorAll('[data-reader-text] img[loading="lazy"]')].at(-1);
    const view = document.querySelector("[data-reader-view]");
    if (!picture || !view) return 0;
    picture.id = "last-picture";
    const { left } = view.getBoundingClientRect();
    return Math.floor((picture.getBoundingClientRect().left - left + 1) / window.pageStep());
  };
  const book = await findChapter(tab, async () => (await tab.run(pagesToPicture)) > 2);
  if (!book) return skip(t, "picture in a book");
  for (let count = await tab.run(pagesToPicture); count > 1; count -= 1) await tab.press("ArrowRight");
  await tab.until(() => {
    const picture = document.querySelector<HTMLImageElement>("#last-picture");
    return Boolean(picture?.complete && picture.naturalWidth);
  });
  assert.equal(await tab.run(() => window.isInView(document.querySelector("#last-picture"))), false);
  await tab.press("ArrowRight");
  assert.equal(await tab.run(() => window.isInView(document.querySelector("#last-picture"))), true);
});

test("the pages are counted again when the fonts come after the text", async (t) => {
  const other = await openTab(t);
  /** Whether other letters give the chapter more pages. Formulas would let them be counted again too. */
  const isPlain = (): boolean => {
    const texts = [...document.querySelectorAll("[data-reader-text] p")].map(({ textContent }) => textContent);
    return texts.join("").length > 15_000 && document.querySelector(".reader-tex") === null;
  };
  if (!(await findChapter(other, () => other.run(isPlain)))) return skip(t, "long chapter without formulas");
  const address = await other.run(() => location.href);

  const tab = await openTab(t);
  const letCome = await tab.holdFonts();
  await tab.go(address, "begun");
  await tab.until(() => document.querySelector('[data-reader][data-state="open"]') !== null);
  /** Lets letters that are much wider stand in for those that are missing. Returns whether some are. */
  const widen = (): boolean => {
    const text = document.querySelector<HTMLElement>("[data-reader-text]") ?? document.body;
    text.style.fontFamily = `${getComputedStyle(text).fontFamily.split(",")[0]}, monospace`;
    document.dispatchEvent(new Event("mathjax:typeset")); // The pages are counted again then.
    return document.fonts.status === "loading";
  };
  if (!(await tab.run(widen))) return skip(t, "web font in its books");
  const { pages: before } = await tab.run(findPlace);
  await letCome();
  await waitForBook(tab);
  const { pages } = await tab.run(findPlace);
  assert.notEqual(pages, before, "the letters of the web font need as much room");
  assert.equal((await tab.run(lookAtPages)).last, pages);
});

test("no page is missing when the pictures do not come", async (t) => {
  const tab = await openTab(t, 390, 844);
  await tab.block(["gif", "jpeg", "jpg", "png", "svg", "webp"].map((type) => `*.${type}*`));
  const hasPicture = (): boolean => document.querySelector("[data-reader-text] img") !== null;
  if (!(await findChapter(tab, () => tab.run(hasPicture)))) return skip(t, "picture in a book");
  await tab.run(settle, true);
  const { pages } = await tab.run(findPlace);
  assert.equal((await tab.run(lookAtPages)).last, pages);
});

test("a text that scrolls stays in its place when a part of it grows, and leads to the next chapter", async (t) => {
  const tab = await openTab(t, 900);
  const book = await findChapter(tab, ({ chapter, chapters, pages }) => chapter < chapters && pages > 3);
  if (!book) return skip(t, "book with several chapters");
  const placeOfLetter = (): number => window.letter?.getBoundingClientRect().top ?? 0;
  /** Adds room to the end of a part of the chapter, and expects that the first letter in view does not move. */
  const expectToStay = async (selector: string): Promise<void> => {
    const words = await tab.run(keepLetter);
    const top = await tab.run(placeOfLetter);
    await tab.run((wanted) => {
      const part = document.querySelector<HTMLElement>(wanted);
      if (part) part.style.paddingBlockEnd = "700px";
    }, selector);
    await tab.run(settle);
    assert.ok(Math.abs((await tab.run(placeOfLetter)) - top) < 2, `"${words}" has moved`);
  };
  await scrollText(tab);
  await expectToStay("[data-reader-text] h1");
  await tab.press("End");
  await tab.until(() => window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1);
  await tab.run(settle);
  await expectToStay("[data-reader-text] article"); // Its end is below the first letter in view.

  await tab.press("End");
  await tab.until(() => window.isInView(document.querySelector(".reader__next a")));
  await tab.click(".reader__next a");
  assert.equal((await tab.run(findPlace)).chapter, book.chapter + 1);
  assert.equal(await tab.run(() => window.scrollY), 0);
  await tab.back();
  await tab.until(() => window.isInView(document.querySelector(".reader__next a")));
  assert.equal((await tab.run(findPlace)).chapter, book.chapter);
});

test("the last words of a text that scrolls stay in view when the letters become smaller", async (t) => {
  const tab = await openTab(t, 900);
  if (!(await findChapter(tab, ({ pages }) => pages > 3))) return skip(t, "long chapter in a book");
  await scrollText(tab);
  await tab.press("End");
  await tab.until(() => window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1);
  await tab.run(settle);
  const words = await tab.run(keepLetter);
  await tab.run(chooseSize, 80);
  await tab.run(settle);
  assert.ok(await tab.run(() => window.isInView(window.letter)), `"${words}" is out of view`);
});

test("on paper, an open book is one chapter and nothing else", async (t) => {
  const tab = await openTab(t);
  if (!(await findChapter(tab, ({ pages }) => pages > 2))) return skip(t, "chapter of several pages");
  await tab.run(addVoices);
  await tab.press("r");
  await tab.press("m");
  await selectWords(tab);
  await tab.showAsPrinted(true);
  const { others, columns, free } = await tab.run(() => {
    const chapter = document.querySelector("[data-reader-text] article") ?? document.body;
    const isPrinted = (part: Element): boolean => {
      const { width, height } = part.getBoundingClientRect();
      return part.checkVisibility() && width * height > 0;
    };
    const others = [...document.body.querySelectorAll("*")].filter(
      (part) => !chapter.contains(part) && !part.contains(chapter) && isPrinted(part),
    );
    const { bottom } = chapter.getBoundingClientRect();
    return {
      others: others.map(({ outerHTML }) => outerHTML.slice(0, 80)),
      columns: getComputedStyle(chapter.parentElement ?? chapter).columnCount,
      free: document.documentElement.scrollHeight - window.scrollY - bottom,
    };
  });
  assert.deepEqual(others, []);
  assert.equal(columns, "auto");
  assert.ok(free < 2, `${free} px of paper after the last line`);
});

test("the shelf and an open book can be read, also in forced colors, and every control has a name", async (t) => {
  const tab = await openTab(t);
  await tab.forceColors();
  const checkTexts = async (): Promise<void> => {
    assert.deepEqual(await tab.run(escapedTwice), []);
    assert.deepEqual(await tab.run(joinedWords), []);
    assert.deepEqual(await tab.run(lostTexts), []);
    const roles = ["button", "combobox", "dialog", "link", "radio", "searchbox", "slider", "switch", "textbox"];
    for (const role of roles) assert.deepEqual((await tab.namesOf(role)).filter((name) => !name), [], role);
  };
  await tab.go("/read/");
  await checkTexts();
  const [book] = books;
  if (!book) return skip(t, "book to read");
  await openBook(tab, book.name);
  await tab.press("b"); // The notes have an entry then.
  for (const key of ["c", "/", "m", "o"] as const) {
    await tab.press(key);
    if (key === "m") await tab.click(".reader__transfer summary");
    await checkTexts();
    await tab.press("Escape");
  }
  await tab.run(addVoices);
  await tab.press("r");
  assert.ok((await tab.namesOf("combobox")).length >= 2, "the speed and the voice can be chosen");
  await checkTexts();
  await selectWords(tab);
  await checkTexts();
});

test("a book that has not come can be tried again", async (t) => {
  const [book] = books;
  if (!book) return skip(t, "book to read");
  const tab = await openTab(t);
  await tab.block(["*.epub"]);
  await tab.go(`/read/?book=${encodeURIComponent(book.name)}`);
  await tab.until(() => document.querySelector(".reader__failure")?.checkVisibility() ?? false);
  const reason = await tab.run(() => document.querySelector("[data-reader-reason]")?.textContent);
  assert.equal(reason, "The server could not be reached.");
  await tab.block([]);
  await tab.click("[data-reader-retry]");
  await waitForBook(tab);
  assert.equal(await tab.run(() => window.isInView(document.querySelector("[data-reader-text] h1"))), true);
});

// Node counts a test as skipped even when something fails after it, so this is a test of its own, and the last one.
test("no script has failed on the page of the reader", () => {
  assert.deepEqual(problems, []);
});
