// The small modules in assets/js/lib that the browser scripts share.

import assert from "node:assert/strict";
import { test } from "node:test";
import { setAddressParams } from "../assets/js/lib/address.ts";
import { append, fragmentTarget, highlight, revealIn } from "../assets/js/lib/dom.ts";
import { canForget } from "../assets/js/lib/keeping.ts";
import { importModule, once } from "../assets/js/lib/once.ts";
import { pagesFromJson } from "../assets/js/lib/search-page.ts";
import { singleKeyShortcutsEnabled } from "../assets/js/lib/shortcuts.ts";
import { clip, excerpt, headingText, plainText } from "../assets/js/lib/text.ts";
import {
  assetUrl,
  localizedUrl,
  requireSameOriginUrl,
  sameOriginUrl,
  searchPageUrl,
  serviceId,
  serviceUrl,
  trustedOrigins,
  webUrl,
} from "../assets/js/lib/urls.ts";
import { answerImports } from "./test-support/network.ts";
import { find, openPage, resize, setBrowser } from "./test-support/page.ts";

const SAFARI = "Apple Computer, Inc.";

test("only Safari can forget a site, and every browser is asked to keep it, unless that is a question to the reader", async (t) => {
  openPage(t, "");
  const cases = [
    { vendor: SAFARI, keeps: async () => false, wanted: true, times: 1 },
    { vendor: SAFARI, keeps: async () => true, wanted: false, times: 1 },
    { vendor: SAFARI, keeps: () => Promise.reject(new TypeError("Not here")), wanted: true, times: 1 },
    { vendor: SAFARI, keeps: undefined, wanted: true, times: 0 },
    { vendor: "Google Inc.", keeps: async () => false, wanted: false, times: 1 },
    { vendor: "", keeps: async () => false, wanted: false, times: 0 }, // Firefox
  ];
  for (const { vendor, keeps, wanted, times } of cases) {
    const count = setBrowser(vendor, keeps);
    assert.equal(await canForget(), wanted, `${vendor} ${keeps}`);
    assert.equal(count(), times, `${vendor} ${keeps}`);
  }
});

test("only an address on this site passes as one", (t) => {
  openPage(t, "", "https://example.com/posts/");
  assert.equal(sameOriginUrl("/tags/"), "https://example.com/tags/");
  assert.equal(sameOriginUrl(" https://example.com/a#b "), "https://example.com/a#b");
  const others = [
    "",
    undefined,
    3,
    "//example.com/a",
    "/\\evil.example",
    "java\nscript:alert(1)",
    "javascript:alert(1)",
    "data:text/html,a",
    "http://example.com/",
    "https://evil.example/",
    "https://user@example.com/",
  ];
  for (const other of others) {
    assert.equal(sameOriginUrl(other), "", String(other));
    assert.throws(() => requireSameOriginUrl(other), /Not an address on this site/, String(other));
  }
});

test("a file may come from another host, but only over HTTPS", (t) => {
  openPage(t, "");
  assert.equal(assetUrl("/a.js")?.href, "https://example.com/a.js");
  assert.equal(assetUrl("https://cdn.example/a.js")?.href, "https://cdn.example/a.js");
  assert.equal(assetUrl("http://cdn.example/a.js"), null);
});

test("a link may lead to any website, but only to one", () => {
  assert.equal(webUrl(" https://example.org/a b "), "https://example.org/a%20b");
  assert.equal(webUrl("http://example.org"), "http://example.org/");
  for (const other of ["", null, "/a/", "example.org", "javascript:alert(1)", "https://user:secret@example.org/"]) {
    assert.equal(webUrl(other), "", String(other));
  }
});

test("a query is added to the address of the search page", (t) => {
  openPage(t, "");
  assert.equal(searchPageUrl("/search/", ""), "https://example.com/search/");
  assert.equal(searchPageUrl("/search/?v=1", "C++ & C#"), "https://example.com/search/?v=1&q=C%2B%2B+%26+C%23");
  assert.equal(searchPageUrl("https://evil.example/", "a"), "");
});

test("a link from a hosted service leads to this copy of the site, or is dropped", (t) => {
  openPage(t, "", "https://preview.example/");
  const origins = trustedOrigins("https://example.com/");
  const localize = (address: string) => localizedUrl(address, origins)?.href;
  assert.equal(localize("https://example.com/a/?b=1#c"), "https://preview.example/a/?b=1#c");
  assert.equal(localize("https://preview.example/a/"), "https://preview.example/a/");
  assert.equal(localize("https://example.com//evil.example/a"), "https://preview.example//evil.example/a");
  assert.equal(localize("https://evil.example/a/"), undefined);
  assert.equal(localize("javascript:alert(1)"), undefined);
});

test("a service is reached over HTTPS, and can be below a path", () => {
  assert.equal(serviceUrl("https://search.example", "api/search")?.href, "https://search.example/api/search");
  assert.equal(
    serviceUrl("https://search.example/base/?a=1#b", "api/search")?.href,
    "https://search.example/base/api/search",
  );
  for (const service of ["http://search.example", "https://user:secret@search.example", "/base", undefined]) {
    assert.equal(serviceUrl(service, "api/search"), null, service);
  }
});

test("the ID of a site has no sign that means something in an address", () => {
  for (const id of ["my-site", "0a1b2c", "example.com", "_a~b"]) assert.equal(serviceId(` ${id} `), id);
  for (const id of ["../other", "..", "a/b", "a b", "a?b", "ä", "", "a".repeat(129), undefined, 7]) {
    assert.equal(serviceId(id), "", String(id));
  }
});

test("markup is reduced to its text", (t) => {
  openPage(t, "");
  assert.equal(plainText("<b>Fish</b>\n &amp; <i>chips</i> "), "Fish & chips");
  assert.equal(plainText("<img src=x onerror=alert(1)>A"), "A");
  assert.equal(plainText(12), "12");
  assert.equal(plainText(null), "");
});

test("a heading loses its permalink sign, but C# stays C#", () => {
  assert.equal(headingText(" Setup  #"), "Setup");
  assert.equal(headingText("Setup¶"), "Setup");
  assert.equal(headingText("C#"), "C#");
  assert.equal(headingText("C# #"), "C#");
  assert.equal(headingText("#"), "");
});

test("a long text is cut between words", () => {
  assert.equal(clip("short", 5), "short");
  assert.equal(clip("one two three four", 14), "one two three…");
  assert.equal(clip("abcdefgh", 5), "abcde…");

  const text = Array.from({ length: 100 }, (_, at) => `word${at + 100}`).join(" ");
  const part = excerpt(text, text.indexOf("word150"));
  assert.match(part, /^…(word\d{3} )+word\d{3}…$/);
  assert.match(part, /word150/);
  assert.equal(excerpt("a short text", 2), "a short text");
  assert.equal(excerpt(text, -1), "");
});

test("a fragment finds its element whether it is encoded or not", (t) => {
  openPage(t, '<p id="plain"></p><p id="gr\u00fc\u00dfe"></p><p id="100%25"></p>');
  assert.equal(fragmentTarget("#plain")?.id, "plain");
  assert.equal(fragmentTarget("#gr%C3%BC%C3%9Fe")?.id, "gr\u00fc\u00dfe");
  assert.equal(fragmentTarget("#100%25")?.id, "100%25");
  assert.equal(fragmentTarget("#100%"), null);
  assert.equal(fragmentTarget(""), null);

  const other = new DOMParser().parseFromString('<p id="elsewhere"></p>', "text/html");
  assert.equal(fragmentTarget("#elsewhere"), null);
  assert.equal(fragmentTarget("#elsewhere", other)?.id, "elsewhere");
});

test("an element comes well inside of every box around it, and each box stops at its ends", (t) => {
  openPage(t, '<div id="outer"><div id="plain" style="overflow-y: visible"><div id="inner"><p></p></div></div></div>');
  const [outer, plain, inner, line] = [find("#outer"), find("#plain"), find("#inner"), find("p")];
  let place = 0; // Where the line stands in the inner box. That one begins 200 pixels below the start of the outer one.
  const layOut = (element: Element, height: number, contents: number, start: () => number): void => {
    element.getBoundingClientRect = () => ({ top: start(), bottom: start() + height }) as DOMRect;
    resize(element, { scrollHeight: contents, clientHeight: height });
    const scrollBy = ({ top = 0 }: ScrollToOptions): void => {
      element.scrollTop += top;
    };
    Object.assign(element, { scrollBy });
  };
  layOut(outer, 300, 500, () => 0);
  layOut(plain, 100, 500, () => -outer.scrollTop); // It does not scroll, although its contents are higher.
  layOut(inner, 200, 1000, () => 200 - outer.scrollTop);
  layOut(line, 20, 20, () => 200 - outer.scrollTop + place - inner.scrollTop);
  /** Shows the line. Returns how far down each box is then. */
  const reveal = (at: number): number[] => {
    place = at;
    revealIn(outer, line);
    return [plain, inner, outer].map(({ scrollTop }) => scrollTop);
  };

  assert.deepEqual(reveal(20), [0, 0, 0]);
  assert.deepEqual(reveal(100), [0, 0, 36], "the outer box is enough");
  assert.deepEqual(reveal(500), [0, 336, 100], "both boxes scroll");
  assert.deepEqual(reveal(980), [0, 800, 116], "the inner box is at its end, and the outer one goes on");
  assert.deepEqual(reveal(0), [0, 0, 116], "the outer box shows the start of the inner one already");
});

test("the choice about short keys holds for a page, even when the browser does not keep it", (t) => {
  openPage(t, "");
  assert.equal(singleKeyShortcutsEnabled(), true);
  localStorage.setItem("hf-shortcuts", "off");
  assert.equal(singleKeyShortcutsEnabled(), false);

  const blocked = (): never => {
    throw new DOMException("Storage is blocked", "SecurityError");
  };
  Object.defineProperty(globalThis, "localStorage", { get: blocked, configurable: true });
  assert.equal(singleKeyShortcutsEnabled(), true);
  document.documentElement.dataset.singleKeyShortcuts = "off";
  assert.equal(singleKeyShortcutsEnabled(), false);
});

test("the words of a query are marked, and markup stays text", (t) => {
  openPage(t, "");
  const marked = (text: string, query: string): string => {
    const node = append(document.body, "p");
    highlight(node, text, query);
    return node.innerHTML;
  };
  assert.equal(marked("<b>Rust</b> or rust", "rust"), "&lt;b&gt;<mark>Rust</mark>&lt;/b&gt; or <mark>rust</mark>");
  assert.equal(marked("C++ (new)", "c++ ("), "<mark>C++</mark> <mark>(</mark>new)");
  assert.equal(marked("searching", "sea search"), "<mark>search</mark>ing");
  assert.equal(marked("plain", ""), "plain");
});

test("a load is shared, and tried again only after it failed", async () => {
  const attempts: number[] = [];
  const load = once(async (failures) => {
    attempts.push(failures);
    if (!failures) throw new Error("offline");
    return "loaded";
  });
  const both = await Promise.allSettled([load(), load()]);
  assert.deepEqual(both.map(({ status }) => status), ["rejected", "rejected"]);
  assert.deepEqual(await Promise.all([load(), load()]), ["loaded", "loaded"]);
  assert.equal(await load(), "loaded");
  assert.deepEqual(attempts, [0, 1]);
});

test("an import that failed is tried again under another address", async () => {
  const requests = answerImports(() => ({ answer: 42 }));
  assert.equal((await importModule<{ answer: number }>("https://example.com/a.js", 0)).answer, 42);
  assert.equal((await importModule<{ answer: number }>("https://example.com/a.js?v=1", 2)).answer, 42);
  assert.deepEqual(requests, ["https://example.com/a.js", "https://example.com/a.js?v=1&r=2"]);
});

test("the address of the page keeps what it is not asked to change", (t) => {
  openPage(t, "", "https://example.com/search/?q=old&section=posts&other=1#top");
  setAddressParams({ q: "a b", section: "" });
  assert.equal(location.href, "https://example.com/search/?q=a+b&other=1#top");

  t.mock.method(history, "replaceState", () => {
    throw new Error("Too many calls");
  });
  assert.doesNotThrow(() => setAddressParams({ q: "" }));
});

test("rows of index.json may leave fields out or give a single tag", () => {
  const [page] = pagesFromJson([{ title: "A", link: "/a/", tags: "rust", readingTime: "4", terms: [{ title: "Rust" }] }]);
  assert.deepEqual(page, {
    title: "A",
    link: "/a/",
    section: "",
    snippet: "",
    contents: "",
    date: "",
    isoDate: "",
    readingTime: 4,
    tags: ["rust"],
    categories: [],
    terms: [{ kind: "", title: "Rust", path: "" }],
  });
  assert.throws(() => pagesFromJson({ pages: [] }), /not a list/);
});
