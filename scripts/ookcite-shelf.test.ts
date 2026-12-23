// The reading lists, with the markup of ookcite-reading-list.html. What they share with the
// other sorted lists is tested in meerkat-rollup.test.ts.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { choose, comeBack, find, openPage, textsOf, type } from "./test-support/page.ts";

const readingList = (id: string): string => `
  <section id="${id}" data-ook-shelf>
    <div data-ook-shelf-controls hidden>
      <input type="search" data-ook-shelf-filter>
      <select data-ook-shelf-sort>
        <option value="order" selected>Default order</option>
        <option value="year-desc">Newest first</option>
        <option value="year-asc">Oldest first</option>
        <option value="title-asc">Title (A–Z)</option>
      </select>
      <span data-ook-shelf-count></span>
    </div>
    <div data-ook-shelf-empty hidden>
      <p data-ook-shelf-empty-msg></p>
      <button data-ook-shelf-clear>Clear filter</button>
    </div>
    <ol data-ook-shelf-list>
      <li data-ook-shelf-item data-year="2016" data-title="principles" data-search="principles lee 2016">
        <a href="https://example.org/1">Principles</a></li>
      <li data-ook-shelf-item data-year="0" data-title="a draft" data-search="a draft morgan">
        <a href="https://example.org/2">A draft</a></li>
      <li data-ook-shelf-item data-year="2024" data-title="writing" data-search="writing doe 2024 10.1000/3">
        <a href="https://example.org/3">Writing</a></li>
      <li data-ook-shelf-item data-year="2016" data-title="manifesto" data-search="manifesto rivera 2016">
        <a href="https://example.org/4">Manifesto</a></li>
    </ol>
  </section>`;

/** Opens the lists. The timers stand still until a test moves them. */
async function openLists(t: TestContext, ...ids: string[]) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const markup = ids.map(readingList).join("");
  await openPage(t, markup, "https://example.com/reading/?q=lee").run("ookcite-shelf.ts");
  return ids.map((id) => ({
    filter: find<HTMLInputElement>(`#${id} [data-ook-shelf-filter]`),
    sort: find<HTMLSelectElement>(`#${id} [data-ook-shelf-sort]`),
    count: find(`#${id} [data-ook-shelf-count]`),
    shown: () => textsOf(`#${id} li:not([hidden]) a`),
  }));
}

test("works are sorted by year or title, and those without a year go last", async (t) => {
  const [list] = await openLists(t, "list");
  assert.ok(list);
  assert.equal(list.count.textContent, "4 works");
  assert.deepEqual(list.shown(), ["Principles", "A draft", "Writing", "Manifesto"]);

  choose(list.sort, "year-desc");
  assert.deepEqual(list.shown(), ["Writing", "Manifesto", "Principles", "A draft"]);
  t.mock.timers.tick(250);
  assert.equal(list.count.textContent, "4 works · Newest first");
  choose(list.sort, "year-asc");
  assert.deepEqual(list.shown(), ["Manifesto", "Principles", "Writing", "A draft"]);
  choose(list.sort, "title-asc");
  assert.deepEqual(list.shown(), ["A draft", "Manifesto", "Principles", "Writing"]);
  choose(list.sort, "order");
  assert.deepEqual(list.shown(), ["Principles", "A draft", "Writing", "Manifesto"]);
});

test("every list on a page works on its own, and none of them uses the address", async (t) => {
  const [first, second] = await openLists(t, "first", "second");
  assert.ok(first && second);
  assert.equal(first.filter.value, "");
  type(first.filter, "2016 rivera");
  assert.deepEqual(first.shown(), ["Manifesto"]);
  t.mock.timers.tick(250);
  assert.equal(first.count.textContent, "1 of 4 works");
  assert.equal(second.shown().length, 4);
  assert.equal(location.search, "?q=lee");
});

test("a page that comes back shows what the browser left in the field", async (t) => {
  const [list] = await openLists(t, "list");
  assert.ok(list);
  list.filter.value = "rivera";
  comeBack();
  assert.deepEqual(list.shown(), ["Manifesto"]);
  assert.equal(location.search, "?q=lee");
});
