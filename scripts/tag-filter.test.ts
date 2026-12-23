// The page of all tags, with the markup of layouts/tags/list.html.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { choose, click, comeBack, expectElement, find, openPage, press, textsOf, type } from "./test-support/page.ts";

interface Tag {
  term: string;
  name: string;
  count: number;
}

const LETTERS: Record<string, Tag[]> = {
  C: [{ term: "cpp", name: "C++", count: 4 }],
  F: [
    { term: "f2py", name: "f2py", count: 12 },
    { term: "fortran", name: "Fortran", count: 12 },
  ],
  N: [{ term: "nix", name: "Nix", count: 2 }],
  P: [{ term: "python-fortran", name: "Python &amp; Fortran", count: 6 }],
};

const item = ({ term, name, count }: Tag): string => `
  <li data-count="${count}" data-name="${name.toLowerCase()}"><a href="/tags/${term}/" data-tag="${term}">
    <span>${name}</span><span class="topic-count">${count}</span></a></li>`;

const PAGE = `
  <main class="posts topics">
    <nav class="topic-picks" data-tag-browse><a href="/tags/nix/">Nix</a></nav>
    <div class="topic-filter" hidden>
      <input id="tag-query" type="search">
      <select id="tag-sort">
        <option value="alpha" selected>A–Z</option>
        <option value="count">Most entries</option>
      </select>
      <span role="status" id="tag-count"></span>
    </div>
    <div class="topic-empty" id="tag-empty" hidden>
      <p id="tag-empty-msg"></p>
      <button type="button" id="tag-clear">Clear filter</button>
    </div>
    <nav class="topic-jump" data-tag-browse><a href="#letter-c">C</a></nav>
    <ul id="tag-ranked" class="topic-ranked" role="list" hidden></ul>
    <div id="tag-list">${Object.entries(LETTERS)
      .map(([letter, tags]) => `<section><h2>${letter}</h2><ul role="list">${tags.map(item).join("")}</ul></section>`)
      .join("")}
    </div>
  </main>`;

/** Opens the page. The timers stand still until a test moves them. */
async function openTags(t: TestContext, query = "") {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await openPage(t, PAGE, `https://example.com/tags/${query}`).run("tag-filter.ts");
  return {
    input: find<HTMLInputElement>("#tag-query"),
    sort: find<HTMLSelectElement>("#tag-sort"),
    status: find("#tag-count"),
    shown: () => textsOf("#tag-ranked:not([hidden]) li:not([hidden]) > a > :first-child, "
      + "#tag-list:not([hidden]) section:not([hidden]) li:not([hidden]) > a > :first-child"),
    letters: () => textsOf("#tag-list:not([hidden]) section:not([hidden]) h2"),
    shortcuts: () => textsOf("[data-tag-browse]:not([hidden])"),
  };
}

test("the page of tags is complete until the reader filters it", async (t) => {
  const { status, shown, letters, shortcuts } = await openTags(t);
  assert.equal(find(".topic-filter").hidden, false);
  assert.deepEqual(shown(), ["C++", "f2py", "Fortran", "Nix", "Python & Fortran"]);
  assert.deepEqual(letters(), ["C", "F", "N", "P"]);
  assert.deepEqual(shortcuts(), ["Nix", "C"]);
  assert.equal(find("#tag-empty").hidden, true);
  assert.equal(status.textContent, "");
});

test("the address names the tags to show", async (t) => {
  const { input, status, shown, letters, shortcuts } = await openTags(t, "?q=c%2B%2B");
  assert.equal(input.value, "c++");
  assert.deepEqual(shown(), ["C++"]);
  assert.deepEqual(letters(), ["C"]);
  assert.deepEqual(shortcuts(), []);
  assert.equal(status.textContent, "1 matching tag");

  assert.equal(press(input, "ArrowDown").defaultPrevented, true);
  assert.equal(document.activeElement?.getAttribute("href"), "/tags/cpp/");
});

test("a tag is found by its name and by the term that posts use", async (t) => {
  const { input, shown } = await openTags(t);
  type(input, "CPP");
  assert.deepEqual(shown(), ["C++"]);
  assert.equal(location.search, "?q=CPP");
  type(input, "fortran python");
  assert.deepEqual(shown(), ["Python & Fortran"]);
});

test("the reader can clear a filter that finds nothing", async (t) => {
  const { input, shown, shortcuts } = await openTags(t);
  type(input, "cobol");
  assert.deepEqual(shown(), []);
  assert.equal(find("#tag-empty").hidden, false);
  assert.equal(find("#tag-empty-msg").textContent, "No tags match “cobol”.");
  assert.equal(location.search, "?q=cobol");

  click(find("#tag-clear"));
  assert.equal(input.value, "");
  expectElement(document.activeElement, input);
  assert.equal(shown().length, 5);
  assert.equal(shortcuts().length, 2);
  assert.equal(find("#tag-empty").hidden, true);
  assert.equal(location.search, "");

  type(input, "nix");
  assert.equal(press(input, "Escape").defaultPrevented, true);
  assert.equal(shown().length, 5);
  assert.equal(location.search, "");
});

test("tags can be sorted by their number of entries", async (t) => {
  const { input, sort, status, shown, letters, shortcuts } = await openTags(t, "?sort=count");
  assert.equal(sort.value, "count");
  assert.deepEqual(shown(), ["f2py", "Fortran", "Python & Fortran", "C++", "Nix"]);
  assert.deepEqual(letters(), []);
  assert.deepEqual(shortcuts(), ["Nix"]);
  assert.equal(status.textContent, "Sorted by most entries");
  press(input, "ArrowDown");
  assert.equal(document.activeElement?.getAttribute("href"), "/tags/f2py/");

  type(input, "f");
  assert.deepEqual(shown(), ["f2py", "Fortran", "Python & Fortran"]);
  assert.equal(location.search, "?sort=count&q=f");
  type(input, "cobol");
  assert.equal(find("#tag-ranked").hidden, true);

  type(input, "fortran");
  choose(sort, "alpha");
  assert.deepEqual(shown(), ["Fortran", "Python & Fortran"]);
  assert.deepEqual(letters(), ["F", "P"]);
  assert.equal(location.search, "?q=fortran");
  press(input, "Escape");
  assert.deepEqual(shown(), ["C++", "f2py", "Fortran", "Nix", "Python & Fortran"]);
});

test("the number of matches is told when the reader pauses", async (t) => {
  const { input, sort, status } = await openTags(t);
  const expectSoon = (message: string): void => {
    const before = status.textContent;
    t.mock.timers.tick(249);
    assert.equal(status.textContent, before);
    t.mock.timers.tick(1);
    assert.equal(status.textContent, message);
  };
  type(input, "f");
  expectSoon("3 matching tags");
  type(input, "cobol");
  expectSoon("No matching tags");
  type(input, "");
  expectSoon("Showing all 5 tags");
  choose(sort, "count");
  expectSoon("Sorted by most entries");
});

test("a page that comes back shows what its address says", async (t) => {
  const { input, status, shown } = await openTags(t);
  type(input, "nix");
  input.value = ""; // Some browsers empty a field that asks for no autocomplete.
  comeBack();
  assert.equal(input.value, "nix");
  assert.deepEqual(shown(), ["Nix"]);
  assert.equal(status.textContent, "1 matching tag");
});
