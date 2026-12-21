import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const PAGEFIND_SRC = readFileSync(join(ROOT, "assets/js/pagefind-search.js"), "utf8");
const QUICK_SEARCH_SRC = readFileSync(join(ROOT, "assets/js/quick-search.js"), "utf8");
const ARCHIVE_SEARCH_SRC = readFileSync(join(ROOT, "assets/js/archive-search.js"), "utf8");
const COMMAND_PALETTE_SRC = readFileSync(join(ROOT, "assets/js/command-palette.js"), "utf8");
const ALGOLIA_FALLBACK_SRC = readFileSync(join(ROOT, "assets/js/algolia-fallback.js"), "utf8");

const toPlain = value => JSON.parse(JSON.stringify(value));
const flush = async () => {
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
};

function createPagefindHarness({ origin = "https://example.com", mockImport } = {}) {
  const parserCalls = [];
  class MockDOMParser {
    parseFromString(input, type) {
      parserCalls.push({ input, type });
      assert.equal(type, "text/html");
      const stripped = String(input)
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
        .replace(/<[^>]*>/g, "")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&#x27;/g, "'")
        .replace(/&amp;/g, "&");
      return { body: { textContent: stripped } };
    }
  }

  const windowObj = {};
  const sandbox = {
    window: windowObj,
    location: new URL(origin + "/search/"),
    URL,
    DOMParser: MockDOMParser,
    document: {
      createElement() {
        throw new Error("pagefind-search.js must not use document.createElement / innerHTML");
      },
    },
    __mockImport: mockImport || (async () => {
      throw new Error("unexpected dynamic import");
    }),
  };

  let replaced = 0;
  const patched = PAGEFIND_SRC.replace(/\bimport\(url\)/g, () => {
    replaced += 1;
    return "__mockImport(url)";
  });
  assert.equal(replaced, 1, "expected exactly one dynamic import(url) in pagefind-search.js");
  vm.runInNewContext(patched, sandbox, { filename: "pagefind-search.js" });
  assert.equal(typeof windowObj.pagefindSearch, "function");
  return { pagefindSearch: windowObj.pagefindSearch, parserCalls };
}

class MockElement {
  constructor(tagName, { id = "", attrs = {}, dataset = {}, classes = [] } = {}) {
    this.tagName = tagName.toLowerCase();
    this.id = id;
    this.attrs = new Map(Object.entries(attrs));
    this.dataset = { ...dataset };
    this.classes = new Set(classes);
    this.children = [];
    this.parent = null;
    this.isConnected = true;
    this.listeners = new Map();
    this.focused = 0;
    this.selected = 0;
    this.value = "";
    this.lastFocusOpts = undefined;
    this.clicked = 0;
    if (attrs.href !== undefined) this.href = attrs.href;
    if (attrs.src !== undefined) this.src = attrs.src;
  }

  getAttribute(name) {
    if (this.attrs.has(name)) return this.attrs.get(name);
    if (name === "href" && this.href !== undefined) return this.href;
    if (name === "src" && this.src !== undefined) return this.src;
    return null;
  }

  setAttribute(name, value) {
    this.attrs.set(name, String(value));
  }

  removeAttribute(name) {
    this.attrs.delete(name);
  }

  appendChild(child) {
    child.parent = this;
    child.isConnected = true;
    this.children.push(child);
    return child;
  }

  prepend(child) {
    child.parent = this;
    child.isConnected = true;
    this.children.unshift(child);
  }

  remove() {
    if (!this.parent) return;
    const idx = this.parent.children.indexOf(this);
    if (idx >= 0) this.parent.children.splice(idx, 1);
    this.parent = null;
    this.isConnected = false;
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }

  dispatch(type, overrides = {}) {
    const event = {
      defaultPrevented: false,
      button: 0,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      altKey: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
      ...overrides,
    };
    for (const fn of this.listeners.get(type) || []) {
      fn(event);
    }
    return event;
  }

  focus(opts) {
    this.focused += 1;
    this.lastFocusOpts = opts;
  }

  select() {
    this.selected += 1;
  }

  click() {
    this.clicked += 1;
  }

  querySelector(selector) {
    if (selector === "a") {
      return this.children.find(child => child.tagName === "a") || null;
    }
    if (selector === ".DocSearch-Button") {
      return this.children.find(child => child.classes.has("DocSearch-Button")) || null;
    }
    return null;
  }

  querySelectorAll(selector) {
    const wanted = selector.toLowerCase();
    return this.children.filter(child => child.tagName === wanted);
  }
}

function createQuickSearchHarness({
  origin = "https://example.com",
  pathname = "/posts/demo/",
  onLine = true,
  dataset = {},
  hasSearchQuery = false,
  headerHref = "/search/",
  footerHref = "/search/",
  shortcuts = "on",
  dialogOpen = false,
  popoverOpen = false,
  ariaModalOpen = false,
  popoverThrows = false,
  docsearchInputValue = "",
  onResourceLoad,
  setTimeout: customSetTimeout,
  clearTimeout: customClearTimeout,
} = {}) {
  const navigations = [];
  const docsearchCalls = [];
  const loadedResources = [];
  const docListeners = new Map();
  const winCaptureListeners = new Map();
  const winBubbleListeners = new Map();
  const observers = [];
  let mountedButton = null;

  const parsedLocation = new URL(pathname, origin);
  const locationObj = {
    origin: parsedLocation.origin,
    href: parsedLocation.href,
    protocol: parsedLocation.protocol,
    host: parsedLocation.host,
    hostname: parsedLocation.hostname,
    pathname: parsedLocation.pathname,
    assign(target) {
      navigations.push(String(target));
    },
  };

  const container = new MockElement("div", {
    id: "docsearch-footer",
    dataset: {
      application: "APP123",
      index: "blog-index",
      key: "SEARCHKEY",
      searchUrl: footerHref,
      ...dataset,
    },
  });
  const footerLink = new MockElement("a", { attrs: { href: footerHref } });
  container.appendChild(footerLink);

  const headerTrigger = new MockElement("a", {
    attrs: { href: headerHref, "data-quick-search": "" },
    classes: ["button"],
  });
  const searchQuery = hasSearchQuery ? new MockElement("input", { id: "search-query" }) : null;

  const body = new MockElement("body");
  const bodyClasses = new Set();
  const notifyBodyClassChange = () => {
    for (const obs of observers) {
      if (obs.connected && obs.target === body) {
        queueMicrotask(() =>
          obs.callback([{ type: "attributes", attributeName: "class", target: body }], obs)
        );
      }
    }
  };
  body.classList = {
    add(name) {
      bodyClasses.add(name);
      notifyBodyClassChange();
    },
    remove(name) {
      bodyClasses.delete(name);
      notifyBodyClassChange();
    },
    contains(name) {
      return bodyClasses.has(name);
    },
  };

  class MockMutationObserver {
    constructor(callback) {
      this.callback = callback;
      this.target = null;
      this.options = null;
      this.connected = false;
    }

    observe(target, options) {
      this.target = target;
      this.options = options;
      this.connected = true;
      observers.push(this);
    }

    disconnect() {
      this.connected = false;
    }
  }

  const windowObj = {
    location: locationObj,
    addEventListener(type, fn, options) {
      const capture = typeof options === "boolean" ? options : Boolean(options && options.capture);
      const map = capture ? winCaptureListeners : winBubbleListeners;
      if (!map.has(type)) map.set(type, []);
      map.get(type).push(fn);
    },
  };
  const navigatorObj = { onLine };
  const storageMap = new Map();
  if (shortcuts !== undefined) storageMap.set("hf-shortcuts", shortcuts);
  const localStorageObj = {
    getItem(key) {
      return storageMap.has(key) ? storageMap.get(key) : null;
    },
    setItem(key, value) {
      storageMap.set(key, String(value));
    },
  };

  const defaultOnResourceLoad = el => {
    if (el.tagName === "script") {
      windowObj.docsearch = opts => {
        docsearchCalls.push(opts);
        footerLink.parent = null;
        footerLink.isConnected = false;
        mountedButton = new MockElement("button", { classes: ["DocSearch-Button"] });
        container.children = [mountedButton];
        mountedButton.parent = container;
      };
    }
    if (typeof el.onload === "function") el.onload();
  };

  const head = new MockElement("head");
  const origPrepend = head.prepend.bind(head);
  const origAppendChild = head.appendChild.bind(head);
  head.prepend = child => {
    origPrepend(child);
    loadedResources.push(child);
    queueMicrotask(() => (onResourceLoad || defaultOnResourceLoad)(child, { windowObj, container }));
  };
  head.appendChild = child => {
    origAppendChild(child);
    loadedResources.push(child);
    queueMicrotask(() => (onResourceLoad || defaultOnResourceLoad)(child, { windowObj, container }));
    return child;
  };

  const documentObj = {
    head,
    body,
    activeElement: null,
    getElementById(id) {
      if (id === "docsearch-footer") return container;
      if (id === "search-query") return searchQuery;
      return null;
    },
    querySelector(selector) {
      if (selector === "dialog[open]") return dialogOpen ? {} : null;
      if (selector.includes(":popover-open")) {
        if (popoverThrows) throw new SyntaxError("invalid selector :popover-open");
        if (popoverOpen) return {};
        if (selector.includes('[aria-modal="true"]') && ariaModalOpen) return {};
        return null;
      }
      if (selector === '[aria-modal="true"]') return ariaModalOpen ? {} : null;
      if (selector === ".DocSearch-Input") {
        return docsearchInputValue ? { value: docsearchInputValue } : null;
      }
      return null;
    },
    querySelectorAll(selector) {
      if (selector === "[data-quick-search]") return [headerTrigger];
      return [];
    },
    createElement(tag) {
      return new MockElement(tag);
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
  };

  vm.runInNewContext(
    QUICK_SEARCH_SRC,
    {
      window: windowObj,
      document: documentObj,
      location: locationObj,
      navigator: navigatorObj,
      localStorage: localStorageObj,
      MutationObserver: MockMutationObserver,
      setTimeout: customSetTimeout || globalThis.setTimeout,
      clearTimeout: customClearTimeout || globalThis.clearTimeout,
      URL,
    },
    { filename: "quick-search.js" }
  );

  function dispatchKeydown(overrides = {}) {
    const event = {
      defaultPrevented: false,
      propagationStopped: false,
      immediatePropagationStopped: false,
      isComposing: false,
      repeat: false,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      key: "",
      target: { isContentEditable: false, closest: () => null },
      preventDefault() {
        this.defaultPrevented = true;
      },
      stopPropagation() {
        this.propagationStopped = true;
      },
      stopImmediatePropagation() {
        this.immediatePropagationStopped = true;
        this.propagationStopped = true;
      },
      ...overrides,
    };
    for (const fn of winCaptureListeners.get("keydown") || []) {
      if (event.immediatePropagationStopped) break;
      fn(event);
    }
    if (!event.propagationStopped) {
      for (const fn of docListeners.get("keydown") || []) {
        if (event.immediatePropagationStopped) break;
        fn(event);
      }
    }
    if (!event.propagationStopped) {
      for (const fn of winBubbleListeners.get("keydown") || []) {
        if (event.immediatePropagationStopped) break;
        fn(event);
      }
    }
    return event;
  }

  function dispatchDocumentClick(overrides = {}) {
    const event = {
      defaultPrevented: false,
      button: 0,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      altKey: false,
      target: { closest: () => null },
      preventDefault() {
        this.defaultPrevented = true;
      },
      ...overrides,
    };
    for (const fn of docListeners.get("click") || []) {
      fn(event);
    }
    return event;
  }

  function dispatchWindow(type, event = {}) {
    for (const fn of winBubbleListeners.get(type) || []) {
      fn(event);
    }
  }

  return {
    windowObj,
    documentObj,
    body,
    navigatorObj,
    localStorageObj,
    container,
    footerLink,
    headerTrigger,
    searchQuery,
    navigations,
    docsearchCalls,
    loadedResources,
    getMountedButton: () => mountedButton,
    dispatchKeydown,
    dispatchDocumentClick,
    dispatchWindow,
  };
}

test("search adapters parse cleanly, avoid innerHTML sinks, and drop jsdelivr fallback", () => {
  assert.doesNotThrow(() => new vm.Script(PAGEFIND_SRC, { filename: "pagefind-search.js" }));
  assert.doesNotThrow(() => new vm.Script(QUICK_SEARCH_SRC, { filename: "quick-search.js" }));
  assert.doesNotThrow(() => new vm.Script(ARCHIVE_SEARCH_SRC, { filename: "archive-search.js" }));
  assert.doesNotThrow(() => new vm.Script(COMMAND_PALETTE_SRC, { filename: "command-palette.js" }));
  assert.equal(PAGEFIND_SRC.includes("innerHTML"), false);
  assert.equal(ARCHIVE_SEARCH_SRC.includes("innerHTML"), false);
  assert.equal(COMMAND_PALETTE_SRC.includes("innerHTML"), false);
  assert.equal(QUICK_SEARCH_SRC.includes("cdn.jsdelivr.net"), false);
});

test("pagefind-search validates bundle URLs, applies pagefindBase options before init, and rejects unsafe schemes", async () => {
  const importedUrls = [];
  const lifecycle = [];
  const { pagefindSearch } = createPagefindHarness({
    origin: "https://example.com",
    mockImport: async url => {
      importedUrls.push(url);
      return {
        async options(opts) {
          lifecycle.push({ options: toPlain(opts) });
        },
        async init() {
          lifecycle.push("init");
        },
        async search() {
          return { results: [] };
        },
      };
    },
  });

  await pagefindSearch({}, "fortran", ["posts"], ["posts"]);
  await pagefindSearch(
    { pagefindBundle: "/blog/pagefind/pagefind.js", pagefindBase: "/blog/" },
    "fortran",
    ["posts"],
    ["posts"]
  );
  await pagefindSearch(
    { pagefindBundle: "/sub/pagefind/pagefind.js", pagefindBase: "https://evil.example/" },
    "fortran",
    ["posts"],
    ["posts"]
  );
  assert.deepEqual(importedUrls, [
    "https://example.com/pagefind/pagefind.js",
    "https://example.com/blog/pagefind/pagefind.js",
    "https://example.com/sub/pagefind/pagefind.js",
  ]);
  assert.deepEqual(lifecycle, [
    "init",
    { options: { baseUrl: "/blog/" } },
    "init",
    "init",
  ]);

  const badBundles = [
    "https://evil.example/pagefind.js",
    "//evil.example/pagefind.js",
    "javascript:alert(1)",
    "data:text/javascript,alert(1)",
    "https://user:pass@example.com/pagefind/pagefind.js",
    "\\\\evil.example\\pagefind.js",
  ];
  for (const bundle of badBundles) {
    await assert.rejects(
      () => pagefindSearch({ pagefindBundle: bundle }, "fortran", ["posts"], ["posts"]),
      /Invalid Pagefind bundle URL/
    );
  }
  assert.equal(importedUrls.length, 3);
});

test("pagefind-search always passes section filters when sections are selected before slicing to 30 results", async () => {
  const searchCalls = [];
  let dataReads = 0;

  const { pagefindSearch } = createPagefindHarness({
    origin: "https://example.com",
    mockImport: async () => ({
      async init() {},
      async search(query, opts) {
        searchCalls.push({ query, opts: opts ? toPlain(opts) : undefined });
        const results = Array.from({ length: 35 }, (_, i) => ({
          async data() {
            dataReads += 1;
            return {
              url: `/posts/item-${i}/`,
              excerpt: `Match <mark>${query}</mark> #${i}`,
              meta: { title: `Post ${i}`, date: "Jan 2, 2026", readingTime: "3" },
              filters: { section: ["posts"] },
            };
          },
        }));
        return { results };
      },
    }),
  });

  const single = await pagefindSearch({}, "numpy", ["posts"], ["posts", "snippets"]);
  assert.equal(single.length, 30);
  assert.equal(dataReads, 30);
  assert.deepEqual(searchCalls[0], {
    query: "numpy",
    opts: { filters: { section: "posts" } },
  });

  await pagefindSearch({}, "numpy", ["posts", "notes"], ["posts", "snippets", "notes"]);
  assert.deepEqual(searchCalls[1], {
    query: "numpy",
    opts: { filters: { section: { any: ["posts", "notes"] } } },
  });

  await pagefindSearch({}, "numpy", ["posts", "snippets"], ["posts", "snippets"]);
  assert.deepEqual(searchCalls[2], {
    query: "numpy",
    opts: { filters: { section: { any: ["posts", "snippets"] } } },
  });

  const empty = await pagefindSearch({}, "numpy", [], ["posts", "snippets"]);
  assert.deepEqual(toPlain(empty), []);
  assert.equal(searchCalls.length, 3);

  await pagefindSearch({}, "numpy", [], []);
  assert.deepEqual(searchCalls[3], {
    query: "numpy",
    opts: undefined,
  });
});

test("pagefind-search strips excerpt HTML safely via DOMParser, filters non-selected sections, and normalizes metadata", async () => {
  const { pagefindSearch, parserCalls } = createPagefindHarness({
    origin: "https://example.com",
    mockImport: async () => ({
      async init() {},
      async search() {
        return {
          results: [
            {
              async data() {
                return {
                  url: "/posts/2026/demo/",
                  excerpt:
                    '<p>Hello <mark>world</mark> &amp; <img src=x onerror="alert(1)"><script>evil()</script> &lt;tag&gt;</p>',
                  meta: {
                    title: "Title, with comma: and colon",
                    date: "Nov 15, 2026",
                    readingTime: "6",
                  },
                  filters: { section: ["posts"] },
                };
              },
            },
            {
              async data() {
                return {
                  url: "/snippets/tip/",
                  excerpt: "Plain snippet",
                  meta: { title: "Tip", readingTime: "0" },
                  filters: { section: ["snippets"] },
                };
              },
            },
            {
              async data() {
                return {
                  url: "/packages/",
                  excerpt: "Maintained packages",
                  meta: { title: "Packages", readingTime: "0" },
                  filters: { section: ["page"] },
                };
              },
            },
            {
              async data() {
                return {
                  url: "https://evil.example/phish/",
                  excerpt: "Should be dropped",
                  meta: { title: "Evil" },
                  filters: { section: ["posts"] },
                };
              },
            },
            {
              async data() {
                return {
                  url: "javascript:alert(1)",
                  excerpt: "Should also be dropped",
                  meta: { title: "XSS" },
                  filters: { section: ["posts"] },
                };
              },
            },
          ],
        };
      },
    }),
  });

  const rows = toPlain(await pagefindSearch({}, "world", ["posts", "snippets"], ["posts", "snippets"]));
  assert.equal(parserCalls.length, 1);
  assert.deepEqual(rows, [
    {
      row: {
        link: "https://example.com/posts/2026/demo/",
        title: "Title, with comma: and colon",
        section: "posts",
        date: "Nov 15, 2026",
        readingTime: "6",
        terms: [],
      },
      snippet: "Hello world & <tag>",
    },
    {
      row: {
        link: "https://example.com/snippets/tip/",
        title: "Tip",
        section: "snippets",
        date: "",
        readingTime: "",
        terms: [],
      },
      snippet: "Plain snippet",
    },
  ]);
});

test("pagefind-search clears cached loader after failure, busts module cache with ?r=<n>, and recovers on retry", async () => {
  const importedUrls = [];
  let attempts = 0;
  const { pagefindSearch } = createPagefindHarness({
    origin: "https://example.com",
    mockImport: async url => {
      importedUrls.push(url);
      attempts += 1;
      if (attempts === 1) throw new Error("404 missing bundle");
      if (attempts === 2) {
        return {
          async init() {
            throw new Error("init failed");
          },
        };
      }
      return {
        async init() {},
        async search() {
          return {
            results: [
              {
                async data() {
                  return {
                    url: "/posts/recovered/",
                    excerpt: "Recovered",
                    meta: { title: "Recovered" },
                    filters: { section: ["posts"] },
                  };
                },
              },
            ],
          };
        },
      };
    },
  });

  await assert.rejects(() => pagefindSearch({}, "retry", ["posts"], ["posts"]), /404 missing bundle/);
  await assert.rejects(() => pagefindSearch({}, "retry", ["posts"], ["posts"]), /init failed/);

  const rows = toPlain(await pagefindSearch({}, "retry", ["posts"], ["posts"]));
  assert.equal(attempts, 3);
  assert.deepEqual(importedUrls, [
    "https://example.com/pagefind/pagefind.js",
    "https://example.com/pagefind/pagefind.js?r=1",
    "https://example.com/pagefind/pagefind.js?r=2",
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].row.link, "https://example.com/posts/recovered/");
});

test("quick-search loads first-party same-origin DocSearch assets with SRI and no crossOrigin", async () => {
  const cssSri = "sha384-XMwByx5w8uj/lIF/JzG5ifeDnUBe9BURWnnD/Hk81DBN5iGIbno8pG5acrUlEhoA";
  const jsSri = "sha384-QhsjJ84XKaqUeM7eZpvYApdPamFboJLQg4BD2CCCSiUOL4cWzLp5caae6oW/oAXh";
  const harness = createQuickSearchHarness({
    origin: "https://example.com",
    dataset: {
      docsearchCss: "/vendor/docsearch/style.min.abc123.css",
      docsearchCssIntegrity: cssSri,
      docsearchJs: "/vendor/docsearch/docsearch.umd.def456.js",
      docsearchJsIntegrity: jsSri,
      searchUrl: "/search/",
    },
  });

  const ev = harness.headerTrigger.dispatch("click");
  assert.equal(ev.defaultPrevented, true);
  await flush();

  assert.equal(harness.loadedResources.length, 2);
  const link = harness.loadedResources.find(el => el.tagName === "link");
  const script = harness.loadedResources.find(el => el.tagName === "script");
  assert.equal(link.href, "https://example.com/vendor/docsearch/style.min.abc123.css");
  assert.equal(link.integrity, cssSri);
  assert.equal(link.crossOrigin, undefined);
  assert.equal(link.referrerPolicy, undefined);

  assert.equal(script.src, "https://example.com/vendor/docsearch/docsearch.umd.def456.js");
  assert.equal(script.integrity, jsSri);
  assert.equal(script.crossOrigin, undefined);
  assert.equal(script.referrerPolicy, undefined);

  assert.equal(harness.docsearchCalls.length, 1);
  const call = harness.docsearchCalls[0];
  assert.equal(call.container, "#docsearch-footer");
  assert.equal(call.placeholder, "Search posts and snippets");
  assert.equal(call.getMissingResultsUrl({ query: "fortran & f2py" }), "/search/?q=fortran%20%26%20f2py");
  assert.equal(typeof call.transformSearchClient, "function");
  assert.equal(call.translations.modal.noResultsScreen.reportMissingResultsText, "Not in Algolia yet?");
  assert.equal(
    call.translations.modal.noResultsScreen.reportMissingResultsLinkText,
    "Search the local offline archive"
  );
  assert.equal(call.translations.modal.errorScreen.titleText, "Unable to reach Algolia");
  assert.equal(harness.getMountedButton().clicked, 1);
  assert.equal(harness.getMountedButton().focused, 0);
  assert.equal(harness.container.getAttribute("aria-busy"), null);
});

test("quick-search loads explicit HTTPS overrides with CORS+SRI, navigates when assets omitted, and rejects unsafe URLs", async () => {
  const customSri = "sha384-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
  const httpsHarness = createQuickSearchHarness({
    origin: "https://example.com",
    dataset: {
      docsearchCss: "https://cdn.example.net/docsearch.css",
      docsearchCssIntegrity: customSri,
      docsearchJs: "https://cdn.example.net/docsearch.js",
      docsearchJsIntegrity: customSri,
      searchUrl: "/blog/fr/search/",
    },
  });

  httpsHarness.headerTrigger.dispatch("click");
  await flush();

  const link = httpsHarness.loadedResources.find(el => el.tagName === "link");
  const script = httpsHarness.loadedResources.find(el => el.tagName === "script");
  assert.equal(link.href, "https://cdn.example.net/docsearch.css");
  assert.equal(link.crossOrigin, "anonymous");
  assert.equal(link.referrerPolicy, "no-referrer");
  assert.equal(link.integrity, customSri);
  assert.equal(script.src, "https://cdn.example.net/docsearch.js");
  assert.equal(script.crossOrigin, "anonymous");
  assert.equal(script.referrerPolicy, "no-referrer");
  assert.equal(
    httpsHarness.docsearchCalls[0].getMissingResultsUrl({ query: "café" }),
    "/blog/fr/search/?q=caf%C3%A9"
  );

  const missingAssets = createQuickSearchHarness({ origin: "https://example.com" });
  missingAssets.headerTrigger.dispatch("click");
  await flush();
  assert.equal(missingAssets.loadedResources.length, 0);
  assert.equal(missingAssets.docsearchCalls.length, 0);
  assert.deepEqual(missingAssets.navigations, ["https://example.com/search/"]);

  const unsafeCases = [
    { docsearchCss: "/vendor/docsearch/style.min.css" },
    { docsearchJs: "/vendor/docsearch/docsearch.umd.js" },
    { docsearchCss: "/vendor/docsearch/style.min.css", docsearchJs: "javascript:alert(1)" },
    { docsearchCss: "/vendor/docsearch/style.min.css", docsearchJs: "http://evil.example/docsearch.js" },
    { docsearchCss: "/vendor/docsearch/style.min.css", docsearchJs: "//evil.example/docsearch.js" },
    { docsearchCss: "/vendor/docsearch/style.min.css", docsearchJs: "https://user:pass@cdn.example.net/docsearch.js" },
    { docsearchCss: "data:text/css,body{}", docsearchJs: "/vendor/docsearch/docsearch.umd.js" },
    {
      docsearchCss: "/vendor/docsearch/style.min.css",
      docsearchCssIntegrity: "not-a-valid-sri",
      docsearchJs: "/vendor/docsearch/docsearch.umd.js",
    },
  ];

  for (const overrides of unsafeCases) {
    const bad = createQuickSearchHarness({
      origin: "https://example.com",
      dataset: overrides,
    });
    bad.headerTrigger.dispatch("click");
    await flush();
    assert.equal(bad.loadedResources.length, 0);
    assert.equal(bad.docsearchCalls.length, 0);
    assert.deepEqual(bad.navigations, ["https://example.com/search/"]);
  }
});

test("quick-search routes offline clicks and shortcuts straight to /search/ without loading assets", async () => {
  const harness = createQuickSearchHarness({
    origin: "https://example.com",
    onLine: false,
    dataset: {
      docsearchCss: "/vendor/docsearch/style.min.css",
      docsearchJs: "/vendor/docsearch/docsearch.umd.js",
      searchUrl: "/search/",
    },
  });

  harness.headerTrigger.dispatch("click");
  harness.footerLink.dispatch("click");
  const keyEv = harness.dispatchKeydown({ key: "k", ctrlKey: true });
  const slashEv = harness.dispatchKeydown({ key: "/" });
  await flush();

  assert.equal(keyEv.defaultPrevented, true);
  assert.equal(slashEv.defaultPrevented, true);
  assert.equal(harness.loadedResources.length, 0);
  assert.equal(harness.docsearchCalls.length, 0);
  assert.deepEqual(harness.navigations, [
    "https://example.com/search/",
    "https://example.com/search/",
    "https://example.com/search/",
    "https://example.com/search/",
  ]);
});

test("quick-search handles repeat clicks on mounted widget, modifier clicks, and /search/ focus", async () => {
  const harness = createQuickSearchHarness({
    origin: "https://example.com",
    dataset: {
      docsearchCss: "/vendor/docsearch/style.min.css",
      docsearchJs: "/vendor/docsearch/docsearch.umd.js",
    },
  });

  const modEv = harness.headerTrigger.dispatch("click", { ctrlKey: true });
  assert.equal(modEv.defaultPrevented, false);
  assert.equal(harness.loadedResources.length, 0);

  harness.headerTrigger.dispatch("click");
  await flush();
  assert.equal(harness.docsearchCalls.length, 1);
  assert.equal(harness.getMountedButton().clicked, 1);

  harness.headerTrigger.dispatch("click");
  harness.headerTrigger.dispatch("click");
  harness.dispatchKeydown({ key: "/" });
  await flush();
  assert.equal(harness.docsearchCalls.length, 1);
  assert.equal(harness.getMountedButton().clicked, 4);

  const searchPage = createQuickSearchHarness({
    origin: "https://example.com",
    pathname: "/search/",
    hasSearchQuery: true,
    dataset: {
      docsearchCss: "/vendor/docsearch/style.min.css",
      docsearchJs: "/vendor/docsearch/docsearch.umd.js",
    },
  });
  let docsearchSlashHits = 0;
  searchPage.windowObj.addEventListener("keydown", ev => {
    if (ev.key === "/") docsearchSlashHits += 1;
  });

  const headerEv = searchPage.headerTrigger.dispatch("click");
  assert.equal(headerEv.defaultPrevented, true);
  assert.equal(searchPage.searchQuery.focused, 1);
  assert.equal(searchPage.docsearchCalls.length, 0);

  const slashOnSearch = searchPage.dispatchKeydown({ key: "/" });
  assert.equal(slashOnSearch.defaultPrevented, true);
  assert.equal(slashOnSearch.immediatePropagationStopped, true);
  assert.equal(searchPage.searchQuery.focused, 2);
  assert.equal(docsearchSlashHits, 0);

  searchPage.footerLink.dispatch("click");
  await flush();
  assert.equal(searchPage.docsearchCalls.length, 1);
});

test("quick-search navigates to /search/ and clears pending when asset load, init, or 8s timeout fails", async () => {
  const failLoad = createQuickSearchHarness({
    origin: "https://example.com",
    dataset: {
      docsearchCss: "/vendor/docsearch/style.min.css",
      docsearchJs: "/vendor/docsearch/docsearch.umd.js",
    },
    onResourceLoad(el) {
      if (el.tagName === "script") el.onerror(new Error("network error"));
      else el.onload();
    },
  });

  failLoad.headerTrigger.dispatch("click");
  await flush();
  assert.equal(failLoad.container.getAttribute("aria-busy"), null);
  assert.deepEqual(failLoad.navigations, ["https://example.com/search/"]);

  failLoad.headerTrigger.dispatch("click");
  await flush();
  assert.equal(failLoad.navigations.length, 2);

  const missingFn = createQuickSearchHarness({
    origin: "https://example.com",
    dataset: {
      docsearchCss: "/vendor/docsearch/style.min.css",
      docsearchJs: "/vendor/docsearch/docsearch.umd.js",
    },
    onResourceLoad(el) {
      el.onload();
    },
  });

  missingFn.headerTrigger.dispatch("click");
  await flush();
  assert.equal(missingFn.container.getAttribute("aria-busy"), null);
  assert.deepEqual(missingFn.navigations, ["https://example.com/search/"]);

  const scheduled = [];
  let nextTimerId = 1;
  const hungLoad = createQuickSearchHarness({
    origin: "https://example.com",
    dataset: {
      docsearchCss: "/vendor/docsearch/style.min.css",
      docsearchJs: "/vendor/docsearch/docsearch.umd.js",
    },
    onResourceLoad() {
      // Simulate stalled network request that never calls onload/onerror.
    },
    setTimeout(fn, ms) {
      const id = nextTimerId++;
      scheduled.push({ id, fn, ms, cleared: false });
      return id;
    },
    clearTimeout(id) {
      const item = scheduled.find(entry => entry.id === id);
      if (item) item.cleared = true;
    },
  });

  hungLoad.headerTrigger.dispatch("click");
  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0].ms, 8000);
  assert.equal(hungLoad.container.getAttribute("aria-busy"), "true");

  hungLoad.headerTrigger.dispatch("click");
  assert.equal(scheduled.length, 1);

  scheduled[0].fn();
  await flush();
  assert.equal(hungLoad.container.getAttribute("aria-busy"), null);
  assert.deepEqual(hungLoad.navigations, ["https://example.com/search/"]);

  hungLoad.headerTrigger.dispatch("click");
  assert.equal(scheduled.length, 2);
});

test("quick-search transformSearchClient falls back to /search/?q=... on Algolia failure and short-circuits later opens", async () => {
  const harness = createQuickSearchHarness({
    origin: "https://example.com",
    dataset: {
      docsearchCss: "/vendor/docsearch/style.min.css",
      docsearchJs: "/vendor/docsearch/docsearch.umd.js",
      searchUrl: "/blog/search/",
    },
  });

  harness.headerTrigger.dispatch("click");
  await flush();
  assert.equal(harness.docsearchCalls.length, 1);

  const { transformSearchClient } = harness.docsearchCalls[0];
  const okClient = transformSearchClient({
    async search() {
      return { results: [{ hits: [] }] };
    },
  });
  const okRes = await okClient.search([{ indexName: "blog-index", query: "ok" }]);
  assert.deepEqual(toPlain(okRes), { results: [{ hits: [] }] });
  assert.equal(harness.navigations.length, 0);

  const failingClient = transformSearchClient({
    async search() {
      throw new Error("blocked by adblocker");
    },
  });
  await assert.rejects(
    () => failingClient.search([{ indexName: "blog-index", query: "fortran & f2py" }]),
    /blocked by adblocker/
  );
  assert.deepEqual(harness.navigations, ["https://example.com/blog/search/?q=fortran%20%26%20f2py"]);

  const clicksBefore = harness.getMountedButton().clicked;
  harness.headerTrigger.dispatch("click");
  harness.dispatchKeydown({ key: "k", ctrlKey: true });
  await flush();

  assert.equal(harness.getMountedButton().clicked, clicksBefore);
  assert.deepEqual(harness.navigations, [
    "https://example.com/blog/search/?q=fortran%20%26%20f2py",
    "https://example.com/blog/search/",
    "https://example.com/blog/search/",
  ]);
});

test("quick-search restores focus when DocSearch--active closes and intercepts same-origin .DocSearch-Help links", async () => {
  const harness = createQuickSearchHarness({
    origin: "https://example.com",
    dataset: {
      docsearchCss: "/vendor/docsearch/style.min.css",
      docsearchJs: "/vendor/docsearch/docsearch.umd.js",
    },
  });

  harness.headerTrigger.dispatch("click");
  await flush();
  assert.equal(harness.getMountedButton().focused, 0);

  harness.body.classList.add("DocSearch--active");
  await flush();
  assert.equal(harness.headerTrigger.focused, 0);

  harness.body.classList.remove("DocSearch--active");
  await flush();
  assert.equal(harness.headerTrigger.focused, 1);
  assert.deepEqual(toPlain(harness.headerTrigger.lastFocusOpts), { preventScroll: true });

  const helpEv = harness.dispatchDocumentClick({
    target: {
      closest(selector) {
        return selector === ".DocSearch-Help a" ? { href: "/search/?q=rust" } : null;
      },
    },
  });
  assert.equal(helpEv.defaultPrevented, true);
  assert.deepEqual(harness.navigations, ["https://example.com/search/?q=rust"]);

  const modHelpEv = harness.dispatchDocumentClick({
    ctrlKey: true,
    target: {
      closest(selector) {
        return selector === ".DocSearch-Help a" ? { href: "/search/?q=rust" } : null;
      },
    },
  });
  assert.equal(modHelpEv.defaultPrevented, false);
  assert.equal(harness.navigations.length, 1);

  const externalHelpEv = harness.dispatchDocumentClick({
    target: {
      closest(selector) {
        return selector === ".DocSearch-Help a" ? { href: "https://algolia.com/docsearch" } : null;
      },
    },
  });
  assert.equal(externalHelpEv.defaultPrevented, false);
  assert.equal(harness.navigations.length, 1);
});

test("quick-search respects hf-shortcuts=off, modal/popover guards, and undefined keydown keys", async () => {
  const disabled = createQuickSearchHarness({
    origin: "https://example.com",
    shortcuts: "off",
    dataset: {
      docsearchCss: "/vendor/docsearch/style.min.css",
      docsearchJs: "/vendor/docsearch/docsearch.umd.js",
    },
  });
  let docsearchSlashHits = 0;
  disabled.windowObj.addEventListener("keydown", ev => {
    if (ev.key === "/") docsearchSlashHits += 1;
  });

  assert.doesNotThrow(() => disabled.dispatchKeydown({ key: undefined, ctrlKey: true }));
  assert.doesNotThrow(() => disabled.dispatchKeydown({ key: undefined }));

  const slashEv = disabled.dispatchKeydown({ key: "/" });
  assert.equal(slashEv.immediatePropagationStopped, true);
  assert.equal(docsearchSlashHits, 0);
  assert.equal(disabled.loadedResources.length, 0);

  const ctrlKEv = disabled.dispatchKeydown({ key: "k", ctrlKey: true });
  assert.equal(ctrlKEv.defaultPrevented, true);
  await flush();
  assert.equal(disabled.docsearchCalls.length, 1);

  const modalHarness = createQuickSearchHarness({
    origin: "https://example.com",
    ariaModalOpen: true,
    popoverThrows: true,
    dataset: {
      docsearchCss: "/vendor/docsearch/style.min.css",
      docsearchJs: "/vendor/docsearch/docsearch.umd.js",
    },
  });
  let modalSlashHits = 0;
  modalHarness.windowObj.addEventListener("keydown", ev => {
    if (ev.key === "/") modalSlashHits += 1;
  });

  const modalSlash = modalHarness.dispatchKeydown({ key: "/" });
  assert.equal(modalSlash.immediatePropagationStopped, true);
  assert.equal(modalSlashHits, 0);

  const modalCtrlK = modalHarness.dispatchKeydown({ key: "k", ctrlKey: true });
  assert.equal(modalCtrlK.defaultPrevented, false);
  assert.equal(modalHarness.loadedResources.length, 0);

  const popoverHarness = createQuickSearchHarness({
    origin: "https://example.com",
    popoverOpen: true,
    dataset: {
      docsearchCss: "/vendor/docsearch/style.min.css",
      docsearchJs: "/vendor/docsearch/docsearch.umd.js",
    },
  });
  const popSlash = popoverHarness.dispatchKeydown({ key: "/" });
  assert.equal(popSlash.immediatePropagationStopped, true);
  assert.equal(popoverHarness.loadedResources.length, 0);
});

test("pagefind-search extracts deduplicated same-origin sub_results (capped at 3) and omits empty subResults", async () => {
  const { pagefindSearch } = createPagefindHarness({
    origin: "https://example.com",
    mockImport: async () => ({
      async init() {},
      async search() {
        return {
          results: [
            {
              async data() {
                return {
                  url: "/posts/guide/",
                  excerpt: "Main guide excerpt",
                  meta: { title: "Guide", date: "Dec 1, 2026" },
                  filters: { section: ["posts"] },
                  sub_results: [
                    { url: "/posts/guide/", title: "Guide", excerpt: "Duplicate parent URL" },
                    { url: "/posts/guide/#install", title: "<b>Install</b> &amp; Setup", excerpt: "Run <mark>setup</mark>" },
                    { url: "/posts/guide/#install", title: "Duplicate sub URL", excerpt: "Ignored" },
                    { url: "https://evil.example/posts/guide/#bad", title: "Cross-origin", excerpt: "Dropped" },
                    { url: "javascript:alert(1)", title: "XSS", excerpt: "Dropped" },
                    { url: "/posts/guide/#usage", anchor: { text: "Usage Notes" }, excerpt: "Use <mark>flags</mark>" },
                    { url: "/posts/guide/#perf", title: "Performance", excerpt: "Fast <mark>WASM</mark>" },
                    { url: "/posts/guide/#extra", title: "Fourth heading", excerpt: "Capped at 3" },
                  ],
                };
              },
            },
            {
              async data() {
                return {
                  url: "/posts/plain/",
                  excerpt: "No sub results",
                  meta: { title: "Plain" },
                  filters: { section: ["posts"] },
                  sub_results: [{ url: "/posts/plain/", title: "Plain", excerpt: "Self only" }],
                };
              },
            },
          ],
        };
      },
    }),
  });

  const rows = toPlain(await pagefindSearch({}, "setup", ["posts"], ["posts"]));
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0].subResults, [
    { link: "https://example.com/posts/guide/#install", title: "Install & Setup", snippet: "Run setup" },
    { link: "https://example.com/posts/guide/#usage", title: "Usage Notes", snippet: "Use flags" },
    { link: "https://example.com/posts/guide/#perf", title: "Performance", snippet: "Fast WASM" },
  ]);
  assert.equal("subResults" in rows[1], false);
});

test("pagefind-search supports lazy loadMore pagination and refines totalCount when exhausted", async () => {
  let dataReads = 0;
  const { pagefindSearch } = createPagefindHarness({
    origin: "https://example.com",
    mockImport: async () => ({
      async init() {},
      async search() {
        const results = Array.from({ length: 55 }, (_, i) => ({
          async data() {
            dataReads += 1;
            // Make item 52 cross-origin so it is filtered out on final batch.
            return {
              url: i === 52 ? "https://evil.example/skip/" : `/posts/p-${i}/`,
              excerpt: `Hit ${i}`,
              meta: { title: `Post ${i}`, date: "Dec 2, 2026" },
              filters: { section: ["posts"] },
            };
          },
        }));
        return { results };
      },
    }),
  });

  const out = await pagefindSearch({}, "hit", ["posts"], ["posts"]);
  assert.equal(out.length, 30);
  assert.equal(dataReads, 30);
  assert.equal(out.hasMore, true);
  assert.equal(out.totalCount, 55);

  const second = await out.loadMore(20);
  assert.equal(second.length, 20);
  assert.equal(dataReads, 50);
  assert.equal(out.hasMore, true);
  assert.equal(out.totalCount, 55);

  const finalBatch = await out.loadMore();
  assert.equal(finalBatch.length, 4);
  assert.equal(dataReads, 55);
  assert.equal(out.hasMore, false);
  assert.equal(out.totalCount, 54);

  const afterEnd = await out.loadMore(10);
  assert.deepEqual(toPlain(afterEnd), []);
  assert.equal(dataReads, 55);
});

class DomNode {
  constructor(tagName, ownerDoc, { id = "", attrs = {}, dataset = {}, className = "", value = "", checked = false } = {}) {
    this.nodeType = tagName === "#fragment" ? 11 : 1;
    this.tagName = tagName.toLowerCase();
    this.ownerDocument = ownerDoc;
    this.id = id;
    this.className = className;
    this.attrs = new Map(Object.entries(attrs));
    this.dataset = { ...dataset };
    this.value = value;
    this.checked = checked;
    this.hidden = false;
    this.disabled = false;
    this.href = attrs.href || "";
    this.children = [];
    this.parent = null;
    this.listeners = new Map();
    this.focused = 0;
  }

  get childElementCount() {
    return this.children.filter(c => typeof c !== "string" && c.nodeType === 1).length;
  }

  get textContent() {
    return this.children.map(c => (typeof c === "string" ? c : c.textContent)).join("");
  }

  set textContent(val) {
    this.children = val ? [String(val)] : [];
  }

  getAttribute(name) {
    if (name === "id") return this.id || null;
    if (name === "name" && this.attrs.has("name")) return this.attrs.get("name");
    return this.attrs.has(name) ? this.attrs.get(name) : null;
  }

  setAttribute(name, val) {
    this.attrs.set(name, String(val));
  }

  removeAttribute(name) {
    this.attrs.delete(name);
  }

  append(...items) {
    for (const item of items) {
      if (item == null) continue;
      if (typeof item === "string") {
        this.children.push(item);
      } else if (item.nodeType === 11) {
        const moved = item.children.splice(0, item.children.length);
        for (const child of moved) this.append(child);
      } else {
        item.parent = this;
        this.children.push(item);
      }
    }
  }

  replaceChildren(...items) {
    for (const child of this.children) {
      if (child && typeof child !== "string") child.parent = null;
    }
    this.children = [];
    this.append(...items);
  }

  remove() {
    if (!this.parent) return;
    const idx = this.parent.children.indexOf(this);
    if (idx >= 0) this.parent.children.splice(idx, 1);
    this.parent = null;
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }

  dispatch(type, overrides = {}) {
    const event = {
      defaultPrevented: false,
      isComposing: false,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      target: this,
      preventDefault() {
        this.defaultPrevented = true;
      },
      ...overrides,
    };
    for (const fn of this.listeners.get(type) || []) fn(event);
    return event;
  }

  focus() {
    this.focused += 1;
    this.ownerDocument.activeElement = this;
  }

  matchesSelector(selector) {
    const sel = selector.trim();
    if (sel === "[data-search-suggest]") return "searchSuggest" in this.dataset;
    if (sel === 'input[name="search-section"]') {
      return this.tagName === "input" && this.attrs.get("name") === "search-section";
    }
    if (sel === 'input[name="search-include"]') {
      return this.tagName === "input" && this.attrs.get("name") === "search-include";
    }
    if (sel === "a.search-link") {
      return this.tagName === "a" && this.className.split(/\s+/).includes("search-link");
    }
    if (sel === "a.search-subresult-link") {
      return this.tagName === "a" && this.className.split(/\s+/).includes("search-subresult-link");
    }
    if (sel.startsWith(".")) {
      return this.className.split(/\s+/).includes(sel.slice(1));
    }
    return this.tagName === sel.toLowerCase();
  }

  closest(selector) {
    let cur = this;
    while (cur) {
      if (cur.matchesSelector(selector)) return cur;
      cur = cur.parent;
    }
    return null;
  }

  querySelectorAll(selector) {
    const parts = selector.split(",").map(s => s.trim()).filter(Boolean);
    const matches = [];
    const walk = node => {
      for (const child of node.children) {
        if (typeof child === "string") continue;
        if (parts.some(p => child.matchesSelector(p))) matches.push(child);
        walk(child);
      }
    };
    walk(this);
    return matches;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
}

function createArchiveSearchHarness({
  url = "https://example.com/search/",
  dataset = { index: "/index.json", backend: "docsearch", fallback: "pagefind" },
  sections = ["posts", "snippets"],
  pills = ["fortran", "python"],
  pagefindSearch,
  babblerSearch,
  fetchImpl,
} = {}) {
  const historyCalls = [];
  const parsed = new URL(url);
  const locationObj = {
    origin: parsed.origin,
    href: parsed.href,
    search: parsed.search,
    pathname: parsed.pathname,
  };
  const historyObj = {
    replaceState(_state, _title, nextUrl) {
      const next = new URL(String(nextUrl), locationObj.origin);
      locationObj.href = next.href;
      locationObj.search = next.search;
      locationObj.pathname = next.pathname;
      historyCalls.push(next.href);
    },
  };

  const documentObj = {
    activeElement: null,
    createElement(tag) {
      return new DomNode(tag, documentObj);
    },
    createDocumentFragment() {
      return new DomNode("#fragment", documentObj);
    },
  };

  const form = new DomNode("form", documentObj, { className: "search-container", dataset });
  form.hidden = true;
  const input = new DomNode("input", documentObj, { id: "search-query", attrs: { name: "q" } });
  const status = new DomNode("p", documentObj, { id: "search-status" });
  const results = new DomNode("ul", documentObj, { id: "search-results" });
  const fields = new DomNode("fieldset", documentObj, { id: "search-taxonomies" });
  const sortSelect = new DomNode("select", documentObj, {
    id: "search-sort",
    attrs: { name: "sort" },
    value: "relevance",
  });
  const emptyActions = new DomNode("div", documentObj, { id: "search-empty-actions" });
  emptyActions.hidden = true;
  const resetButton = new DomNode("button", documentObj, { id: "search-reset" });
  emptyActions.append(resetButton);

  const actions = new DomNode("div", documentObj, { id: "search-actions" });
  actions.hidden = true;
  const loadMoreButton = new DomNode("button", documentObj, { id: "search-load-more" });
  actions.append(loadMoreButton);

  const sectionBoxes = sections.map(sec => {
    const box = new DomNode("input", documentObj, {
      attrs: { name: "search-section", type: "checkbox" },
      value: sec,
      checked: true,
    });
    form.append(box);
    return box;
  });
  const includeBoxes = ["tags", "categories"].map(inc => {
    const box = new DomNode("input", documentObj, {
      attrs: { name: "search-include", type: "checkbox" },
      value: inc,
      checked: true,
    });
    fields.append(box);
    return box;
  });
  form.append(input, fields, sortSelect);

  const suggestions = new DomNode("div", documentObj, { className: "search-suggestions" });
  suggestions.hidden = true;
  const pillButtons = pills.map(topic => {
    const btn = new DomNode("button", documentObj, {
      className: "search-pill",
      dataset: { searchSuggest: topic },
    });
    btn.textContent = topic;
    suggestions.append(btn);
    return btn;
  });

  const byId = new Map([
    ["search-query", input],
    ["search-status", status],
    ["search-results", results],
    ["search-taxonomies", fields],
    ["search-sort", sortSelect],
    ["search-empty-actions", emptyActions],
    ["search-reset", resetButton],
    ["search-actions", actions],
    ["search-load-more", loadMoreButton],
  ]);
  documentObj.getElementById = id => byId.get(id) || null;
  documentObj.querySelector = sel => {
    if (sel === "form.search-container") return form;
    if (sel === "[data-search-suggestions]") return suggestions;
    return null;
  };

  class MockFormData {
    constructor(targetForm) {
      this.entries = [];
      for (const box of sectionBoxes) {
        if (box.checked) this.entries.push(["search-section", box.value]);
      }
      for (const box of includeBoxes) {
        if (box.checked) this.entries.push(["search-include", box.value]);
      }
      if (targetForm === form) {
        this.entries.push(["q", input.value]);
        this.entries.push(["sort", sortSelect.value]);
      }
    }
    getAll(name) {
      return this.entries.filter(([k]) => k === name).map(([, v]) => v);
    }
    has(name) {
      return this.entries.some(([k]) => k === name);
    }
  }

  let nextTimerId = 1;
  const timers = new Map();
  const mockSetTimeout = fn => {
    const id = nextTimerId++;
    const rec = { cancelled: false };
    timers.set(id, rec);
    setImmediate(() => {
      if (!rec.cancelled) fn();
    });
    return id;
  };
  const mockClearTimeout = id => {
    const rec = timers.get(id);
    if (rec) rec.cancelled = true;
  };

  const winListeners = new Map();
  const windowObj = {
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
  };
  if (pagefindSearch) windowObj.pagefindSearch = pagefindSearch;
  if (babblerSearch) windowObj.babblerSearch = babblerSearch;

  vm.runInNewContext(
    ARCHIVE_SEARCH_SRC,
    {
      window: windowObj,
      document: documentObj,
      location: locationObj,
      history: historyObj,
      URL,
      URLSearchParams,
      FormData: MockFormData,
      AbortController,
      fetch: fetchImpl || (async () => ({ ok: true, json: async () => [] })),
      setTimeout: mockSetTimeout,
      clearTimeout: mockClearTimeout,
    },
    { filename: "archive-search.js" }
  );

  function dispatchWindow(type, event = {}) {
    for (const fn of winListeners.get(type) || []) fn(event);
  }

  return {
    form,
    input,
    status,
    results,
    sortSelect,
    emptyActions,
    resetButton,
    actions,
    loadMoreButton,
    suggestions,
    pillButtons,
    sectionBoxes,
    includeBoxes,
    historyCalls,
    locationObj,
    documentObj,
    dispatchWindow,
  };
}

test("archive-search renders sub-results, sorts without re-querying, paginates via loadMore, and syncs URL state", async () => {
  let searchInvocations = 0;
  let loadMoreInvocations = 0;

  const makeEntry = (i, date, subResults) => {
    const entry = {
      row: {
        link: `https://example.com/posts/item-${i}/`,
        title: `Fortran Article ${i}`,
        section: "posts",
        date,
        readingTime: "4",
        terms: [],
      },
      snippet: `Using fortran in case ${i}`,
    };
    if (subResults) entry.subResults = subResults;
    return entry;
  };

  const harness = createArchiveSearchHarness({
    url: "https://example.com/search/?q=fortran&section=posts&sort=oldest",
    pagefindSearch: async (_dataset, query, sections) => {
      searchInvocations += 1;
      assert.equal(query, "fortran");
      assert.deepEqual(sections, ["posts"]);
      const out = [
        makeEntry(1, "Nov 10, 2025", [
          { link: "https://example.com/posts/item-1/#f2py", title: "Fortran F2PY", snippet: "Wrap fortran code" },
          { link: "https://evil.example/#bad", title: "Dropped cross-origin", snippet: "evil" },
        ]),
        makeEntry(2, "", [
          { link: "javascript:alert(1)", title: "Dropped XSS", snippet: "bad" },
        ]),
        makeEntry(3, "Jan 5, 2024"),
      ];
      out.hasMore = true;
      out.totalCount = 5;
      out.loadMore = async step => {
        loadMoreInvocations += 1;
        assert.equal(step, 20);
        out.hasMore = false;
        out.totalCount = 5;
        return [
          makeEntry(4, "Dec 1, 2026"),
          makeEntry(5, "May 1, 2023"),
        ];
      };
      return out;
    },
  });

  await flush();
  assert.equal(searchInvocations, 1);
  assert.equal(harness.input.value, "fortran");
  assert.equal(harness.sortSelect.value, "oldest");
  assert.equal(harness.sectionBoxes[0].checked, true);
  assert.equal(harness.sectionBoxes[1].checked, false);
  assert.equal(harness.suggestions.hidden, true);
  assert.equal(harness.status.textContent, "Showing 3 of 5 results (offline index)");
  assert.equal(harness.actions.hidden, false);
  assert.equal(harness.loadMoreButton.textContent, "Show more results (2 remaining)");

  // Oldest first places 2024 -> 2025 -> undated last.
  const oldestTitles = harness.results.querySelectorAll("a.search-link").map(a => a.textContent);
  assert.deepEqual(oldestTitles, ["Fortran Article 3", "Fortran Article 1", "Fortran Article 2"]);

  // Item 1 rendered only the same-origin sub-result (with <mark> highlight); Item 2 pruned empty sub-result list.
  const subLists = harness.results.querySelectorAll(".search-subresults");
  assert.equal(subLists.length, 1);
  const subLinks = harness.results.querySelectorAll("a.search-subresult-link");
  assert.equal(subLinks.length, 1);
  assert.equal(subLinks[0].href, "https://example.com/posts/item-1/#f2py");
  assert.equal(subLinks[0].querySelectorAll("mark").length, 1);

  // Switching sort to newest re-paints immediately without re-querying backend and updates URL.
  harness.sortSelect.value = "newest";
  harness.form.dispatch("change", { target: harness.sortSelect });
  assert.equal(searchInvocations, 1);
  const newestTitles = harness.results.querySelectorAll("a.search-link").map(a => a.textContent);
  assert.deepEqual(newestTitles, ["Fortran Article 1", "Fortran Article 3", "Fortran Article 2"]);
  assert.equal(harness.locationObj.search, "?q=fortran&section=posts&sort=newest");

  // Clicking load more fetches remaining 2 entries, sorts them into newest order, and hides actions.
  harness.loadMoreButton.dispatch("click");
  await flush();
  assert.equal(loadMoreInvocations, 1);
  assert.equal(harness.actions.hidden, true);
  assert.equal(harness.status.textContent, "5 results (offline index)");
  const allNewestTitles = harness.results.querySelectorAll("a.search-link").map(a => a.textContent);
  assert.deepEqual(allNewestTitles, [
    "Fortran Article 4",
    "Fortran Article 1",
    "Fortran Article 3",
    "Fortran Article 5",
    "Fortran Article 2",
  ]);
});

test("archive-search supports quick-topic pills, local >30 pagination, and keyboard navigation", async () => {
  const localRows = Array.from({ length: 35 }, (_, i) => ({
    link: `/posts/py-${i}/`,
    title: `Python Tip ${i}`,
    section: "posts",
    date: "Jan 1, 2026",
    readingTime: "2",
    contents: `Python performance tip number ${i}`,
    snippet: `Python performance tip number ${i}`,
    tags: ["python"],
    categories: [],
    terms: [],
  }));

  const harness = createArchiveSearchHarness({
    url: "https://example.com/search/",
    dataset: { index: "/index.json" },
    fetchImpl: async () => ({ ok: true, json: async () => localRows }),
  });

  await flush();
  assert.equal(harness.suggestions.hidden, false);
  assert.equal(harness.status.textContent, "Type at least two characters.");

  // Click the "python" pill -> sets input, hides suggestions, runs local search, syncs URL.
  harness.suggestions.dispatch("click", { target: harness.pillButtons[1] });
  await flush();
  assert.equal(harness.input.value, "python");
  assert.equal(harness.suggestions.hidden, true);
  assert.equal(harness.locationObj.search, "?q=python");
  assert.equal(harness.results.childElementCount, 30);
  assert.equal(harness.status.textContent, "Showing 30 of 35 results");
  assert.equal(harness.actions.hidden, false);
  assert.equal(harness.loadMoreButton.textContent, "Show more results (5 remaining)");

  // Keyboard navigation: ArrowDown from input -> first link -> second link -> ArrowUp -> first link -> ArrowUp -> input.
  const links = harness.results.querySelectorAll("a.search-link");
  const downFromInput = harness.input.dispatch("keydown", { key: "ArrowDown" });
  assert.equal(downFromInput.defaultPrevented, true);
  assert.equal(harness.documentObj.activeElement, links[0]);

  harness.results.dispatch("keydown", { key: "ArrowDown" });
  assert.equal(harness.documentObj.activeElement, links[1]);

  harness.results.dispatch("keydown", { key: "ArrowUp" });
  assert.equal(harness.documentObj.activeElement, links[0]);

  harness.results.dispatch("keydown", { key: "ArrowUp" });
  assert.equal(harness.documentObj.activeElement, harness.input);

  // Escape while focused on a result link returns focus to the query input without clearing the query.
  harness.input.dispatch("keydown", { key: "ArrowDown" });
  assert.equal(harness.documentObj.activeElement, links[0]);
  const escFromRes = harness.results.dispatch("keydown", { key: "Escape" });
  assert.equal(escFromRes.defaultPrevented, true);
  assert.equal(harness.documentObj.activeElement, harness.input);
  assert.equal(harness.input.value, "python");

  // Local Show more expands from 30 to 35 and hides button.
  harness.loadMoreButton.dispatch("click");
  assert.equal(harness.results.childElementCount, 35);
  assert.equal(harness.status.textContent, "35 results");
  assert.equal(harness.actions.hidden, true);

  // Escape in input clears query, restores pills, clears URL ?q.
  const esc = harness.input.dispatch("keydown", { key: "Escape" });
  assert.equal(esc.defaultPrevented, true);
  assert.equal(harness.input.value, "");
  assert.equal(harness.results.childElementCount, 0);
  assert.equal(harness.suggestions.hidden, false);
  assert.equal(harness.status.textContent, "Type at least two characters.");
  assert.equal(harness.locationObj.search, "");
});

test("archive-search keeps popular topic suggestions visible on zero-result queries for instant recovery", async () => {
  const localRows = [
    {
      link: "/posts/fortran-guide/",
      title: "Fortran Guide",
      section: "posts",
      date: "Dec 20, 2026",
      readingTime: "5",
      contents: "Modern Fortran pointers and interoperability",
      snippet: "Modern Fortran pointers and interoperability",
      tags: ["fortran"],
      categories: [],
      terms: [],
    },
  ];

  const harness = createArchiveSearchHarness({
    url: "https://example.com/search/?q=zzzznonexistent&section=posts&sort=oldest",
    dataset: { index: "/index.json" },
    pills: ["fortran", "python"],
    fetchImpl: async () => ({ ok: true, json: async () => localRows }),
  });

  await flush();
  assert.equal(harness.results.childElementCount, 0);
  assert.equal(harness.status.textContent, "No matches for “zzzznonexistent”.");
  assert.equal(harness.suggestions.hidden, false);
  assert.equal(harness.emptyActions.hidden, false);

  // Clicking Reset search and filters clears query, restores all checkboxes + relevance sort, and focuses input.
  harness.includeBoxes[0].checked = false;
  harness.resetButton.dispatch("click");
  await flush();
  assert.equal(harness.input.value, "");
  assert.equal(harness.sortSelect.value, "relevance");
  assert.equal(harness.sectionBoxes.every(b => b.checked), true);
  assert.equal(harness.includeBoxes.every(b => b.checked), true);
  assert.equal(harness.emptyActions.hidden, true);
  assert.equal(harness.locationObj.search, "");
  assert.equal(harness.documentObj.activeElement, harness.input);

  // Clicking the recovery pill re-runs search, returns matches, and hides suggestions & reset action.
  harness.suggestions.dispatch("click", { target: harness.pillButtons[0] });
  await flush();
  assert.equal(harness.input.value, "fortran");
  assert.equal(harness.results.childElementCount, 1);
  assert.equal(harness.suggestions.hidden, true);
  assert.equal(harness.emptyActions.hidden, true);
});

function createCommandPaletteHarness({
  origin = "https://example.com",
  pathname = "/posts/demo/",
  hasSearchQuery = false,
  searchQueryHidden = false,
  shortcuts = "on",
  indexRows = [
    { link: "/posts/fortran-guide/", title: "Fortran Guide", section: "posts", date: "Dec 20, 2026", readingTime: 5, contents: "polymorphic dispatch", tags: ["fortran"] },
    { link: "https://evil.example/phish/", title: "Evil Cross Origin", section: "posts", date: "Dec 19, 2026", contents: "polymorphic phish", tags: [] },
    { link: "javascript:alert(1)", title: "Evil JS", section: "posts", date: "Dec 18, 2026", contents: "polymorphic xss", tags: [] },
  ],
} = {}) {
  const navigations = [];
  const docListeners = new Map();
  const winListeners = new Map();
  const parsed = new URL(pathname, origin);
  const locationObj = {
    origin: parsed.origin,
    href: parsed.href,
    pathname: parsed.pathname,
    assign(target) {
      navigations.push(String(target));
    },
  };

  class PaletteNode extends DomNode {
    constructor(tagName, ownerDoc, opts = {}) {
      super(tagName, ownerDoc, opts);
      this.isConnected = true;
      this.selected = 0;
      this.scrolledIntoView = 0;
      this.lastFocusOpts = undefined;
      this.classes = new Set((this.className || "").split(/\s+/).filter(Boolean));
      this.classList = {
        toggle: (name, force) => {
          if (force === undefined) {
            if (this.classes.has(name)) this.classes.delete(name);
            else this.classes.add(name);
          } else if (force) {
            this.classes.add(name);
          } else {
            this.classes.delete(name);
          }
          this.className = Array.from(this.classes).join(" ");
        },
        contains: name => this.classes.has(name),
      };
    }

    appendChild(child) {
      this.append(child);
      return child;
    }

    focus(opts) {
      this.lastFocusOpts = opts;
      super.focus();
    }

    select() {
      this.selected += 1;
    }

    scrollIntoView() {
      this.scrolledIntoView += 1;
    }
  }

  const documentObj = {
    activeElement: null,
    createElement(tag) {
      return new PaletteNode(tag, documentObj);
    },
    createDocumentFragment() {
      return new PaletteNode("#fragment", documentObj);
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
  };

  const dialog = new PaletteNode("dialog", documentObj, {
    id: "command-palette",
    dataset: { index: "/index.json", searchUrl: "/search/", homeUrl: "/" },
  });
  dialog.open = false;
  dialog.showModal = () => {
    dialog.open = true;
  };
  dialog.close = () => {
    if (!dialog.open) return;
    dialog.open = false;
    dialog.dispatch("close");
  };

  const input = new PaletteNode("input", documentObj, { id: "command-palette-input" });
  const status = new PaletteNode("p", documentObj, { id: "command-palette-status" });
  const list = new PaletteNode("ul", documentObj, { id: "command-palette-results" });
  const closeBtn = new PaletteNode("button", documentObj, { attrs: { "data-dialog-close": "" } });
  dialog.append(input, status, list, closeBtn);

  const headerLink = new PaletteNode("a", documentObj, {
    attrs: { href: "/search/", "data-command-palette-open": "" },
    className: "button",
  });
  const footerBtn = new PaletteNode("button", documentObj, {
    attrs: { "data-command-palette-open": "" },
    className: "command-palette-trigger",
  });
  footerBtn.hidden = true;

  const searchQuery = hasSearchQuery ? new PaletteNode("input", documentObj, { id: "search-query" }) : null;
  if (searchQuery) {
    searchQuery.closest = sel => (sel === "[hidden]" && searchQueryHidden ? searchQuery : null);
  }

  const byId = new Map([
    ["command-palette", dialog],
    ["command-palette-input", input],
    ["command-palette-status", status],
    ["command-palette-results", list],
    ["search-query", searchQuery],
  ]);
  documentObj.getElementById = id => byId.get(id) || null;
  documentObj.querySelector = sel => {
    if (sel === "dialog[open], .DocSearch-Modal") return dialog.open ? dialog : null;
    return null;
  };
  documentObj.querySelectorAll = sel => {
    if (sel === "[data-command-palette-open], [data-command-palette-trigger]") return [headerLink, footerBtn];
    return [];
  };
  dialog.querySelectorAll = sel => (sel === "[data-dialog-close]" ? [closeBtn] : []);

  const windowObj = {
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
  };
  const storageMap = new Map();
  if (shortcuts !== undefined) storageMap.set("hf-shortcuts", shortcuts);
  const localStorageObj = {
    getItem: key => (storageMap.has(key) ? storageMap.get(key) : null),
  };

  let nextTimerId = 1;
  const timers = new Map();
  const mockSetTimeout = fn => {
    const id = nextTimerId++;
    const rec = { cancelled: false, fn };
    timers.set(id, rec);
    return id;
  };
  const mockClearTimeout = id => {
    const rec = timers.get(id);
    if (rec) rec.cancelled = true;
  };

  vm.runInNewContext(
    COMMAND_PALETTE_SRC,
    {
      window: windowObj,
      document: documentObj,
      location: locationObj,
      localStorage: localStorageObj,
      HTMLElement: PaletteNode,
      URL,
      AbortController,
      fetch: async () => ({ ok: true, json: async () => indexRows }),
      setTimeout: mockSetTimeout,
      clearTimeout: mockClearTimeout,
    },
    { filename: "command-palette.js" }
  );

  function dispatchDocKeydown(overrides = {}) {
    const event = {
      defaultPrevented: false,
      isComposing: false,
      repeat: false,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      key: "",
      target: { isContentEditable: false, closest: () => null },
      preventDefault() {
        this.defaultPrevented = true;
      },
      stopPropagation() {},
      ...overrides,
    };
    for (const fn of docListeners.get("keydown") || []) fn(event);
    return event;
  }

  return {
    dialog,
    input,
    status,
    list,
    closeBtn,
    headerLink,
    footerBtn,
    searchQuery,
    navigations,
    documentObj,
    dispatchDocKeydown,
  };
}

test("command-palette wires header search link, honors modifier clicks, focuses /search/, and filters unsafe URLs", async () => {
  const harness = createCommandPaletteHarness();
  assert.equal(harness.footerBtn.hidden, false);

  // Modifier and non-primary clicks on the header link preserve native browser navigation.
  for (const mod of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
    const modEv = harness.headerLink.dispatch("click", mod);
    assert.equal(modEv.defaultPrevented, false);
    assert.equal(harness.dialog.open, false);
  }

  // Plain click on header link opens the palette, restores focus on close, and keeps only safe same-origin rows.
  harness.documentObj.activeElement = harness.headerLink;
  const openEv = harness.headerLink.dispatch("click", { button: 0 });
  assert.equal(openEv.defaultPrevented, true);
  assert.equal(harness.dialog.open, true);
  assert.equal(harness.input.focused, 1);
  assert.equal(harness.input.selected, 1);
  await flush();

  // Search for "polymorphic": only the safe same-origin Fortran Guide post should survive filtering.
  harness.input.value = "polymorphic";
  harness.input.dispatch("input");
  const enterEv = harness.input.dispatch("keydown", { key: "Enter" });
  assert.equal(enterEv.defaultPrevented, true);
  await flush();
  assert.equal(harness.dialog.open, false);
  assert.deepEqual(harness.navigations, ["https://example.com/posts/fortran-guide/"]);
  assert.equal(harness.headerLink.focused, 1);
  assert.deepEqual(toPlain(harness.headerLink.lastFocusOpts), { preventScroll: true });

  // On /search/ with a visible #search-query, header link focuses the page input while footer button still opens palette.
  const searchPage = createCommandPaletteHarness({ pathname: "/search/", hasSearchQuery: true });
  const headerOnSearch = searchPage.headerLink.dispatch("click", { button: 0 });
  assert.equal(headerOnSearch.defaultPrevented, true);
  assert.equal(searchPage.dialog.open, false);
  assert.equal(searchPage.searchQuery.focused, 1);

  const footerOnSearch = searchPage.footerBtn.dispatch("click", { button: 0 });
  assert.equal(footerOnSearch.defaultPrevented, true);
  assert.equal(searchPage.dialog.open, true);
  searchPage.closeBtn.dispatch("click", { button: 0 });
  assert.equal(searchPage.dialog.open, false);

  // Undefined keys never throw, and hf-shortcuts=off disables "/" while keeping Ctrl+K active.
  const disabledShortcuts = createCommandPaletteHarness({ shortcuts: "off" });
  assert.doesNotThrow(() => disabledShortcuts.dispatchDocKeydown({ key: undefined, ctrlKey: true }));
  const slashEv = disabledShortcuts.dispatchDocKeydown({ key: "/" });
  assert.equal(slashEv.defaultPrevented, false);
  assert.equal(disabledShortcuts.dialog.open, false);

  const ctrlKEv = disabledShortcuts.dispatchDocKeydown({ key: "k", ctrlKey: true });
  assert.equal(ctrlKEv.defaultPrevented, true);
  assert.equal(disabledShortcuts.dialog.open, true);
});

test("quick-search recovers on online event, clears aria-busy on bfcache pageshow, and selects non-empty #search-query", async () => {
  let failOnce = true;
  const harness = createQuickSearchHarness({
    origin: "https://example.com",
    dataset: {
      docsearchCss: "/vendor/docsearch/style.min.css",
      docsearchJs: "/vendor/docsearch/docsearch.umd.js",
      searchUrl: "/search/",
    },
  });

  // Trigger initial DocSearch mount and simulate one Algolia outage.
  harness.headerTrigger.dispatch("click");
  await flush();
  const opts = harness.docsearchCalls[0];
  const wrapped = opts.transformSearchClient({
    async search() {
      if (failOnce) {
        failOnce = false;
        throw new Error("503");
      }
      return { results: [{ hits: [] }] };
    },
  });
  await assert.rejects(() => wrapped.search([{ query: "fortran" }]));
  assert.equal(harness.navigations.at(-1), "https://example.com/search/?q=fortran");

  // While algoliaDown is true, another click routes to /search/.
  const clicksBefore = harness.getMountedButton().clicked;
  harness.headerTrigger.dispatch("click");
  assert.equal(harness.getMountedButton().clicked, clicksBefore);
  assert.equal(harness.navigations.at(-1), "https://example.com/search/");

  // Browser fires online -> algoliaDown resets -> next click reopens the mounted DocSearch widget.
  harness.dispatchWindow("online");
  harness.headerTrigger.dispatch("click");
  assert.equal(harness.getMountedButton().clicked, clicksBefore + 1);

  // Persisted bfcache pageshow clears any lingering aria-busy state.
  harness.container.setAttribute("aria-busy", "true");
  harness.dispatchWindow("pageshow", { persisted: true });
  assert.equal(harness.container.getAttribute("aria-busy"), null);

  // On /search/, focusing #search-query selects existing query text for instant replacement.
  const searchPage = createQuickSearchHarness({
    origin: "https://example.com",
    pathname: "/search/",
    hasSearchQuery: true,
    dataset: {
      docsearchCss: "/vendor/docsearch/style.min.css",
      docsearchJs: "/vendor/docsearch/docsearch.umd.js",
    },
  });
  searchPage.searchQuery.value = "fortran";
  searchPage.headerTrigger.dispatch("click");
  assert.equal(searchPage.searchQuery.focused, 1);
  assert.equal(searchPage.searchQuery.selected, 1);
});

test("pagefind-search survives partial fragment failure via allSettled, throws on total failure, and strips heading permalink glyphs", async () => {
  const { pagefindSearch } = createPagefindHarness({
    mockImport: async () => ({
      async search(query) {
        if (query === "allfail") {
          return {
            results: [
              { data: async () => { throw new Error("chunk 1 404"); } },
              { data: async () => { throw new Error("chunk 2 404"); } },
            ],
          };
        }
        return {
          results: [
            {
              data: async () => ({
                url: "/posts/good-1/",
                meta: { title: "Good 1", section: "posts" },
                excerpt: "Healthy match.",
                sub_results: [
                  { url: "/posts/good-1/#layout", title: "Memory layout #", excerpt: "Layout details" },
                  { url: "/posts/good-1/#abi", title: "C ABI ¶", excerpt: "ABI notes" },
                  { url: "/posts/good-1/#empty", title: "§", excerpt: "Only glyph" },
                ],
              }),
            },
            { data: async () => { throw new Error("flaky chunk"); } },
            {
              data: async () => ({
                url: "/posts/good-2/",
                meta: { title: "Good 2", section: "posts" },
                excerpt: "Second healthy match.",
              }),
            },
          ],
        };
      },
    }),
  });

  const partial = await pagefindSearch({}, "partial", ["posts"], ["posts"]);
  assert.equal(partial.length, 2);
  assert.equal(partial[0].row.title, "Good 1");
  assert.equal(partial[1].row.title, "Good 2");
  assert.deepEqual(
    toPlain(partial[0].subResults.map(s => s.title)),
    ["Memory layout", "C ABI"]
  );

  await assert.rejects(() => pagefindSearch({}, "allfail", ["posts"], ["posts"]), /chunk 1 404/);
});

test("algolia-fallback respects includeTags/includeCategories, boosts exact body phrases, and honors AbortSignal", async () => {
  assert.doesNotThrow(() => new vm.Script(ALGOLIA_FALLBACK_SRC, { filename: "algolia-fallback.js" }));
  assert.equal(/\binnerHTML\b/.test(ALGOLIA_FALLBACK_SRC), false);

  const rows = [
    {
      title: "Separate words",
      link: "/posts/separate/",
      section: "posts",
      tags: ["opaque"],
      categories: ["bindings"],
      snippet: "Words split apart.",
      contents: "Fortran appears early and much later handles appear at the end.",
    },
    {
      title: "Exact phrase",
      link: "/posts/phrase/",
      section: "posts",
      tags: [],
      categories: [],
      snippet: "Exact match.",
      contents: "Prefix text before explaining Fortran handles in a contiguous phrase.",
    },
  ];

  let localFetchCount = 0;
  const fetchCalls = [];
  const windowObj = {};
  vm.runInNewContext(
    ALGOLIA_FALLBACK_SRC,
    {
      window: windowObj,
      location: new URL("https://example.com/search/"),
      URL,
      AbortController,
      DOMException,
      setTimeout,
      clearTimeout,
      fetch: async (url, init = {}) => {
        fetchCalls.push({ url: String(url), init });
        if (String(url).includes("algolia.net")) {
          if (init.signal && init.signal.aborted) {
            throw new DOMException("Aborted", "AbortError");
          }
          return new Promise((_, reject) => {
            if (init.signal) {
              init.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
            }
          });
        }
        localFetchCount += 1;
        if (init.signal && init.signal.aborted) {
          throw new DOMException("Aborted", "AbortError");
        }
        if (localFetchCount === 1 && init.signal) {
          return new Promise((_, reject) => {
            init.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
          });
        }
        return { ok: true, json: async () => rows };
      },
    },
    { filename: "algolia-fallback.js" }
  );

  // Aborting an Algolia REST request rejects with AbortError instead of falling through to local index.
  const algController = new AbortController();
  const algPromise = windowObj.searchFallback(
    { app: "APP1", key: "KEY1", name: "idx", index: "/index.json", signal: algController.signal },
    "fortran",
    ["posts"]
  );
  algController.abort();
  await assert.rejects(() => algPromise, { name: "AbortError" });
  assert.equal(localFetchCount, 0);

  // Aborting a cold local index fetch clears the cache so the next request succeeds.
  const localController = new AbortController();
  const abortedLocal = windowObj.searchFallback({ index: "/index.json", signal: localController.signal }, "fortran", ["posts"]);
  localController.abort();
  await assert.rejects(() => abortedLocal, { name: "AbortError" });
  assert.equal(localFetchCount, 1);

  // Exact multi-word body phrase outranks split words (+3 bonus).
  const phraseHits = await windowObj.searchFallback({ index: "/index.json" }, "fortran handles", ["posts"]);
  assert.equal(localFetchCount, 2);
  assert.equal(phraseHits[0].row.link, "/posts/phrase/");
  assert.ok(phraseHits[0].score > phraseHits[1].score);

  // includeTags: false / includeCategories: false filter taxonomy matching.
  const withTags = await windowObj.searchFallback({ index: "/index.json" }, "opaque", ["posts"]);
  assert.equal(withTags.length, 1);
  const withoutTags = await windowObj.searchFallback({ index: "/index.json", includeTags: false }, "opaque", ["posts"]);
  assert.equal(withoutTags.length, 0);
  const withoutCats = await windowObj.searchFallback({ index: "/index.json", includeCategories: false }, "bindings", ["posts"]);
  assert.equal(withoutCats.length, 0);
});

test("archive-search prefers isoDate for sorting, boosts exact phrases, aligns snippet word boundaries, manages aria-busy, and recovers on online", async () => {
  const longLead = "Alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau ";
  const longTail = " upsilon phi chi psi omega extra trailing context words beyond two hundred characters for clean word clipping";
  const localRows = [
    {
      link: "/posts/split/",
      title: "Split terms",
      section: "posts",
      date: "non-parseable localized date",
      isoDate: "2026-09-15",
      readingTime: 4,
      contents: "Fortran appears at the start and much later handles show up at the end.",
      snippet: "Fallback split",
      tags: [],
      categories: [],
      terms: [],
    },
    {
      link: "/posts/phrase/",
      title: "Contiguous phrase",
      section: "posts",
      date: "non-parseable localized date",
      isoDate: "2024-02-10",
      readingTime: 6,
      contents: longLead + "Fortran handles cleanly across ABI boundaries" + longTail,
      snippet: "Fallback phrase",
      tags: [],
      categories: [],
      terms: [],
    },
  ];

  let resolveFetch;
  const harness = createArchiveSearchHarness({
    url: "https://example.com/search/?q=fortran%20handles",
    dataset: { index: "/index.json" },
    fetchImpl: () =>
      new Promise(resolve => {
        resolveFetch = () => resolve({ ok: true, json: async () => localRows });
      }),
  });

  await flush();
  assert.equal(harness.results.getAttribute("aria-busy"), "true");
  resolveFetch();
  await flush();
  assert.equal(harness.results.getAttribute("aria-busy"), null);

  // Relevance sort ranks contiguous phrase above split terms.
  const relevanceTitles = harness.results.querySelectorAll("a.search-link").map(a => a.textContent);
  assert.deepEqual(relevanceTitles, ["Contiguous phrase", "Split terms"]);

  // Word-boundary snippet clipping does not start or end mid-word.
  const blurbs = harness.results.querySelectorAll(".search-result-blurb").map(p => p.textContent);
  assert.ok(blurbs[0].startsWith("…"));
  assert.ok(blurbs[0].endsWith("…"));
  const inner = blurbs[0].slice(1, -1);
  assert.equal(/^[a-z]/i.test(inner) && !inner.startsWith("eta ") && !inner.startsWith("a "), true);
  assert.equal(longLead.includes(" " + inner.split(" ")[0] + " "), true);

  // Newest sort uses isoDate even when display date is non-parseable.
  harness.sortSelect.value = "newest";
  harness.form.dispatch("change", { target: harness.sortSelect });
  assert.deepEqual(
    harness.results.querySelectorAll("a.search-link").map(a => a.textContent),
    ["Split terms", "Contiguous phrase"]
  );

  // Hosted Babbler cooldown clears immediately on window online event.
  let babblerAttempts = 0;
  const hostedHarness = createArchiveSearchHarness({
    url: "https://example.com/search/?q=fortran",
    dataset: { index: "/index.json", backend: "babbler" },
    babblerSearch: async () => {
      babblerAttempts += 1;
      if (babblerAttempts === 1) throw new Error("offline");
      return [
        {
          row: { link: "https://example.com/posts/live/", title: "Live Babbler Hit", section: "posts", date: "2026-12-21" },
          snippet: "Back online.",
        },
      ];
    },
    fetchImpl: async () => ({ ok: true, json: async () => localRows }),
  });

  await flush();
  assert.equal(babblerAttempts, 1);
  assert.match(hostedHarness.status.textContent, /Hosted search is unavailable/);

  // Re-running while still inside cooldown skips babbler, until window "online" resets cooldown.
  hostedHarness.form.dispatch("submit");
  await flush();
  assert.equal(babblerAttempts, 1);

  hostedHarness.dispatchWindow("online");
  await flush();
  assert.equal(babblerAttempts, 2);
  assert.deepEqual(
    hostedHarness.results.querySelectorAll("a.search-link").map(a => a.textContent),
    ["Live Babbler Hit"]
  );
  assert.equal(hostedHarness.results.getAttribute("aria-busy"), null);
});
