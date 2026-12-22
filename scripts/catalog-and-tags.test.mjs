import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const TAG_FILTER_SRC = readFileSync(join(ROOT, "assets/js/tag-filter.js"), "utf8");

class MiniNode {
  constructor(tagName, ownerDoc, { id = "", attrs = {}, dataset = {}, className = "", value = "" } = {}) {
    this.tagName = tagName.toLowerCase();
    this.ownerDocument = ownerDoc;
    this.id = id;
    this.attrs = new Map(Object.entries(attrs));
    this.dataset = { ...dataset };
    this.value = value;
    this.hidden = false;
    this.open = false;
    this.href = attrs.href || "";
    this.target = attrs.target || "";
    this.rel = attrs.rel || "";
    this.children = [];
    this.parentElement = null;
    this.listeners = new Map();
    this.focused = 0;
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

  get parentNode() {
    return this.parentElement;
  }

  get firstChild() {
    return this.children[0] || null;
  }

  get firstElementChild() {
    return this.children.find(c => typeof c !== "string") || null;
  }

  get nextSibling() {
    if (!this.parentElement) return null;
    const idx = this.parentElement.children.indexOf(this);
    return idx >= 0 && idx + 1 < this.parentElement.children.length
      ? this.parentElement.children[idx + 1]
      : null;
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
  }

  appendChild(child) {
    if (typeof child !== "string") {
      if (child.tagName === "#fragment") {
        const moved = child.children.splice(0, child.children.length);
        for (const item of moved) this.appendChild(item);
        return child;
      }
      if (child.parentElement) {
        child.parentElement.removeChild(child);
      }
      child.parentElement = this;
    }
    this.children.push(child);
    return child;
  }

  insertBefore(child, ref) {
    if (typeof child !== "string") child.parentElement = this;
    const idx = ref ? this.children.indexOf(ref) : -1;
    if (idx >= 0) this.children.splice(idx, 0, child);
    else this.children.push(child);
    return child;
  }

  removeChild(child) {
    const idx = this.children.indexOf(child);
    if (idx >= 0) {
      this.children.splice(idx, 1);
      if (typeof child !== "string") child.parentElement = null;
    }
    return child;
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

  scrollIntoView() {}

  matchesSimple(sel) {
    let rest = sel.trim();
    if (!rest) return false;

    const notHidden = rest.includes(":not([hidden])");
    if (notHidden) {
      if (this.hidden) return false;
      rest = rest.replace(":not([hidden])", "");
    }

    const attrMatches = [];
    rest = rest.replace(/\[([^\]=]+)(?:="([^"]*)")?\]/g, (_, k, v) => {
      attrMatches.push([k.trim(), v]);
      return "";
    });

    let reqId = null;
    rest = rest.replace(/#([A-Za-z0-9_\\-]+)/g, (_, id) => {
      reqId = id.replace(/\\/g, "");
      return "";
    });

    const reqClasses = [];
    rest = rest.replace(/\.([A-Za-z0-9_-]+)/g, (_, cls) => {
      reqClasses.push(cls);
      return "";
    });

    const reqTag = rest.trim().toLowerCase();
    if (reqTag && this.tagName !== reqTag) return false;
    if (reqId && this.id !== reqId) return false;
    for (const cls of reqClasses) {
      if (!this.classes.has(cls)) return false;
    }
    for (const [k, v] of attrMatches) {
      const actual = this.getAttribute(k);
      if (actual === null) return false;
      if (v !== undefined && actual !== v) return false;
    }
    return true;
  }

  matchesSelector(selector) {
    const parts = selector.trim().split(/\s+/);
    if (parts.length === 1) return this.matchesSimple(parts[0]);
    if (!this.matchesSimple(parts[parts.length - 1])) return false;
    let idx = parts.length - 2;
    let cur = this.parentElement;
    while (cur && idx >= 0) {
      if (cur.matchesSimple(parts[idx])) idx -= 1;
      cur = cur.parentElement;
    }
    return idx < 0;
  }

  closest(selector) {
    let cur = this;
    while (cur) {
      if (selector.split(",").some(s => cur.matchesSelector(s))) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  contains(other) {
    let cur = other;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  querySelectorAll(selector) {
    const parts = selector.split(",").map(s => s.trim()).filter(Boolean);
    const out = [];
    const walk = node => {
      for (const child of node.children) {
        if (typeof child === "string") continue;
        if (parts.some(p => child.matchesSelector(p))) out.push(child);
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

test("tag-filter parses cleanly and never uses innerHTML", () => {
  assert.doesNotThrow(() => new vm.Script(TAG_FILTER_SRC, { filename: "tag-filter.js" }));
  const stripComments = src => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  assert.equal(/\binnerHTML\b/.test(stripComments(TAG_FILTER_SRC)), false);
});

function createTagFilterHarness({ url = "https://example.com/tags/" } = {}) {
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
    },
  };
  const documentObj = {
    activeElement: null,
    createDocumentFragment: () => new MiniNode("#fragment", documentObj),
  };
  const body = new MiniNode("body", documentObj);

  const picks = new MiniNode("nav", documentObj, { className: "topic-picks", attrs: { "data-tag-browse": "" } });
  const browse = new MiniNode("nav", documentObj, { className: "topic-jump", attrs: { "data-tag-browse": "" } });
  const topicFilter = new MiniNode("div", documentObj, { className: "topic-filter" });
  topicFilter.hidden = true;
  const field = new MiniNode("input", documentObj, { id: "tag-query" });
  const sortSelect = new MiniNode("select", documentObj, { id: "tag-sort", value: "alpha" });
  for (const [val, label] of [["alpha", "A–Z"], ["count", "Most entries"]]) {
    const opt = new MiniNode("option", documentObj, { value: val });
    opt.textContent = label;
    sortSelect.appendChild(opt);
  }
  const count = new MiniNode("span", documentObj, { id: "tag-count" });
  topicFilter.appendChild(field);
  topicFilter.appendChild(sortSelect);
  topicFilter.appendChild(count);

  const emptyBox = new MiniNode("div", documentObj, { id: "tag-empty", className: "topic-empty" });
  emptyBox.hidden = true;
  const emptyMsg = new MiniNode("p", documentObj, { id: "tag-empty-msg" });
  const clearBtn = new MiniNode("button", documentObj, { id: "tag-clear" });
  emptyBox.appendChild(emptyMsg);
  emptyBox.appendChild(clearBtn);

  const rankedList = new MiniNode("ul", documentObj, { id: "tag-ranked", className: "topic-ranked" });
  rankedList.hidden = true;

  const tagList = new MiniNode("div", documentObj, { id: "tag-list" });
  const makeGroup = items => {
    const section = new MiniNode("section", documentObj);
    const ul = new MiniNode("ul", documentObj);
    for (const { slug, label, count: n = 1 } of items) {
      const li = new MiniNode("li", documentObj, {
        dataset: { count: String(n), name: label.toLowerCase() },
      });
      const a = new MiniNode("a", documentObj, {
        attrs: { href: `/tags/${slug}/` },
        dataset: { tag: slug },
      });
      const span = new MiniNode("span", documentObj);
      span.textContent = label;
      a.appendChild(span);
      li.appendChild(a);
      ul.appendChild(li);
    }
    section.appendChild(ul);
    tagList.appendChild(section);
    return section;
  };

  const secC = makeGroup([{ slug: "cpp", label: "C++", count: 4 }]);
  const secF = makeGroup([
    { slug: "fortran", label: "Fortran", count: 12 },
    { slug: "f2py", label: "f2py", count: 12 },
  ]);
  const secN = makeGroup([{ slug: "nix", label: "Nix", count: 2 }]);
  const secP = makeGroup([{ slug: "python-fortran", label: "Python & Fortran", count: 6 }]);

  body.appendChild(picks);
  body.appendChild(topicFilter);
  body.appendChild(emptyBox);
  body.appendChild(browse);
  body.appendChild(rankedList);
  body.appendChild(tagList);

  documentObj.querySelector = sel => body.querySelector(sel);
  documentObj.querySelectorAll = sel => body.querySelectorAll(sel);

  const windowObj = { addEventListener() {} };

  vm.runInNewContext(
    TAG_FILTER_SRC,
    {
      window: windowObj,
      document: documentObj,
      location: locationObj,
      history: historyObj,
      URL,
      URLSearchParams,
      // Run the debounced status update at once so assertions see the settled text.
      setTimeout: fn => fn(),
      clearTimeout() {},
    },
    { filename: "tag-filter.js" }
  );

  return {
    picks,
    browse,
    topicFilter,
    field,
    sortSelect,
    count,
    emptyBox,
    emptyMsg,
    clearBtn,
    rankedList,
    tagList,
    secC,
    secF,
    secN,
    locationObj,
    documentObj,
  };
}

test("tag-filter supports ?q= URL sync, empty state + clear, Escape, and ArrowDown focus", () => {
  const h = createTagFilterHarness({ url: "https://example.com/tags/?q=c%2B%2B" });
  assert.equal(h.topicFilter.hidden, false);
  assert.equal(h.field.value, "c++");
  assert.equal(h.secC.hidden, false);
  assert.equal(h.secF.hidden, true);
  assert.equal(h.browse.hidden, true);
  assert.equal(h.count.textContent, "1 matching tag");
  assert.equal(h.emptyBox.hidden, true);

  // ArrowDown moves focus from #tag-query to first visible tag link.
  const downEv = h.field.dispatch("keydown", { key: "ArrowDown" });
  assert.equal(downEv.defaultPrevented, true);
  assert.equal(h.documentObj.activeElement, h.secC.querySelector("a"));

  // Zero-match query renders empty state and syncs URL.
  h.field.value = "nomatch";
  h.field.dispatch("input");
  assert.equal(h.emptyBox.hidden, false);
  assert.equal(h.emptyMsg.textContent, "No tags match “nomatch”.");
  assert.equal(h.count.textContent, "No matching tags");
  assert.equal(h.locationObj.search, "?q=nomatch");

  // Clear button resets filter, URL, and refocuses input.
  h.clearBtn.dispatch("click");
  assert.equal(h.field.value, "");
  assert.equal(h.emptyBox.hidden, true);
  assert.equal(h.browse.hidden, false);
  assert.equal(h.secC.hidden, false);
  assert.equal(h.secF.hidden, false);
  assert.equal(h.locationObj.search, "");
  assert.equal(h.documentObj.activeElement, h.field);

  // Escape clears active query.
  h.field.value = "fortran";
  h.field.dispatch("input");
  assert.equal(h.secC.hidden, true);
  const esc = h.field.dispatch("keydown", { key: "Escape" });
  assert.equal(esc.defaultPrevented, true);
  assert.equal(h.field.value, "");
  assert.equal(h.secC.hidden, false);
  assert.equal(h.locationObj.search, "");
});

test("tag-filter supports popularity sort (?sort=count), tie-breaks alphabetically, filters in ranked mode, and restores alpha sections", () => {
  const h = createTagFilterHarness({ url: "https://example.com/tags/?sort=count" });
  assert.equal(h.sortSelect.value, "count");
  assert.equal(h.tagList.hidden, true);
  assert.equal(h.rankedList.hidden, false);
  assert.equal(h.browse.hidden, true);
  assert.equal(h.picks.hidden, false);
  assert.equal(h.count.textContent, "Sorted by most entries");

  // Ranked descending by count (12, 12, 6, 4, 2) with alphabetical tie-break ("f2py" before "fortran").
  const rankedSlugs = () =>
    h.rankedList.children.filter(li => !li.hidden).map(li => li.querySelector("a").dataset.tag);
  assert.deepEqual(rankedSlugs(), ["f2py", "fortran", "python-fortran", "cpp", "nix"]);

  // ArrowDown focuses top-ranked tag.
  h.field.dispatch("keydown", { key: "ArrowDown" });
  assert.equal(h.documentObj.activeElement, h.rankedList.children[0].querySelector("a"));

  // Filtering inside ranked mode keeps ?sort=count in URL and supports multi-word out-of-order tokens.
  h.field.value = "fortran python";
  h.field.dispatch("input");
  assert.deepEqual(rankedSlugs(), ["python-fortran"]);
  assert.equal(h.count.textContent, "1 matching tag");
  assert.equal(h.locationObj.search, "?q=fortran+python&sort=count");

  h.field.value = "f";
  h.field.dispatch("input");
  assert.deepEqual(rankedSlugs(), ["f2py", "fortran", "python-fortran"]);
  assert.equal(h.count.textContent, "3 matching tags");
  assert.equal(h.locationObj.search, "?q=f&sort=count");

  // Switching back to A–Z returns items to their original alphabetical sections and drops ?sort=.
  h.sortSelect.value = "alpha";
  h.sortSelect.dispatch("change");
  assert.equal(h.rankedList.hidden, true);
  assert.equal(h.tagList.hidden, false);
  assert.equal(h.secC.querySelectorAll("li").length, 1);
  assert.equal(h.secF.querySelectorAll("li").length, 2);
  assert.equal(h.secN.querySelectorAll("li").length, 1);
  assert.equal(h.secC.hidden, true);
  assert.equal(h.secF.hidden, false);
  assert.equal(h.locationObj.search, "?q=f");

  // Multi-word matching also works in alpha mode.
  h.field.value = "fortran python";
  h.field.dispatch("input");
  assert.equal(h.secF.hidden, true);
  assert.equal(h.count.textContent, "1 matching tag");
});
