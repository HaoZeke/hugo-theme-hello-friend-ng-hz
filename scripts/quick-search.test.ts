// The quick search. Its files are never loaded here, and a plain button stands in for DocSearch.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import type {} from "../assets/js/quick-search.ts";
import { HIDDEN_DIALOGS, click, comeBack, expectElement, find, openPage, press, settle } from "./test-support/page.ts";

const INTEGRITY = `sha384-${"A".repeat(64)}`;
const SEARCH_PAGE = "https://example.com/search/";

const MARKUP = `
  <a id="header-link" href="/search/" data-quick-search>Search</a>
  <div id="docsearch-footer" data-application="APP" data-index="posts" data-key="KEY" data-search-url="/search/"
    data-docsearch-css="/docsearch.css" data-docsearch-css-integrity="${INTEGRITY}"
    data-docsearch-js="/docsearch.js" data-docsearch-js-integrity="${INTEGRITY}">
    <a href="/search/">Search</a>
  </div>`;

const SEARCH_FIELD = '<input id="search-query" value="rust">';

/** What DocSearch 3.9 adds to the page when it opens. */
const WINDOW = `
  <div class="DocSearch DocSearch-Container" role="button" tabindex="0" aria-expanded="true" aria-haspopup="listbox"
    aria-labelledby="docsearch-label">
    <div class="DocSearch-Modal">
      <header class="DocSearch-SearchBar"><input class="DocSearch-Input"></header>
      <div class="DocSearch-Dropdown"></div>
    </div>
  </div>`;

type DocSearch = NonNullable<Window["docsearch"]>;
type DocSearchFile = HTMLLinkElement | HTMLScriptElement;

const container = () => find("#docsearch-footer");
const headerLink = () => find("#header-link");
const footerLink = () => find("#docsearch-footer a");
const searchField = () => find<HTMLInputElement>("#search-query");
const isBusy = () => container().hasAttribute("aria-busy");

interface Setup {
  /** What the page has besides the two links. */
  markup?: string;
  settings?: DOMStringMap;
}

async function openSite(t: TestContext, { markup = "", settings = {} }: Setup = {}) {
  // The script waits eight seconds for its files, and with a real clock Node would as well.
  t.mock.timers.reset();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { visits, run } = openPage(t, MARKUP + markup);
  Object.assign(container().dataset, settings);
  const site = {
    visits,
    /** The files that the page has asked for and that have not been answered. */
    files: [] as DocSearchFile[],
    /** The servers that the page has connected to. */
    servers: [] as string[],
    /** The options of every widget that was made. */
    widgets: [] as Parameters<DocSearch>[0][],
    /** How often the button of the widget was clicked. */
    opens: 0,
  };
  document.head.prepend = (link) => void site.files.unshift(link as DocSearchFile);
  document.head.append = (added) => {
    const file = added as DocSearchFile;
    if ("rel" in file && file.rel === "preconnect") site.servers.push(file.href);
    else site.files.push(file);
  };
  window.docsearch = (options) => {
    site.widgets.push(options);
    container().innerHTML = '<button class="DocSearch-Button">Search</button>';
    find(".DocSearch-Button").addEventListener("click", () => (site.opens += 1));
  };
  await run("quick-search.ts");
  return site;
}

type Site = Awaited<ReturnType<typeof openSite>>;

async function answerFiles({ files }: Site, outcome: "load" | "error"): Promise<void> {
  for (const file of files.splice(0)) file.dispatchEvent(new Event(outcome));
  await settle();
}

/** Opens DocSearch for the first time. Returns the options that it was given. */
async function openDocSearch(site: Site, link: HTMLElement = headerLink()): Promise<Parameters<DocSearch>[0]> {
  click(link);
  await answerFiles(site, "load");
  assert.equal(site.widgets.length, 1);
  return site.widgets[0]!;
}

function goOffline(): void {
  Object.defineProperty(navigator, "onLine", { value: false });
}

function describeFile(file: DocSearchFile): (string | null)[] {
  const address = "src" in file ? file.src : file.href;
  return [address, ...["integrity", "crossorigin", "referrerpolicy"].map((name) => file.getAttribute(name))];
}

test("the first click loads DocSearch and opens it, and later ones only open it", async (t) => {
  const site = await openSite(t);
  assert.deepEqual(site.files, []);
  assert.deepEqual(site.servers, []);
  assert.equal(click(headerLink()).defaultPrevented, true);
  click(footerLink());
  assert.deepEqual(site.files.map(describeFile), [
    ["https://example.com/docsearch.css", INTEGRITY, null, null],
    ["https://example.com/docsearch.js", INTEGRITY, null, null],
  ]);
  assert.deepEqual(site.servers, ["https://app-dsn.algolia.net/"]);
  assert.equal(isBusy(), true);
  await answerFiles(site, "load");
  assert.equal(isBusy(), false);
  assert.equal(site.opens, 1);

  click(headerLink());
  press(document.body, "k", { ctrlKey: true });
  press(document.body, "/");
  assert.equal(site.opens, 4);
  assert.equal(site.widgets.length, 1);
  assert.deepEqual(site.files, []);
  assert.deepEqual(site.visits, []);
});

test("DocSearch gets its settings, and leads to the search page for what it does not find", async (t) => {
  const options = await openDocSearch(await openSite(t));
  assert.equal(options.container, "#docsearch-footer");
  assert.deepEqual([options.appId, options.indexName, options.apiKey], ["APP", "posts", "KEY"]);
  assert.equal(options.placeholder, "Search posts and snippets");
  assert.equal(options.getMissingResultsUrl({ query: "fortran & f2py" }), `${SEARCH_PAGE}?q=fortran+%26+f2py`);
  assert.equal(find(".DocSearch-Button").getAttribute("aria-label"), "Search");
});

test("a file on another host is fetched without credentials or a referrer", async (t) => {
  const address = "https://cdn.example.net/docsearch.js";
  const site = await openSite(t, { settings: { docsearchJs: address } });
  click(headerLink());
  assert.deepEqual(site.files.map(describeFile), [
    ["https://example.com/docsearch.css", INTEGRITY, null, null],
    [address, INTEGRITY, "anonymous", "no-referrer"],
  ]);
});

test("the search page opens when DocSearch is not set up, or its files cannot be trusted", async (t) => {
  for (const settings of [
    { application: "" },
    { docsearchCss: "" },
    { docsearchJs: "http://cdn.example.net/docsearch.js" },
    { docsearchJsIntegrity: "not a hash" },
  ]) {
    const site = await openSite(t, { settings });
    click(headerLink());
    await settle();
    assert.deepEqual(site.visits, [SEARCH_PAGE], JSON.stringify(settings));
    assert.deepEqual(site.files, []);
  }
});

test("the link in the footer says where the search page is when nothing else does", async (t) => {
  const { visits, run } = openPage(t, '<div id="docsearch-footer"><a href="/blog/search/">Search</a></div>');
  await run("quick-search.ts");
  press(document.body, "/");
  await settle();
  assert.deepEqual(visits, ["https://example.com/blog/search/"]);
});

test("the search page opens when DocSearch does not start, and the next click tries again", async (t) => {
  const site = await openSite(t);
  click(headerLink());
  await answerFiles(site, "error");
  assert.deepEqual(site.visits, [SEARCH_PAGE]);
  assert.equal(isBusy(), false);

  const { docsearch } = window;
  delete window.docsearch;
  click(headerLink());
  await answerFiles(site, "load");
  assert.deepEqual(site.visits, [SEARCH_PAGE, SEARCH_PAGE]);

  window.docsearch = docsearch;
  await openDocSearch(site);
  assert.equal(site.opens, 1);
  assert.equal(site.visits.length, 2);
});

test("the search page opens when the files take longer than eight seconds", async (t) => {
  const site = await openSite(t);
  click(headerLink());
  t.mock.timers.tick(7999);
  await settle();
  assert.deepEqual(site.visits, []);
  t.mock.timers.tick(1);
  await settle();
  assert.deepEqual(site.visits, [SEARCH_PAGE]);
  assert.equal(isBusy(), false);
});

test("the search page opens at once without a connection", async (t) => {
  const site = await openSite(t);
  goOffline();
  click(headerLink());
  click(footerLink());
  press(document.body, "k", { metaKey: true });
  press(document.body, "/");
  assert.deepEqual(site.visits, [SEARCH_PAGE, SEARCH_PAGE, SEARCH_PAGE, SEARCH_PAGE]);
  assert.deepEqual(site.files, []);
});

test("the query moves to the search page when Algolia does not answer", async (t) => {
  const site = await openSite(t, { markup: '<input class="DocSearch-Input" value=" fortran & f2py ">' });
  const { transformSearchClient } = await openDocSearch(site);
  const answer = { results: [] };
  let isDown = false;
  const client = transformSearchClient({
    search: async () => {
      if (isDown) throw new Error("blocked");
      return answer;
    },
  });
  assert.equal(await client.search([]), answer);
  assert.deepEqual(site.visits, []);
  isDown = true;
  await assert.rejects(client.search([]), /blocked/);
  assert.deepEqual(site.visits, [`${SEARCH_PAGE}?q=fortran+%26+f2py`]);

  // DocSearch stays closed until the browser says that it is online again.
  click(headerLink());
  assert.equal(site.opens, 1);
  assert.equal(site.visits.at(-1), SEARCH_PAGE);
  window.dispatchEvent(new Event("online"));
  click(headerLink());
  assert.equal(site.opens, 2);
});

test("the window of DocSearch says that it covers the page, and how much it has found", async (t) => {
  await openDocSearch(await openSite(t));
  document.body.insertAdjacentHTML("beforeend", WINDOW);
  document.body.classList.add("DocSearch--active");
  await settle();
  const dialog = find('[role="dialog"]');
  assert.equal(dialog.className, "DocSearch-Modal");
  assert.equal(dialog.getAttribute("aria-modal"), "true");
  assert.equal(dialog.getAttribute("aria-label"), "Search");
  assert.deepEqual(dialog.parentElement?.getAttributeNames(), ["class"]);

  const messageFor = async (query: string, results: string): Promise<string | null> => {
    find<HTMLInputElement>(".DocSearch-Input").value = query;
    find(".DocSearch-Dropdown").innerHTML = results;
    await settle();
    t.mock.timers.tick(250);
    return find('[role="status"]', dialog).textContent;
  };
  const hit = '<li class="DocSearch-Hit">A post</li>';
  assert.equal(await messageFor("", hit), "", "What the reader has opened before is no result");
  assert.equal(await messageFor("rust", hit), "1 result");
  assert.equal(await messageFor("r", hit + hit), "2 results");
  const nothing = '<p class="DocSearch-Title">No results for "<strong>cobol</strong>"</p>';
  assert.equal(await messageFor("cobol", nothing), 'No results for "cobol"');
});

test("the focus goes back when DocSearch closes", async (t) => {
  const showDocSearch = async (isOpen: boolean): Promise<void> => {
    document.body.classList.toggle("DocSearch--active", isOpen);
    await settle();
  };
  await openDocSearch(await openSite(t));
  const focus = t.mock.method(headerLink(), "focus");
  await showDocSearch(true);
  assert.equal(focus.mock.callCount(), 0);
  await showDocSearch(false);
  assert.deepEqual(
    focus.mock.calls.map((call) => call.arguments),
    [[{ preventScroll: true }]],
  );

  // The link in the footer is gone, because the button of the widget has replaced it.
  await openDocSearch(await openSite(t), footerLink());
  await showDocSearch(true);
  await showDocSearch(false);
  expectElement(document.activeElement, find(".DocSearch-Button"));
});

test("links from DocSearch to this site open in the same tab", async (t) => {
  const { visits } = await openSite(t, {
    markup: `<div class="DocSearch-Help">
      <a id="here" href="/search/?q=rust">Search the local offline archive</a>
      <a id="elsewhere" href="https://www.algolia.com/">Algolia</a>
    </div>`,
  });
  assert.equal(click(find("#here")).defaultPrevented, true);
  assert.deepEqual(visits, [`${SEARCH_PAGE}?q=rust`]);
  assert.equal(click(find("#here"), { ctrlKey: true }).defaultPrevented, false);
  assert.equal(click(find("#elsewhere")).defaultPrevented, false);
  assert.equal(visits.length, 1);
});

/** Presses a key as a reader would. Returns whether DocSearch, which listens on the window, gets it. */
function reachesDocSearch(target: EventTarget, key: string, init?: KeyboardEventInit): boolean {
  let isReached = false;
  const listener = (): void => void (isReached = true);
  window.addEventListener("keydown", listener);
  press(target, key, init);
  window.removeEventListener("keydown", listener);
  return isReached;
}

test("DocSearch does not get the keys that open it from here", async (t) => {
  const site = await openSite(t, { markup: '<input id="other">' });
  assert.equal(reachesDocSearch(document.body, "k", { ctrlKey: true }), false);
  assert.equal(site.files.length, 2);
  assert.equal(reachesDocSearch(document.body, "/"), false);
  assert.equal(reachesDocSearch(document.body, "k"), true);
  assert.equal(reachesDocSearch(find("#other"), "/"), true);
  document.body.classList.add("DocSearch--active");
  assert.equal(reachesDocSearch(document.body, "k", { ctrlKey: true }), true);
});

test("/ is left to an open book, and Ctrl+K still searches the site", async (t) => {
  const site = await openSite(t);
  document.documentElement.dataset.reading = "";
  assert.equal(reachesDocSearch(document.body, "/"), true);
  assert.equal(press(document.body, "/").defaultPrevented, false);
  assert.deepEqual(site.files, []);
  assert.equal(reachesDocSearch(document.body, "k", { ctrlKey: true }), false);
  assert.equal(site.files.length, 2);
});

test("/ does nothing when the reader has turned it off, and Ctrl+K still works", async (t) => {
  const site = await openSite(t);
  localStorage.setItem("hf-shortcuts", "off");
  assert.equal(reachesDocSearch(document.body, "/"), false);
  assert.equal(press(document.body, "/").defaultPrevented, false);
  assert.deepEqual(site.files, []);
  assert.equal(press(document.body, "k", { ctrlKey: true }).defaultPrevented, true);
  assert.equal(site.files.length, 2);

  // A browser that fills in a form sends events without a key.
  const event = new KeyboardEvent("keydown", { ctrlKey: true, bubbles: true });
  Object.defineProperty(event, "key", { value: undefined });
  assert.doesNotThrow(() => document.body.dispatchEvent(event));
});

test("Ctrl+K with another key is left to the browser", async (t) => {
  const site = await openSite(t);
  for (const other of ["shiftKey", "altKey"]) {
    assert.equal(press(document.body, "K", { ctrlKey: true, [other]: true }).defaultPrevented, false, other);
  }
  assert.deepEqual(site.files, []);
  // With Caps Lock on, the key is a capital as well.
  assert.equal(press(document.body, "K", { ctrlKey: true }).defaultPrevented, true);
  assert.equal(site.files.length, 2);
});

test("a dialog that is in the page but hidden does not switch the keys off", async (t) => {
  for (const markup of HIDDEN_DIALOGS) {
    const site = await openSite(t, { markup });
    press(document.body, "/");
    assert.equal(site.files.length, 2, markup);
  }
});

test("the keys do nothing while a dialog is open, not even what the browser does with them", async (t) => {
  for (const markup of ["<dialog open></dialog>", '<div aria-modal="true"></div>']) {
    const site = await openSite(t, { markup });
    assert.equal(reachesDocSearch(document.body, "/"), false);
    assert.equal(reachesDocSearch(document.body, "k", { ctrlKey: true }), false);
    assert.equal(press(document.body, "/").defaultPrevented, true);
    assert.equal(press(document.body, "k", { ctrlKey: true }).defaultPrevented, true);
    assert.deepEqual(site.files, []);
  }
});

test("a key that is held down opens DocSearch once", async (t) => {
  const site = await openSite(t);
  await openDocSearch(site);
  assert.equal(site.opens, 1);
  press(document.body, "k", { ctrlKey: true });
  assert.equal(press(document.body, "k", { ctrlKey: true, repeat: true }).defaultPrevented, true);
  assert.equal(site.opens, 2);
});

test("on the search page its own field takes the focus", async (t) => {
  const site = await openSite(t, { markup: SEARCH_FIELD });
  assert.equal(click(headerLink()).defaultPrevented, true);
  expectElement(document.activeElement, searchField());
  assert.deepEqual([searchField().selectionStart, searchField().selectionEnd], [0, 4]);
  searchField().blur();
  assert.equal(reachesDocSearch(document.body, "/"), false);
  expectElement(document.activeElement, searchField());
  assert.deepEqual(site.files, []);

  // The link in the footer is the way to Algolia from here.
  await openDocSearch(site, footerLink());
  assert.equal(site.opens, 1);
});

test("on the search page the footer link leads to the field when there is no connection", async (t) => {
  const site = await openSite(t, { markup: SEARCH_FIELD });
  goOffline();
  click(footerLink());
  expectElement(document.activeElement, searchField());
  assert.deepEqual(site.visits, []);
});

test("a page that comes back while DocSearch loads can open it, and makes one widget", async (t) => {
  const site = await openSite(t);
  click(headerLink());
  comeBack();
  assert.equal(isBusy(), false);
  await openDocSearch(site);
  assert.equal(isBusy(), false);
  assert.equal(site.opens, 1);
});

test("nothing opens by itself on a page that the reader has left while DocSearch was loading", async (t) => {
  const site = await openSite(t);
  click(headerLink());
  comeBack();
  await answerFiles(site, "error");
  assert.deepEqual(site.visits, []);

  click(headerLink());
  comeBack();
  await answerFiles(site, "load");
  assert.equal(site.opens, 0);
  click(headerLink());
  assert.equal(site.opens, 1);
  assert.equal(site.widgets.length, 1);
});

test("a click that asks for a new tab is left to the browser", async (t) => {
  const site = await openSite(t);
  for (const link of [headerLink(), footerLink()]) {
    assert.equal(click(link, { ctrlKey: true }).defaultPrevented, false);
  }
  assert.deepEqual(site.files, []);
});
