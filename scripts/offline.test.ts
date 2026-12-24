// The script that tells the service worker which article is open, and the page that lists the stored ones.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { type KeptPage, type Visit, listKey, storeName } from "../assets/js/lib/offline-store.ts";
import { click, comeBack, expectElement, find, openPage, settle, textsOf, until } from "./test-support/page.ts";
import { type Stores, WORKER, openStores, setGlobal } from "./test-support/worker.ts";

const SITE = "https://example.com";

/** Runs a script with these settings on a page. */
async function run(t: TestContext, script: string, settings: string, markup = "", path = "/"): Promise<void> {
  const page = openPage(t, `${markup}<script ${settings}></script>`, SITE + path);
  document.documentElement.lang = "en-us";
  Object.defineProperty(document, "currentScript", { value: find("script") });
  await page.run(script);
}

interface Browser {
  /** The addresses of the workers that the page has registered. */
  registered: string[];
  /** What the page has told the worker. */
  visits: Visit[];
  /** The page has loaded these files as well. */
  load(...addresses: string[]): void;
}

const entriesFor = (addresses: string[]): PerformanceEntryList =>
  addresses.map((name) => ({ name }) as PerformanceEntry);

/** Opens a page that has loaded some files and pictures, in a browser that allows service workers or not. */
async function open(
  t: TestContext,
  settings: string,
  { files = [], pictures = "", path = "/posts/a/", isAllowed = true }: {
    files?: string[];
    pictures?: string;
    path?: string;
    isAllowed?: boolean;
  } = {},
): Promise<Browser> {
  const watchers: ((list: { getEntries(): PerformanceEntryList }) => void)[] = [];
  const browser: Browser = {
    registered: [],
    visits: [],
    load: (...addresses) => {
      for (const tell of watchers) tell({ getEntries: () => entriesFor(addresses) });
    },
  };
  t.mock.method(performance, "getEntriesByType", () => entriesFor(files));
  setGlobal(
    t,
    "PerformanceObserver",
    class {
      constructor(tell: (typeof watchers)[number]) {
        watchers.push(tell);
      }
      observe(): void {}
    },
  );
  await run(t, "offline.ts", settings, pictures, path);
  for (const image of document.querySelectorAll("img")) {
    // happy-dom loads no pictures.
    Object.defineProperty(image, "complete", { value: image.loading !== "lazy" });
    Object.defineProperty(image, "currentSrc", { value: image.loading === "lazy" ? "" : image.src });
  }
  const active = { postMessage: (visit: Visit) => browser.visits.push(visit) };
  Object.defineProperty(navigator, "serviceWorker", {
    value: {
      register: async (address: string) => {
        if (!isAllowed) throw new DOMException("Not in a private window", "SecurityError");
        browser.registered.push(address);
      },
      ready: Promise.resolve({ active }),
    },
  });
  return browser;
}

const loaded = async (): Promise<void> => {
  window.dispatchEvent(new Event("load"));
  await settle();
};

test("after an article has loaded, the worker is told about it and about its files", async (t) => {
  const settings = 'data-worker="/sw.js" data-list-page="/offline/" data-max-pages="60" data-title="A &amp; B"';
  const browser = await open(t, settings, {
    files: [
      `${SITE}/main.css`,
      `${SITE}/js/menu.js?v=2`,
      `${SITE}/index.json`,
      `${SITE}/plot.svg#ink`,
      "https://other.example/count.js",
      `${SITE}.example/a.css`,
    ],
    pictures: `<img src="/a.png"><img src="/plot.svg"><img loading="lazy" src="/later.png">
      <img src="data:image/gif;base64,">`,
    path: "/posts/a/?utm_source=feed#more",
  });
  assert.deepEqual(browser.registered, []);
  await loaded();
  assert.deepEqual(browser.registered, ["/sw.js"]);
  const files = ["/main.css", "/js/menu.js?v=2", "/plot.svg", "/a.png"].map((path) => SITE + path);
  assert.deepEqual(browser.visits, [
    {
      address: `${SITE}/posts/a/`,
      title: "A & B",
      language: "en-us",
      files,
      isNew: true,
      listPage: `${SITE}/offline/`,
      maxPages: 60,
    },
  ]);

  // It hears about each other file once, and about nothing that is no part of the look of the page.
  browser.load(`${SITE}/later.png`, `${SITE}/a.png`);
  browser.load(`${SITE}/later.png`, `${SITE}/data.json`);
  assert.deepEqual(
    browser.visits.slice(1).map(({ files, isNew }) => ({ files, isNew })),
    [{ files: [`${SITE}/later.png`], isNew: false }],
  );
});

test("a page that is no article names the page with the list, and nothing about itself", async (t) => {
  const browser = await open(t, 'data-worker="/sw.js" data-list-page="/offline/" data-max-pages="60"', { path: "/" });
  await loaded();
  assert.deepEqual(browser.visits.map(({ address, title }) => ({ address, title })), [
    { address: `${SITE}/`, title: undefined },
  ]);
  browser.load(`${SITE}/later.png`);
  assert.equal(browser.visits.length, 1);
});

test("a site can do without a page for the list", async (t) => {
  const browser = await open(t, 'data-worker="/sw.js" data-max-pages="5" data-title="A"');
  await loaded();
  assert.deepEqual(browser.visits.map(({ listPage, maxPages }) => ({ listPage, maxPages })), [
    { listPage: undefined, maxPages: 5 },
  ]);
});

test("a browser that does not allow service workers shows the page without an error", async (t) => {
  const browser = await open(t, 'data-worker="/sw.js" data-max-pages="60" data-title="A"', { isAllowed: false });
  await loaded();
  assert.deepEqual(browser.visits, []);
});

const PARTS = `
  <main id="main-content" tabindex="-1">
    <div data-offline="notice" hidden><button data-offline="retry">Try again</button></div>
    <section data-offline="list" hidden>
      <ul data-offline="pages"></ul><button data-offline="remove">Remove</button>
    </section>
    <p data-offline="empty" hidden>Nothing</p>
  </main>`;

const pageOf = (path: string, title: string, language = "en-us"): KeptPage => ({
  address: SITE + path,
  title,
  language,
  files: [],
});

/** Opens the page with the list at a path, in a browser that has stored these articles. */
async function openList(t: TestContext, pages: KeptPage[], path = "/offline/"): Promise<Stores> {
  const stores = openStores(t);
  await store(pages);
  await run(t, "offline-page.ts", 'data-worker="/sw.js" data-list-page="/offline/"', PARTS, path);
  await settle();
  return stores;
}

async function store(pages: KeptPage[]): Promise<void> {
  const cache = await caches.open(storeName(WORKER));
  await cache.put(listKey(WORKER), new Response(JSON.stringify({ pages })));
}

/** The names of the parts that are not hidden themselves. */
const shownParts = (): string[] => {
  const parts = document.querySelectorAll<HTMLElement>("[data-offline]:not([hidden])");
  return [...parts].map(({ dataset }) => dataset.offline ?? "");
};

test("the page lists the stored articles, and says in which language another one is", async (t) => {
  await openList(t, [pageOf("/posts/b/", "B <1>"), pageOf("/fr/posts/a/", "Un", "fr-fr")]);
  assert.deepEqual(shownParts(), ["retry", "list", "pages", "remove"]);
  const links = [...document.querySelectorAll("a")].map(({ href, textContent, lang, hreflang }) => ({
    href,
    textContent,
    lang,
    hreflang,
  }));
  assert.deepEqual(links, [
    { href: `${SITE}/posts/b/`, textContent: "B <1>", lang: "", hreflang: "" },
    { href: `${SITE}/fr/posts/a/`, textContent: "Un", lang: "fr-fr", hreflang: "fr-fr" },
  ]);
  // Another tab has stored one more when the reader comes back.
  await store([pageOf("/posts/c/", "C")]);
  comeBack();
  await until(() => textsOf("a").join() === "C");
});

test("the reader can remove all articles", async (t) => {
  const stores = await openList(t, [pageOf("/posts/a/", "A")]);
  click(find('[data-offline="remove"]'));
  await until(() => !textsOf("a").length);
  assert.deepEqual(stores.names(), []);
  assert.deepEqual(shownParts(), ["retry", "pages", "remove", "empty"]);
  assert.equal(find('[data-offline="list"]').hidden, true);
  // The button is hidden now, so the focus moves to the text around it.
  expectElement(document.activeElement, find("#main-content"));
});

test("in place of another page it says why, and loads that one when there is a connection again", async (t) => {
  let reloads = 0;
  await openList(t, [], "/posts/z/");
  location.reload = () => void (reloads += 1);
  assert.deepEqual(shownParts(), ["notice", "retry", "pages", "remove", "empty"]);
  click(find('[data-offline="retry"]'));
  window.dispatchEvent(new Event("online"));
  assert.equal(reloads, 2);
});

test("at its own address it stays when the connection comes back", async (t) => {
  let reloads = 0;
  await openList(t, []);
  location.reload = () => void (reloads += 1);
  window.dispatchEvent(new Event("online"));
  assert.equal(reloads, 0);
  assert.equal(find('[data-offline="notice"]').hidden, true);
});

test("a browser that forbids the store has an empty list", async (t) => {
  openStores(t);
  t.mock.method(caches, "match", async () => {
    throw new DOMException("Not in a private window", "SecurityError");
  });
  await run(t, "offline-page.ts", 'data-worker="/sw.js" data-list-page="/offline/"', PARTS, "/offline/");
  await settle();
  assert.equal(find('[data-offline="empty"]').hidden, false);
});
