// Reading without a connection. For that the server is closed, so these tests have one of their own.
// They run in Chrome and Firefox, because each browser gives a service worker other answers when nothing
// comes, or in the engine that ENGINE names, such as webkit, which is the one of Safari.

import assert from "node:assert/strict";
import { type TestContext, after, test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { startChrome } from "./chrome.ts";
import type { AnyTab } from "./driver.ts";
import { startFirefox } from "./firefox.ts";
import { startEngine } from "./playwright.ts";
import { openSite, skip } from "./site.ts";
import { brokenFormulas } from "./texts.ts";

interface AnyBrowser {
  openTab(): Promise<AnyTab>;
  close(): Promise<void>;
}

const site = await openSite();
const { ENGINE } = process.env;
const browsers: Record<string, AnyBrowser> = ENGINE
  ? { [ENGINE]: await startEngine(ENGINE, site.origin, "allow") }
  : { Chrome: await startChrome(site.origin), Firefox: await startFirefox(site.origin) };
after(async () => {
  for (const browser of Object.values(browsers)) await browser.close();
  site.close();
});

/** Opens a tab for a test. The site can be reached again when the test ends. */
async function openTab(t: TestContext, browser: AnyBrowser): Promise<AnyTab> {
  const tab = await browser.openTab();
  // While one page fades into the next one, a click reaches neither of them.
  await tab.reduceMotion();
  t.after(async () => {
    await tab.close();
    await site.reopen();
  });
  return tab;
}

const LIST_LINK = ".footer__offline";
const ARTICLE_LINK = '[data-offline="pages"] a';

const isThere = (selector: string): boolean => document.querySelector(selector) !== null;
const isOnPage = (path: string): boolean => location.pathname === path && document.readyState === "complete";

const pathsIn = (links: string): string[] =>
  [...document.querySelectorAll<HTMLAnchorElement>(links)].map(({ pathname }) => pathname);
const textsIn = (elements: string): string[] =>
  [...document.querySelectorAll(elements)].map(({ textContent }) => textContent ?? "");

const shows = (tab: AnyTab, selector: string): Promise<boolean> =>
  tab.run((wanted) => document.querySelector(wanted)?.checkVisibility() ?? false, selector);

/** Whether the browser has stored this article or book, with all files that it has loaded so far. */
const isStored = async (path = location.pathname): Promise<boolean> => {
  const worker = document.querySelector<HTMLElement>("script[data-worker]")?.dataset.worker;
  const list = await caches.match(`${worker}?kept`);
  const { pages = [] }: { pages?: { address: string }[] } = (await list?.json()) ?? {};
  if (!pages.some(({ address }) => address === location.origin + path)) return false;
  const files = performance.getEntriesByType("resource").map(({ name }) => new URL(name));
  const needed = files.filter(
    ({ origin, pathname }) => origin === location.origin && /\.(?:css|js|png|svg|webp|woff2)$/.test(pathname),
  );
  const stored = await Promise.all(needed.map(({ href }) => caches.match(href)));
  return needed.length > 0 && stored.every(Boolean);
};

const hasWorker = async (): Promise<boolean> =>
  (await navigator.serviceWorker.getRegistration())?.active?.state === "activated";

/** The book that stands first on the shelf. */
const firstBook = (): { path: string; title: string } | null => {
  const { readerBook = "", title = "" } = document.querySelector<HTMLElement>("[data-reader-book]")?.dataset ?? {};
  return readerBook ? { path: `/read/?book=${encodeURIComponent(readerBook)}`, title } : null;
};
const isBookOpen = (): boolean => document.querySelector('[data-reader][data-state="open"]') !== null;
/** The page of the chapter where the reader is. How many follow can depend on pictures that are not there. */
const pageInBook = (): number => {
  const { textContent } = document.querySelector("[data-reader-place] .reader__place-page") ?? {};
  return Number(/\d+/.exec(textContent ?? "")?.[0]);
};

/** Whether the fonts of the page are there, and its formulas. */
const isComplete = (): boolean => {
  const hasFormulas = document.querySelector('script[src*="tex-chtml"]') !== null;
  return document.fonts.status === "loaded" && (!hasFormulas || document.querySelector("mjx-container") !== null);
};

/** What a reader would notice first when a style, a font, or a script is missing. */
const look = () => {
  const heading = document.querySelector("h1");
  const { height = 0 } = document.querySelector(".post-content")?.getBoundingClientRect() ?? {};
  // While a web font is on its way, a font of the system can stand in for it, see _fonts.scss. Some versions
  // of WebKit put quotes around such a name.
  const fonts = [...document.fonts].filter(({ family }) => !/ fallback"?$/i.test(family));
  return {
    title: heading?.textContent?.trim(),
    color: heading && getComputedStyle(heading).color,
    fonts: fonts.filter(({ status }) => status === "loaded").map(({ family }) => family).sort(),
    formulas: document.querySelectorAll("mjx-container").length,
    height: Math.round(height),
  };
};

/** The look of a page once nothing in it moves any more. */
async function lookOf(tab: AnyTab): Promise<ReturnType<typeof look>> {
  await tab.until(isComplete);
  for (let last = await tab.run(look); ; ) {
    await pause(500);
    const now = await tab.run(look);
    if (isDeepStrictEqual(now, last)) return now;
    last = now;
  }
}

const loadedFiles = (): string[] =>
  performance.getEntriesByType("resource").map(({ name }) => new URL(name).pathname);

/**
 * The files of the site that the page has asked for and not got. A picture that the page had not loaded
 * before is not one of them: a browser can ask for those further down sooner when the connection is bad.
 */
const lostFiles = async (loadedBefore: string[]): Promise<string[]> => {
  const files = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
  const lost: string[] = [];
  for (const { name, responseStatus } of files) {
    const { origin, pathname } = new URL(name);
    // Firefox looks for this icon on every site, also where no page names it.
    if (origin !== location.origin || pathname === "/favicon.ico") continue;
    // WebKit does not tell the status. Without a connection, only what the browser has stored can come.
    const hasCome = responseStatus === undefined ? await caches.match(name) : responseStatus === 200;
    const isNewPicture = /\.(?:avif|gif|jpe?g|png|svg|webp)$/.test(pathname) && !loadedBefore.includes(pathname);
    if (!hasCome && !isNewPicture) lost.push(pathname);
  }
  return lost;
};

for (const [name, browser] of Object.entries(browsers)) {
  test(`${name}: an opened article opens without a connection, and the list in place of the others`, async (t) => {
    if (site.isOnline) return t.skip("The connection to a site that is online cannot be cut here");
    // Formulas need more files than anything else.
    const article = (await site.postWith(/tex-chtml|<mjx-container/)) || (await site.postWith(/<img/));
    const other = site.rows.find(({ section, link }) => section === "posts" && link !== article)?.link;
    if (!article || !other) return assert.fail("The site has too few articles");
    const tab = await openTab(t, browser);
    await tab.go(article);
    if (!(await shows(tab, LIST_LINK))) return skip(t, "page for reading without a connection");
    const before = await lookOf(tab);
    await tab.until(isStored);
    const loaded = await tab.run(loadedFiles);

    site.close();
    await tab.go(other);
    await tab.until(isThere, ARTICLE_LINK);
    assert.equal(await shows(tab, '[data-offline="notice"]'), true);
    assert.deepEqual(await tab.run(pathsIn, ARTICLE_LINK), [article]);
    await tab.click(ARTICLE_LINK);
    await tab.until(isOnPage, article);
    assert.deepEqual(await lookOf(tab), before);
    assert.deepEqual(await tab.run(brokenFormulas), []);
    assert.deepEqual(await tab.run(lostFiles, loaded), []);

    // The other article comes when there is a connection again, at the address that the reader is on.
    await tab.go(other);
    await site.reopen();
    await tab.click('[data-offline="retry"]');
    await tab.until(isThere, ".post-content");
    assert.equal(await tab.run(() => location.pathname), other);
    assert.deepEqual(tab.problems, []);
  });

  test(`${name}: an opened book opens without a connection, at the page where the reader was`, async (t) => {
    if (site.isOnline) return t.skip("The connection to a site that is online cannot be cut here");
    const tab = await openTab(t, browser);
    await tab.go("/read/");
    const book = await tab.run(firstBook);
    if (!book) return skip(t, "book to read");
    if (!(await shows(tab, LIST_LINK))) return skip(t, "page for reading without a connection");
    // WebKit 26.0 and older versions never finish with a worker whose first page is left before it runs.
    await tab.until(hasWorker);
    await tab.go(book.path);
    await tab.until(isBookOpen);
    // The browser gets the files of this font only now.
    await tab.run(() => {
      const font = document.querySelector<HTMLInputElement>('[data-reader-form] [value="hyperlegible"]');
      if (!font) throw new Error("The reader does not have this font");
      font.checked = true;
      font.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await tab.click("[data-reader-next]");
    await lookOf(tab);
    await tab.until(isStored, book.path);

    // The next visit begins with this font, so it does not load the others that the first one has begun with.
    await tab.go(book.path);
    await tab.until(isBookOpen);
    const before = await lookOf(tab);
    assert.match(before.fonts.join(), /Atkinson Hyperlegible Next/i);
    assert.equal(await tab.run(pageInBook), 2);
    await tab.until(isStored, book.path);
    const loaded = await tab.run(loadedFiles);

    site.close();
    await tab.go("/");
    await tab.until(isThere, ARTICLE_LINK);
    assert.deepEqual(await tab.run(textsIn, '[data-offline="pages"] li'), [`${book.title} Book`]);
    await tab.click(ARTICLE_LINK);
    await tab.until(isBookOpen);
    assert.deepEqual(await lookOf(tab), before);
    assert.equal(await tab.run(pageInBook), 2);
    assert.deepEqual(await tab.run(brokenFormulas), []);
    assert.deepEqual(await tab.run(lostFiles, loaded), []);
    assert.deepEqual(tab.problems, []);
  });

  test(`${name}: the reader can see which articles the browser has, and remove them`, async (t) => {
    const [first, second] = site.rows.filter(({ section }) => section === "posts");
    if (!first || !second) return assert.fail("The site has too few articles");
    const tab = await openTab(t, browser);
    for (const { link } of [first, second]) {
      await tab.go(link);
      if (!(await shows(tab, LIST_LINK))) return skip(t, "page for reading without a connection");
      await tab.until(isStored);
    }
    await tab.click(LIST_LINK);
    await tab.until(isThere, ARTICLE_LINK);
    assert.equal(await shows(tab, '[data-offline="notice"]'), false);
    assert.deepEqual(await tab.run(textsIn, ARTICLE_LINK), [second.title, first.title]);
    await tab.click('[data-offline="remove"]');
    await tab.until(() => document.querySelector('[data-offline="empty"]')?.checkVisibility() ?? false);
    assert.deepEqual(await tab.run(textsIn, ARTICLE_LINK), []);
    assert.deepEqual(await tab.run(() => caches.keys()), []);
    assert.equal(await tab.run(() => document.activeElement?.id), "main-content");
    assert.deepEqual(tab.problems, []);
  });
}
