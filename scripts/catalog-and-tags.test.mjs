import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const PACKAGES_SRC = readFileSync(join(ROOT, "assets/js/packages-catalog.js"), "utf8");
const TAG_FILTER_SRC = readFileSync(join(ROOT, "assets/js/tag-filter.js"), "utf8");
const OOKCITE_SHELF_SRC = readFileSync(join(ROOT, "assets/js/ookcite-shelf.js"), "utf8");
const COLLECTIONS_FILTER_SRC = readFileSync(join(ROOT, "assets/js/collections-filter.js"), "utf8");

const flush = async () => {
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
};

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

test("packages-catalog, tag-filter, ookcite-shelf, and collections-filter parse cleanly and never use innerHTML", () => {
  assert.doesNotThrow(() => new vm.Script(PACKAGES_SRC, { filename: "packages-catalog.js" }));
  assert.doesNotThrow(() => new vm.Script(TAG_FILTER_SRC, { filename: "tag-filter.js" }));
  assert.doesNotThrow(() => new vm.Script(OOKCITE_SHELF_SRC, { filename: "ookcite-shelf.js" }));
  assert.doesNotThrow(() => new vm.Script(COLLECTIONS_FILTER_SRC, { filename: "collections-filter.js" }));
  const stripComments = src => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  assert.equal(/\binnerHTML\b/.test(stripComments(PACKAGES_SRC)), false);
  assert.equal(/\binnerHTML\b/.test(stripComments(TAG_FILTER_SRC)), false);
  assert.equal(/\binnerHTML\b/.test(stripComments(OOKCITE_SHELF_SRC)), false);
  assert.equal(/\binnerHTML\b/.test(stripComments(COLLECTIONS_FILTER_SRC)), false);
});

function createPackagesHarness({ url = "https://example.com/packages/", multipleRoots = false, fetchData } = {}) {
  const parsed = new URL(url);
  const locationObj = {
    origin: parsed.origin,
    href: parsed.href,
    search: parsed.search,
    hash: parsed.hash,
    pathname: parsed.pathname,
  };
  const historyCalls = [];
  const historyObj = {
    replaceState(_state, _title, nextUrl) {
      const next = new URL(String(nextUrl), locationObj.origin);
      locationObj.href = next.href;
      locationObj.search = next.search;
      locationObj.hash = next.hash;
      locationObj.pathname = next.pathname;
      historyCalls.push(next.href);
    },
  };
  const winListeners = new Map();
  const documentObj = {
    readyState: "complete",
    activeElement: null,
    createElement(tag) {
      return new MiniNode(tag, documentObj);
    },
    createTextNode(text) {
      return String(text);
    },
  };

  const docRoot = new MiniNode("body", documentObj);
  documentObj.querySelectorAll = sel => docRoot.querySelectorAll(sel);
  documentObj.querySelector = sel => docRoot.querySelector(sel);

  function buildCatalog(prefix) {
    const root = new MiniNode("section", documentObj, {
      className: "packages-catalog",
      attrs: { "data-packages-catalog": "" },
    });

    const input = new MiniNode("input", documentObj, { attrs: { "data-pkg-filter": "" } });
    const status = new MiniNode("p", documentObj, { attrs: { "data-pkg-filter-status": "" } });
    const emptyBox = new MiniNode("div", documentObj, {
      className: "packages-filter-empty",
      attrs: { "data-pkg-filter-empty": "" },
    });
    emptyBox.hidden = true;
    const emptyMsg = new MiniNode("p", documentObj, { attrs: { "data-pkg-filter-empty-msg": "" } });
    const clearBtn = new MiniNode("button", documentObj, { attrs: { "data-pkg-filter-clear": "" } });
    emptyBox.appendChild(emptyMsg);
    emptyBox.appendChild(clearBtn);

    const tocCf = new MiniNode("a", documentObj, { className: "packages-toc__link", attrs: { href: `#${prefix}-eco-conda-forge` } });
    const tocCrates = new MiniNode("a", documentObj, { className: "packages-toc__link", attrs: { href: `#${prefix}-eco-crates` } });
    const tocUp = new MiniNode("a", documentObj, { className: "packages-toc__link", attrs: { href: `#${prefix}-eco-upstream` } });
    const tocRet = new MiniNode("a", documentObj, { className: "packages-toc__link", attrs: { href: `#${prefix}-eco-retired` } });

    const ecoCf = new MiniNode("section", documentObj, {
      id: `${prefix}-eco-conda-forge`,
      className: "packages-eco",
      attrs: { "data-ecosystem": "conda-forge" },
    });
    const rowCf = new MiniNode("article", documentObj, {
      className: "pkg-row",
      attrs: {
        "data-name": "eon",
        "data-summary": "energy landscape exploration",
        "data-ecosystem": "conda-forge conda-forge",
        "data-role": "maintainer",
        "data-notes": "fortran chemistry toolchain",
      },
    });
    const rowCfName = new MiniNode("h3", documentObj, { className: "pkg-row__name" });
    const rowCfLink = new MiniNode("a", documentObj, { attrs: { href: "https://anaconda.org/conda-forge/eon" } });
    rowCfLink.textContent = "eon";
    rowCfName.appendChild(rowCfLink);
    rowCf.appendChild(rowCfName);
    ecoCf.appendChild(rowCf);

    const ecoCrates = new MiniNode("section", documentObj, {
      id: `${prefix}-eco-crates`,
      className: "packages-eco",
      attrs: { "data-ecosystem": "crates" },
    });
    const rowCrates = new MiniNode("article", documentObj, {
      className: "pkg-row",
      attrs: {
        "data-name": "rgpot",
        "data-summary": "rpc potential interface",
        "data-ecosystem": "crates crates.io",
        "data-role": "owner",
        "data-notes": "fortran chemistry bridge",
      },
    });
    const rowCratesName = new MiniNode("h3", documentObj, { className: "pkg-row__name" });
    const rowCratesLink = new MiniNode("a", documentObj, { attrs: { href: "https://crates.io/crates/rgpot" } });
    rowCratesLink.textContent = "rgpot";
    rowCratesName.appendChild(rowCratesLink);
    rowCrates.appendChild(rowCratesName);
    ecoCrates.appendChild(rowCrates);

    const ecoUp = new MiniNode("section", documentObj, {
      id: `${prefix}-eco-upstream`,
      className: "packages-eco",
      attrs: { "data-ecosystem": "upstream" },
    });
    const waDetails = new MiniNode("details", documentObj, {
      className: "wa",
      attrs: { "data-write-access": "", "data-write-access-src": "/data/write-access.json" },
    });
    const notablesHost = new MiniNode("div", documentObj, { attrs: { "data-wa-notables": "" } });
    const orgsHost = new MiniNode("div", documentObj, { attrs: { "data-wa-orgs": "" } });
    const waStatus = new MiniNode("p", documentObj, { attrs: { "data-wa-status": "" } });
    const waPanel = new MiniNode("div", documentObj, { id: `${prefix}-wa-repos`, attrs: { "data-wa-repos": "" } });
    waPanel.hidden = true;
    const waList = new MiniNode("div", documentObj, { attrs: { "data-wa-repos-list": "" } });
    const waTitle = new MiniNode("h3", documentObj, { attrs: { "data-wa-repos-title": "" } });
    const waMeta = new MiniNode("span", documentObj, { attrs: { "data-wa-repos-meta": "" } });
    const orgFilter = new MiniNode("input", documentObj, { attrs: { "data-wa-org-filter": "" } });
    const orgSort = new MiniNode("select", documentObj, { attrs: { "data-wa-org-sort": "" }, value: "count" });
    for (const [val, label] of [["count", "Most repos"], ["alpha", "A–Z"]]) {
      const opt = new MiniNode("option", documentObj, { value: val });
      opt.textContent = label;
      orgSort.appendChild(opt);
    }
    const orgEmpty = new MiniNode("div", documentObj, { attrs: { "data-wa-org-empty": "" } });
    orgEmpty.hidden = true;
    const orgEmptyMsg = new MiniNode("p", documentObj, { attrs: { "data-wa-org-empty-msg": "" } });
    const orgClear = new MiniNode("button", documentObj, { attrs: { "data-wa-org-clear": "" } });
    orgEmpty.appendChild(orgEmptyMsg);
    orgEmpty.appendChild(orgClear);
    waPanel.appendChild(waTitle);
    waPanel.appendChild(waMeta);
    waPanel.appendChild(waList);
    waDetails.appendChild(notablesHost);
    waDetails.appendChild(orgFilter);
    waDetails.appendChild(orgSort);
    waDetails.appendChild(waStatus);
    waDetails.appendChild(orgEmpty);
    waDetails.appendChild(orgsHost);
    waDetails.appendChild(waPanel);
    ecoUp.appendChild(waDetails);

    const ecoRet = new MiniNode("section", documentObj, {
      id: `${prefix}-eco-retired`,
      className: "packages-eco",
      attrs: { "data-ecosystem": "retired" },
    });
    const retDetails = new MiniNode("details", documentObj, { className: "wa retired-wa" });
    const retWrap = new MiniNode("div", documentObj, { className: "retired-reg-wrap" });
    const retReg = new MiniNode("details", documentObj, {
      id: `${prefix}-retired-bioconda`,
      className: "retired-reg",
    });
    const retRow = new MiniNode("article", documentObj, {
      className: "pkg-row retired-reg__row",
      attrs: {
        "data-name": "oldpkg",
        "data-summary": "legacy recipe bioconda",
        "data-ecosystem": "retired bioconda bioconda",
      },
    });
    retReg.appendChild(retRow);
    retWrap.appendChild(retReg);
    retDetails.appendChild(retWrap);
    ecoRet.appendChild(retDetails);

    root.appendChild(input);
    root.appendChild(status);
    root.appendChild(tocCf);
    root.appendChild(tocCrates);
    root.appendChild(tocUp);
    root.appendChild(tocRet);
    root.appendChild(emptyBox);
    root.appendChild(ecoCf);
    root.appendChild(ecoCrates);
    root.appendChild(ecoUp);
    root.appendChild(ecoRet);
    docRoot.appendChild(root);

    return {
      root,
      input,
      status,
      emptyBox,
      emptyMsg,
      clearBtn,
      tocCf,
      tocCrates,
      tocUp,
      tocRet,
      ecoCf,
      rowCf,
      rowCfLink,
      ecoCrates,
      rowCrates,
      rowCratesLink,
      ecoUp,
      waDetails,
      notablesHost,
      orgsHost,
      waPanel,
      waList,
      waMeta,
      orgFilter,
      orgSort,
      orgEmpty,
      orgEmptyMsg,
      orgClear,
      ecoRet,
      retDetails,
      retReg,
      retRow,
    };
  }

  const primary = buildCatalog("pkg");
  if (multipleRoots) buildCatalog("pkg2");

  let fetchCalls = 0;
  const defaultFetchData = fetchData || {
    forges: [
      {
        id: "github",
        name: "GitHub",
        host: "github.com",
        notables: [
          { name: "numpy/numpy", access: "maintain", url: "https://github.com/numpy/numpy", forge: "github" },
          { name: "bad/xss", access: "write", url: "javascript:alert(1)", forge: "github" },
        ],
        orgs: [
          {
            org: "numpy",
            count: 2,
            public_count: 2,
            private_count: 0,
            url: "https://github.com/numpy",
            repos: [
              { name: "numpy", full_name: "numpy/numpy", access: "maintain", url: "https://github.com/numpy/numpy" },
            ],
          },
          {
            org: "scipy",
            count: 1,
            public_count: 1,
            private_count: 0,
            url: "https://github.com/scipy",
            repos: [],
          },
        ],
      },
    ],
  };

  const windowObj = {
    location: locationObj,
    history: historyObj,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
  };

  vm.runInNewContext(
    PACKAGES_SRC,
    {
      window: windowObj,
      document: documentObj,
      URL,
      URLSearchParams,
      Map,
      fetch: async () => {
        fetchCalls += 1;
        return { ok: true, json: async () => defaultFetchData };
      },
    },
    { filename: "packages-catalog.js" }
  );

  function dispatchWindow(type, event = {}) {
    for (const fn of winListeners.get(type) || []) fn(event);
  }

  return {
    ...primary,
    locationObj,
    historyCalls,
    documentObj,
    dispatchWindow,
    getFetchCalls: () => fetchCalls,
  };
}

test("packages-catalog filters by ecosystem and role, syncs ?q= URL, shows empty state, and clears via button or Escape", () => {
  const h = createPackagesHarness({ url: "https://example.com/packages/?q=conda-forge" });
  assert.equal(h.input.value, "conda-forge");
  assert.equal(h.rowCf.hidden, false);
  assert.equal(h.rowCrates.hidden, true);
  assert.equal(h.ecoCf.hidden, false);
  assert.equal(h.ecoCrates.hidden, true);
  assert.equal(h.emptyBox.hidden, true);
  assert.equal(h.status.textContent, "1 match");

  // Filter by role ("owner") matches crates row and updates URL.
  h.input.value = "owner";
  h.input.dispatch("input");
  assert.equal(h.rowCf.hidden, true);
  assert.equal(h.rowCrates.hidden, false);
  assert.equal(h.locationObj.search, "?q=owner");

  // Zero-match query shows empty-state box and Clear filter button.
  h.input.value = "nonexistent-pkg";
  h.input.dispatch("input");
  assert.equal(h.emptyBox.hidden, false);
  assert.equal(h.emptyMsg.textContent, 'No packages match "nonexistent-pkg".');
  assert.equal(h.status.textContent, "No matching packages");
  assert.equal(h.locationObj.search, "?q=nonexistent-pkg");

  // Clicking Clear filter restores all rows, hides empty box, clears ?q=, and focuses input.
  h.clearBtn.dispatch("click");
  assert.equal(h.input.value, "");
  assert.equal(h.emptyBox.hidden, true);
  assert.equal(h.rowCf.hidden, false);
  assert.equal(h.rowCrates.hidden, false);
  assert.equal(h.locationObj.search, "");
  assert.equal(h.documentObj.activeElement, h.input);

  // Escape key clears active filter.
  h.input.value = "crates";
  h.input.dispatch("input");
  assert.equal(h.rowCf.hidden, true);
  const esc = h.input.dispatch("keydown", { key: "Escape" });
  assert.equal(esc.defaultPrevented, true);
  assert.equal(h.input.value, "");
  assert.equal(h.rowCf.hidden, false);
  assert.equal(h.locationObj.search, "");

  // Multiple catalogs on one page skip ?q= URL sync to avoid collisions.
  const multi = createPackagesHarness({ url: "https://example.com/packages/?q=eon", multipleRoots: true });
  assert.equal(multi.input.value, "");
  multi.input.value = "rgpot";
  multi.input.dispatch("input");
  assert.equal(multi.historyCalls.length, 0);
});

test("packages-catalog auto-opens hash/jump details, sets target=_blank on lazy external links, and clears org filter on Escape", async () => {
  // Deep-linking straight to nested retired registry opens both nested and parent <details>.
  const nested = createPackagesHarness({ url: "https://example.com/packages/#pkg-retired-bioconda" });
  assert.equal(nested.retReg.open, true);
  assert.equal(nested.retDetails.open, true);

  // Clicking the write-access TOC link opens <details data-write-access> and triggers lazy fetch.
  const h = createPackagesHarness({ url: "https://example.com/packages/" });
  assert.equal(h.waDetails.open, false);
  assert.equal(h.getFetchCalls(), 0);

  h.tocUp.dispatch("click");
  await flush();
  assert.equal(h.waDetails.open, true);
  assert.equal(h.getFetchCalls(), 1);

  // Lazy-rendered notables set target="_blank" + rel="noopener noreferrer" and strip unsafe URLs.
  const notableLinks = h.notablesHost.querySelectorAll("a");
  assert.equal(notableLinks.length, 1);
  assert.equal(notableLinks[0].href, "https://github.com/numpy/numpy");
  assert.equal(notableLinks[0].target, "_blank");
  assert.equal(notableLinks[0].rel, "noopener noreferrer");

  // Selecting an org renders target="_blank" + rel="noopener noreferrer" on org meta and repo links.
  const orgButtons = h.orgsHost.querySelectorAll("button.wa__org-row");
  assert.equal(orgButtons.length, 2);
  orgButtons[0].dispatch("click");
  const metaLink = h.waMeta.querySelector("a");
  assert.equal(metaLink.target, "_blank");
  assert.equal(metaLink.rel, "noopener noreferrer");
  const repoLink = h.waList.querySelector("a");
  assert.equal(repoLink.target, "_blank");
  assert.equal(repoLink.rel, "noopener noreferrer");

  // Org filter supports Escape to clear.
  h.orgFilter.value = "sci";
  h.orgFilter.dispatch("input");
  assert.equal(h.orgsHost.querySelectorAll("button.wa__org-row").length, 1);
  const escOrg = h.orgFilter.dispatch("keydown", { key: "Escape" });
  assert.equal(escOrg.defaultPrevented, true);
  assert.equal(h.orgFilter.value, "");
  assert.equal(h.orgsHost.querySelectorAll("button.wa__org-row").length, 2);

  // hashchange opens retired <details>.
  assert.equal(h.retDetails.open, false);
  h.locationObj.hash = "#pkg-eco-retired";
  h.dispatchWindow("hashchange");
  assert.equal(h.retDetails.open, true);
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

test("ookcite-shelf filters multi-word queries, sorts by year/title/default order, and recovers from empty state", () => {
  const documentObj = {
    readyState: "complete",
    activeElement: null,
    createDocumentFragment: () => new MiniNode("#fragment", documentObj),
    addEventListener() {},
  };
  const body = new MiniNode("body", documentObj);
  documentObj.querySelectorAll = sel => body.querySelectorAll(sel);
  documentObj.querySelector = sel => body.querySelector(sel);

  const root = new MiniNode("section", documentObj, { attrs: { "data-ook-shelf": "" } });
  const controls = new MiniNode("div", documentObj, { attrs: { "data-ook-shelf-controls": "" } });
  controls.hidden = true;
  const input = new MiniNode("input", documentObj, { attrs: { "data-ook-shelf-filter": "" } });
  const sortSelect = new MiniNode("select", documentObj, { attrs: { "data-ook-shelf-sort": "" }, value: "order" });
  for (const [val, label] of [
    ["order", "Default order"],
    ["year-desc", "Newest first"],
    ["year-asc", "Oldest first"],
    ["title-asc", "Title (A–Z)"],
  ]) {
    const opt = new MiniNode("option", documentObj, { value: val });
    opt.textContent = label;
    sortSelect.appendChild(opt);
  }
  const countEl = new MiniNode("span", documentObj, { attrs: { "data-ook-shelf-count": "" } });
  controls.appendChild(input);
  controls.appendChild(sortSelect);
  controls.appendChild(countEl);

  const emptyBox = new MiniNode("div", documentObj, { attrs: { "data-ook-shelf-empty": "" } });
  emptyBox.hidden = true;
  const emptyMsg = new MiniNode("p", documentObj, { attrs: { "data-ook-shelf-empty-msg": "" } });
  const clearBtn = new MiniNode("button", documentObj, { attrs: { "data-ook-shelf-clear": "" } });
  emptyBox.appendChild(emptyMsg);
  emptyBox.appendChild(clearBtn);

  const list = new MiniNode("ol", documentObj, { attrs: { "data-ook-shelf-list": "" } });
  const items = [
    { order: "0", year: "2012", title: "manifesto for reproducible research", search: "manifesto alex rivera 2012 10.0000/1" },
    { order: "1", year: "0", title: "undated preprint notes", search: "undated preprint notes morgan" },
    { order: "2", year: "2024", title: "accessible scientific writing", search: "accessible scientific writing jane doe 2024 10.0000/3" },
    { order: "3", year: "2016", title: "fair guiding principles", search: "fair guiding principles jordan lee 2016 10.0000/2" },
  ];
  for (const item of items) {
    const li = new MiniNode("li", documentObj, { attrs: { "data-ook-shelf-item": "" }, dataset: item });
    const h = new MiniNode("h3", documentObj, { className: "ook-shelf__item-title" });
    const a = new MiniNode("a", documentObj, { attrs: { href: "https://example.org/work/" + item.order } });
    a.textContent = item.title;
    h.appendChild(a);
    li.appendChild(h);
    list.appendChild(li);
  }

  root.appendChild(controls);
  root.appendChild(emptyBox);
  root.appendChild(list);
  body.appendChild(root);

  const winListeners = new Map();
  const windowObj = {
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
  };

  vm.runInNewContext(OOKCITE_SHELF_SRC, { document: documentObj, window: windowObj }, { filename: "ookcite-shelf.js" });

  const visibleOrders = () => list.children.filter(li => !li.hidden).map(li => li.dataset.order);
  assert.equal(controls.hidden, false);
  assert.equal(countEl.textContent, "4 works");
  assert.deepEqual(visibleOrders(), ["0", "1", "2", "3"]);

  // Sort newest first (undated last).
  sortSelect.value = "year-desc";
  sortSelect.dispatch("change");
  assert.deepEqual(visibleOrders(), ["2", "3", "0", "1"]);
  assert.equal(countEl.textContent, "4 works · Newest first");

  // Sort oldest first (undated still last).
  sortSelect.value = "year-asc";
  sortSelect.dispatch("change");
  assert.deepEqual(visibleOrders(), ["0", "3", "2", "1"]);

  // Sort title A–Z.
  sortSelect.value = "title-asc";
  sortSelect.dispatch("change");
  assert.deepEqual(visibleOrders(), ["2", "3", "0", "1"]);

  // Multi-word filter by author + DOI.
  input.value = "rivera 10.0000/1";
  input.dispatch("input");
  assert.deepEqual(visibleOrders(), ["0"]);
  assert.equal(countEl.textContent, "1 of 4 works");

  // Zero-match recovery + Clear filter.
  input.value = "nonexistent-doi";
  input.dispatch("input");
  assert.deepEqual(visibleOrders(), []);
  assert.equal(emptyBox.hidden, false);
  assert.equal(emptyMsg.textContent, "No works match “nonexistent-doi”.");
  assert.equal(countEl.textContent, "No matching works");

  clearBtn.dispatch("click");
  assert.equal(input.value, "");
  assert.equal(emptyBox.hidden, true);
  assert.equal(visibleOrders().length, 4);
  assert.equal(documentObj.activeElement, input);

  // Escape clears active query.
  input.value = "fair";
  input.dispatch("input");
  assert.deepEqual(visibleOrders(), ["3"]);
  // ArrowDown moves focus from filter input to first visible work link.
  const downEv = input.dispatch("keydown", { key: "ArrowDown" });
  assert.equal(downEv.defaultPrevented, true);
  assert.equal(documentObj.activeElement.textContent, "fair guiding principles");
  const esc = input.dispatch("keydown", { key: "Escape" });
  assert.equal(esc.defaultPrevented, true);
  assert.equal(input.value, "");
  assert.equal(visibleOrders().length, 4);

  // pageshow (bfcache persisted) re-applies current filter value.
  input.value = "manifesto";
  for (const fn of winListeners.get("pageshow") || []) fn({ persisted: true });
  assert.deepEqual(visibleOrders(), ["0"]);
});

test("packages-catalog supports multi-word notes matching, ecosystem breakdown, ArrowDown focus, org A–Z sort, and org zero-match recovery", async () => {
  const h = createPackagesHarness({
    url: "https://example.com/packages/",
    fetchData: {
      forges: [
        {
          id: "github",
          name: "GitHub",
          host: "github.com",
          notables: [],
          orgs: [
            { org: "zeta", count: 9, public_count: 9, private_count: 0, url: "https://github.com/zeta", repos: [] },
            { org: "alpha", count: 2, public_count: 2, private_count: 0, url: "https://github.com/alpha", repos: [] },
          ],
        },
      ],
    },
  });

  // Multi-word query across ecosystem + notes ("conda fortran") matches only eon.
  h.input.value = "conda fortran";
  h.input.dispatch("input");
  assert.equal(h.rowCf.hidden, false);
  assert.equal(h.rowCrates.hidden, true);
  assert.equal(h.status.textContent, "1 match");

  // Multi-word query matching across 2 ecosystems reports ecosystem count.
  h.input.value = "fortran chemistry";
  h.input.dispatch("input");
  assert.equal(h.rowCf.hidden, false);
  assert.equal(h.rowCrates.hidden, false);
  assert.equal(h.status.textContent, "2 matches across 2 ecosystems");

  // ArrowDown moves focus from filter input to first visible package link.
  h.input.value = "crates bridge";
  h.input.dispatch("input");
  const downEv = h.input.dispatch("keydown", { key: "ArrowDown" });
  assert.equal(downEv.defaultPrevented, true);
  assert.equal(h.documentObj.activeElement, h.rowCratesLink);

  // Open write-access details and verify org sorting (count -> alpha) and zero-match recovery.
  h.tocUp.dispatch("click");
  await flush();
  const orgNames = () =>
    h.orgsHost.querySelectorAll("button.wa__org-row .wa__org-name").map(el => el.textContent);
  assert.deepEqual(orgNames(), ["zeta", "alpha"]);

  h.orgSort.value = "alpha";
  h.orgSort.dispatch("change");
  assert.deepEqual(orgNames(), ["alpha", "zeta"]);

  h.orgFilter.value = "nomatchorg";
  h.orgFilter.dispatch("input");
  assert.equal(h.orgEmpty.hidden, false);
  assert.equal(h.orgEmptyMsg.textContent, 'No organizations match "nomatchorg".');
  assert.deepEqual(orgNames(), []);

  h.orgClear.dispatch("click");
  assert.equal(h.orgFilter.value, "");
  assert.equal(h.orgEmpty.hidden, true);
  assert.deepEqual(orgNames(), ["alpha", "zeta"]);
  assert.equal(h.documentObj.activeElement, h.orgFilter);

  // ArrowDown on org filter focuses first visible org button in current sort order ("alpha").
  const orgDown = h.orgFilter.dispatch("keydown", { key: "ArrowDown" });
  assert.equal(orgDown.defaultPrevented, true);
  assert.equal(h.documentObj.activeElement, h.orgsHost.querySelector("button.wa__org-row"));
});

test("collections-filter supports multi-word filtering, recent/entries/reading/alpha sorting, URL sync, ArrowDown, Escape, and empty recovery", () => {
  const parsed = new URL("https://example.com/series/?sort=entries");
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
  const winListeners = new Map();
  const windowObj = {
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
  };
  const documentObj = {
    activeElement: null,
    createDocumentFragment: () => new MiniNode("#fragment", documentObj),
  };
  const body = new MiniNode("body", documentObj);
  documentObj.querySelector = sel => body.querySelector(sel);
  documentObj.querySelectorAll = sel => body.querySelectorAll(sel);

  const root = new MiniNode("main", documentObj, { attrs: { "data-collections-root": "" } });
  const controls = new MiniNode("div", documentObj, {
    attrs: { "data-collections-controls": "" },
    dataset: { defaultSort: "recent", singular: "series", plural: "series" },
  });
  controls.hidden = true;
  const input = new MiniNode("input", documentObj, { id: "collection-query", attrs: { "data-collections-filter": "" } });
  const sortSelect = new MiniNode("select", documentObj, {
    id: "collection-sort",
    attrs: { "data-collections-sort": "" },
    value: "recent",
  });
  for (const [val, label] of [
    ["recent", "Latest updated"],
    ["entries", "Most entries"],
    ["reading", "Longest read"],
    ["alpha", "A–Z"],
  ]) {
    const opt = new MiniNode("option", documentObj, { value: val });
    opt.textContent = label;
    sortSelect.appendChild(opt);
  }
  const countEl = new MiniNode("span", documentObj, { attrs: { "data-collections-count": "" } });
  controls.appendChild(input);
  controls.appendChild(sortSelect);
  controls.appendChild(countEl);

  const emptyBox = new MiniNode("div", documentObj, { attrs: { "data-collections-empty": "" } });
  emptyBox.hidden = true;
  const emptyMsg = new MiniNode("p", documentObj, { attrs: { "data-collections-empty-msg": "" } });
  const clearBtn = new MiniNode("button", documentObj, { attrs: { "data-collections-clear": "" } });
  emptyBox.appendChild(emptyMsg);
  emptyBox.appendChild(clearBtn);

  const list = new MiniNode("ul", documentObj, { attrs: { "data-collections-list": "" } });
  const entries = [
    { slug: "zig", order: "0", title: "zig workflows", search: "zig workflows build systems", count: "2", minutes: "14", updated: "1700000300" },
    { slug: "fortran", order: "1", title: "fortran f2py", search: "fortran f2py python bindings", count: "6", minutes: "45", updated: "1700000200" },
    { slug: "bayes", order: "2", title: "bayesian stats", search: "bayesian stats chemistry priors", count: "4", minutes: "70", updated: "1700000100" },
  ];
  const linksBySlug = {};
  for (const e of entries) {
    const li = new MiniNode("li", documentObj, {
      attrs: { "data-collections-item": "" },
      dataset: {
        order: e.order,
        title: e.title,
        search: e.search,
        count: e.count,
        minutes: e.minutes,
        updated: e.updated,
      },
    });
    const link = new MiniNode("a", documentObj, { className: "collection-link", attrs: { href: `/series/${e.slug}/` } });
    link.textContent = e.title;
    linksBySlug[e.slug] = link;
    li.appendChild(link);
    list.appendChild(li);
  }

  root.appendChild(controls);
  root.appendChild(emptyBox);
  root.appendChild(list);
  body.appendChild(root);

  vm.runInNewContext(
    COLLECTIONS_FILTER_SRC,
    {
      window: windowObj,
      document: documentObj,
      location: locationObj,
      history: historyObj,
      URL,
      URLSearchParams,
    },
    { filename: "collections-filter.js" }
  );

  const visibleTitles = () => list.children.filter(li => !li.hidden).map(li => li.dataset.title);

  // Restores ?sort=entries from initial URL.
  assert.equal(controls.hidden, false);
  assert.equal(sortSelect.value, "entries");
  assert.deepEqual(visibleTitles(), ["fortran f2py", "bayesian stats", "zig workflows"]);
  assert.equal(countEl.textContent, "3 series · Most entries");

  // ArrowDown focuses the top visible item in the CURRENTLY sorted order (fortran, not zig).
  const downEv = input.dispatch("keydown", { key: "ArrowDown" });
  assert.equal(downEv.defaultPrevented, true);
  assert.equal(documentObj.activeElement, linksBySlug.fortran);

  // Sort by reading time (longest first).
  sortSelect.value = "reading";
  sortSelect.dispatch("change");
  assert.deepEqual(visibleTitles(), ["bayesian stats", "fortran f2py", "zig workflows"]);
  assert.equal(locationObj.search, "?sort=reading");

  // Sort A–Z.
  sortSelect.value = "alpha";
  sortSelect.dispatch("change");
  assert.deepEqual(visibleTitles(), ["bayesian stats", "fortran f2py", "zig workflows"]);

  // Multi-word filter + deterministic ?q=...&sort=... URL ordering.
  input.value = "python fortran";
  input.dispatch("input");
  assert.deepEqual(visibleTitles(), ["fortran f2py"]);
  assert.equal(countEl.textContent, "1 of 3 series");
  assert.equal(locationObj.search, "?q=python+fortran&sort=alpha");

  // Zero-match recovery + Clear filter.
  input.value = "nomatchseries";
  input.dispatch("input");
  assert.deepEqual(visibleTitles(), []);
  assert.equal(emptyBox.hidden, false);
  assert.equal(emptyMsg.textContent, "No series match “nomatchseries”.");
  assert.equal(countEl.textContent, "No matching series");

  clearBtn.dispatch("click");
  assert.equal(input.value, "");
  assert.equal(emptyBox.hidden, true);
  assert.equal(visibleTitles().length, 3);
  assert.equal(locationObj.search, "?sort=alpha");
  assert.equal(documentObj.activeElement, input);

  // Return to default sort drops ?sort=.
  sortSelect.value = "recent";
  sortSelect.dispatch("change");
  assert.deepEqual(visibleTitles(), ["zig workflows", "fortran f2py", "bayesian stats"]);
  assert.equal(countEl.textContent, "3 series");
  assert.equal(locationObj.search, "");

  // Escape clears active query.
  input.value = "zig";
  input.dispatch("input");
  assert.deepEqual(visibleTitles(), ["zig workflows"]);
  const esc = input.dispatch("keydown", { key: "Escape" });
  assert.equal(esc.defaultPrevented, true);
  assert.equal(input.value, "");
  assert.equal(visibleTitles().length, 3);
});
