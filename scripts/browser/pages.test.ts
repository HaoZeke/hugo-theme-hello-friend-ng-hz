// What only a browser can show: the focus, the Back button, what is downloaded, and whether
// the content security policy lets the scripts work. These tests fit any site with this theme.

import assert from "node:assert/strict";
import { type TestContext, after, test } from "node:test";
import { type Tab, startChrome } from "./chrome.ts";
import { openSite } from "./site.ts";

const site = await openSite();
const chrome = await startChrome(site.origin);
after(async () => {
  await chrome.close();
  site.close();
});

interface Row {
  title: string;
  link: string;
  section: string;
  contents: string;
}

const rows = (await (await fetch(`${site.origin}/index.json`)).json()) as Row[];
const post = rows.find(({ section }) => section === "posts") ?? assert.fail("The site has no posts");

// Chrome can look for @view-transition before the stylesheet has arrived. It then shows the
// next page without the fade, and reports this.
const MISSED_FADE = /^InvalidStateError: Transition was aborted because of invalid state\. ViewTransition opt-in disabled/;

/** Opens a tab for a test. The test fails when a script on one of its pages does, unless the error is expected. */
async function openTab(t: TestContext, ...expected: RegExp[]): Promise<Tab> {
  const tab = await chrome.openTab();
  const isExpected = (problem: string): boolean => [MISSED_FADE, ...expected].some((known) => known.test(problem));
  t.after(async () => {
    await tab.close();
    assert.deepEqual(tab.problems.filter((problem) => !isExpected(problem)), []);
  });
  return tab;
}

const has = (tab: Tab, selector: string): Promise<boolean> =>
  tab.run((wanted) => document.querySelector(wanted) !== null, selector);

const isOnPage = (path: string): boolean =>
  decodeURIComponent(location.pathname) === decodeURIComponent(path) && document.readyState === "complete";

const isFound = (link: string): boolean =>
  document.querySelector(`#search-results a.search-link[href$="${link}"]`) !== null;

/** The start of each listing that has text under its Copy button. */
const coveredListings = (): string[] =>
  [...document.querySelectorAll(".copy-code-button")].flatMap((button) => {
    const { left, right, top, bottom } = button.getBoundingClientRect();
    const listings = button.closest(".code-block, .highlight")?.querySelectorAll("pre") ?? [];
    return [...listings].filter((pre) => {
      const view = pre.getBoundingClientRect(); // Text outside of it is scrolled away.
      const isUnder = (text: DOMRect): boolean =>
        Math.min(text.right, view.right) > left &&
        Math.max(text.left, view.left) < right &&
        text.bottom > top &&
        text.top < bottom;
      const texts = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      while (texts.nextNode()) {
        range.selectNodeContents(texts.currentNode);
        if (String(range).trim() && [...range.getClientRects()].some(isUnder)) return true;
      }
      return false;
    }).map((pre) => pre.innerText.slice(0, 60));
  });

/** The files of the site's own index that a tab has downloaded. */
function indexFiles(tab: Tab): string[] {
  const names = tab.requests.map((address) => address.split("/").at(-1) ?? "");
  return names.filter((name) => /^(?:index\.json|search-\w+\.capnp\.gz)$/.test(name)).sort();
}

/** What those files should be for an element that reads the index. */
const expectedFiles = (tab: Tab, selector: string): Promise<string[]> =>
  tab.run((wanted) => {
    const isPacked = document.querySelector<HTMLElement>(wanted)?.dataset.indexReader !== undefined;
    return isPacked ? ["search-index.capnp.gz", "search-text.capnp.gz"] : ["index.json"];
  }, selector);

/** The text of the elements that a reader can see. The others are hidden or folded away. */
const textsShown = (selector: string): string[] =>
  [...document.querySelectorAll(selector)]
    .filter((element) => element.checkVisibility())
    .map((element) => element.textContent?.trim() ?? "");

/** Leaves the page, and goes back to it. */
async function leaveAndComeBack(t: TestContext, tab: Tab, leave: () => Promise<void>): Promise<void> {
  const path = await tab.run(() => {
    Object.assign(window, { wasHereBefore: true });
    return location.pathname;
  });
  await leave();
  await tab.collectGarbage();
  await tab.back();
  await tab.until(isOnPage, path);
  const isKept = await tab.run(() => "wasHereBefore" in window);
  const reasons = isKept ? "" : (tab.reloads.at(-1) ?? "for no known reason");
  t.diagnostic(isKept ? "The browser had kept the page" : `The browser had to load the page again: ${reasons}`);
  // It throws a page away when a script runs in it while it waits, for example to tidy up.
  assert.doesNotMatch(reasons, /JavaScriptExecution/);
}

/** What people read in attributes and lists look for in them, where it was escaped twice. */
function escapedTwice(): string[] {
  const names = ["alt", "aria-label", "title", "data-title", "data-search"];
  return [...document.querySelectorAll("*")]
    .flatMap((element) => names.map((name) => element.getAttribute(name) ?? ""))
    .filter((text) => /&(?:amp|hellip|[mn]dash|[lr][ds]quo);/.test(text));
}

test("the main pages and the latest posts have no failing script and no text with entity codes", async (t) => {
  const tab = await openTab(t);
  const pages = ["/", "/posts/", "/series/", "/tags/", "/stats/", "/packages/", "/search/", "/404.html"];
  const latest = rows.slice(0, 10).map(({ link }) => link);
  for (const page of [...pages, ...latest]) {
    await tab.go(page);
    assert.deepEqual(await tab.run(escapedTwice), [], page);
  }
});

test("no Copy button lies on code, on phones and on wide screens", async (t) => {
  const tab = await openTab(t);
  const posts = rows.filter(({ section }) => section === "posts").slice(0, 10);
  let count = 0;
  for (const width of [360, 1280]) {
    await tab.resize(width);
    for (const { link } of posts) {
      await tab.go(link);
      assert.deepEqual(await tab.run(coveredListings), [], `${link} at ${width} px`);
      count += await tab.run(() => document.querySelectorAll(".copy-code-button").length);
    }
  }
  t.diagnostic(`${count} buttons looked at`);
});

test("the search page finds a post by its title, and shows it again after going back", async (t) => {
  const tab = await openTab(t);
  await tab.go("/search/");
  await tab.click("#search-query");
  await tab.type(post.title);
  await tab.until(isFound, post.link);
  assert.equal(await tab.run(() => new URLSearchParams(location.search).get("q")), post.title);

  await leaveAndComeBack(t, tab, async () => {
    await tab.click(`#search-results a.search-link[href$="${post.link}"]`);
    await tab.until(isOnPage, post.link);
  });
  await tab.until(isFound, post.link);
  assert.equal(await tab.run(() => document.querySelector<HTMLInputElement>("#search-query")?.value), post.title);
});

test("the site's own index answers when Pagefind does not", async (t) => {
  const tab = await openTab(t);
  await tab.block(["*/pagefind/*"]);
  await tab.go(`/search/?q=${encodeURIComponent(post.title)}`);
  await tab.until(isFound, post.link);
  assert.deepEqual(indexFiles(tab), await expectedFiles(tab, "form.search-container"));
});

test("the palette opens with a key, finds a post, and gives the focus back", async (t) => {
  const tab = await openTab(t);
  await tab.go("/");
  if (!(await has(tab, "#command-palette"))) return t.skip("This site has no command palette");
  const isOpen = (wanted: boolean): boolean => (document.querySelector("dialog[open]") !== null) === wanted;
  const link = "a[data-command-palette-open]";
  await tab.run((wanted) => document.querySelector<HTMLElement>(wanted)?.focus(), link);

  await tab.press("k", { ctrlKey: true });
  const status = "Quick commands and recent posts";
  await tab.until((text) => document.querySelector("#command-palette-status")?.textContent === text, status);
  const files = await expectedFiles(tab, "#command-palette");
  assert.deepEqual(indexFiles(tab), files.slice(0, 1));
  await tab.press("Escape");
  await tab.until(isOpen, false);
  assert.equal(await tab.run((wanted) => document.activeElement?.matches(wanted), link), true);

  await tab.press("/");
  await tab.until(isOpen, true);
  await tab.type(post.title);
  const isFirst = (title: string): boolean =>
    document.querySelector("#command-palette-opt-0 .command-palette__title")?.textContent === title;
  await tab.until(isFirst, post.title);
  assert.deepEqual(indexFiles(tab), files);
  await tab.press("Enter");
  await tab.until(isOnPage, post.link);
});

test("DocSearch opens with a key, and the search page takes over when Algolia does not answer", async (t) => {
  const tab = await openTab(t, /^RetryError/); // DocSearch throws it once more for the console.
  await tab.go("/");
  if (!(await has(tab, "#docsearch-footer"))) return t.skip("This site does not use DocSearch");
  const isLoading = (): boolean => document.querySelector("#docsearch-footer[aria-busy]") !== null;
  const isReady = (): boolean => document.activeElement?.matches(".DocSearch-Input") ?? false;

  await tab.run(() => {
    const note = Object.assign(document.createElement("div"), { id: "note", popover: "auto" });
    document.body.append(note);
    note.showPopover();
  });
  await tab.press("k", { ctrlKey: true });
  assert.equal(await tab.run(isLoading), false, "An open popover keeps the keys");
  await tab.run(() => document.querySelector("#note")?.remove());

  await tab.press("k", { ctrlKey: true });
  await tab.until(isReady);
  // Chrome puts the focus in the field, and DocSearch listens for Escape one frame later.
  await tab.run(() => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve))));
  await tab.press("Escape");
  await tab.until(() => document.querySelector(".DocSearch-Modal") === null);
  await tab.press("/");
  await tab.until(isReady);
  await tab.type(post.title);
  await tab.until(isOnPage, "/search/");
  assert.equal(await tab.run(() => new URLSearchParams(location.search).get("q")), post.title);
  await tab.until(isFound, post.link);
});

test("the search page finds only what is in the sections that are switched on", async (t) => {
  const tab = await openTab(t);
  await tab.go("/search/");
  const switches = 'input[name="search-section"]';
  const sections = await tab.run(
    (wanted) => [...document.querySelectorAll<HTMLInputElement>(wanted)].map(({ value }) => value),
    switches,
  );
  const [first = "", second = ""] = sections.filter((name) => rows.some(({ section }) => section === name));
  if (!second) return t.skip("This site searches one section");

  // The word on the most pages of both sections. A search does not have to read every part of a page.
  const pagesWithWords = (name: string): Map<string, number> => {
    const pages = new Map<string, number>();
    for (const { contents } of rows.filter(({ section }) => section === name)) {
      const words = new Set(contents.toLowerCase().match(/\b[a-z]{6,}\b/g));
      for (const word of words) pages.set(word, (pages.get(word) ?? 0) + 1);
    }
    return pages;
  };
  const inFirst = pagesWithWords(first);
  const inSecond = pagesWithWords(second);
  const pagesInBoth = (word: string): number => Math.min(inFirst.get(word) ?? 0, inSecond.get(word) ?? 0);
  const word = [...inFirst.keys()].reduce((best, other) => (pagesInBoth(other) > pagesInBoth(best) ? other : best), "");
  if (!word) return t.skip("No word is in both sections");
  for (const wanted of [first, second]) {
    await tab.go(`/search/?q=${word}&section=${wanted}`);
    await tab.until(() => document.querySelector("#search-results a.search-link") !== null);
    const paths = await tab.run(() =>
      [...document.querySelectorAll<HTMLAnchorElement>("#search-results a.search-link")].map((link) => link.pathname),
    );
    const found = paths.map((path) => rows.find(({ link }) => new URL(link, site.origin).pathname === path)?.section);
    assert.deepEqual([...new Set(found)], [wanted], `${word} in ${wanted}`);
  }
});

test("the series with the latest post comes first", async (t) => {
  const tab = await openTab(t);
  await tab.go("/series/");
  const dates = await tab.run(() =>
    [...document.querySelectorAll<HTMLElement>("[data-collections-item]")].map(({ dataset }) => Number(dataset.updated)),
  );
  if (dates.length < 2) return t.skip("This site has fewer than two series");
  assert.deepEqual(dates, [...dates].sort((a, b) => b - a));
});

/** The lists that a reader can filter, each with its field and what holds the names. */
const LISTS = [
  {
    path: "/stats/",
    list: "[data-meerkat-rollup]:not([data-meerkat-embedded])",
    field: "[data-meerkat-filter]",
    names: ".meerkat-project__name",
  },
  { path: "/series/", list: "[data-collections-root]", field: "[data-collections-filter]", names: ".collection-title" },
  { path: "/packages/", list: "[data-packages-catalog]", field: "[data-pkg-filter]", names: ".pkg-row__name" },
];

/** Types a name into the field of a list. Returns it, or "" when none of the last names makes a difference. */
async function narrowDown(tab: Tab, field: string, names: string): Promise<string> {
  const all = await tab.run(textsShown, names);
  if (all.length < 2) return "";
  await tab.click(field);
  for (const name of all.slice(-5).reverse()) {
    await tab.type(name);
    const matching = await tab.run(textsShown, names);
    assert.ok(matching.includes(name), `${name} does not find itself`);
    if (matching.length !== all.length) return name;
    await tab.press("Escape");
  }
  return "";
}

for (const { path, list, field, names } of LISTS) {
  test(`the list on ${path} is still filtered after going back`, async (t) => {
    const tab = await openTab(t);
    await tab.reduceMotion();
    await tab.go(path);
    const lists = await tab.run((wanted) => document.querySelectorAll(wanted).length, list);
    if (lists !== 1) return t.skip(`This page has ${lists} such lists, and only a single one keeps its state`);
    const [input, items] = [`${list} ${field}`, `${list} ${names}`];
    if (!(await has(tab, input))) return t.skip("This list has no filter");
    const name = await narrowDown(tab, input, items);
    if (!name) return t.skip("No name narrows this list down");

    const matching = await tab.run(textsShown, items);
    await leaveAndComeBack(t, tab, () => tab.go("/"));
    const hasText = (wanted: string, text: string): boolean =>
      document.querySelector<HTMLInputElement>(wanted)?.value === text;
    await tab.until(hasText, input, name);
    assert.deepEqual(await tab.run(textsShown, items), matching);
  });
}

test("the repositories with write access are downloaded once the reader opens them", async (t) => {
  const tab = await openTab(t);
  await tab.reduceMotion();
  await tab.go("/packages/");
  const [json, packed] = await tab.run(() => {
    const settings = document.querySelector<HTMLElement>("[data-write-access]")?.dataset;
    const addressOf = (file?: string): string | undefined => file && new URL(file, location.href).href;
    return [addressOf(settings?.writeAccessSrc), addressOf(settings?.writeAccessPacked)];
  });
  if (!json) return t.skip("This site has no such list");
  const downloads = (): string[] => tab.requests.filter((address) => address === json || address === packed);
  assert.deepEqual(downloads(), []);
  await tab.click("[data-write-access] > summary");
  await tab.until(() => !/^(?:Loading…)?$/.test(document.querySelector("[data-wa-status]")?.textContent ?? ""));
  assert.deepEqual(downloads(), [packed ?? json]);
  const [status = ""] = await tab.run(textsShown, "[data-wa-status]");
  assert.doesNotMatch(status, /^Could not/);

  const names = "[data-wa-orgs] .wa__org-name";
  const name = (await tab.run(textsShown, names)).at(-1);
  if (!name) return t.skip("The list is empty");
  await tab.click("[data-wa-org-filter]");
  await tab.type(name);
  const matching = await tab.run(textsShown, names);
  assert.ok(matching.includes(name));
  assert.deepEqual(matching.filter((text) => !text.toLowerCase().includes(name.toLowerCase())), []);

  await tab.click("[data-wa-orgs] button:not([hidden])");
  assert.equal(await tab.run(() => document.activeElement?.matches("[data-wa-repos-title]")), true);
  assert.deepEqual(await tab.run(textsShown, "[data-wa-repos-title]"), matching.slice(0, 1));
});
