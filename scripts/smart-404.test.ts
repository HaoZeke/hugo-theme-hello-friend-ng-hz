// The suggestions on the page for addresses that do not exist.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { answerFetches } from "./test-support/network.ts";
import { find, openPage, settle, textsOf } from "./test-support/page.ts";

const row = (title: string, link: string, more: object = {}) => ({ title, link, section: "posts", ...more });

const ROWS = [
  row("Getting Started with Hugo", "/posts/getting-started-with-hugo/", { date: "Apr 2, 2014", tags: ["hugo"] }),
  row("Ridge regression by hand", "/posts/ridge-regression/", { categories: ["statistics"] }),
  row("Café et thé", "/snippets/cafe-et-the/", { section: "snippets" }),
];

interface Site {
  rows?: unknown;
  /** Where the index is. */
  index?: string;
  /** What is in the search field already. */
  typed?: string;
  status?: number;
}

/** Opens an address that does not exist. Returns the files that the page has asked for. */
async function openWrong(t: TestContext, address: string, site: Site = {}): Promise<string[]> {
  const { rows = ROWS, index = "/index.json", typed = "", status = 200 } = site;
  const page = openPage(
    t,
    `<form role="search" action="/search/">
      <input type="search" id="not-found-search-input" name="q" value="${typed}">
    </form>
    <p role="status" id="not-found-suggestions-status"></p>
    <section id="not-found-suggestions" hidden data-index="${index}">
      <ul id="not-found-suggestions-list"></ul>
    </section>`,
    `https://example.com${address}`,
  );
  const requests = answerFetches(t, () => Response.json(rows, { status }));
  await page.run("smart-404.ts");
  await settle();
  return requests.map(({ url }) => url);
}

const suggestions = () => textsOf(".not-found-suggestions__link");
const status = () => find("#not-found-suggestions-status").textContent;
const isHidden = () => find("#not-found-suggestions").hidden;
const searchText = () => find<HTMLInputElement>("#not-found-search-input").value;

test("an address with mistakes in it leads to the page that it means", async (t) => {
  const files = await openWrong(t, "/posts/geting-started-wth-hugo/");
  assert.deepEqual(files, ["https://example.com/index.json"]);
  assert.deepEqual(suggestions(), ["Getting Started with Hugo"]);
  assert.equal(find<HTMLAnchorElement>(".not-found-suggestions__link").pathname, "/posts/getting-started-with-hugo/");
  assert.deepEqual(textsOf(".not-found-suggestions__meta"), ["Apr 2, 2014 · posts"]);
  assert.equal(isHidden(), false);
  assert.equal(status(), "Found 1 suggested page");
  assert.equal(searchText(), "geting started wth hugo");
});

test("tags and categories lead to a page too", async (t) => {
  await openWrong(t, "/tags/statistics/");
  assert.deepEqual(suggestions(), ["Ridge regression by hand"]);
});

test("codes, accents, dates and words that every address has do not get in the way", async (t) => {
  await openWrong(t, "/posts/2024/07/The-Caf%C3%A9%20noir.html");
  assert.equal(searchText(), "cafe noir");
  assert.deepEqual(suggestions(), ["Café et thé"]);
  assert.equal(find(".not-found-suggestions__meta").textContent, "snippets");

  await openWrong(t, "/caf%C3-cafe/"); // Half a letter.
  assert.deepEqual(suggestions(), ["Café et thé"]);
});

test("an address that has only such words is taken as it is", async (t) => {
  await openWrong(t, "/posts/index.html");
  assert.equal(searchText(), "posts");
  assert.deepEqual(suggestions(), ["Getting Started with Hugo", "Ridge regression by hand"]);
  assert.equal(status(), "Found 2 suggested pages");
});

test("the best match comes first, and five are enough", async (t) => {
  const others = [1, 2, 3, 4, 5, 6].map((number) => row(`Ridge walk ${number}`, `/posts/walk-${number}/`));
  await openWrong(t, "/ridge/", { rows: [...others, row("Ridge", "/posts/ridge/")] });
  assert.equal(suggestions()[0], "Ridge");
  assert.equal(suggestions().length, 5);
});

test("a search that the reader has typed stays", async (t) => {
  await openWrong(t, "/ridge/", { typed: "kernel" });
  assert.equal(searchText(), "kernel");
  assert.deepEqual(suggestions(), ["Ridge regression by hand"]);
});

test("the folder that a site is in is not a word to look for", async (t) => {
  const rows = [
    row("My project", "/project/posts/project/"),
    row("Ridge regression by hand", "/project/posts/ridge-regression/"),
  ];
  const files = await openWrong(t, "/project/ridge/", { rows, index: "/project/index.json" });
  assert.deepEqual(files, ["https://example.com/project/index.json"]);
  assert.equal(searchText(), "ridge");
  assert.deepEqual(suggestions(), ["Ridge regression by hand"]);
});

test("only pages of this site are suggested", async (t) => {
  const rows = [row("Ridge", "https://other.example/ridge/"), row("Ridge", "javascript:alert('ridge')")];
  await openWrong(t, "/ridge/", { rows });
  assert.deepEqual(suggestions(), []);
  assert.equal(isHidden(), true);
});

test("nothing is shown when no page fits or the index cannot be read, and the words are still in the field", async (t) => {
  for (const site of [{ rows: [] }, { rows: { error: "none" } }, { status: 500 }, { rows: ROWS.slice(2) }]) {
    await openWrong(t, "/ridge/", site);
    assert.equal(isHidden(), true, JSON.stringify(site));
    assert.equal(status(), "");
    assert.equal(searchText(), "ridge");
  }
  assert.deepEqual(await openWrong(t, "/"), [], "The start page has no words to look for");
});
