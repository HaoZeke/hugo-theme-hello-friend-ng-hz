// The search page, with backends that answer as each test needs.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { type Backends, mountArchiveSearch } from "../assets/js/lib/archive-page.ts";
import type { SearchRequest, SearchResult, SearchResults } from "../assets/js/lib/search-results.ts";
import {
  choose,
  click,
  comeBack,
  expectElement,
  find,
  openPage,
  press,
  settle,
  textsOf,
  type,
  until,
} from "./test-support/page.ts";

const MARKUP = `
  <form class="search-container" hidden>
    <input type="search" id="search-query">
    <input type="checkbox" name="search-section" value="posts" checked>
    <input type="checkbox" name="search-section" value="snippets" checked>
    <fieldset id="search-taxonomies">
      <input type="checkbox" name="search-include" value="tags" checked>
      <input type="checkbox" name="search-include" value="categories" checked>
    </fieldset>
    <fieldset id="search-babbler-options"><input type="checkbox" id="search-comments" checked></fieldset>
    <select id="search-sort">
      <option value="relevance">Relevance</option>
      <option value="newest">Newest first</option>
      <option value="oldest">Oldest first</option>
    </select>
  </form>
  <div data-search-suggestions hidden><button data-search-suggest="rust">rust</button></div>
  <p id="search-status"></p>
  <div id="search-empty-actions" hidden><button id="search-reset">Reset search and filters</button></div>
  <ul id="search-results"></ul>
  <div id="search-actions" hidden><button id="search-load-more">Show more results</button></div>`;

type Answer = (request: SearchRequest) => SearchResults | Promise<SearchResults>;

interface Setup extends Partial<Record<keyof Backends, Answer>> {
  /** What follows the "?" in the address. */
  address?: string;
  settings?: Record<string, string>;
}

/** Opens the search page. A backend without an answer is down. Returns what the backends were asked. */
function openSearch(t: TestContext, { address = "", settings = {}, ...answers }: Setup) {
  openPage(t, MARKUP, `https://example.com/search/${address && `?${address}`}`);
  Object.assign(find("form").dataset, settings);
  const asked: { backend: string; request: SearchRequest }[] = [];
  const backend = (name: keyof Backends) => () => async (request: SearchRequest) => {
    asked.push({ backend: name, request });
    const answer = answers[name];
    if (!answer) throw new Error(`${name} is down`);
    return answer(request);
  };
  mountArchiveSearch({
    babbler: backend("babbler"),
    pagefind: backend("pagefind"),
    local: backend("local"),
    algolia: backend("algolia"),
  });
  return asked;
}

function result(name: string, changes: Partial<SearchResult> = {}): SearchResult {
  return { title: name, link: `/posts/${name}/`, snippet: "", ...changes };
}

const allOf = (...results: SearchResult[]): SearchResults => ({ results, total: results.length });
const field = () => find<HTMLInputElement>("#search-query");
const titles = () => textsOf("a.search-link");
const isHidden = (selector: string) => find(selector).hidden;

async function untilStatus(expected: string): Promise<void> {
  const status = find("#search-status");
  await until(() => status.textContent === expected).catch(() => assert.equal(status.textContent, expected));
}

/** Lets time pass on a clock that a test has stopped. */
async function pass(t: TestContext, milliseconds: number): Promise<void> {
  t.mock.timers.tick(milliseconds);
  await settle();
}

test("a query, a section and an order in the address are used when the page opens", async (t) => {
  const asked = openSearch(t, {
    address: "q=fortran&section=posts&sort=oldest",
    settings: { fallback: "pagefind" },
    pagefind: () => ({
      results: [
        result("late", { date: "Nov 10, 2025" }),
        result("undated"),
        result("early", { date: "In words", isoDate: "2024-01-05" }),
      ],
      total: 5,
      more: async () => allOf(),
    }),
  });
  await untilStatus("Showing 3 of 5 results (offline index)");
  assert.deepEqual(titles(), ["early", "late", "undated"]);
  assert.equal(isHidden("form"), false);
  assert.equal(field().value, "fortran");
  assert.equal(textsOf("#search-load-more")[0], "Show more results (2 remaining)");
  assert.deepEqual([isHidden("#search-actions"), isHidden("[data-search-suggestions]")], [false, true]);

  assert.equal(asked.length, 1);
  assert.deepEqual(asked[0]?.request.sections, ["posts"]);
  assert.deepEqual(asked[0].request.allSections, ["posts", "snippets"]);
});

test("a link with the older name for the query still works", async (t) => {
  openSearch(t, { address: "search-query=rust", local: () => allOf(result("a")) });
  await untilStatus("1 result");
  assert.equal(field().value, "rust");
});

test("a link that was written by hand works, with spaces and capitals", async (t) => {
  const asked = openSearch(t, {
    address: "q=rust&section=%20snippets,%20drafts&sort=Newest",
    local: () => allOf(result("a", { isoDate: "2024-01-05" }), result("b", { isoDate: "2025-01-05" })),
  });
  await untilStatus("2 results");
  assert.deepEqual(asked[0]?.request.sections, ["snippets"]);
  assert.deepEqual(titles(), ["b", "a"]);
});

test("another order and more results do not repeat the search", async (t) => {
  const counts: number[] = [];
  const asked = openSearch(t, {
    address: "q=fortran",
    settings: { backend: "pagefind" },
    pagefind: () => ({
      results: [result("2024", { isoDate: "2024-01-01" }), result("2025", { isoDate: "2025-01-01" })],
      total: 3,
      more: async (count) => {
        counts.push(count);
        return { results: [result("2026", { isoDate: "2026-01-01" })], total: 3 };
      },
    }),
  });
  await untilStatus("Showing 2 of 3 results");
  choose(find<HTMLSelectElement>("#search-sort"), "newest");
  assert.deepEqual(titles(), ["2025", "2024"]);
  assert.equal(location.search, "?q=fortran&sort=newest");

  click(find("#search-load-more"));
  await untilStatus("3 results");
  assert.deepEqual(titles(), ["2026", "2025", "2024"]);
  assert.equal(isHidden("#search-actions"), true);
  assert.deepEqual(counts, [20]);
  assert.equal(asked.length, 1);
});

test("more results that do not load, or not in time, can be asked for again", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const answers: (() => Promise<SearchResults>)[] = [
    () => Promise.reject(new Error("Offline")),
    () => new Promise(() => {}),
    async () => ({ results: [result("b")], total: 2 }),
  ];
  openSearch(t, {
    address: "q=fortran",
    settings: { backend: "pagefind" },
    pagefind: () => ({ results: [result("a")], total: 2, more: async () => answers.shift()?.() ?? allOf() }),
  });
  await pass(t, 1);
  await untilStatus("Showing 1 of 2 results");
  const button = find("#search-load-more");
  for (const wait of [0, 10_000]) {
    click(button);
    assert.equal(button.getAttribute("aria-busy"), "true");
    await pass(t, wait);
    await untilStatus("Couldn’t load more results. Try again.");
    assert.equal(button.getAttribute("aria-busy"), "false");
    assert.deepEqual(titles(), ["a"]);
  }

  click(button);
  await untilStatus("2 results");
  assert.deepEqual(titles(), ["a", "b"]);
});

test("thirty results are shown at first, and the focus moves on when the button goes away", async (t) => {
  const results = Array.from({ length: 35 }, (_, at) => result(String(at)));
  openSearch(t, { address: "q=python", local: () => allOf(...results) });
  await untilStatus("Showing 30 of 35 results");
  const button = find("#search-load-more");
  assert.equal(button.textContent, "Show more results (5 remaining)");
  button.focus();
  click(button);
  await untilStatus("35 results");
  assert.equal(isHidden("#search-actions"), true);
  assert.equal(document.activeElement?.textContent, "30");
});

test("the next backend answers when one is down, and the page says which", async (t) => {
  const usesPagefind = { address: "q=rust", settings: { fallback: "pagefind" } };
  const answer = () => allOf(result("a"));
  let asked = openSearch(t, { ...usesPagefind, local: answer, algolia: answer });
  await untilStatus("1 result (Pagefind index is unavailable, so this used the local index.)");
  assert.deepEqual(asked.map(({ backend }) => backend), ["pagefind", "local"]);
  assert.equal(isHidden("#search-taxonomies"), false);

  asked = openSearch(t, { ...usesPagefind, algolia: answer });
  await untilStatus("1 result (The site’s own index is unavailable, so this used quick search: titles and text only.)");
  assert.deepEqual(asked.map(({ backend }) => backend), ["pagefind", "local", "algolia"]);
  assert.equal(isHidden("#search-taxonomies"), true);

  openSearch(t, usesPagefind);
  await untilStatus("Couldn’t load the search index. Try again or browse the archives above.");
  assert.equal(find("#search-results").hasAttribute("aria-busy"), false);
});

test("the next backend is asked when one takes too long, which is then not waited for again", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const answers: ((results: SearchResults) => void)[] = [];
  const asked = openSearch(t, {
    address: "q=rust",
    settings: { backend: "pagefind" },
    pagefind: () => new Promise((resolve) => answers.push(resolve)),
    local: () => allOf(result("local")),
  });
  const backends = () => asked.map(({ backend }) => backend);
  await pass(t, 1);
  await pass(t, 9999);
  assert.deepEqual(backends(), ["pagefind"]);
  await pass(t, 1);
  assert.deepEqual(backends(), ["pagefind", "local"]);
  await untilStatus("1 result (Pagefind index is unavailable, so this used the local index.)");

  type(field(), "go");
  await pass(t, 150);
  await pass(t, 1);
  assert.deepEqual(backends(), ["pagefind", "local", "pagefind", "local"]);
  answers[1]?.(allOf(result("pagefind")));
  await settle();
  assert.deepEqual(titles(), ["local"]);

  // It has answered since, so the page waits for it as before.
  type(field(), "zig");
  await pass(t, 150);
  await pass(t, 1);
  assert.equal(asked.length, 5);
  answers[2]?.(allOf(result("pagefind")));
  await untilStatus("1 result");
  assert.deepEqual(titles(), ["pagefind"]);
});

test("an answer that comes late is shown when there is no other", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let answer = (_: SearchResults): void => {};
  let refuse = (_: Error): void => {};
  const slowly = {
    address: "q=rust",
    settings: { backend: "pagefind" },
    pagefind: () => new Promise<SearchResults>((resolve) => (answer = resolve)),
    local: () => new Promise<SearchResults>((_, reject) => (refuse = reject)),
  };
  const asked = openSearch(t, slowly);
  await pass(t, 1);
  await pass(t, 10_000);
  answer(allOf(result("a")));
  await untilStatus("1 result");
  refuse(new Error("Offline"));
  await settle();
  assert.deepEqual(titles(), ["a"]);
  assert.deepEqual(asked.map(({ backend }) => backend), ["pagefind", "local"]);

  openSearch(t, slowly);
  await pass(t, 1);
  await pass(t, 10_000);
  await pass(t, 10_000);
  await untilStatus("Couldn’t load the search index. Try again or browse the archives above.");
  answer(allOf(result("a")));
  await untilStatus("1 result");
});

test("a hosted search that is down is left alone, until the browser is online again", async (t) => {
  let isDown = true;
  const asked = openSearch(t, {
    address: "q=rust",
    settings: { backend: "babbler", babblerComments: "true" },
    babbler: () => {
      if (isDown) throw new Error("Down");
      return allOf(result("hosted"));
    },
    local: () => allOf(result("local")),
  });
  const note = "1 result (Hosted search is unavailable, so this used the local index; comments aren’t included.)";
  await untilStatus(note);
  assert.equal(asked[0]?.request.comments, true);

  find("form").dispatchEvent(new Event("submit", { cancelable: true }));
  await until(() => asked.length === 3);
  assert.deepEqual(asked.map(({ backend }) => backend), ["babbler", "local", "local"]);
  await untilStatus(note);

  isDown = false;
  window.dispatchEvent(new Event("online"));
  await untilStatus("1 result");
  assert.deepEqual(titles(), ["hosted"]);
  assert.equal(isHidden("#search-babbler-options"), false);
});

test("a short query and a search in no section are not sent", async (t) => {
  const asked = openSearch(t, { address: "q=r", local: () => allOf(result("a")) });
  await untilStatus("Type at least two characters.");
  assert.equal(isHidden("[data-search-suggestions]"), false);

  type(field(), "rust");
  for (const box of document.querySelectorAll<HTMLInputElement>('[name="search-section"]')) {
    box.checked = false;
    box.dispatchEvent(new Event("change", { bubbles: true }));
  }
  await untilStatus("Choose a section to search.");
  assert.equal(isHidden("#search-empty-actions"), false);
  await settle();
  assert.deepEqual(asked, []);
});

test("a search without results offers other topics and a way to start over", async (t) => {
  const asked = openSearch(t, {
    address: "q=zzzz&section=posts&sort=oldest",
    local: ({ query }) => (query === "rust" ? allOf(result("a")) : allOf()),
  });
  await untilStatus("No matches for “zzzz”.");
  assert.deepEqual([isHidden("[data-search-suggestions]"), isHidden("#search-empty-actions")], [false, false]);

  find<HTMLInputElement>('[value="tags"]').checked = false;
  click(find("#search-reset"));
  await untilStatus("Type at least two characters.");
  assert.equal(document.querySelectorAll("form :checked[type=checkbox]").length, 5);
  assert.equal(find<HTMLSelectElement>("#search-sort").value, "relevance");
  expectElement(document.activeElement, field());
  assert.equal(location.search, "");

  click(find("[data-search-suggest]"));
  await untilStatus("1 result");
  assert.equal(asked.at(-1)?.request.query, "rust");
  assert.deepEqual([isHidden("[data-search-suggestions]"), isHidden("#search-empty-actions")], [true, true]);
});

test("the label of an index is left out when it has no results, and a reason is not", async (t) => {
  openSearch(t, { address: "q=zzzz", settings: { fallback: "pagefind" }, pagefind: () => allOf() });
  await untilStatus("No matches for “zzzz”.");
  openSearch(t, { address: "q=zzzz", settings: { fallback: "pagefind" }, local: () => allOf() });
  await untilStatus("No matches for “zzzz”. (Pagefind index is unavailable, so this used the local index.)");
});

test("typing searches once for the last query, and an older answer cannot replace it", async (t) => {
  const answers = new Map<string, (results: SearchResults) => void>();
  const asked = openSearch(t, {
    local: ({ query }) => new Promise((resolve) => answers.set(query, resolve)),
  });
  type(field(), "ru");
  type(field(), "rus");
  await until(() => answers.has("rus"));
  assert.equal(find("#search-results").getAttribute("aria-busy"), "true");
  type(field(), "rust");
  await until(() => answers.has("rust"));
  assert.deepEqual(asked.map(({ request }) => request.query), ["rus", "rust"]);
  assert.equal(asked[0]?.request.signal.aborted, true);
  assert.equal(location.search, "?q=rust");

  answers.get("rust")?.(allOf(result("new")));
  await untilStatus("1 result");
  answers.get("rus")?.(allOf(result("old"), result("older")));
  await settle();
  assert.deepEqual(titles(), ["new"]);
  assert.equal(find("#search-results").hasAttribute("aria-busy"), false);
});

test("the arrow keys lead through the results, and Escape leads back", async (t) => {
  openSearch(t, { address: "q=rust", local: () => allOf(result("a"), result("b")) });
  await untilStatus("2 results");
  const list = find("#search-results");
  const [first, second] = list.querySelectorAll("a");
  assert.equal(press(field(), "ArrowDown").defaultPrevented, true);
  expectElement(document.activeElement, first);
  press(list, "ArrowDown");
  expectElement(document.activeElement, second);
  press(list, "ArrowDown");
  expectElement(document.activeElement, second);
  press(list, "ArrowUp");
  press(list, "ArrowUp");
  expectElement(document.activeElement, field());

  press(field(), "ArrowDown");
  press(list, "Escape");
  expectElement(document.activeElement, field());
  assert.equal(field().value, "rust");
  press(field(), "Escape");
  assert.equal(field().value, "");
  assert.equal(location.search, "");
});

test("a page that the browser kept is not searched again, even when it emptied the field", async (t) => {
  const asked = openSearch(t, { address: "q=rust", local: () => allOf(result("a")) });
  await untilStatus("1 result");
  field().value = "";
  comeBack();
  await settle();
  assert.equal(field().value, "rust");
  assert.deepEqual(titles(), ["a"]);
  assert.equal(asked.length, 1);
});

test("a page that was left during a search searches again when it comes back", async (t) => {
  const asked = openSearch(t, { address: "q=rust", local: () => new Promise(() => {}) });
  await until(() => asked.length === 1);
  comeBack();
  await until(() => asked.length === 2);
  assert.equal(asked[0]?.request.signal.aborted, true);
});

test("a search that failed is tried again when the page comes back", async (t) => {
  let isDown = true;
  openSearch(t, {
    address: "q=rust",
    local: () => {
      if (isDown) throw new Error("Offline");
      return allOf(result("a"));
    },
  });
  await untilStatus("Couldn’t load the search index. Try again or browse the archives above.");
  isDown = false;
  comeBack();
  await untilStatus("1 result");
});

test("results show text and links to this site, and nothing else", async (t) => {
  openSearch(t, {
    address: "q=rust",
    settings: { backend: "babbler" },
    babbler: () =>
      allOf(
        result("<b>Rust</b>", {
          link: "/posts/a/",
          snippet: "About rust",
          section: "posts",
          date: "Dec 21, 2026",
          readingTime: 4,
          topics: [{ title: "C#", path: "/tags/c-sharp/" }, { title: "Plain" }, { title: "Bad", path: "//evil.example/" }],
          subResults: [
            { title: "Rust in detail", link: "/posts/a/#detail", snippet: "More rust" },
            { title: "Elsewhere", link: "https://evil.example/", snippet: "" },
          ],
        }),
        result("Comment on A", { link: "/posts/a/#comments", commentBy: "Ada", date: "2026-12-21" }),
        result("Script", { link: "javascript:alert(1)" }),
        result("Elsewhere", { link: "https://evil.example/" }),
      ),
  });
  await untilStatus("2 results");
  const [page, comment] = document.querySelectorAll<HTMLElement>(".search-item");
  assert.ok(page && comment);
  assert.equal(find("a.search-link", page).innerHTML, "&lt;b&gt;<mark>Rust</mark>&lt;/b&gt;");
  assert.deepEqual(textsOf(".search-meta", page), ["posts · Dec 21, 2026 · 4 min"]);
  assert.equal(find(".search-result-blurb", page).innerHTML, "About <mark>rust</mark>");
  assert.deepEqual(textsOf(".search-subresult-link", page), ["Rust in detail"]);
  assert.deepEqual(textsOf(".search-subresult-blurb", page), ["More rust"]);
  assert.deepEqual(textsOf(".search-topics a", page), ["C#"]);
  assert.deepEqual(textsOf(".search-topics span", page), ["Plain", "Bad"]);
  assert.deepEqual(textsOf(".search-meta", comment), ["Comment by Ada · 2026-12-21"]);
  for (const link of document.querySelectorAll<HTMLAnchorElement>("#search-results a")) {
    assert.equal(new URL(link.href).origin, "https://example.com");
  }
});
