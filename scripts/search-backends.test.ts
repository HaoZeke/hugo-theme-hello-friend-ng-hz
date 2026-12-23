// What each search backend asks for, and what it makes of the answer.

import assert from "node:assert/strict";
import { test } from "node:test";
import { algoliaSearch } from "../assets/js/lib/algolia.ts";
import { babblerSearch } from "../assets/js/lib/babbler.ts";
import { localSearch } from "../assets/js/lib/local-search.ts";
import { pagefindSearch } from "../assets/js/lib/pagefind.ts";
import type { SearchRequest } from "../assets/js/lib/search-results.ts";
import { answerFetches, answerImports } from "./test-support/network.ts";
import { openPage, settle } from "./test-support/page.ts";

const BUNDLE = "https://example.com/pagefind/pagefind.js";
const BABBLER = {
  babblerHost: "https://search.example",
  babblerSite: "my-site",
  babblerOrigin: "https://published.example",
};
const ALGOLIA = { app: "APP", key: "KEY", name: "my index" };

function request(query: string, changes: Partial<SearchRequest> = {}): SearchRequest {
  return {
    query,
    sections: ["posts", "snippets"],
    allSections: ["posts", "snippets"],
    topicKinds: ["tags", "categories"],
    comments: false,
    signal: new AbortController().signal,
    ...changes,
  };
}

/** A Pagefind bundle that finds these pages. An error stands for a page that does not load. */
function pagefindBundle(pages: unknown[] = []) {
  const calls: unknown[][] = [];
  const read = async (at: number): Promise<unknown> => {
    if (pages[at] instanceof Error) throw pages[at];
    return pages[at];
  };
  const bundle = {
    options: async (options: unknown) => void calls.push(["options", options]),
    init: async () => void calls.push(["init"]),
    search: async (query: string, options: unknown) => {
      calls.push(["search", query, options]);
      return { results: pages.map((_, at) => ({ data: () => read(at) })) };
    },
  };
  return { bundle, calls };
}

test("Pagefind learns its base before it starts, and filters by section", async (t) => {
  openPage(t, "");
  const { bundle, calls } = pagefindBundle();
  const imports = answerImports(() => bundle);
  const search = pagefindSearch({ pagefindBundle: "/blog/pagefind/pagefind.js", pagefindBase: "/blog/" });
  await search(request("rust", { sections: ["posts"] }));
  await search(request("rust", { sections: [], allSections: [] }));
  assert.deepEqual(imports, ["https://example.com/blog/pagefind/pagefind.js"]);
  assert.deepEqual(calls, [
    ["options", { baseUrl: "/blog/" }],
    ["init"],
    ["search", "rust", { filters: { section: { any: ["posts"] } } }],
    ["search", "rust", { filters: {} }],
  ]);
});

test("Pagefind is not loaded from another site, or when no section is chosen", async (t) => {
  openPage(t, "");
  const imports = answerImports(() => pagefindBundle().bundle);
  for (const address of ["https://evil.example/a.js", "//evil.example/a.js", "javascript:alert(1)"]) {
    await assert.rejects(pagefindSearch({ pagefindBundle: address })(request("rust")), /Not an address on this site/);
  }
  assert.deepEqual(await pagefindSearch({})(request("rust", { sections: [] })), { results: [], total: 0 });
  assert.deepEqual(imports, []);
});

test("Pagefind is loaded again after it failed to load or to start", async (t) => {
  openPage(t, "");
  const { bundle } = pagefindBundle();
  const noIndex = async (): Promise<void> => {
    throw new Error("No index");
  };
  const imports = answerImports((address) => {
    if (address === BUNDLE) throw new Error("Offline");
    return address.endsWith("r=1") ? { ...bundle, init: noIndex } : bundle;
  });
  const search = pagefindSearch({});
  await assert.rejects(search(request("rust")), /Offline/);
  await assert.rejects(search(request("rust")), /No index/);
  await search(request("rust"));
  await search(request("go"));
  assert.deepEqual(imports, [BUNDLE, `${BUNDLE}?r=1`, `${BUNDLE}?r=2`]);
});

test("a Pagefind page becomes plain text, with at most three matches inside it", async (t) => {
  openPage(t, "");
  const page = {
    url: "/posts/a/",
    excerpt: "<mark>Rust</mark> &amp; f2py",
    meta: { title: " Notes ", date: "Jan 2, 2026", readingTime: "4" },
    filters: { section: ["posts"] },
    sub_results: [
      { url: "/posts/a/", title: "Notes" },
      { url: "/posts/a/#one", title: "One #", excerpt: "<mark>Rust</mark> first" },
      { url: "/posts/a/#one", title: "One again" },
      { url: "/posts/a/#untitled", title: "#" },
      { url: "https://evil.example/#a", title: "Elsewhere" },
      { url: "/posts/a/#two", title: "Two" },
      { url: "/posts/a/#three", title: "Three" },
      { url: "/posts/a/#four", title: "Four" },
    ],
  };
  answerImports(() => pagefindBundle([page, { url: "https://evil.example/" }]).bundle);
  assert.deepEqual(await pagefindSearch({})(request("rust")), {
    results: [
      {
        title: "Notes",
        link: "https://example.com/posts/a/",
        snippet: "Rust & f2py",
        section: "posts",
        date: "Jan 2, 2026",
        readingTime: 4,
        subResults: [
          { title: "One", link: "https://example.com/posts/a/#one", snippet: "Rust first" },
          { title: "Two", link: "https://example.com/posts/a/#two", snippet: "" },
          { title: "Three", link: "https://example.com/posts/a/#three", snippet: "" },
        ],
      },
    ],
    total: 1,
  });
});

test("Pagefind pages are fetched thirty at first, and then as many as asked for", async (t) => {
  openPage(t, "");
  const pages = Array.from({ length: 54 }, (_, at) => ({ url: `/posts/${at}/` }));
  answerImports(() => pagefindBundle(pages).bundle);
  const first = await pagefindSearch({})(request("rust"));
  assert.deepEqual([first.results.length, first.total], [30, 54]);
  const second = await first.more?.(20);
  assert.deepEqual([second?.results.length, second?.total], [20, 54]);
  const again = await first.more?.(20); // The search page does this when the answer has taken too long.
  assert.deepEqual(again?.results, second?.results);
  const last = await second?.more?.(20);
  assert.deepEqual([last?.results.length, last?.total, last?.more], [4, 54, undefined]);
  assert.equal(last?.results.at(-1)?.link, "https://example.com/posts/53/");
});

test("Pagefind pages that do not load are left out, and a batch without any can be asked for again", async (t) => {
  openPage(t, "");
  const pages: unknown[] = Array.from({ length: 35 }, (_, at) => ({ url: `/posts/${at}/` }));
  const lastBatch = pages.slice(30);
  pages[3] = new Error("Not found");
  pages.fill(new Error("Offline"), 30);
  answerImports(() => pagefindBundle(pages).bundle);
  const { results, more } = await pagefindSearch({})(request("rust"));
  assert.equal(results.length, 29);
  assert.ok(more);
  await assert.rejects(more(20), /Offline/);

  pages.splice(30, 5, ...lastBatch);
  const rest = await more(20);
  assert.deepEqual([rest.results.length, rest.total, rest.more], [5, 34, undefined]);
});

test("Algolia records of one page become one result", async (t) => {
  openPage(t, "");
  const record = (path: string, title: string, content = "") => ({
    url: `${path}#part`,
    url_without_anchor: path,
    hierarchy: { lvl0: "Posts", lvl1: title },
    content,
  });
  const requests = answerFetches(t, () =>
    Response.json({
      hits: [
        record("https://example.com/posts/a/", "Notes", "About Rust"),
        record("https://example.com/posts/a/", "Notes", "More about Rust"),
        record("https://example.com/snippets/b/", "Not in a chosen section"),
        record("https://evil.example/posts/c/", "Elsewhere"),
      ],
    }),
  );
  assert.deepEqual(await algoliaSearch(ALGOLIA)(request("rust", { sections: ["posts"] })), {
    results: [{ title: "Notes", link: "https://example.com/posts/a/", snippet: "About Rust", section: "posts" }],
    total: 1,
  });
  const [sent] = requests;
  assert.equal(sent?.url, "https://app-dsn.algolia.net/1/indexes/my%20index/query");
  assert.equal(JSON.parse(String(sent.init.body)).query, "rust");
  assert.equal(sent.init.credentials, "omit");
  assert.equal(sent.init.referrerPolicy, "no-referrer");
});

test("Algolia is not asked without a usable application ID, key and index name", async (t) => {
  openPage(t, "");
  const requests = answerFetches(t, () => Response.json({ hits: [] }));
  for (const settings of [{}, { ...ALGOLIA, key: "" }, { ...ALGOLIA, app: "evil.example/" }]) {
    await assert.rejects(algoliaSearch(settings)(request("rust")), /Algolia is not configured/);
  }
  assert.deepEqual(requests, []);
});

test("Babbler is told the section only when a single one is chosen", async (t) => {
  openPage(t, "");
  const requests = answerFetches(t, () => Response.json({ hits: [] }));
  const search = babblerSearch(BABBLER);
  await search(request("f2py & C", { sections: ["posts"], comments: true }));
  await search(request("rust"));
  const endpoint = "https://search.example/api/sites/my-site/search";
  assert.deepEqual(requests.map(({ url }) => url), [
    `${endpoint}?q=f2py+%26+C&per_page=20&include_comments=true&section=posts`,
    `${endpoint}?q=rust&per_page=20&include_comments=false`,
  ]);
  assert.equal(requests[0]?.init.credentials, "omit");
});

test("Babbler pages and comments become results on this copy of the site", async (t) => {
  openPage(t, "", "https://preview.example/search/");
  answerFetches(t, () =>
    Response.json({
      engine: "meilisearch",
      hits: [
        {
          url: "https://published.example/posts/abi/",
          title: "<b>Fortran</b> ABI &amp; F2PY #",
          section: "posts",
          published_at: "2026-04-12T10:30:00Z",
          tags: ["Fortran", "fortran", "<i>ABI</i>"],
          highlights: { content: "<mark>Fortran</mark> &lt;details&gt;" },
        },
        { url: "https://published.example/posts/abi", title: "The same page", section: "posts" },
        { url: "https://evil.example/posts/a/", title: "Elsewhere", section: "posts" },
        { url: "https://published.example/snippets/cmake/", title: "CMake ¶", section: "snippets", created_at: 1700000000 },
      ],
      comments: {
        hits: [
          {
            page_url: "https://published.example/posts/abi/",
            user_name: "<b>Ada</b>",
            created_at: 1700000000,
            text_orig: "Great <em>explanation</em>!",
          },
          { page_url: "https://evil.example/posts/abi/", user_name: "Mallory", text_orig: "Elsewhere" },
        ],
      },
    }),
  );
  const { results, total } = await babblerSearch(BABBLER)(request("fortran", { sections: ["posts"], comments: true }));
  assert.equal(total, 2);
  assert.deepEqual(results, [
    {
      title: "Fortran ABI & F2PY",
      link: "https://preview.example/posts/abi/",
      snippet: "Fortran <details>",
      section: "posts",
      date: "2026-04-12",
      topics: [{ title: "Fortran" }, { title: "ABI" }],
    },
    {
      title: "Comment on Fortran ABI & F2PY",
      link: "https://preview.example/posts/abi/#ttech-comments",
      snippet: "Great explanation!",
      date: "2023-11-14",
      commentBy: "Ada",
    },
  ]);
});

test("Babbler reads a date in whatever form the service sends it", async (t) => {
  openPage(t, "", "https://published.example/");
  const dates = ["2026-04-12", "2026-04-12 10:30", 1700000000, "1700000000", 1700000000000, "12 Apr 2026 UTC", "soon", 0];
  answerFetches(t, () =>
    Response.json({ hits: dates.map((date, at) => ({ url: `https://published.example/posts/${at}/`, date })) }),
  );
  const { results } = await babblerSearch(BABBLER)(request("rust"));
  assert.deepEqual(
    results.map(({ date }) => date),
    ["2026-04-12", "2026-04-12", "2023-11-14", "2023-11-14", "2023-11-14", "2026-04-12", "", ""],
  );
});

test("Babbler fails at once when it is not configured, offline or down", async (t) => {
  openPage(t, "");
  let answer = Response.json({}, { status: 503 });
  const requests = answerFetches(t, () => answer);
  const search = babblerSearch(BABBLER);
  await assert.rejects(babblerSearch({})(request("rust")), /Babbler is not configured/);
  Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
  await assert.rejects(search(request("rust")), /Offline/);
  assert.deepEqual(requests, []);

  Object.defineProperty(navigator, "onLine", { value: true });
  await assert.rejects(search(request("rust")), /HTTP 503/);
  for (const reply of [null, {}, { hits: [], engine: "unavailable" }]) {
    answer = Response.json(reply);
    await assert.rejects(search(request("rust")), /Babbler has no answer/);
  }
});

test("a hosted search stops when the query changes or the service takes too long", async (t) => {
  openPage(t, "");
  t.mock.timers.enable({ apis: ["setTimeout"] });
  answerFetches(
    t,
    (_, { signal }) => new Promise((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason))),
  );
  for (const search of [algoliaSearch(ALGOLIA), babblerSearch(BABBLER)]) {
    const run = new AbortController();
    const abandoned = search(request("rust", { signal: run.signal }));
    run.abort();
    await assert.rejects(abandoned, { name: "AbortError" });

    const slow = search(request("rust"));
    await settle();
    t.mock.timers.tick(8000);
    await assert.rejects(slow, { name: "AbortError" });
  }
});

const ROWS = [
  { title: "Word order", link: "/a/", section: "posts", contents: "Fortran comes first and handles much later." },
  { title: "Phrase", link: "/b/", section: "posts", contents: "This is about Fortran handles." },
  { title: "Fortran handles", link: "/c/", section: "posts", contents: "In the title.", snippet: "Summary" },
  { title: "Tagged", link: "/d/", section: "posts", tags: ["Opaque"], categories: ["Bindings"], contents: "Text" },
  { title: "Fortran handles too", link: "/e/", section: "snippets", contents: "Another section." },
];

test("the site's own index needs every word, and prefers the title, then the whole phrase", async (t) => {
  openPage(t, "");
  const requests = answerFetches(t, () => Response.json(ROWS));
  const search = localSearch({ index: "/index.json" });
  const { results, total } = await search(request("fortran HANDLES", { sections: ["posts"] }));
  assert.deepEqual(results.map(({ link }) => link), ["/c/", "/b/", "/a/"]);
  assert.equal(total, 3);
  assert.equal(results[0]?.snippet, "Summary");
  assert.equal(results[1]?.snippet, "This is about Fortran handles.");
  assert.equal((await search(request("fortran missing"))).total, 0);
  assert.equal(requests.length, 1);
});

test("the site's own index matches tags and categories only when asked to", async (t) => {
  openPage(t, "");
  answerFetches(t, () => Response.json(ROWS));
  const search = localSearch({ index: "/index.json" });
  const count = async (query: string, topicKinds: string[]) => (await search(request(query, { topicKinds }))).total;
  assert.equal(await count("opaque", ["tags"]), 1);
  assert.equal(await count("opaque", ["categories"]), 0);
  assert.equal(await count("bindings", ["categories"]), 1);
  assert.equal(await count("bindings", []), 0);
});
