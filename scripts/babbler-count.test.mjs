import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");

const BABBLER_COUNT_SRC = readFileSync(join(ROOT, "assets/js/babbler-count.js"), "utf8");

const flush = async () => {
  for (let i = 0; i < 4; i += 1) {
    await new Promise(resolve => setImmediate(resolve));
  }
};

function createCountBadge(dataset = {}) {
  const attrs = new Map();
  return {
    dataset: { ...dataset },
    hidden: true,
    textContent: "",
    getAttribute(name) {
      return attrs.has(name) ? attrs.get(name) : null;
    },
    setAttribute(name, value) {
      attrs.set(name, String(value));
    },
  };
}

function createBabblerCountHarness({
  badges = [],
  defaultHost = "",
  defaultSite = "",
  onLine = true,
  readyState = "complete",
  fetchImpl,
} = {}) {
  const fetchCalls = [];
  const docListeners = new Map();
  const winListeners = new Map();
  const navigatorObj = { onLine };

  const windowObj = {
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
  };

  const documentObj = {
    readyState,
    currentScript: { dataset: { babblerHost: defaultHost, babblerSite: defaultSite } },
    querySelectorAll(selector) {
      if (selector === "[data-babbler-count]") return badges;
      return [];
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
  };

  const sandbox = {
    window: windowObj,
    document: documentObj,
    navigator: navigatorObj,
    URL,
    AbortController,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    fetch: (url, opts) => {
      fetchCalls.push({ url: String(url), opts });
      if (!fetchImpl) return Promise.reject(new Error("unexpected fetch"));
      return fetchImpl(url, opts);
    },
  };

  vm.runInNewContext(BABBLER_COUNT_SRC, sandbox, { filename: "babbler-count.js" });
  return {
    windowObj,
    navigatorObj,
    fetchCalls,
    dispatchWindow(type, event = {}) {
      for (const fn of winListeners.get(type) || []) fn(event);
    },
  };
}

test("babbler-count parses cleanly and contains no innerHTML sinks", () => {
  for (const [name, src] of [
    ["babbler-count.js", BABBLER_COUNT_SRC],
  ]) {
    assert.doesNotThrow(() => new vm.Script(src, { filename: name }));
    assert.equal(src.includes("innerHTML"), false, `${name} must not use innerHTML`);
  }
});

test("babbler-count deduplicates badges, formats counts, guards offline, and recovers on online/pageshow", async () => {
  const b1 = createCountBadge({ url: "https://rgoswami.me/posts/a/?ref=rss#top" });
  const b2 = createCountBadge({ url: "https://rgoswami.me/posts/a/" });
  const b3 = createCountBadge({ url: "https://rgoswami.me/posts/b/" });
  const bZero = createCountBadge({ url: "https://rgoswami.me/posts/zero/" });
  const bBad = createCountBadge({ host: "http://insecure.example", site: "bad", url: "https://rgoswami.me/posts/x/" });

  let mode = "500";
  const harness = createBabblerCountHarness({
    badges: [b1, b2, b3, bZero, bBad],
    defaultHost: "https://comments.turtletech.us/",
    defaultSite: "rgoswami-me",
    onLine: false,
    fetchImpl: async url => {
      if (mode === "500") return { ok: false, status: 503, async json() { return {}; } };
      const u = new URL(String(url));
      const target = u.searchParams.get("url");
      if (target.endsWith("/a")) return { ok: true, status: 200, async json() { return { count: 1 }; } };
      if (target.endsWith("/b")) return { ok: true, status: 200, async json() { return { count: 4 }; } };
      return { ok: true, status: 200, async json() { return { count: 0 }; } };
    },
  });

  await flush();
  assert.equal(harness.fetchCalls.length, 0);
  assert.equal(b1.dataset.babblerCountLoaded, undefined);

  // Back online while server returns transient 503: must NOT poison babblerCountLoaded.
  harness.navigatorObj.onLine = true;
  harness.dispatchWindow("online");
  await flush();
  assert.equal(harness.fetchCalls.length, 3);
  assert.equal(b1.dataset.babblerCountLoaded, undefined);
  assert.equal(b1.hidden, true);

  // Subsequent bfcache pageshow recovers once the backend returns 200.
  mode = "200";
  harness.dispatchWindow("pageshow", { persisted: true });
  await flush();
  assert.equal(harness.fetchCalls.length, 6);

  assert.equal(b1.hidden, false);
  assert.equal(b1.textContent, "1 comment");
  assert.equal(b1.getAttribute("aria-label"), "1 comment");
  assert.equal(b2.hidden, false);
  assert.equal(b2.textContent, "1 comment");
  assert.equal(b3.hidden, false);
  assert.equal(b3.textContent, "4 comments");
  assert.equal(bZero.hidden, true);
  assert.equal(bZero.dataset.babblerCountLoaded, "1");
  assert.equal(bBad.hidden, true);

  // Subsequent hydration does not re-fetch already-loaded badges.
  harness.windowObj.babblerHydrateCounts();
  await flush();
  assert.equal(harness.fetchCalls.length, 6);
});

test("babbler-count avoids duplicate in-flight fetches for the same URL", async () => {
  const b1 = createCountBadge({ url: "https://rgoswami.me/posts/pending/" });
  let resolveFetch;
  const harness = createBabblerCountHarness({
    badges: [b1],
    defaultHost: "https://comments.turtletech.us",
    defaultSite: "rgoswami-me",
    fetchImpl: () =>
      new Promise(resolve => {
        resolveFetch = resolve;
      }),
  });

  harness.windowObj.babblerHydrateCounts();
  harness.dispatchWindow("online");
  assert.equal(harness.fetchCalls.length, 1);

  resolveFetch({ ok: true, status: 200, async json() { return { count: 2 }; } });
  await flush();
  assert.equal(b1.hidden, false);
  assert.equal(b1.textContent, "2 comments");
});
