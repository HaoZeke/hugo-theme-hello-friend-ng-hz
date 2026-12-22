import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const SEMBR_SRC = readFileSync(join(ROOT, "assets/js/sembr.js"), "utf8");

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
