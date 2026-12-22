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

test("no script fails on the main pages and the latest posts", async (t) => {
  const tab = await openTab(t);
  const pages = ["/", "/posts/", "/series/", "/tags/", "/stats/", "/packages/", "/search/", "/404.html"];
  const latest = rows.slice(0, 10).map(({ link }) => link);
  for (const page of [...pages, ...latest]) await tab.go(page);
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

  await tab.run(() => void Object.assign(window, { wasHereBefore: true }));
  await tab.click(`#search-results a.search-link[href$="${post.link}"]`);
  await tab.until(isOnPage, post.link);
  await tab.back();
  await tab.until(isOnPage, "/search/");
  await tab.until(isFound, post.link);
  assert.equal(await tab.run(() => document.querySelector<HTMLInputElement>("#search-query")?.value), post.title);
  t.diagnostic(`The browser had kept the page: ${await tab.run(() => "wasHereBefore" in window)}`);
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

test("a list of projects is still filtered after going back", async (t) => {
  const tab = await openTab(t);
  await tab.go("/stats/");
  if (!(await has(tab, "[data-meerkat-filter]"))) return t.skip("This site has no list of projects");
  const shown = () =>
    [...document.querySelectorAll<HTMLElement>("[data-meerkat-item]:not([hidden])")].map((item) => item.dataset.name);
  const name = (await tab.run(shown)).at(-1) ?? assert.fail("The list is empty");
  const isOnly = (wanted: string): boolean => {
    const items = document.querySelectorAll<HTMLElement>("[data-meerkat-item]:not([hidden])");
    return items.length === 1 && items[0]?.dataset.name === wanted;
  };
  await tab.click("[data-meerkat-filter]");
  await tab.type(name);
  await tab.until(isOnly, name);
  await tab.go("/");
  await tab.back();
  await tab.until(isOnPage, "/stats/");
  await tab.until(isOnly, name);
  assert.equal(await tab.run(() => document.querySelector<HTMLInputElement>("[data-meerkat-filter]")?.value), name);
});
