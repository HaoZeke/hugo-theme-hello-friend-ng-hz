import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const MEERKAT_SRC = readFileSync(join(ROOT, "assets/js/meerkat-rollup.js"), "utf8");
const PALETTE_SRC = readFileSync(join(ROOT, "assets/js/command-palette.js"), "utf8");
const MENU_SRC = readFileSync(join(ROOT, "assets/js/menu.js"), "utf8");
const SEMBR_SRC = readFileSync(join(ROOT, "assets/js/sembr.js"), "utf8");

const flush = async () => {
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
};

class MiniEl {
  constructor(tagName, ownerDoc, { id = "", attrs = {}, dataset = {}, className = "", value = "" } = {}) {
    this.nodeType = tagName === "#fragment" ? 11 : 1;
    this.tagName = tagName.toLowerCase();
    this.ownerDocument = ownerDoc;
    this.id = id;
    this.attrs = new Map(Object.entries(attrs));
    this.dataset = { ...dataset };
    for (const [k, v] of Object.entries(attrs)) {
      if (k.startsWith("data-")) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        if (!(camel in this.dataset)) this.dataset[camel] = String(v);
      }
    }
    this.value = value;
    this.hidden = false;
    this.open = false;
    this.isConnected = true;
    this.href = attrs.href || "";
    this.children = [];
    this.parentElement = null;
    this.listeners = new Map();
    this.focused = 0;
    this.selected = 0;
    this.scrolled = 0;
    this.classes = new Set((className || "").split(/\s+/).filter(Boolean));
    this.classList = {
      contains: name => this.classes.has(name),
      add: name => this.classes.add(name),
      remove: name => this.classes.delete(name),
      toggle: (name, force) => {
        const on = force === undefined ? !this.classes.has(name) : Boolean(force);
        if (on) this.classes.add(name);
        else this.classes.delete(name);
        return on;
      },
    };
  }

  get className() {
    return Array.from(this.classes).join(" ");
  }

  set className(val) {
    this.classes = new Set(String(val || "").split(/\s+/).filter(Boolean));
  }

  get options() {
    return this.children.filter(c => typeof c !== "string" && c.tagName === "option");
  }

  get selectedOptions() {
    return this.options.filter(opt => opt.value === this.value);
  }

  get textContent() {
    return this.children.map(c => (typeof c === "string" ? c : c.textContent)).join("");
  }

  set textContent(val) {
    this.children = val ? [String(val)] : [];
  }

  getAttribute(name) {
    if (name === "id") return this.id || null;
    if (name === "href" && this.href) return this.href;
    if (this.attrs.has(name)) return this.attrs.get(name);
    if (name.startsWith("data-")) {
      const camel = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      if (camel in this.dataset) return String(this.dataset[camel]);
    }
    return null;
  }

  setAttribute(name, val) {
    const str = String(val);
    this.attrs.set(name, str);
    if (name === "id") this.id = str;
    if (name === "href") this.href = str;
    if (name.startsWith("data-")) {
      const camel = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      this.dataset[camel] = str;
    }
  }

  removeAttribute(name) {
    this.attrs.delete(name);
  }

  hasAttribute(name) {
    return this.getAttribute(name) !== null;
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
        item.parentElement = this;
        this.children.push(item);
      }
    }
  }

  appendChild(child) {
    this.append(child);
    return child;
  }

  replaceChildren(...items) {
    for (const child of this.children) {
      if (child && typeof child !== "string") child.parentElement = null;
    }
    this.children = [];
    this.append(...items);
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }

  dispatch(type, overrides = {}) {
    const event = {
      defaultPrevented: false,
      isComposing: false,
      repeat: false,
      button: 0,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      target: this,
      preventDefault() {
        this.defaultPrevented = true;
      },
      stopPropagation() {},
      ...overrides,
    };
    for (const fn of this.listeners.get(type) || []) fn(event);
    return event;
  }

  focus() {
    this.focused += 1;
    this.ownerDocument.activeElement = this;
  }

  select() {
    this.selected += 1;
  }

  scrollIntoView() {
    this.scrolled += 1;
  }

  closest(selector) {
    let cur = this;
    while (cur) {
      if (typeof cur.matches === "function" && cur.matches(selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  contains(node) {
    let cur = node;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  matches(selector) {
    return selector
      .split(",")
      .map(s => s.trim())
      .filter(Boolean)
      .some(sel => this.matchesSimple(sel));
  }

  matchesSimple(sel) {
    let rest = sel.trim();
    if (!rest) return false;
    const attrs = [];
    rest = rest.replace(/\[([^\]=]+)(?:="([^"]*)")?\]/g, (_, k, v) => {
      attrs.push([k.trim(), v]);
      return "";
    });
    let reqId = null;
    rest = rest.replace(/#([A-Za-z0-9_-]+)/g, (_, id) => {
      reqId = id;
      return "";
    });
    const classes = [];
    rest = rest.replace(/\.([A-Za-z0-9_-]+)/g, (_, cls) => {
      classes.push(cls);
      return "";
    });
    const tag = rest.trim().toLowerCase();
    if (tag && this.tagName !== tag) return false;
    if (reqId && this.id !== reqId) return false;
    for (const cls of classes) {
      if (!this.classes.has(cls)) return false;
    }
    for (const [k, v] of attrs) {
      const actual = this.getAttribute(k);
      if (actual === null) return false;
      if (v !== undefined && actual !== v) return false;
    }
    return true;
  }

  querySelectorAll(selector) {
    const out = [];
    const walk = node => {
      for (const child of node.children) {
        if (typeof child === "string") continue;
        if (child.matches(selector)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
}

test("meerkat-rollup, command-palette, and menu parse cleanly and never use innerHTML", () => {
  assert.doesNotThrow(() => new vm.Script(MEERKAT_SRC, { filename: "meerkat-rollup.js" }));
  assert.doesNotThrow(() => new vm.Script(PALETTE_SRC, { filename: "command-palette.js" }));
  assert.doesNotThrow(() => new vm.Script(MENU_SRC, { filename: "menu.js" }));
  const stripComments = src => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  assert.equal(/\binnerHTML\b/.test(stripComments(MEERKAT_SRC)), false);
  assert.equal(/\binnerHTML\b/.test(stripComments(PALETTE_SRC)), false);
  assert.equal(/\binnerHTML\b/.test(stripComments(MENU_SRC)), false);
});

function createMeerkatHarness({ url = "https://example.com/stats/", multipleRollups = false } = {}) {
  const parsed = new URL(url);
  const locationObj = {
    origin: parsed.origin,
    href: parsed.href,
    search: parsed.search,
    pathname: parsed.pathname,
  };
  const historyCalls = [];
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
    readyState: "complete",
    activeElement: null,
    createElement(tag) {
      return new MiniEl(tag, documentObj);
    },
    createDocumentFragment() {
      return new MiniEl("#fragment", documentObj);
    },
    addEventListener() {},
  };

  const body = new MiniEl("body", documentObj);
  documentObj.querySelectorAll = sel => body.querySelectorAll(sel);
  documentObj.querySelector = sel => body.querySelector(sel);

  function buildRollup() {
    const root = new MiniEl("section", documentObj, {
      attrs: { "data-meerkat-rollup": "", "data-default-sort": "downloads" },
    });
    const controls = new MiniEl("div", documentObj, { attrs: { "data-meerkat-controls": "" } });
    controls.hidden = true;
    const input = new MiniEl("input", documentObj, { attrs: { "data-meerkat-filter": "" } });
    const sortSelect = new MiniEl("select", documentObj, { attrs: { "data-meerkat-sort": "" }, value: "downloads" });
    for (const [val, label] of [
      ["downloads", "Downloads"],
      ["stars", "Stars"],
      ["citations", "Citations"],
      ["views", "30d views"],
      ["openssf", "OpenSSF score"],
      ["name", "Name (A–Z)"],
    ]) {
      const opt = new MiniEl("option", documentObj, { value: val });
      opt.textContent = label;
      sortSelect.appendChild(opt);
    }
    const count = new MiniEl("span", documentObj, { attrs: { "data-meerkat-count": "" } });
    const catAll = new MiniEl("button", documentObj, {
      attrs: { "data-meerkat-cat": "", "data-meerkat-cat-label": "All", "aria-pressed": "true" },
    });
    const catPy = new MiniEl("button", documentObj, {
      attrs: { "data-meerkat-cat": "python", "data-meerkat-cat-label": "Python", "aria-pressed": "false" },
    });
    const catRust = new MiniEl("button", documentObj, {
      attrs: { "data-meerkat-cat": "rust", "data-meerkat-cat-label": "Rust", "aria-pressed": "false" },
    });
    controls.append(input, sortSelect, count, catAll, catPy, catRust);

    const emptyBox = new MiniEl("div", documentObj, { attrs: { "data-meerkat-empty": "" } });
    emptyBox.hidden = true;
    const emptyMsg = new MiniEl("p", documentObj, { attrs: { "data-meerkat-empty-msg": "" } });
    const clearBtn = new MiniEl("button", documentObj, { attrs: { "data-meerkat-clear": "" } });
    emptyBox.append(emptyMsg, clearBtn);

    const list = new MiniEl("ul", documentObj, { attrs: { "data-meerkat-list": "" } });
    const rows = [
      {
        name: "rgpot",
        category: "rust",
        search: "rgpot rust rpc potential maintainer",
        downloads: "23992",
        stars: "4",
        citations: "0",
        views: "100",
        openssf: "7.50",
      },
      {
        name: "rgpycrumbs",
        category: "python",
        search: "rgpycrumbs python cli utilities",
        downloads: "13999",
        stars: "12",
        citations: "2",
        views: "1736681",
        openssf: "8.20",
      },
      {
        name: "chemparseplot",
        category: "python",
        search: "chemparseplot python plotting chemistry",
        downloads: "11854",
        stars: "3",
        citations: "7",
        views: "422574",
        openssf: "-1.00",
      },
    ];
    for (const r of rows) {
      const li = new MiniEl("li", documentObj, {
        attrs: { "data-meerkat-item": "" },
        dataset: r,
      });
      list.appendChild(li);
    }

    root.append(controls, emptyBox, list);
    body.appendChild(root);
    return { root, controls, input, sortSelect, count, catAll, catPy, catRust, emptyBox, emptyMsg, clearBtn, list };
  }

  const primary = buildRollup();
  if (multipleRollups) buildRollup();

  vm.runInNewContext(
    MEERKAT_SRC,
    {
      document: documentObj,
      location: locationObj,
      history: historyObj,
      URL,
      URLSearchParams,
    },
    { filename: "meerkat-rollup.js" }
  );

  return { ...primary, locationObj, historyCalls, documentObj };
}

test("meerkat-rollup supports URL init, category pills, live metric sorting, empty recovery, and multi-rollup isolation", () => {
  const h = createMeerkatHarness({ url: "https://example.com/stats/?cat=python&sort=citations" });
  assert.equal(h.controls.hidden, false);
  assert.equal(h.catPy.getAttribute("aria-pressed"), "true");
  assert.equal(h.catAll.getAttribute("aria-pressed"), "false");
  assert.equal(h.sortSelect.value, "citations");

  const visibleNames = () => h.list.children.filter(el => !el.hidden).map(el => el.dataset.name);
  assert.deepEqual(visibleNames(), ["chemparseplot", "rgpycrumbs"]);
  assert.equal(h.count.textContent, "2 of 3 projects");

  // Switching sort to 30d views reorders visible cards and updates URL.
  h.sortSelect.value = "views";
  h.sortSelect.dispatch("change");
  assert.deepEqual(visibleNames(), ["rgpycrumbs", "chemparseplot"]);
  assert.equal(h.locationObj.search, "?cat=python&sort=views");

  // Clicking active category pill toggles back to All.
  h.catPy.dispatch("click");
  assert.equal(h.catAll.getAttribute("aria-pressed"), "true");
  assert.deepEqual(visibleNames(), ["rgpycrumbs", "chemparseplot", "rgpot"]);
  assert.equal(h.locationObj.search, "?sort=views");
  assert.equal(h.count.textContent, "3 projects · sorted by 30d views");

  // Sort by Name (A–Z).
  h.sortSelect.value = "name";
  h.sortSelect.dispatch("change");
  assert.deepEqual(visibleNames(), ["chemparseplot", "rgpot", "rgpycrumbs"]);

  // Multi-word filter + zero-match empty state + Clear filters button.
  h.input.value = "rust potential";
  h.input.dispatch("input");
  assert.deepEqual(visibleNames(), ["rgpot"]);
  assert.equal(h.emptyBox.hidden, true);

  h.input.value = "rust plotting";
  h.input.dispatch("input");
  assert.deepEqual(visibleNames(), []);
  assert.equal(h.emptyBox.hidden, false);
  assert.equal(h.emptyMsg.textContent, "No projects match “rust plotting”.");

  h.clearBtn.dispatch("click");
  assert.equal(h.input.value, "");
  assert.equal(h.emptyBox.hidden, true);
  assert.equal(visibleNames().length, 3);
  assert.equal(h.documentObj.activeElement, h.input);

  // Escape clears text first, then active category.
  h.catRust.dispatch("click");
  h.input.value = "rgpot";
  h.input.dispatch("input");
  const esc1 = h.input.dispatch("keydown", { key: "Escape" });
  assert.equal(esc1.defaultPrevented, true);
  assert.equal(h.input.value, "");
  assert.equal(h.catRust.getAttribute("aria-pressed"), "true");

  const esc2 = h.input.dispatch("keydown", { key: "Escape" });
  assert.equal(esc2.defaultPrevented, true);
  assert.equal(h.catAll.getAttribute("aria-pressed"), "true");

  // Multiple rollups on one page skip URL sync.
  const multi = createMeerkatHarness({ url: "https://example.com/stats/?q=rgpot&cat=rust", multipleRollups: true });
  assert.equal(multi.input.value, "");
  multi.input.value = "python";
  multi.input.dispatch("input");
  assert.equal(multi.historyCalls.length, 0);
});

test("command-palette highlights <mark> matches, syncs full-search ?q= links, and runs TOC, copy-URL, and print commands", async () => {
  const navigations = [];
  const copied = [];
  let printCalls = 0;

  const locationObj = {
    origin: "https://example.com",
    href: "https://example.com/posts/demo/",
    pathname: "/posts/demo/",
    assign(href) {
      navigations.push(String(href));
    },
  };

  const docListeners = new Map();
  const documentObj = {
    activeElement: null,
    createElement(tag) {
      return new MiniEl(tag, documentObj);
    },
    createDocumentFragment() {
      return new MiniEl("#fragment", documentObj);
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
  };

  const dialog = new MiniEl("dialog", documentObj, {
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

  const input = new MiniEl("input", documentObj, { id: "command-palette-input" });
  const status = new MiniEl("p", documentObj, { id: "command-palette-status" });
  const list = new MiniEl("ul", documentObj, { id: "command-palette-results" });
  const fullSearchLink = new MiniEl("a", documentObj, {
    className: "command-palette__full-search",
    attrs: { href: "/search/" },
  });
  const openBtn = new MiniEl("button", documentObj, { attrs: { "data-command-palette-open": "" } });
  dialog.append(input, status, list, fullSearchLink);

  const toc = new MiniEl("details", documentObj, { id: "toc" });
  toc.open = false;
  const tocSummary = new MiniEl("summary", documentObj);
  tocSummary.textContent = "Table of Contents";
  toc.appendChild(tocSummary);

  const codePanel = new MiniEl("aside", documentObj, { id: "article-code", className: "post-code" });
  const citeBox = new MiniEl("details", documentObj, { className: "cite-this-page" });
  citeBox.open = false;
  const citeSummary = new MiniEl("summary", documentObj);
  citeSummary.textContent = "Cite this page";
  citeBox.appendChild(citeSummary);

  const byId = new Map([
    ["command-palette", dialog],
    ["command-palette-input", input],
    ["command-palette-status", status],
    ["command-palette-results", list],
    ["toc", toc],
    ["article-code", codePanel],
  ]);

  documentObj.getElementById = id => byId.get(id) || null;
  documentObj.querySelector = sel => {
    if (sel === "dialog[open], .DocSearch-Modal") return dialog.open ? dialog : null;
    if (sel === ".cite-this-page") return citeBox;
    return null;
  };
  documentObj.querySelectorAll = sel => {
    if (sel === "[data-command-palette-open], [data-command-palette-trigger]") return [openBtn];
    return [];
  };

  const timers = [];
  const windowObj = {
    addEventListener() {},
    matchMedia: () => ({ matches: true }),
    print() {
      printCalls += 1;
    },
  };

  const rows = [
    {
      title: "Fortran Derived Types in Python",
      link: "/posts/fortran-derived/",
      section: "posts",
      date: "2026-11-10",
      readingTime: 7,
      tags: ["fortran", "python"],
      categories: ["notes"],
      snippet: "Using bind(c) with Fortran derived types cleanly.",
      contents: "Using bind(c) with Fortran derived types cleanly. Includes table of contents and print notes.",
    },
    ...Array.from({ length: 6 }, (_, idx) => ({
      title: `Extra Note ${idx + 1}`,
      link: `/posts/extra-${idx + 1}/`,
      section: "posts",
      date: "2026-10-01",
      readingTime: 2,
      tags: [],
      categories: [],
      snippet: "Additional archive entry.",
      contents: "Additional archive entry.",
    })),
  ];

  vm.runInNewContext(
    PALETTE_SRC,
    {
      window: windowObj,
      document: documentObj,
      location: locationObj,
      navigator: {
        clipboard: {
          writeText: async text => {
            copied.push(text);
          },
        },
      },
      URL,
      AbortController,
      fetch: async () => ({ ok: true, json: async () => rows }),
      setTimeout: fn => {
        timers.push(fn);
        return timers.length;
      },
      clearTimeout: () => {},
    },
    { filename: "command-palette.js" }
  );

  // Open palette and verify <mark> highlighting + dynamic footer full-search ?q= + trailing action.
  openBtn.dispatch("click", { button: 0 });
  await flush();
  assert.equal(dialog.open, true);
  assert.equal(fullSearchLink.getAttribute("href"), "https://example.com/search/");

  input.value = "fortran";
  input.dispatch("input");
  timers.pop()();
  await flush();

  assert.equal(fullSearchLink.getAttribute("href"), "https://example.com/search/?q=fortran");
  assert.equal(status.textContent, "1 match");
  const marks = list.children[0].querySelectorAll("mark");
  assert.ok(marks.length >= 2);
  assert.equal(marks[0].textContent, "Fortran");
  const fullAction = list.children[list.children.length - 1];
  assert.ok(fullAction.classList.contains("command-palette__item--search"));
  assert.equal(fullAction.querySelectorAll("mark").length, 0);

  // Zero-match query keeps full-archive fallback active on Enter.
  input.value = "xyzzzy999";
  input.dispatch("input");
  timers.pop()();
  await flush();
  assert.equal(status.textContent, "No direct matches for “xyzzzy999” — press Enter for full search");
  input.dispatch("keydown", { key: "Enter" });
  assert.deepEqual(navigations, ["https://example.com/search/?q=xyzzzy999"]);

  // Reopen and execute "Copy page URL" (stays open with clipboard confirmation).
  openBtn.dispatch("click", { button: 0 });
  await flush();
  input.value = "copy page url";
  input.dispatch("input");
  timers.pop()();
  await flush();
  input.dispatch("keydown", { key: "Enter" });
  await flush();
  assert.deepEqual(copied, ["https://example.com/posts/demo/"]);
  assert.equal(dialog.open, true);
  assert.equal(status.textContent, "Copied page URL to clipboard.");

  // Execute "Jump to table of contents": closes dialog, opens <details id="toc">, scrolls, focuses summary.
  input.value = "table of contents";
  input.dispatch("input");
  timers.pop()();
  await flush();
  input.dispatch("keydown", { key: "Enter" });
  assert.equal(dialog.open, false);
  assert.equal(toc.open, true);
  assert.equal(toc.scrolled, 1);
  assert.equal(tocSummary.focused, 1);
  assert.equal(documentObj.activeElement, tocSummary);

  // Execute "Print or save as PDF": closes dialog before calling window.print().
  openBtn.dispatch("click", { button: 0 });
  await flush();
  assert.equal(input.getAttribute("aria-expanded"), "true");

  // PageDown / PageUp jump 5 items (clamped to bounds).
  input.value = "";
  input.dispatch("input");
  timers.pop()();
  await flush();
  assert.ok(list.children.length >= 7);
  assert.equal(input.getAttribute("aria-activedescendant"), "command-palette-opt-0");
  const pgDn = input.dispatch("keydown", { key: "PageDown" });
  assert.equal(pgDn.defaultPrevented, true);
  assert.equal(input.getAttribute("aria-activedescendant"), "command-palette-opt-5");
  const pgUp = input.dispatch("keydown", { key: "PageUp" });
  assert.equal(pgUp.defaultPrevented, true);
  assert.equal(input.getAttribute("aria-activedescendant"), "command-palette-opt-0");

  // Execute "Jump to source code": closes dialog, scrolls to #article-code, focuses it, sets aria-expanded="false".
  input.value = "source code";
  input.dispatch("input");
  timers.pop()();
  await flush();
  input.dispatch("keydown", { key: "Enter" });
  assert.equal(dialog.open, false);
  assert.equal(input.getAttribute("aria-expanded"), "false");
  assert.equal(codePanel.scrolled, 1);
  assert.equal(codePanel.focused, 1);
  assert.equal(documentObj.activeElement, codePanel);

  // Execute "Cite this page": closes dialog, opens .cite-this-page, scrolls, focuses summary.
  openBtn.dispatch("click", { button: 0 });
  await flush();
  input.value = "bibtex";
  input.dispatch("input");
  timers.pop()();
  await flush();
  input.dispatch("keydown", { key: "Enter" });
  assert.equal(dialog.open, false);
  assert.equal(citeBox.open, true);
  assert.equal(citeBox.scrolled, 1);
  assert.equal(citeSummary.focused, 1);
  assert.equal(documentObj.activeElement, citeSummary);

  openBtn.dispatch("click", { button: 0 });
  await flush();
  input.value = "print";
  input.dispatch("input");
  timers.pop()();
  await flush();
  input.dispatch("keydown", { key: "Enter" });
  assert.equal(dialog.open, false);
  assert.equal(printCalls, 1);
});

test("meerkat-rollup supports contributions sorting/roles/repositories noun and isolates embedded rollups from primary URL sync", () => {
  const parsed = new URL("https://example.com/stats/?sort=stars");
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
    },
  };
  const documentObj = {
    readyState: "complete",
    activeElement: null,
    createElement: tag => new MiniEl(tag, documentObj),
    createDocumentFragment: () => new MiniEl("#fragment", documentObj),
    addEventListener() {},
  };
  const body = new MiniEl("body", documentObj);
  documentObj.querySelectorAll = sel => body.querySelectorAll(sel);
  documentObj.querySelector = sel => body.querySelector(sel);

  // Primary adoption rollup (should keep URL sync even with an embedded contributions section).
  const primaryRoot = new MiniEl("section", documentObj, {
    attrs: { "data-meerkat-rollup": "projects", "data-default-sort": "downloads" },
  });
  const pControls = new MiniEl("div", documentObj, { attrs: { "data-meerkat-controls": "" } });
  pControls.hidden = true;
  const pSort = new MiniEl("select", documentObj, { attrs: { "data-meerkat-sort": "" }, value: "downloads" });
  for (const [val, label] of [["downloads", "Downloads"], ["stars", "Stars"]]) {
    const o = new MiniEl("option", documentObj, { value: val });
    o.textContent = label;
    pSort.appendChild(o);
  }
  pControls.append(pSort);
  const pList = new MiniEl("ul", documentObj, { attrs: { "data-meerkat-list": "" } });
  pList.append(
    new MiniEl("li", documentObj, { attrs: { "data-meerkat-item": "" }, dataset: { name: "a", downloads: "100", stars: "2" } }),
    new MiniEl("li", documentObj, { attrs: { "data-meerkat-item": "" }, dataset: { name: "b", downloads: "50", stars: "20" } }),
  );
  primaryRoot.append(pControls, pList);

  // Embedded contributions section (should work interactively with repositories noun, without writing URL).
  const cRoot = new MiniEl("section", documentObj, {
    attrs: {
      "data-meerkat-rollup": "contributions",
      "data-default-sort": "prs",
      "data-item-noun": "repositories",
      "data-meerkat-embedded": "1",
    },
  });
  const cControls = new MiniEl("div", documentObj, { attrs: { "data-meerkat-controls": "" } });
  cControls.hidden = true;
  const cInput = new MiniEl("input", documentObj, { attrs: { "data-meerkat-filter": "" } });
  const cSort = new MiniEl("select", documentObj, { attrs: { "data-meerkat-sort": "" }, value: "prs" });
  for (const [val, label] of [
    ["prs", "Merged PRs"],
    ["reviews", "Reviewed PRs"],
    ["commits", "Commits"],
    ["name", "Name (A–Z)"],
  ]) {
    const o = new MiniEl("option", documentObj, { value: val });
    o.textContent = label;
    cSort.appendChild(o);
  }
  const cCount = new MiniEl("span", documentObj, { attrs: { "data-meerkat-count": "" } });
  const cRoleAll = new MiniEl("button", documentObj, {
    attrs: { "data-meerkat-cat": "", "data-meerkat-cat-label": "All", "aria-pressed": "true" },
  });
  const cRoleMaint = new MiniEl("button", documentObj, {
    attrs: { "data-meerkat-cat": "maintainer", "data-meerkat-cat-label": "Maintainer", "aria-pressed": "false" },
  });
  const cRoleContrib = new MiniEl("button", documentObj, {
    attrs: { "data-meerkat-cat": "contributor", "data-meerkat-cat-label": "Contributor", "aria-pressed": "false" },
  });
  cControls.append(cInput, cSort, cCount, cRoleAll, cRoleMaint, cRoleContrib);
  const cEmpty = new MiniEl("div", documentObj, { attrs: { "data-meerkat-empty": "" } });
  cEmpty.hidden = true;
  const cEmptyMsg = new MiniEl("p", documentObj, { attrs: { "data-meerkat-empty-msg": "" } });
  const cClear = new MiniEl("button", documentObj, { attrs: { "data-meerkat-clear": "" } });
  cEmpty.append(cEmptyMsg, cClear);
  const cList = new MiniEl("ul", documentObj, { attrs: { "data-meerkat-list": "" } });
  cList.append(
    new MiniEl("li", documentObj, {
      attrs: { "data-meerkat-item": "" },
      dataset: { name: "numerics core", category: "maintainer", search: "numerics core rust maintainer", prs: "36", reviews: "12", commits: "148" },
    }),
    new MiniEl("li", documentObj, {
      attrs: { "data-meerkat-item": "" },
      dataset: { name: "plot kit", category: "contributor", search: "plot kit typescript contributor", prs: "19", reviews: "80", commits: "62" },
    }),
    new MiniEl("li", documentObj, {
      attrs: { "data-meerkat-item": "" },
      dataset: { name: "tensor io", category: "contributor", search: "tensor io python contributor", prs: "12", reviews: "18", commits: "290" },
    }),
  );
  cRoot.append(cControls, cEmpty, cList);
  body.append(primaryRoot, cRoot);

  vm.runInNewContext(
    MEERKAT_SRC,
    { document: documentObj, location: locationObj, history: historyObj, URL, URLSearchParams },
    { filename: "meerkat-rollup.js" }
  );

  // Primary rollup picked up ?sort=stars from the URL.
  assert.equal(pSort.value, "stars");
  assert.deepEqual(pList.children.map(el => el.dataset.name), ["b", "a"]);

  // Embedded contributions kept its own default sort (prs) and does NOT clobber ?sort=stars.
  assert.equal(cControls.hidden, false);
  assert.equal(cSort.value, "prs");
  assert.deepEqual(cList.children.map(el => el.dataset.name), ["numerics core", "plot kit", "tensor io"]);

  cSort.value = "reviews";
  cSort.dispatch("change");
  assert.deepEqual(cList.children.map(el => el.dataset.name), ["plot kit", "tensor io", "numerics core"]);
  assert.equal(cCount.textContent, "3 repositories · sorted by Reviewed PRs");
  assert.equal(locationObj.search, "?sort=stars");

  cSort.value = "commits";
  cSort.dispatch("change");
  assert.deepEqual(cList.children.map(el => el.dataset.name), ["tensor io", "numerics core", "plot kit"]);

  cRoleContrib.dispatch("click");
  assert.deepEqual(cList.children.filter(el => !el.hidden).map(el => el.dataset.name), ["tensor io", "plot kit"]);
  assert.equal(cCount.textContent, "2 of 3 repositories");

  cInput.value = "nonexistent";
  cInput.dispatch("input");
  assert.equal(cEmpty.hidden, false);
  assert.equal(cEmptyMsg.textContent, "No repositories in “Contributor” match “nonexistent”.");

  cClear.dispatch("click");
  assert.equal(cEmpty.hidden, true);
  assert.equal(cList.children.filter(el => !el.hidden).length, 3);
  assert.equal(locationObj.search, "?sort=stars");
});

test("menu.js hands off focus on ArrowDown and closes narrow mobile menu on same-page hash navigation", () => {
  const docListeners = new Map();
  const documentObj = {
    documentElement: {},
    activeElement: null,
    getElementById(id) {
      return byId.get(id) || null;
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
  };
  const header = new MiniEl("header", documentObj, { className: "header" });
  const toggleBtn = new MiniEl("button", documentObj, { id: "toggleMenu" });
  const menu = new MiniEl("nav", documentObj, { id: "menu" });
  const hashLink = new MiniEl("a", documentObj, { attrs: { href: "#contact" } });
  const samePathHash = new MiniEl("a", documentObj, { attrs: { href: "/about/#bio" } });
  const otherPage = new MiniEl("a", documentObj, { attrs: { href: "/posts/" } });
  menu.append(hashLink, samePathHash, otherPage);
  header.append(toggleBtn, menu);
  const byId = new Map([["toggleMenu", toggleBtn], ["menu", menu]]);

  const mq = {
    matches: true,
    addEventListener() {},
  };

  vm.runInNewContext(
    MENU_SRC,
    {
      document: documentObj,
      location: { origin: "https://example.com", href: "https://example.com/about/", pathname: "/about/" },
      URL,
      matchMedia: () => mq,
      getComputedStyle: () => ({ getPropertyValue: () => "(max-width: 900px)" }),
    },
    { filename: "menu.js" }
  );

  assert.equal(header.classList.contains("has-menu-toggle"), true);
  assert.equal(toggleBtn.hidden, false);
  assert.equal(menu.hidden, true);

  // Open menu and press ArrowDown on toggleBtn to focus first link.
  toggleBtn.dispatch("click");
  assert.equal(menu.hidden, false);
  assert.equal(toggleBtn.getAttribute("aria-expanded"), "true");
  const downEv = toggleBtn.dispatch("keydown", { key: "ArrowDown" });
  assert.equal(downEv.defaultPrevented, true);
  assert.equal(hashLink.focused, 1);
  assert.equal(documentObj.activeElement, hashLink);

  // Clicking a #hash link closes the mobile dropdown.
  menu.dispatch("click", { target: hashLink });
  assert.equal(menu.hidden, true);
  assert.equal(toggleBtn.getAttribute("aria-expanded"), "false");

  // Clicking a same-page /about/#bio link also closes the mobile dropdown.
  toggleBtn.dispatch("click");
  assert.equal(menu.hidden, false);
  menu.dispatch("click", { target: samePathHash });
  assert.equal(menu.hidden, true);

  // Clicking a different-page link leaves navigation unobstructed (doesn't misclassify as hash-only).
  toggleBtn.dispatch("click");
  assert.equal(menu.hidden, false);
  menu.dispatch("click", { target: otherPage });
  assert.equal(menu.hidden, false);

  // Escape closes menu and returns focus to toggleBtn.
  for (const fn of docListeners.get("keydown") || []) {
    fn({ key: "Escape" });
  }
  assert.equal(menu.hidden, true);
  assert.equal(toggleBtn.focused, 1);
});

test("command-palette supports # on-page heading jump, inline heading matches, series next/prev, and discussion jump", async () => {
  const navigations = [];
  const historyCalls = [];
  const locationObj = {
    origin: "https://example.com",
    href: "https://example.com/posts/fortran-part-2/",
    pathname: "/posts/fortran-part-2/",
    assign(href) {
      navigations.push(String(href));
    },
  };
  const historyObj = {
    replaceState(_state, _title, nextUrl) {
      historyCalls.push(String(nextUrl));
    },
  };

  const documentObj = {
    activeElement: null,
    createElement: tag => new MiniEl(tag, documentObj),
    createDocumentFragment: () => new MiniEl("#fragment", documentObj),
    addEventListener() {},
  };

  const dialog = new MiniEl("dialog", documentObj, {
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

  const input = new MiniEl("input", documentObj, { id: "command-palette-input" });
  const status = new MiniEl("p", documentObj, { id: "command-palette-status" });
  const list = new MiniEl("ul", documentObj, { id: "command-palette-results" });
  const fullSearchLink = new MiniEl("a", documentObj, {
    className: "command-palette__full-search",
    attrs: { href: "/search/" },
  });
  const openBtn = new MiniEl("button", documentObj, { attrs: { "data-command-palette-open": "" } });
  dialog.append(input, status, list, fullSearchLink);

  const hOpaque = new MiniEl("h2", documentObj, { id: "opaque-handles" });
  hOpaque.textContent = "Opaque handles #";
  const hLayout = new MiniEl("h3", documentObj, { id: "memory-layout" });
  hLayout.textContent = "Memory layout";
  const tocLink1 = new MiniEl("a", documentObj, { attrs: { href: "#opaque-handles" } });
  tocLink1.textContent = "Opaque handles";
  const tocLink2 = new MiniEl("a", documentObj, { attrs: { href: "#memory-layout" } });
  tocLink2.textContent = "Memory layout";

  const commentsEl = new MiniEl("div", documentObj, { id: "ttech-comments" });
  const nextSeries = new MiniEl("a", documentObj, {
    attrs: { href: "/posts/fortran-part-3/", rel: "next", title: "Part 3: Callbacks" },
  });
  nextSeries.textContent = "Next part";
  const prevSeries = new MiniEl("a", documentObj, {
    attrs: { href: "/posts/fortran-part-1/", rel: "prev", title: "Part 1: Setup" },
  });
  prevSeries.textContent = "Previous part";

  const byId = new Map([
    ["command-palette", dialog],
    ["command-palette-input", input],
    ["command-palette-status", status],
    ["command-palette-results", list],
    ["opaque-handles", hOpaque],
    ["memory-layout", hLayout],
    ["ttech-comments", commentsEl],
  ]);

  documentObj.getElementById = id => byId.get(id) || null;
  documentObj.querySelector = sel => {
    if (sel === "dialog[open], .DocSearch-Modal") return dialog.open ? dialog : null;
    if (sel === '.series-position a[rel="next"]') return nextSeries;
    if (sel === '.series-position a[rel="prev"]') return prevSeries;
    return null;
  };
  documentObj.querySelectorAll = sel => {
    if (sel === "[data-command-palette-open], [data-command-palette-trigger]") return [openBtn];
    if (sel === '#toc a[href^="#"]') return [tocLink1, tocLink2];
    return [];
  };

  let fetchCalls = 0;
  const timers = [];
  const windowObj = {
    addEventListener() {},
    matchMedia: () => ({ matches: true }),
  };

  vm.runInNewContext(
    PALETTE_SRC,
    {
      window: windowObj,
      document: documentObj,
      location: locationObj,
      history: historyObj,
      URL,
      AbortController,
      fetch: async () => {
        fetchCalls += 1;
        return {
          ok: true,
          json: async () => [
            {
              title: "Unrelated Post",
              link: "/posts/other/",
              section: "posts",
              date: "2026-10-01",
              readingTime: 3,
              tags: [],
              categories: [],
              snippet: "General notes.",
              contents: "General notes.",
            },
          ],
        };
      },
      setTimeout: fn => {
        timers.push(fn);
        return timers.length;
      },
      clearTimeout: () => {},
    },
    { filename: "command-palette.js" }
  );

  // Open and type "#" to browse all on-page sections without triggering an extra index fetch.
  openBtn.dispatch("click", { button: 0 });
  await flush();
  const fetchesBeforeHash = fetchCalls;

  input.value = "#";
  input.dispatch("input");
  timers.pop()();
  await flush();
  assert.equal(fetchCalls, fetchesBeforeHash);
  assert.equal(status.textContent, "2 sections on this page");
  assert.equal(list.children.length, 2);
  assert.ok(list.children[0].classList.contains("command-palette__item--heading"));
  assert.equal(fullSearchLink.getAttribute("href"), "https://example.com/search/");

  // Filter sections with "#memory" and press Enter to jump to #memory-layout.
  input.value = "#memory";
  input.dispatch("input");
  timers.pop()();
  await flush();
  assert.equal(status.textContent, "1 section on this page");
  assert.equal(fullSearchLink.getAttribute("href"), "https://example.com/search/?q=memory");
  input.dispatch("keydown", { key: "Enter" });
  assert.equal(dialog.open, false);
  assert.equal(hLayout.getAttribute("tabindex"), "-1");
  assert.equal(hLayout.scrolled, 1);
  assert.equal(hLayout.focused, 1);
  assert.equal(documentObj.activeElement, hLayout);
  assert.deepEqual(historyCalls, ["#memory-layout"]);

  // Regular search also surfaces matching on-page headings inline.
  openBtn.dispatch("click", { button: 0 });
  await flush();
  input.value = "opaque";
  input.dispatch("input");
  timers.pop()();
  await flush();
  assert.ok(list.children[0].classList.contains("command-palette__item--heading"));
  assert.equal(list.children[0].querySelector(".command-palette__meta").textContent, "On this page");

  // Jump to discussion command focuses #ttech-comments.
  input.value = "discussion";
  input.dispatch("input");
  timers.pop()();
  await flush();
  input.dispatch("keydown", { key: "Enter" });
  assert.equal(dialog.open, false);
  assert.equal(commentsEl.getAttribute("tabindex"), "-1");
  assert.equal(commentsEl.scrolled, 1);
  assert.equal(documentObj.activeElement, commentsEl);

  // Next in series command navigates to the next series part.
  openBtn.dispatch("click", { button: 0 });
  await flush();
  input.value = "callbacks";
  input.dispatch("input");
  timers.pop()();
  await flush();
  input.dispatch("keydown", { key: "Enter" });
  assert.deepEqual(navigations, ["https://example.com/posts/fortran-part-3/"]);
});

test("meerkat-rollup supports ArrowDown focus handoff to first visible link and pageshow bfcache restore", () => {
  const parsed = new URL("https://example.com/stats/");
  const locationObj = { origin: parsed.origin, href: parsed.href, search: "", pathname: parsed.pathname };
  const historyObj = { replaceState() {} };
  const winListeners = new Map();
  const windowObj = {
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
  };
  const documentObj = {
    readyState: "complete",
    activeElement: null,
    createElement: tag => new MiniEl(tag, documentObj),
    createDocumentFragment: () => new MiniEl("#fragment", documentObj),
    addEventListener() {},
  };
  const body = new MiniEl("body", documentObj);
  documentObj.querySelectorAll = sel => body.querySelectorAll(sel);
  documentObj.querySelector = sel => body.querySelector(sel);

  const root = new MiniEl("section", documentObj, {
    attrs: { "data-meerkat-rollup": "", "data-default-sort": "downloads" },
  });
  const controls = new MiniEl("div", documentObj, { attrs: { "data-meerkat-controls": "" } });
  controls.hidden = true;
  const input = new MiniEl("input", documentObj, { attrs: { "data-meerkat-filter": "" } });
  const sortSelect = new MiniEl("select", documentObj, { attrs: { "data-meerkat-sort": "" }, value: "downloads" });
  for (const [val, label] of [["downloads", "Downloads"], ["stars", "Stars"]]) {
    const o = new MiniEl("option", documentObj, { value: val });
    o.textContent = label;
    sortSelect.appendChild(o);
  }
  controls.append(input, sortSelect);

  const list = new MiniEl("ul", documentObj, { attrs: { "data-meerkat-list": "" } });
  const makeItem = (name, downloads, stars) => {
    const li = new MiniEl("li", documentObj, {
      attrs: { "data-meerkat-item": "" },
      dataset: { name, search: name, downloads: String(downloads), stars: String(stars) },
    });
    const h = new MiniEl("h3", documentObj, { className: "meerkat-project__name" });
    const a = new MiniEl("a", documentObj, { attrs: { href: "https://example.org/" + name } });
    a.textContent = name;
    h.appendChild(a);
    li.appendChild(h);
    return { li, a };
  };
  const first = makeItem("alpha", 500, 1);
  const second = makeItem("beta", 100, 50);
  list.append(first.li, second.li);
  root.append(controls, list);
  body.appendChild(root);

  vm.runInNewContext(
    MEERKAT_SRC,
    { window: windowObj, document: documentObj, location: locationObj, history: historyObj, URL, URLSearchParams },
    { filename: "meerkat-rollup.js" }
  );

  // Switch sort to stars -> beta becomes first; ArrowDown focuses beta's link.
  sortSelect.value = "stars";
  sortSelect.dispatch("change");
  const downEv = input.dispatch("keydown", { key: "ArrowDown" });
  assert.equal(downEv.defaultPrevented, true);
  assert.equal(documentObj.activeElement, second.a);

  // pageshow (bfcache persisted) re-applies current filter text cleanly.
  input.value = "alpha";
  for (const fn of winListeners.get("pageshow") || []) fn({ persisted: true });
  assert.equal(first.li.hidden, false);
  assert.equal(second.li.hidden, true);
});

test("menu.js opens closed narrow menu on ArrowDown, cycles ArrowDown/ArrowUp/Home/End, and resets on bfcache pageshow", () => {
  const docListeners = new Map();
  const winListeners = new Map();
  const documentObj = {
    documentElement: {},
    activeElement: null,
    getElementById(id) {
      return byId.get(id) || null;
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
  };
  const windowObj = {
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
  };
  const header = new MiniEl("header", documentObj, { className: "header" });
  const toggleBtn = new MiniEl("button", documentObj, { id: "toggleMenu" });
  const menu = new MiniEl("nav", documentObj, { id: "menu" });
  const link1 = new MiniEl("a", documentObj, { attrs: { href: "/posts/" } });
  const link2 = new MiniEl("a", documentObj, { attrs: { href: "/series/" } });
  const link3 = new MiniEl("a", documentObj, { attrs: { href: "/about/" } });
  menu.append(link1, link2, link3);
  header.append(toggleBtn, menu);
  const byId = new Map([["toggleMenu", toggleBtn], ["menu", menu]]);

  vm.runInNewContext(
    MENU_SRC,
    {
      window: windowObj,
      document: documentObj,
      location: { origin: "https://example.com", href: "https://example.com/", pathname: "/" },
      URL,
      matchMedia: () => ({ matches: true, addEventListener() {} }),
      getComputedStyle: () => ({ getPropertyValue: () => "(max-width: 900px)" }),
    },
    { filename: "menu.js" }
  );

  // ArrowDown on closed #toggleMenu opens menu and focuses first link.
  assert.equal(menu.hidden, true);
  const openDown = toggleBtn.dispatch("keydown", { key: "ArrowDown" });
  assert.equal(openDown.defaultPrevented, true);
  assert.equal(menu.hidden, false);
  assert.equal(toggleBtn.getAttribute("aria-expanded"), "true");
  assert.equal(documentObj.activeElement, link1);

  // ArrowDown / ArrowUp cycle with wraparound, Home / End jump to ends.
  menu.dispatch("keydown", { key: "ArrowDown", target: link1 });
  assert.equal(documentObj.activeElement, link2);
  menu.dispatch("keydown", { key: "End", target: link2 });
  assert.equal(documentObj.activeElement, link3);
  menu.dispatch("keydown", { key: "ArrowDown", target: link3 });
  assert.equal(documentObj.activeElement, link1);
  menu.dispatch("keydown", { key: "ArrowUp", target: link1 });
  assert.equal(documentObj.activeElement, link3);
  menu.dispatch("keydown", { key: "Home", target: link3 });
  assert.equal(documentObj.activeElement, link1);

  // Persisted bfcache pageshow closes the open mobile menu.
  for (const fn of winListeners.get("pageshow") || []) fn({ persisted: true });
  assert.equal(menu.hidden, true);
  assert.equal(toggleBtn.getAttribute("aria-expanded"), "false");
});

test("sembr.js syncs across storage/pageshow events and excludes explorer and citation chrome from splitting", () => {
  assert.doesNotThrow(() => new vm.Script(SEMBR_SRC, { filename: "sembr.js" }));
  assert.equal(/\binnerHTML\b/.test(SEMBR_SRC), false);

  class TextNode {
    constructor(data) {
      this.nodeName = "#text";
      this.nodeType = 3;
      this.data = data;
      this.parentNode = null;
    }
  }
  class SembrEl {
    constructor(tagName, { className = "", attrs = {} } = {}) {
      this.nodeType = tagName === "#fragment" ? 11 : 1;
      this.nodeName = tagName.toUpperCase();
      this.tagName = tagName.toUpperCase();
      this.className = className;
      this.attrs = new Map(Object.entries(attrs));
      this.dataset = {};
      this.hidden = false;
      this.isConnected = true;
      this.childNodes = [];
      this.parentNode = null;
    }
    get textContent() {
      return this.childNodes.map(c => (c.nodeName === "#text" ? c.data : c.textContent)).join("");
    }
    set textContent(v) {
      this.childNodes = v ? [new TextNode(String(v))] : [];
    }
    getAttribute(name) {
      if (name === "class") return this.className || null;
      return this.attrs.has(name) ? this.attrs.get(name) : null;
    }
    setAttribute(name, val) {
      if (name === "class") this.className = String(val);
      this.attrs.set(name, String(val));
    }
    appendChild(child) {
      if (child.nodeType === 11) {
        for (const c of child.childNodes.splice(0)) this.appendChild(c);
        return child;
      }
      child.parentNode = this;
      this.childNodes.push(child);
      return child;
    }
    replaceChild(next, old) {
      const idx = this.childNodes.indexOf(old);
      if (idx < 0) return old;
      if (next.nodeType === 11) {
        const items = next.childNodes.splice(0);
        for (const c of items) c.parentNode = this;
        this.childNodes.splice(idx, 1, ...items);
      } else {
        next.parentNode = this;
        this.childNodes.splice(idx, 1, next);
      }
      old.parentNode = null;
      return old;
    }
    matchesSelector(sel) {
      const s = sel.trim();
      if (s.startsWith(".")) return this.className.split(/\s+/).includes(s.slice(1));
      if (s.startsWith("#")) return this.getAttribute("id") === s.slice(1);
      if (s.startsWith("[")) return this.attrs.has(s.slice(1, -1));
      return this.tagName === s.toUpperCase();
    }
    closest(selectorList) {
      const parts = selectorList.split(",").map(s => s.trim()).filter(Boolean);
      let cur = this;
      while (cur) {
        if (parts.some(p => cur.matchesSelector(p))) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    querySelector(sel) {
      for (const c of this.childNodes) {
        if (c.nodeType !== 1) continue;
        if (c.matchesSelector(sel)) return c;
        const found = c.querySelector(sel);
        if (found) return found;
      }
      return null;
    }
  }

  const root = new SembrEl("html", { attrs: { "data-snapper-engine": "js" } });
  const article = new SembrEl("article");
  const bodyP = new SembrEl("p");
  bodyP.appendChild(new TextNode("First sentence here. Second sentence follows."));
  const meerkatBox = new SembrEl("div", { className: "meerkat-rollup" });
  const meerkatP = new SembrEl("p");
  meerkatP.appendChild(new TextNode("One repo. Two stars."));
  meerkatBox.appendChild(meerkatP);
  const freshnessBox = new SembrEl("div", { className: "post-freshness" });
  const freshnessP = new SembrEl("p");
  freshnessP.appendChild(new TextNode("Updated guide. Read carefully."));
  freshnessBox.appendChild(freshnessP);
  const citeBox = new SembrEl("details", { className: "cite-this-page" });
  const citeP = new SembrEl("p");
  citeP.appendChild(new TextNode("Cite this article. BibTeX below."));
  citeBox.appendChild(citeP);
  article.appendChild(bodyP);
  article.appendChild(meerkatBox);
  article.appendChild(freshnessBox);
  article.appendChild(citeBox);

  const toggleBtn = new SembrEl("button", { className: "sembr-toggle" });
  const stateBadge = new SembrEl("span", { className: "sembr-state" });
  toggleBtn.appendChild(stateBadge);

  const storage = new Map();
  const winListeners = new Map();
  const windowObj = {
    localStorage: {
      getItem: k => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
  };
  const documentObj = {
    readyState: "complete",
    documentElement: root,
    currentScript: null,
    body: null,
    baseURI: "https://example.com/posts/demo/",
    createElement: tag => new SembrEl(tag),
    createTextNode: text => new TextNode(text),
    createDocumentFragment: () => new SembrEl("#fragment"),
    addEventListener() {},
    querySelectorAll(sel) {
      if (sel.includes("article p")) return [bodyP, meerkatP, freshnessP, citeP];
      if (sel.includes("sembr-toggle")) return [toggleBtn];
      return [];
    },
  };

  vm.runInNewContext(
    SEMBR_SRC,
    { window: windowObj, document: documentObj, location: new URL("https://example.com/posts/demo/"), URL },
    { filename: "sembr.js" }
  );

  // Initially off.
  assert.equal(root.getAttribute("data-sembr"), "off");
  assert.equal(toggleBtn.getAttribute("aria-pressed"), "false");
  assert.equal(stateBadge.textContent, "off");

  // Cross-tab storage event turns sembr on and splits ONLY regular article paragraphs.
  storage.set("sembr", "on");
  for (const fn of winListeners.get("storage") || []) fn({ key: "sembr", newValue: "on" });
  assert.equal(root.getAttribute("data-sembr"), "on");
  assert.equal(toggleBtn.getAttribute("aria-pressed"), "true");
  assert.equal(stateBadge.textContent, "on");
  assert.equal(bodyP.dataset.snapperDone, "1");
  assert.equal(meerkatP.dataset.snapperDone, undefined);
  assert.equal(freshnessP.dataset.snapperDone, undefined);
  assert.equal(citeP.dataset.snapperDone, undefined);

  // Unrelated storage key does not toggle state.
  storage.set("sembr", "off");
  for (const fn of winListeners.get("storage") || []) fn({ key: "other", newValue: "x" });
  assert.equal(root.getAttribute("data-sembr"), "on");

  // Persisted pageshow re-syncs with current localStorage preference.
  for (const fn of winListeners.get("pageshow") || []) fn({ persisted: true });
  assert.equal(root.getAttribute("data-sembr"), "off");
  assert.equal(toggleBtn.getAttribute("aria-pressed"), "false");
  assert.equal(stateBadge.textContent, "off");
});
