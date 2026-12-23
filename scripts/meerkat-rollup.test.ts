// The lists of projects and repositories, with the markup that the partials write.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import {
  type TestPage,
  choose,
  click,
  comeBack,
  expectElement,
  find,
  openPage,
  press,
  textsOf,
  type,
} from "./test-support/page.ts";

const PROJECTS = `
  <section id="projects" data-meerkat-rollup>
    <div data-meerkat-controls hidden>
      <input type="search" data-meerkat-filter>
      <select data-meerkat-sort>
        <option value="downloads" selected>Downloads</option>
        <option value="views">30d views</option>
        <option value="name">Name (A–Z)</option>
      </select>
      <span data-meerkat-count></span>
      <button data-meerkat-cat="" data-meerkat-cat-label="All">All 3</button>
      <button data-meerkat-cat="python" data-meerkat-cat-label="Python">Python 2</button>
      <button data-meerkat-cat="rust" data-meerkat-cat-label="Rust">Rust 1</button>
    </div>
    <div data-meerkat-empty hidden>
      <p data-meerkat-empty-msg></p>
      <button data-meerkat-clear>Clear filters</button>
    </div>
    <ul data-meerkat-list>
      <li data-meerkat-item data-name="plots" data-category="python" data-search="plots python figures"
        data-downloads="900" data-views="10"><a href="/plots/">plots</a></li>
      <li data-meerkat-item data-name="files" data-category="python" data-search="files python parser"
        data-downloads="50" data-views="70"><a href="/files/">files</a></li>
      <li data-meerkat-item data-name="engine" data-category="rust" data-search="engine rust potentials"
        data-downloads="20"><a href="/engine/">engine</a></li>
    </ul>
  </section>`;

const REPOSITORIES = `
  <section id="repositories" data-meerkat-rollup data-meerkat-embedded="1" data-item-noun="repositories">
    <div data-meerkat-controls hidden>
      <input type="search" data-meerkat-filter>
      <select data-meerkat-sort>
        <option value="prs">Merged PRs</option>
        <option value="reviews">Reviewed PRs</option>
      </select>
      <span data-meerkat-count></span>
      <button data-meerkat-cat="" data-meerkat-cat-label="All">All 2</button>
      <button data-meerkat-cat="contributor" data-meerkat-cat-label="Contributor">Contributor 1</button>
    </div>
    <div data-meerkat-empty hidden>
      <p data-meerkat-empty-msg></p>
      <button data-meerkat-clear>Clear filters</button>
    </div>
    <ul data-meerkat-list>
      <li data-meerkat-item data-name="arrays" data-category="maintainer" data-search="arrays maintainer"
        data-prs="36" data-reviews="12"><a href="/arrays/">arrays</a></li>
      <li data-meerkat-item data-name="tensors" data-category="contributor" data-search="tensors contributor"
        data-prs="19" data-reviews="80"><a href="/tensors/">tensors</a></li>
    </ul>
  </section>`;

/** Opens the lists. The timers stand still until a test moves them. */
async function openStats(t: TestContext, query = "", markup = PROJECTS): Promise<TestPage> {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const page = openPage(t, markup, `https://example.com/stats/${query}`);
  await page.run("meerkat-rollup.ts");
  return page;
}

function partsOf(id: string) {
  const part = <Kind extends HTMLElement>(name: string) => find<Kind>(`#${id} [data-meerkat-${name}]`);
  return {
    controls: part("controls"),
    filter: part<HTMLInputElement>("filter"),
    sort: part<HTMLSelectElement>("sort"),
    count: part("count"),
    empty: part("empty"),
    emptyMessage: part("empty-msg"),
    category: (name: string) => part(`cat="${name}"`),
    /** The names of the items that are shown, in order. */
    shown: () => textsOf(`#${id} li:not([hidden])`),
  };
}

function isPressed(button: HTMLElement): boolean {
  return button.getAttribute("aria-pressed") === "true";
}

test("the address says what is shown, and follows what the reader changes", async (t) => {
  await openStats(t, "?cat=python&sort=views");
  const { controls, filter, sort, count, category, shown } = partsOf("projects");
  assert.equal(controls.hidden, false);
  assert.deepEqual(shown(), ["files", "plots"]);
  assert.equal(count.textContent, "2 of 3 projects");
  assert.equal(sort.value, "views");
  assert.equal(isPressed(category("python")), true);
  assert.equal(isPressed(category("")), false);

  // A second click on a category leads back to all of them. An item without a number is last.
  click(category("python"));
  assert.equal(isPressed(category("")), true);
  assert.deepEqual(shown(), ["files", "plots", "engine"]);
  t.mock.timers.tick(250);
  assert.equal(count.textContent, "3 projects · sorted by 30d views");
  assert.equal(location.search, "?sort=views");

  choose(sort, "downloads");
  assert.deepEqual(shown(), ["plots", "files", "engine"]);
  assert.equal(location.search, "");

  choose(sort, "name");
  assert.deepEqual(shown(), ["engine", "files", "plots"]);
  type(filter, " python ");
  assert.deepEqual(shown(), ["files", "plots"]);
  assert.equal(location.search, "?sort=name&q=python");
});

test("a link that was written by hand works, whatever its case is", async (t) => {
  await openStats(t, "?cat=Python&sort=%20Views");
  const { sort, shown } = partsOf("projects");
  assert.equal(sort.value, "views");
  assert.deepEqual(shown(), ["files", "plots"]);
});

test("names in the address that the list does not have are ignored", async (t) => {
  await openStats(t, "?cat=cobol&sort=stars");
  const { sort, category, shown } = partsOf("projects");
  assert.equal(isPressed(category("")), true);
  assert.equal(sort.value, "downloads");
  assert.deepEqual(shown(), ["plots", "files", "engine"]);
});

test("an item has to match every word, and one button brings everything back", async (t) => {
  await openStats(t);
  const { filter, empty, emptyMessage, shown } = partsOf("projects");
  type(filter, "RUST potential");
  assert.deepEqual(shown(), ["engine"]);
  assert.equal(empty.hidden, true);
  type(filter, "rust figures");
  assert.deepEqual(shown(), []);
  assert.equal(empty.hidden, false);
  assert.equal(emptyMessage.textContent, "No projects match “rust figures”.");

  click(find("[data-meerkat-clear]"));
  assert.equal(filter.value, "");
  expectElement(document.activeElement, filter);
  assert.equal(empty.hidden, true);
  assert.equal(shown().length, 3);
});

test("a list says what the reader has changed, and when all of it is back", async (t) => {
  await openStats(t);
  const { filter, sort, count } = partsOf("projects");
  assert.equal(count.textContent, "");
  choose(sort, "name");
  t.mock.timers.tick(250);
  assert.equal(count.textContent, "3 projects · sorted by Name (A–Z)");
  choose(sort, "downloads");
  t.mock.timers.tick(250);
  assert.equal(count.textContent, "");

  type(filter, "python");
  t.mock.timers.tick(250);
  assert.equal(count.textContent, "2 of 3 projects");
  press(filter, "Escape");
  t.mock.timers.tick(250);
  assert.equal(count.textContent, "3 projects");
});

test("Escape clears the text first, and then the category", async (t) => {
  await openStats(t);
  const { filter, category } = partsOf("projects");
  click(category("rust"));
  type(filter, "engine");
  assert.equal(press(filter, "Escape").defaultPrevented, true);
  assert.equal(filter.value, "");
  assert.equal(isPressed(category("rust")), true);
  assert.equal(press(filter, "Escape").defaultPrevented, true);
  assert.equal(isPressed(category("")), true);
  assert.equal(press(filter, "Escape").defaultPrevented, false);
});

test("the down arrow leads from the filter to the first item that is shown", async (t) => {
  await openStats(t);
  const { filter } = partsOf("projects");
  type(filter, "rust");
  assert.equal(press(filter, "ArrowDown").defaultPrevented, true);
  assert.equal(document.activeElement?.textContent, "engine");
  type(filter, "zzz");
  assert.equal(press(filter, "ArrowDown").defaultPrevented, false);
});

test("a list inside another one works, and leaves the address to that one", async (t) => {
  await openStats(t, "?sort=name", PROJECTS + REPOSITORIES);
  const projects = partsOf("projects");
  const repositories = partsOf("repositories");
  assert.deepEqual(projects.shown(), ["engine", "files", "plots"]);
  assert.deepEqual(repositories.shown(), ["arrays", "tensors"]);

  choose(repositories.sort, "reviews");
  assert.deepEqual(repositories.shown(), ["tensors", "arrays"]);
  t.mock.timers.tick(250);
  assert.equal(repositories.count.textContent, "2 repositories · sorted by Reviewed PRs");
  click(repositories.category("contributor"));
  assert.deepEqual(repositories.shown(), ["tensors"]);
  type(repositories.filter, "arrays");
  assert.equal(repositories.emptyMessage.textContent, "No repositories in “Contributor” match “arrays”.");
  assert.equal(projects.shown().length, 3);
  assert.equal(location.search, "?sort=name");
});

test("two lists of the same rank both leave the address alone", async (t) => {
  await openStats(t, "?q=rust", PROJECTS + REPOSITORIES.replace('data-meerkat-embedded="1"', ""));
  const { filter, shown } = partsOf("projects");
  assert.equal(filter.value, "");
  type(filter, "python");
  assert.deepEqual(shown(), ["plots", "files"]);
  assert.equal(location.search, "?q=rust");
});

test("a page that comes back shows what its address says, even when the browser emptied the field", async (t) => {
  await openStats(t, "?q=rust");
  const { filter, shown } = partsOf("projects");
  filter.value = "";
  comeBack();
  assert.equal(filter.value, "rust");
  assert.deepEqual(shown(), ["engine"]);
});

test("text that the browser has restored counts, and not the text in the address", async (t) => {
  const restored = PROJECTS.replace("data-meerkat-filter", 'data-meerkat-filter value="plots"');
  await openStats(t, "?q=rust", restored);
  assert.deepEqual(partsOf("projects").shown(), ["plots"]);
});

test("a list that lacks a part stays as it was written", async (t) => {
  await openStats(t, "?q=rust", PROJECTS.replace("data-meerkat-clear", ""));
  const { controls, shown } = partsOf("projects");
  assert.equal(controls.hidden, true);
  assert.equal(shown().length, 3);
});

test("a page can load the script twice", async (t) => {
  const page = await openStats(t);
  await page.run("meerkat-rollup.ts");
  const { category, shown } = partsOf("projects");
  click(category("rust"));
  assert.deepEqual(shown(), ["engine"]);
});
