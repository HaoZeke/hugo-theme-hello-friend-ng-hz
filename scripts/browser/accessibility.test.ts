// The rules of WCAG 2.2 A and AA that a program can check, such as contrast, names, roles, and the size
// of targets. axe-core checks them on the pages, on what opens on them, and in the reader. It does not
// check that a reader with a keyboard sees what has the focus (2.4.7 and 2.4.11), so this file does. For
// the reader, "reader-rings.test.ts" does it. Whether a name says the right thing, only a person can tell.
// Chrome itself says what a screen reader hears of. These tests fit any site with this theme.

import assert from "node:assert/strict";
import { type TestContext, after, test } from "node:test";
import axe from "axe-core";
import { type Point, type Tab, startChrome } from "./chrome.ts";
import { lookAtRings } from "./rings.ts";
import { openSite, skip } from "./site.ts";

declare global {
  interface Window {
    axe: typeof axe;
  }
}

const site = await openSite();
const chrome = await startChrome(site.origin);
after(async () => {
  await chrome.close();
  site.close();
});

const RULES = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const WIDTHS = [1280, 390];

const { rows } = site;
const posts = rows.filter(({ section }) => section === "posts").map(({ link }) => link);
const [post] = rows.filter(({ section }) => section === "posts");

async function openTab(t: TestContext, width: number): Promise<Tab> {
  const tab = await chrome.openTab();
  t.after(() => tab.close());
  await tab.reduceMotion();
  await tab.resize(width);
  return tab;
}

/** Everything on the page that breaks a rule in one of the two themes. */
const findFaults = async (rules: string[]): Promise<string[]> => {
  // The browser does not lay out what is far from the window, and all of that lies in one place then.
  const sheet = new CSSStyleSheet();
  sheet.replaceSync("* { content-visibility: visible !important; }");
  document.adoptedStyleSheets = [sheet];
  await document.fonts.ready;
  const found: string[] = [];
  for (const theme of ["light", "dark"]) {
    document.documentElement.dataset.theme = theme;
    document.body.classList.toggle("dark-theme", theme === "dark");
    const { violations } = await window.axe.run({ runOnly: rules, resultTypes: ["violations"], iframes: false });
    for (const { id, nodes } of violations) {
      for (const { failureSummary, html } of nodes) {
        found.push(`${theme}, ${id}: ${failureSummary} ${html.slice(0, 200)}`.replace(/\s+/g, " "));
      }
    }
  }
  document.adoptedStyleSheets = [];
  return found;
};

/** A key on the button of DocSearch is a picture. The name of the button spells it, and no program sees that. */
const allowKeyAsPicture = (): void => {
  window.axe.configure({ rules: [{ id: "label-content-name-mismatch", selector: ":not(.DocSearch-Button)" }] });
};

/** What breaks a rule on the page as it is now, with the name of what is looked at. */
async function look(tab: Tab, name: string): Promise<string[]> {
  if (!(await tab.run(() => "axe" in window))) {
    await tab.runScript(axe.source);
    await tab.run(allowKeyAsPicture);
  }
  return (await tab.run(findFaults, RULES)).map((fault) => `${name}, ${fault}`);
}

/** The same, and where the ring of the focus is not whole while it goes through some parts of the page. */
async function lookWithKeyboard(tab: Tab, name: string, parts: string): Promise<string[]> {
  const found = await look(tab, name);
  await tab.press("Tab"); // After a click, there is no ring.
  const { count, flaws } = await tab.run(lookAtRings, parts, { most: 60 });
  assert.ok(count, `${name}: nothing got the focus`);
  return [...found, ...flaws.map((flaw) => `${name}, ${flaw}`)];
}

const openFolds = (): void => {
  for (const fold of document.querySelectorAll("details")) fold.open = true;
};

const isShown = (selector: string): boolean => document.querySelector(selector)?.checkVisibility() ?? false;

for (const width of WIDTHS) {
  test(`the pages break no rule at ${width} px, with everything that is folded away on them`, async (t) => {
    const tab = await openTab(t, width);
    const lists = ["/", "/posts/", "/series/", "/tags/", "/stats/", "/packages/", "/search/", "/read/", "/404.html"];
    const feeds = ["/index.xml", "/atom.xml"];
    // Each section can have a layout of its own.
    const firsts = rows.filter(({ section }, index) => rows.findIndex((row) => row.section === section) === index);
    const pages = new Set([...lists, ...feeds, ...firsts.map(({ link }) => link), ...posts.slice(0, 5)]);
    const found: string[] = [];
    for (const page of pages) {
      await tab.go(page);
      await tab.run(openFolds);
      found.push(...(await lookWithKeyboard(tab, page, "body")));
    }
    assert.deepEqual(found, []);
    t.diagnostic(`Looked at ${[...pages].join(", ")}`);
  });
}

interface Opening {
  /** What a site has to have for this. */
  name: string;
  /** The pages that can have it. */
  pages: string[];
  /** What the reader clicks on, one after the other. */
  clicks: string[];
  /** What the reader types then. */
  text?: string;
  /** What can be seen at the end. */
  result: string;
  /** Where the focus can go then, when that is more than the result. */
  parts?: string;
}

const OPENINGS: Opening[] = [
  { name: "menu", pages: ["/"], clicks: ["#toggleMenu"], result: "#menu" },
  { name: "list of keyboard shortcuts", pages: ["/"], clicks: [".shortcuts-trigger"], result: ".shortcuts-dialog" },
  {
    name: "command palette",
    pages: ["/"],
    clicks: ["[data-command-palette-open], [data-command-palette-trigger]"],
    text: post?.title,
    result: "#command-palette-opt-0",
    parts: "dialog[open]",
  },
  { name: "DocSearch", pages: ["/"], clicks: ["a[data-quick-search]"], result: ".DocSearch-Modal" },
  {
    name: "search",
    pages: ["/search/"],
    clicks: ["#search-query"],
    text: post?.title,
    result: "#search-results a.search-link",
    parts: "main",
  },
  { name: "footnotes", pages: posts, clicks: [".footnote-popover__btn"], result: ".footnote-popover:popover-open" },
  { name: "image viewer", pages: posts, clicks: ["[data-lightbox-ready]"], result: "dialog.lightbox" },
  {
    name: "list of repositories",
    pages: ["/packages/"],
    clicks: ["[data-write-access] > summary", "[data-wa-orgs] button"],
    result: "[data-wa-repos]",
    parts: "[data-write-access]",
  },
];

for (const { name, pages, clicks, text, result, parts = result } of OPENINGS) {
  test(`the ${name} breaks no rule when it is open`, async (t) => {
    const found: string[] = [];
    let count = 0;
    for (const width of WIDTHS) {
      const tab = await openTab(t, width);
      const [first = ""] = clicks;
      for (const page of pages.slice(0, 30)) {
        await tab.go(page);
        // Some things are only on phones, such as the button for the menu.
        if (!(await tab.run(isShown, first))) continue;
        for (const selector of clicks) {
          await tab.until(isShown, selector);
          await tab.click(selector);
        }
        if (text) await tab.type(text);
        await tab.until(isShown, result);
        found.push(...(await lookWithKeyboard(tab, `${page} at ${width} px`, parts)));
        count += 1;
        break;
      }
    }
    if (!count) return skip(t, name);
    assert.deepEqual(found, []);
  });
}

/** The name of the first book on the shelf. */
async function findBook(tab: Tab): Promise<string | undefined> {
  await tab.go("/read/");
  return tab.run(() => document.querySelector<HTMLElement>("[data-reader-book]")?.dataset.readerBook);
}

test("a book that opens adds nothing around its text, where a screen reader has begun to read", async (t) => {
  const tab = await openTab(t, 1280);
  const book = await findBook(tab);
  if (!book) return skip(t, "book to read");
  const letCome = await tab.holdBooks();
  await tab.go(`/read/?book=${encodeURIComponent(book)}`);
  const roles = await tab.rolesAround("[data-reader-text]");
  await letCome();
  await tab.until(isShown, '[data-reader][data-state="open"]');
  assert.deepEqual(await tab.rolesAround("[data-reader-text]"), roles);
});

/** Where a line of the text begins and ends that can be seen, and that has no link at its ends. */
const findLine = (): { from: Point; to: Point } => {
  const words = document.createRange();
  for (const paragraph of document.querySelectorAll("[data-reader-text] .chapter-body p")) {
    words.selectNodeContents(paragraph);
    for (const { left, right, top, bottom, width } of words.getClientRects()) {
      const y = (top + bottom) / 2;
      const [from, to] = [{ x: left + 1, y }, { x: right - 1, y }];
      const isFree = ({ x }: Point): boolean => document.elementFromPoint(x, y) === paragraph;
      if (width > 80 && isFree(from) && isFree(to)) return { from, to };
    }
  }
  throw new Error("No line of the text can be seen");
};

for (const width of WIDTHS) {
  test(`an open book breaks no rule at ${width} px, nor does anything that opens beside it`, async (t) => {
    const tab = await openTab(t, width);
    const book = await findBook(tab);
    if (!book) return skip(t, "book to read");
    const address = `/read/?book=${encodeURIComponent(book)}`;
    const found: string[] = [];

    await tab.go(address);
    await tab.until(isShown, '[data-reader][data-state="open"]');
    found.push(...(await look(tab, "the book")));
    await tab.press("b"); // The notes have an entry then.
    const panels = { c: "the contents", "/": "the search", m: "the notes", o: "the options" } as const;
    for (const key of ["c", "/", "m", "o"] as const) {
      await tab.press(key);
      if (key === "m") {
        await tab.click(".reader__transfer summary");
        await tab.click(".reader__color-names summary");
      }
      found.push(...(await look(tab, panels[key])));
      await tab.press("Escape");
    }

    await tab.click('[popovertarget="reader-menu"]');
    found.push(...(await look(tab, "the menu")));
    if (await tab.run(isShown, "[data-reader-cite-open]")) {
      await tab.click("[data-reader-cite-open]");
      await tab.until(isShown, "[data-reader-cite] .cite-this-page__copy");
      found.push(...(await look(tab, "the citation")));
    }
    await tab.press("Escape");

    const { from, to } = await tab.run(findLine);
    await tab.drag(from, to);
    await tab.until(isShown, "[data-reader-marker]");
    found.push(...(await look(tab, "the buttons for selected words")));
    await tab.click("[data-reader-make-card]");
    await tab.until(isShown, "#reader-card-dialog");
    found.push(...(await look(tab, "the flashcard editor")));
    await tab.click("[data-reader-card-front]");
    await tab.type("Accessibility card front");
    await tab.click("[data-reader-card-save]");
    await tab.until((selector) => !(document.querySelector(selector)?.checkVisibility() ?? false), "#reader-card-dialog");

    await tab.press("v");
    await tab.until(isShown, "#reader-review-dialog");
    found.push(...(await look(tab, "flashcard review front")));
    await tab.click("[data-reader-review-show]");
    await tab.until(isShown, "[data-reader-review-answer]");
    found.push(...(await look(tab, "flashcard review answer")));
    await tab.click('[data-reader-rate="4"]');
    await tab.until(isShown, "[data-reader-review-done]");
    found.push(...(await look(tab, "flashcard review done")));
    await tab.press("Escape");
    await tab.until((selector) => !(document.querySelector(selector)?.checkVisibility() ?? false), "#reader-review-dialog");

    await tab.run(() => {
      Object.assign(window, { __shared: "" });
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (text: string): Promise<void> => {
            Object.assign(window, { __shared: text });
          },
        },
      });
    });
    await tab.press("m");
    await tab.click("[data-reader-share]");
    await tab.until(() => Boolean((window as unknown as { __shared?: string }).__shared));
    const sharedUrl = await tab.run(() => (window as unknown as { __shared?: string }).__shared ?? "");
    const parsed = new URL(sharedUrl);
    const sharedTab = await openTab(t, width);
    await sharedTab.go(`${parsed.pathname}${parsed.search}${parsed.hash}`);
    await sharedTab.until(isShown, "[data-reader-shared]");
    found.push(...(await look(sharedTab, "the shared notes")));

    await tab.go("/read/");
    await tab.until(isShown, "[data-reader-cards-shelf]");
    found.push(...(await look(tab, "the shelf with flashcards")));
    await tab.click("[data-reader-shelf-query]");
    await tab.type("the");
    await tab.until(
      () => document.querySelector<HTMLElement>("[data-reader-shelf-search]")?.dataset.searchState === "done",
    );
    found.push(...(await look(tab, "the shelf with global search results")));

    await tab.block(["*.epub"]);
    await tab.go(address);
    await tab.until(isShown, ".reader__failure");
    found.push(...(await look(tab, "a book that has not come")));
    assert.deepEqual(found, []);
  });
}
