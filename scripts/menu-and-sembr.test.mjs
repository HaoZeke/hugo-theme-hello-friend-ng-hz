import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const MENU_SRC = readFileSync(join(ROOT, "assets/js/menu.js"), "utf8");
const SEMBR_SRC = readFileSync(join(ROOT, "assets/js/sembr.js"), "utf8");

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

test("menu parses cleanly and never uses innerHTML", () => {
  assert.doesNotThrow(() => new vm.Script(MENU_SRC, { filename: "menu.js" }));
  assert.equal(/\binnerHTML\b/.test(MENU_SRC), false);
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
