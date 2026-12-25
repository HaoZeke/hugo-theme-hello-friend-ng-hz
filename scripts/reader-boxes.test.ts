// Which boxes of a chapter are higher than a page of the reader, and go on in the next column.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { measureBoxes, movePartedBoxes } from "../assets/js/lib/reader/boxes.ts";
import { find, openPage } from "./test-support/page.ts";

/** How many lines a column has, and how far it is from one column to the next. */
const LINES = 10;
const STEP = 320;

/** What the styles of the reader say about these boxes. A quote with a list in it need not be whole. */
const STYLES = `
  figure:not([data-whole="no"]), blockquote:not([data-whole="no"], .long) { break-inside: avoid; }
  [data-whole="next"] { break-before: column; }
`;

/** Something in a chapter that is so many lines high. A column can end after each of them. */
const lines = (count: number): string => `<p data-lines="${count}"></p>`;

interface Columns {
  /** The columns that have a part of an element. */
  of(name: string): number[];
  /**
   * Measures the boxes, and returns what each one that is not simply whole says about itself then. This can
   * change something above them in between, as the headings do.
   */
  measure(change?: () => void): string[];
}

/**
 * Sets a chapter in columns. A box that has to be whole begins the next column when this one has no room for
 * it, unless it is higher than a column. One that is "late" stays where it is while the browser does not know
 * how high it is, as in Safari. The browser learns that when the box begins a column, and has to learn it again
 * when something moves the box to another line.
 */
function openColumns(t: TestContext, markup: string): Columns {
  openPage(t, `<style>${STYLES}</style><article>${markup}</article>`);
  const article = find("article");
  const heightOf = (box: Element): number =>
    [...box.querySelectorAll<HTMLElement>("[data-lines]")].reduce((sum, { dataset }) => sum + Number(dataset.lines), 0);
  const known = new Map<Element, string>();

  /** The column of every line. */
  const layOut = (): Map<Element, number[]> => {
    const columns = new Map<Element, number[]>();
    let line = 0;
    for (const element of article.querySelectorAll<HTMLElement>("figure, blockquote, [data-lines]")) {
      if (element.dataset.lines) {
        const own = Array.from({ length: Number(element.dataset.lines) }, () => Math.floor(line++ / LINES));
        columns.set(element, own);
        continue;
      }
      const height = heightOf(element);
      const free = LINES - (line % LINES);
      const { breakBefore, breakInside } = getComputedStyle(element);
      const place = `${height} lines from line ${line}`;
      if (breakBefore === "column") known.set(element, place);
      const isKnown = !element.matches(".late") || known.get(element) === place;
      const hasNoRoom = breakInside === "avoid" && isKnown && height <= LINES && height > free;
      if (free < LINES && (breakBefore === "column" || hasNoRoom)) line += free;
    }
    return columns;
  };
  const columnsOf = (element: Element): number[] => {
    const own = [...layOut()].filter(([part]) => element.contains(part));
    return [...new Set(own.flatMap(([, columns]) => columns))];
  };
  Object.assign(Element.prototype, {
    getClientRects(this: Element) {
      return columnsOf(this).map((column) => new DOMRect(column * STEP, 0, 300, 20));
    },
  });
  Object.assign(Range.prototype, {
    getClientRects(this: Range) {
      return (this.startContainer as Element).getClientRects();
    },
  });

  return {
    of: (name) => columnsOf(find(name)),
    measure(change = () => {}) {
      const measureOnce = (): number[][] => {
        measureBoxes(article);
        change();
        movePartedBoxes(article);
        return [...article.querySelectorAll("*")].map(columnsOf);
      };
      const columns = measureOnce();
      const marked = [...article.querySelectorAll<HTMLElement>("[data-whole]")];
      const marks = marked.map(({ localName, dataset }) => `${localName}: ${dataset.whole}`);
      assert.deepEqual(measureOnce(), columns, "nothing moves when the pages are counted again");
      return marks;
    },
  };
}

test("a box that is higher than a page goes on in the next column, until it is lower again", (t) => {
  const columns = openColumns(t, `${lines(6)}<figure>${lines(12)}</figure>`);
  const measureWith = (height: number): string[] => {
    find("figure > p").dataset.lines = String(height);
    return columns.measure();
  };
  assert.deepEqual(measureWith(12), ["figure: no"]);
  assert.deepEqual(columns.of("figure"), [0, 1]);
  assert.deepEqual(measureWith(10), []);
  assert.deepEqual(columns.of("figure"), [1], "a column has room for it");
  assert.deepEqual(measureWith(11), ["figure: no"]);
  assert.deepEqual(measureWith(4), []);
  assert.deepEqual(columns.of("figure"), [0]);
});

test("a box that the browser has parted although a page has room for it is whole then", (t) => {
  const columns = openColumns(t, `${lines(6)}<figure class="late">${lines(5)}</figure>`);
  assert.deepEqual(columns.of("figure"), [0, 1]);
  assert.deepEqual(columns.measure(), []);
  assert.deepEqual(columns.of("figure"), [1]);
});

test("a box begins the next column when the browser parts it again after something above it has moved it", (t) => {
  const columns = openColumns(t, `${lines(5)}<figure class="late">${lines(6)}</figure>`);
  const keepMore = (): void => {
    find("article > p").dataset.lines = "6";
  };
  assert.deepEqual(columns.measure(keepMore), ["figure: next"]);
  assert.deepEqual(columns.of("figure"), [1]);

  const boxes = `<figure class="late">${lines(6)}</figure><blockquote class="late">${lines(5)}</blockquote>`;
  const two = openColumns(t, `${lines(5)}${boxes}`);
  assert.deepEqual(two.of("blockquote"), [1], "the figure has not moved it yet");
  assert.deepEqual(two.measure(), ["blockquote: next"]);
  assert.deepEqual([two.of("figure"), two.of("blockquote")], [[1], [2]]);
});

test("a box in a fold is measured when the fold opens", (t) => {
  const fold = `<details><summary></summary><div><figure>${lines(12)}</figure></div></details>`;
  const columns = openColumns(t, `${lines(6)}${fold}`);
  assert.deepEqual(columns.measure(), []);
  find<HTMLDetailsElement>("details").open = true;
  assert.deepEqual(columns.measure(), ["figure: no"]);
});

test("a box within another one is measured together with it", (t) => {
  const quoteWith = (...inner: string[]): Columns =>
    openColumns(t, `${lines(6)}<blockquote>${inner.join("")}</blockquote>`);
  const low = quoteWith(lines(8), `<figure>${lines(3)}</figure>`);
  assert.deepEqual(low.measure(), ["blockquote: no"]);
  assert.deepEqual(low.of("figure"), [1]);
  const high = quoteWith(lines(2), `<figure>${lines(12)}</figure>`);
  assert.deepEqual(high.measure(), ["blockquote: no", "figure: no"]);
});

test("a box that need not be whole is left alone", (t) => {
  const columns = openColumns(t, `${lines(6)}<blockquote class="long">${lines(12)}</blockquote>`);
  assert.deepEqual(columns.measure(), []);
  assert.deepEqual(columns.of("blockquote"), [0, 1]);
});
