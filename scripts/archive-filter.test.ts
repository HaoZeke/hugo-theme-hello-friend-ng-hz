// The filter of an archive, with the markup of archive-filter.html and archive-year.html.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { click, comeBack, find, openPage, press, textsOf, type } from "./test-support/page.ts";

const ARCHIVE = `
  <main class="posts">
    <div class="archive-filter" hidden data-archive-filter>
      <div class="archive-filter__chips" role="group">
        <button data-filter-kind="all" aria-pressed="true">All</button>
        <button data-filter-kind="code" aria-pressed="false">With code</button>
        <button data-filter-kind="series" aria-pressed="false">In a series</button>
      </div>
      <input type="search" data-archive-filter-input>
      <span data-archive-filter-status data-msg-no-matches="No matches"
        data-msg-showing="Showing {visible} of {total}" data-msg-all="Showing all {total} entries"></span>
    </div>
    <p data-archive-filter-empty hidden>No matching entries on this page.</p>
    <section class="archive-year">
      <h2>2026 <span class="archive-year__count" data-year-total="2">(2)</span></h2>
      <ul class="archive-list" role="list">
        <li class="archive-entry" data-has-code="true" data-in-series="true" data-filter-text="zig from python zig ffi">
          <a class="archive-title" href="/posts/zig/">Zig from Python</a>
          <a class="archive-source" href="/posts/zig/#article-code">Code</a></li>
        <li class="archive-entry" data-filter-text="notes on tea personal">
          <a class="archive-title" href="/posts/tea/">Notes on tea</a></li>
      </ul>
    </section>
    <section class="archive-year">
      <h2>2025 <span class="archive-year__count" data-year-total="1">(1)</span></h2>
      <ul class="archive-list" role="list">
        <li class="archive-entry" data-has-code="true" data-filter-text="python packaging python tools">
          <a class="archive-title" href="/posts/packaging/">Python packaging</a></li>
      </ul>
    </section>
  </main>`;

/** Opens the archive. The timers stand still until a test moves them. */
async function openArchive(t: TestContext, markup = ARCHIVE) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await openPage(t, markup, "https://example.com/posts/").run("archive-filter.ts");
  return {
    input: find<HTMLInputElement>("[data-archive-filter-input]"),
    status: find("[data-archive-filter-status]"),
    button: (kind: string) => find(`[data-filter-kind="${kind}"]`),
    shown: () => textsOf(".archive-year:not([hidden]) .archive-entry:not([hidden]) .archive-title"),
    counts: () => textsOf(".archive-year:not([hidden]) .archive-year__count"),
  };
}

test("an archive is complete until the reader filters it", async (t) => {
  const { status, shown, counts } = await openArchive(t);
  assert.equal(find("[data-archive-filter]").hidden, false);
  assert.deepEqual(shown(), ["Zig from Python", "Notes on tea", "Python packaging"]);
  assert.deepEqual(counts(), ["(2)", "(1)"]);
  t.mock.timers.tick(1000);
  assert.equal(status.textContent, "");
});

test("every word has to be in the title or the topics of an entry", async (t) => {
  const { input, shown, counts } = await openArchive(t);
  type(input, " Python ZIG");
  assert.deepEqual(shown(), ["Zig from Python"]);
  assert.deepEqual(counts(), ["(1/2)"]);
  type(input, "tools");
  assert.deepEqual(shown(), ["Python packaging"]);
  assert.deepEqual(counts(), ["(1/1)"]);

  assert.equal(press(input, "Escape").defaultPrevented, true);
  assert.equal(input.value, "");
  assert.deepEqual(shown(), ["Zig from Python", "Notes on tea", "Python packaging"]);
  assert.deepEqual(counts(), ["(2)", "(1)"]);
});

test("a button shows the entries of one kind", async (t) => {
  const { input, button, shown } = await openArchive(t);
  click(button("code"));
  assert.deepEqual(shown(), ["Zig from Python", "Python packaging"]);
  assert.deepEqual(textsOf('[aria-pressed="true"]'), ["With code"]);
  type(input, "zig");
  assert.deepEqual(shown(), ["Zig from Python"]);

  click(button("series"));
  type(input, "");
  assert.deepEqual(shown(), ["Zig from Python"]);
  click(button("all"));
  assert.equal(shown().length, 3);
  assert.deepEqual(textsOf('[aria-pressed="true"]'), ["All"]);
});

test("an archive without a match says so", async (t) => {
  const { input, shown } = await openArchive(t);
  type(input, "cobol");
  assert.deepEqual(shown(), []);
  assert.equal(find("[data-archive-filter-empty]").hidden, false);
  type(input, "tea");
  assert.equal(find("[data-archive-filter-empty]").hidden, true);
});

test("the result is told when the reader pauses", async (t) => {
  const { input, status, button } = await openArchive(t);
  type(input, "py");
  t.mock.timers.tick(249);
  type(input, "python");
  t.mock.timers.tick(249);
  assert.equal(status.textContent, "");
  t.mock.timers.tick(1);
  assert.equal(status.textContent, "Showing 2 of 3");

  type(input, "cobol");
  t.mock.timers.tick(250);
  assert.equal(status.textContent, "No matches");
  type(input, "");
  t.mock.timers.tick(250);
  assert.equal(status.textContent, "Showing all 3 entries");
  click(button("code"));
  t.mock.timers.tick(250);
  assert.equal(status.textContent, "Showing 2 of 3");
});

test("the down arrow leads to the first entry that is shown", async (t) => {
  const { input } = await openArchive(t);
  type(input, "packaging");
  assert.equal(press(input, "ArrowDown").defaultPrevented, true);
  assert.equal(document.activeElement?.textContent, "Python packaging");
});

test("the list follows the field when the reader comes back", async (t) => {
  const { input, status, shown } = await openArchive(t);
  type(input, "tea");
  t.mock.timers.tick(250);
  input.value = "";
  comeBack();
  assert.equal(shown().length, 3);
  assert.equal(status.textContent, "Showing all 3 entries");
});

test("an archive of several pages has no filter", async (t) => {
  await openArchive(t, ARCHIVE.replace("</main>", '<nav class="navPagi"><a href="/posts/page/2/">2</a></nav></main>'));
  assert.equal(find("[data-archive-filter]").hidden, true);
});
