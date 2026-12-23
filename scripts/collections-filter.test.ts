// The lists of series and categories, with the markup of collections.html. What they share
// with the other sorted lists is tested in meerkat-rollup.test.ts.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { choose, find, openPage, press, textsOf, type } from "./test-support/page.ts";

const SERIES = `
  <main data-collections-root>
    <div data-collections-controls data-plural="series" hidden>
      <input type="search" data-collections-filter>
      <select data-collections-sort>
        <option value="recent" selected>Latest updated</option>
        <option value="entries">Most entries</option>
        <option value="reading">Longest read</option>
        <option value="alpha">A–Z</option>
      </select>
      <span data-collections-count></span>
    </div>
    <div data-collections-empty hidden>
      <p data-collections-empty-msg></p>
      <button data-collections-clear>Clear filter</button>
    </div>
    <ul data-collections-list>
      <li data-collections-item data-title="zig" data-search="zig build systems"
        data-count="2" data-minutes="14" data-updated="1700000300"><a href="/series/zig/">Zig</a></li>
      <li data-collections-item data-title="fortran" data-search="fortran python bindings"
        data-count="6" data-minutes="45" data-updated="1700000200"><a href="/series/fortran/">Fortran</a></li>
      <li data-collections-item data-title="bayes" data-search="bayes chemistry"
        data-count="4" data-minutes="70" data-updated="1700000200"><a href="/series/bayes/">Bayes</a></li>
      <li data-collections-item data-title="notes" data-search="notes"
        data-count="4" data-minutes="0" data-updated="0"><a href="/series/notes/">Notes</a></li>
    </ul>
  </main>`;

/** Opens the list. The timers stand still until a test moves them. */
async function openSeries(t: TestContext, { query = "", markup = SERIES } = {}) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await openPage(t, markup, `https://example.com/series/${query}`).run("collections-filter.ts");
  return {
    filter: find<HTMLInputElement>("[data-collections-filter]"),
    sort: find<HTMLSelectElement>("[data-collections-sort]"),
    count: find("[data-collections-count]"),
    shown: () => textsOf("li:not([hidden])"),
  };
}

test("series keep the order of the page until the reader chooses another", async (t) => {
  const { sort, count, shown } = await openSeries(t);
  assert.equal(find("[data-collections-controls]").hidden, false);
  assert.equal(count.textContent, "4 series");
  assert.deepEqual(shown(), ["Zig", "Fortran", "Bayes", "Notes"]);

  // Series that are equal go by their title, or by their number of entries first.
  choose(sort, "entries");
  assert.deepEqual(shown(), ["Fortran", "Bayes", "Notes", "Zig"]);
  t.mock.timers.tick(250);
  assert.equal(count.textContent, "4 series · Most entries");
  choose(sort, "reading");
  assert.deepEqual(shown(), ["Bayes", "Fortran", "Zig", "Notes"]);
  choose(sort, "alpha");
  assert.deepEqual(shown(), ["Bayes", "Fortran", "Notes", "Zig"]);
  assert.equal(location.search, "?sort=alpha");

  choose(sort, "recent");
  assert.deepEqual(shown(), ["Zig", "Fortran", "Bayes", "Notes"]);
  t.mock.timers.tick(250);
  assert.equal(count.textContent, "4 series");
  assert.equal(location.search, "");
});

test("the number of matches is told when the reader pauses", async (t) => {
  const { filter, count } = await openSeries(t);
  type(filter, "b");
  t.mock.timers.tick(249);
  type(filter, "bayes");
  t.mock.timers.tick(249);
  assert.equal(count.textContent, "4 series");
  t.mock.timers.tick(1);
  assert.equal(count.textContent, "1 of 4 series");
  press(filter, "Escape");
  t.mock.timers.tick(250);
  assert.equal(count.textContent, "4 series");
});

test("the address keeps the query and the order", async (t) => {
  const { filter, sort, count, shown } = await openSeries(t, { query: "?sort=entries&q=python" });
  assert.equal(filter.value, "python");
  assert.equal(sort.value, "entries");
  assert.deepEqual(shown(), ["Fortran"]);
  assert.equal(count.textContent, "1 of 4 series");

  press(filter, "Escape");
  assert.equal(location.search, "?sort=entries");
  assert.equal(press(filter, "ArrowDown").defaultPrevented, true);
  assert.equal(document.activeElement?.textContent, "Fortran");
});

test("the list changes only its own parameters in the address", async (t) => {
  const { filter } = await openSeries(t, { query: "?cat=1" });
  type(filter, "zig");
  assert.equal(location.search, "?cat=1&q=zig");
});

test("a list of categories goes by their titles, and says what it lists", async (t) => {
  const markup = SERIES.replace('data-plural="series"', 'data-plural="categories"')
    .replace('value="recent" selected', 'value="recent"')
    .replace('value="alpha"', 'value="alpha" selected');
  const { filter, sort, count, shown } = await openSeries(t, { markup });
  assert.equal(count.textContent, "4 categories");
  choose(sort, "recent");
  assert.deepEqual(shown(), ["Zig", "Bayes", "Fortran", "Notes"]);
  type(filter, "cobol");
  t.mock.timers.tick(250);
  assert.equal(count.textContent, "No matching categories");
  assert.equal(find("[data-collections-empty-msg]").textContent, "No categories match “cobol”.");
});
