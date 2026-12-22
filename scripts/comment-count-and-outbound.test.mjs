import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");

const BABBLER_COUNT_SRC = readFileSync(join(ROOT, "assets/js/babbler-count.js"), "utf8");
const ANTICS_OUTBOUND_SRC = readFileSync(join(ROOT, "assets/js/antics-outbound.js"), "utf8");
const UMAMI_OUTBOUND_SRC = readFileSync(join(ROOT, "assets/js/umami-outbound.js"), "utf8");

const toPlain = value => JSON.parse(JSON.stringify(value));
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

function createOutboundHarness(src, filename, {
  locationHref = "https://rgoswami.me/posts/demo/",
  globalPrivacyControl = false,
  optOutKey = null,
  optOut = false,
} = {}) {
  const listeners = new Map();
  const events = [];
  const windowObj = {
    antics: { event: (name, props) => events.push({ name, props }) },
    umami: { track: (name, props) => events.push({ name, props }) },
  };
  if (optOutKey) windowObj[optOutKey] = optOut;

  const locationObj = new URL(locationHref);
  const navigatorObj = { globalPrivacyControl };
  const documentObj = {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
  };

  vm.runInNewContext(
    src,
    {
      window: windowObj,
      document: documentObj,
      location: locationObj,
      navigator: navigatorObj,
      URL,
    },
    { filename }
  );

  function fire(type, { href = null, button = 0, defaultPrevented = false } = {}) {
    const anchor = href === null ? null : { href };
    const event = {
      type,
      button,
      defaultPrevented,
      target: {
        closest(selector) {
          assert.equal(selector, "a[href]");
          return anchor;
        },
      },
    };
    for (const fn of listeners.get(type) || []) fn(event);
  }

  return { events, fire, navigatorObj, windowObj };
}

test("babbler-count and the outbound scripts parse cleanly and contain no innerHTML sinks", () => {
  for (const [name, src] of [
    ["babbler-count.js", BABBLER_COUNT_SRC],
    ["antics-outbound.js", ANTICS_OUTBOUND_SRC],
    ["umami-outbound.js", UMAMI_OUTBOUND_SRC],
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

test("antics-outbound and umami-outbound strip query/hash, support middle-click, and respect GPC and opt-out", () => {
  for (const [label, src, optOutKey] of [
    ["antics-outbound.js", ANTICS_OUTBOUND_SRC, "__anticsOptOut"],
    ["umami-outbound.js", UMAMI_OUTBOUND_SRC, "__umamiOptOut"],
  ]) {
    const h = createOutboundHarness(src, label, { optOutKey });

    // Primary click on outbound link strips query string and fragment.
    h.fire("click", { href: "https://arxiv.org/abs/2601.12345?secret=token#abstract" });
    // Middle-click (auxclick button === 1) also tracks.
    h.fire("auxclick", { href: "https://github.com/HaoZeke/repo?tab=readme#top", button: 1 });
    // Ignored: right-click auxclick, defaultPrevented, same-origin (case-insensitive), mailto, javascript.
    h.fire("auxclick", { href: "https://github.com/HaoZeke/ignored", button: 2 });
    h.fire("click", { href: "https://github.com/HaoZeke/prevented", defaultPrevented: true });
    h.fire("click", { href: "https://RGOSWAMI.ME/about/" });
    h.fire("click", { href: "mailto:test@example.com" });
    h.fire("click", { href: "javascript:void(0)" });

    assert.deepEqual(
      toPlain(h.events),
      [
        { name: "Outbound Link", props: { url: "https://arxiv.org/abs/2601.12345" } },
        { name: "Outbound Link", props: { url: "https://github.com/HaoZeke/repo" } },
      ],
      `${label} outbound tracking mismatch`
    );

    // Global Privacy Control suppresses tracking.
    h.navigatorObj.globalPrivacyControl = true;
    h.fire("click", { href: "https://example.net/gpc-blocked" });
    assert.equal(h.events.length, 2, `${label} must honor GPC`);

    // Explicit opt-out suppresses tracking.
    h.navigatorObj.globalPrivacyControl = false;
    h.windowObj[optOutKey] = true;
    h.fire("click", { href: "https://example.net/optout-blocked" });
    assert.equal(h.events.length, 2, `${label} must honor ${optOutKey}`);
  }
});
