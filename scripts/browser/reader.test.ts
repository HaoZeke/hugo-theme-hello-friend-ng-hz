// The books of the series, read in the browser: the shelf, the ways through a book, and the controls around it.
// Only a browser knows where the text is after something has moved it.

import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import {
  addVoices,
  books,
  chooseSize,
  expectNoProblems,
  findChapter,
  findPlace,
  findWords,
  keepLetter,
  openBook,
  openTab,
  scrollText,
  selectWords,
  settle,
  site,
  waitForBook,
} from "./reader-page.ts";
import { skip, without } from "./site.ts";
import { escapedTwice, joinedWords, lostTexts } from "./texts.ts";

const isOnPage = (page: number): boolean =>
  document.querySelector(".reader__place-page")?.textContent?.startsWith(`Page ${page} of `) ?? false;

const isAt = (place: string): boolean => document.querySelector("[data-reader-place]")?.textContent === place;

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
  const choose = (name: string, value: string): Promise<void> =>
    tab.run((option) => {
      const choice = document.querySelector<HTMLInputElement>(option);
      if (!choice) throw new Error(`The reader has no ${option}`);
      choice.click();
    }, `[name="${name}"][value="${value}"]`);
  const changes = {
    "on a phone": () => tab.resize(390, 844),
    "on a phone that lies on its side": () => tab.resize(844, 390),
    "in a wide window": () => tab.resize(1700, 900),
    "beside the contents": () => tab.press("c"),
    "in larger letters": () => tab.press("+"),
    "in letters that stand apart": () => choose("letters", "wider"),
    "in a text that scrolls": () => choose("flow", "scroll"),
    "in pages again": () => choose("flow", "pages"),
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

/** Lets the browser look for a word, as its own search does. Returns the matches that it draws out of view. */
const findUnseen = async (word: string): Promise<{ unseen: string[]; count: number }> => {
  const text = document.querySelector("[data-reader-text] article");
  const unseen: string[] = [];
  let count = 0;
  getSelection()?.removeAllRanges();
  while (count < 40 && window.find(word)) {
    const match = getSelection()?.getRangeAt(0);
    if (!match || !text?.contains(match.startContainer)) continue;
    count += 1;
    await new Promise(requestAnimationFrame);
    if (!window.isInView(match)) unseen.push(`${count}: ${match.startContainer.textContent?.slice(0, 40)}`);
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

expectNoProblems();
