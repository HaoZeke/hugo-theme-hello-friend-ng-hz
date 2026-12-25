// How much below a heading has to stand in the same column of the reader, so that no heading is alone at
// the end of one.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { keepHeadings } from "../assets/js/lib/reader/headings.ts";
import { find, openPage } from "./test-support/page.ts";

/** The height of a line in pixels, how many lines a column has, and from one column to the next one. */
const LINE = 20;
const LINES = 10;
const STEP = 320;
/** How far the letters of a large font reach over their line. */
const OVER = 6;

/** What has a box below its words. */
const HEADINGS = "h2, h3, h4, dt, summary, .code-tabs__label, .table-caption";

/** What the styles of the reader say about these parts of a chapter. */
const STYLES = `
  article * { margin: 0; line-height: ${LINE}px; }
  [data-lines] { display: inline; }
  .whole { display: block; break-inside: avoid; }
`;
/** What they also say about a page of a usual height, and about a very low one. Firefox knows no "orphans". */
const USUAL = `
  article { --kept-lines: 4; orphans: 2; }
  figure { break-inside: avoid; }
`;
const IN_FIREFOX = USUAL.replace("orphans: 2;", "");
const LOW = "article { --kept-lines: 1; orphans: 1; }";

/** A part of a chapter with this name. It is so many lines high, and no column cuts it in two. */
const part = (name: string, lines = 1): string => `<span data-lines="${lines}">${name}</span>`;

/** Words in so many lines. A column can end after each of them. */
const words = (name: string, lines: number): string => part(name).repeat(lines);

/** Something that stands in a column, this far below its top. */
interface Placed {
  element: HTMLElement;
  column: number;
  top: number;
  height: number;
}

/**
 * Sets a chapter in columns. Something "late" also has an empty box in the column before, as it can have
 * in Safari. A heading that "grows" is a line higher while there is a box below its words, as with a margin
 * in it. A column parts a heading that is too high or need not be whole, also from that box, which goes with
 * what follows then, as in Chrome. Code without a header has a bar of two lines above it. Returns a function
 * that keeps the headings, and says which parts each column has then.
 */
function openColumns(t: TestContext, markup: string, styles = USUAL): () => string[] {
  openPage(t, `<style>${STYLES}${styles}</style><article>${markup}</article>`);
  const article = find("article");
  const styleOf = getComputedStyle;
  /** The height of the box below the words of a heading. The styles take it from here. */
  const belowOf = ({ style }: HTMLElement): number => Number.parseFloat(style.getPropertyValue("--below")) || 0;
  const heightOf = ({ dataset }: HTMLElement): number => Number(dataset.lines) * LINE;

  const layOut = (): Placed[] => {
    const placed: Placed[] = [];
    let column = 0;
    let top = 0;
    /** Begins a column when this one has less room. */
    const need = (height: number): void => {
      if (!top || top + height <= LINES * LINE) return;
      column += 1;
      top = 0;
    };
    const elements = [...article.querySelectorAll<HTMLElement>("[data-lines]")];
    for (const [index, element] of elements.entries()) {
      const heading = element.closest<HTMLElement>(HEADINGS);
      const own = [...(heading?.querySelectorAll<HTMLElement>("[data-lines]") ?? [])];
      const below = heading ? belowOf(heading) : 0;
      const more = below && heading?.matches(".grows") ? LINE : 0;
      const whole = own.reduce((sum, each) => sum + heightOf(each), below + more);
      const isKept = heading && heading.style.getPropertyValue("--inside") !== "auto" && whole <= LINES * LINE;
      const height = heightOf(element);
      need(isKept && element === own[0] ? whole : height);
      placed.push({ element, column, top, height });
      top += height;
      if (!heading || element !== own.at(-1)) continue;
      const next = elements[index + 1];
      top += more;
      need(isKept || !next ? below : Math.max(below, heightOf(next)));
      placed.push({ element: heading, column, top, height: below });
    }
    return placed;
  };
  const boxesOf = (element: Element, placed: Placed[]): DOMRect[] => {
    const own = placed.filter((each) => element.contains(each.element));
    const columns = [...new Set(own.map(({ column }) => column))];
    return columns.map((column, index) => {
      const here = own.filter((each) => each.column === column);
      // What goes on in the next column reaches to the end of this one.
      const rest = LINES * LINE - (here[0]?.top ?? 0);
      const height = here.reduce((sum, each) => sum + each.height, 0);
      return new DOMRect(column * STEP, 0, 300, index < columns.length - 1 ? rest : height);
    });
  };
  Object.assign(Element.prototype, {
    getClientRects(this: HTMLElement) {
      if (this === article) return [new DOMRect(0, 0, 300, LINES * LINE)];
      const boxes = boxesOf(this, layOut());
      const before = new DOMRect((boxes[0]?.left ?? 0) - STEP, 0, 300, 190);
      return this.matches(".late") ? [before, ...boxes] : boxes;
    },
  });
  Object.assign(Range.prototype, {
    getClientRects(this: Range) {
      const heading = this.startContainer as Element;
      const texts = layOut().filter(({ element }) => element !== heading);
      const over = heading.matches(".large") ? OVER : 0;
      return boxesOf(heading, texts).map(({ x, y, width, height }) => new DOMRect(x, y - over, width, height + over));
    },
  });
  /** What the styles put before or after the words of an element. */
  const pseudoOf = (element: HTMLElement, name: string): { content?: string; height: string } => {
    if (name === "::after") return { height: element.matches(HEADINGS) ? `${belowOf(element)}px` : "auto" };
    const hasHeader = element.previousElementSibling?.matches(".code-block__header");
    return { content: hasHeader ? "none" : '""', height: `${2 * LINE}px` };
  };
  Object.assign(globalThis, {
    getComputedStyle: (element: HTMLElement, pseudo?: string) =>
      pseudo ? pseudoOf(element, pseudo) : styleOf(element),
  });

  return () => {
    keepHeadings(article);
    const columns: string[][] = [];
    for (const { element, column } of layOut()) {
      if (!element.dataset.lines) continue; // The box below a heading is empty.
      const names = columns[column] ?? [];
      const name = element.getAttribute("alt") ?? element.textContent ?? "";
      if (names.at(-1) !== name) columns[column] = [...names, name];
    }
    return columns.map((names) => names.join(" "));
  };
}

/** The title of a chapter in so many lines. */
const titleOf = (lines: number): string => `<header class="chapter-header">${words("title", lines)}</header>`;

/** Whether a column can end below a heading. */
const canEndBelow = (heading: string): boolean => find(heading).style.getPropertyValue("--after") === "auto";

/** Four lines of the first column are free below this. */
const TEXT = `<p>${part("text", 6)}</p>`;
const HEAT = `<h2>${part("heat")}</h2>`;

test("a heading begins a column together with what has no room below it", (t) => {
  const cases = {
    "heat figure": `${HEAT}<figure>${part("figure", 5)}</figure>`,
    "heat picture": `${HEAT}<p></p><img alt="picture" data-lines="5">`,
    "heat formula words": `${HEAT}<p><b class="whole">${part("formula", 5)}</b>${words("words", 2)}</p>`,
    "heat words": `${HEAT}<p>${words("words", 6)}</p>`,
    "heat fire words": `${HEAT}<h3>${part("fire")}</h3><p>${words("words", 6)}</p>`,
    "heat term meaning": `${HEAT}<dl><dt>${part("term")}</dt><dd>${words("meaning", 6)}</dd></dl>`,
    "label header code": `<p class="code-tabs__label">${part("label")}</p>
      <div><div class="code-block__header">${part("header")}</div><pre>${words("code", 6)}</pre></div>`,
    "caption table": `<div class="table-caption">${part("caption")}</div><div class="whole">${part("table", 5)}</div>`,
    "fold figure": `<details open><summary>${part("fold")}</summary><figure>${part("figure", 5)}</figure></details>`,
    "heat fold words": `${HEAT}<details open><summary>${part("fold")}</summary><p>${words("words", 6)}</p></details>`,
    "heat late figure": `${HEAT}<figure class="late">${part("late figure", 5)}</figure>`,
    "heat late fire figure": `${HEAT}<h3 class="late">${part("late fire")}</h3><figure>${part("figure", 5)}</figure>`,
  };
  for (const [next, markup] of Object.entries(cases)) {
    const keep = openColumns(t, `${TEXT}${markup}`);
    assert.deepEqual(keep(), ["text", next]);
    assert.deepEqual(keep(), ["text", next], "nothing changes when the pages are counted again");
  }
});

test("a heading stays where it is when it is not alone, or when no column has room for both", (t) => {
  const stays = (markup: string, columns: string[]): void => assert.deepEqual(openColumns(t, markup)(), columns);
  stays(`<p>${part("text", 5)}</p>${HEAT}<p>${words("words", 6)}</p>`, ["text heat words", "words"]);
  stays(`${TEXT}${HEAT}<figure>${part("figure", 10)}</figure>`, ["text heat", "figure"]);
  const fold = `<details><summary>${part("fold")}</summary><figure>${part("figure", 5)}</figure></details>`;
  stays(`${TEXT}${fold}`, ["text fold", "figure"]); // Some browsers give a box also to what is folded away.
  assert.equal(canEndBelow("summary"), true);
  stays(`${TEXT}${HEAT}`, ["text heat"]);
  stays(`${TEXT}${HEAT}<p></p>`, ["text heat"]);
});

test("a heading keeps as many lines of a text as a column has room for, also with larger letters", (t) => {
  const check = (styles: string, kept: [height: number, lines: number][]): void => {
    const keep = openColumns(t, `${HEAT}<p>${words("words", 6)}</p>`, styles);
    for (const [height, lines] of kept) {
      find("h2 > [data-lines]").dataset.lines = String(height);
      keep();
      const below = find("h2").style.getPropertyValue("--below");
      assert.equal(below, `${lines * LINE}px`, `below a heading of ${height} lines`);
    }
  };
  check(USUAL, [[6, 4], [7, 3], [8, 2], [9, 0], [6, 4]]);
  check(IN_FIREFOX, [[8, 2], [9, 1], [10, 0], [6, 4]]);

  const isKeptWith = (lines: number): boolean => {
    openColumns(t, `<h2>${words("heat", 9)}</h2><p>${words("words", lines)}</p>`)();
    return !canEndBelow("h2");
  };
  assert.deepEqual([1, 2, 3].map(isKeptWith), [true, false, false], "a text of one line needs room for one");
});

test("the letters that reach over a heading need room too, since Safari begins a column with them", (t) => {
  const keep = openColumns(t, `<h2 class="large"></h2><p>${part("words")}</p>`);
  const heading = find("h2");
  const valuesWith = (lines: number): string[] => {
    heading.innerHTML = words("heat", lines);
    keep();
    return ["--below", "--inside"].map((name) => heading.style.getPropertyValue(name));
  };
  assert.deepEqual(valuesWith(8), ["20px", "avoid"]);
  assert.deepEqual(valuesWith(9), ["0px", "avoid"], "a column has ten lines, and no room above them");
  assert.deepEqual(valuesWith(10), ["0px", "auto"]);
});

test("on a very low page, a heading is whole when a column has room for it, and keeps one line then", (t) => {
  const keep = openColumns(t, `<p>${part("text", 8)}</p>${HEAT}<p>${words("words", 6)}</p>`, LOW);
  const columnsWith = (lines: number): string[] => {
    find("h2").innerHTML = words("heat", lines);
    const columns = keep();
    assert.deepEqual(keep(), columns, "nothing changes when the pages are counted again");
    return columns;
  };
  assert.deepEqual(columnsWith(1), ["text heat words", "words"]);
  assert.deepEqual(columnsWith(2), ["text", "heat words"]);
  assert.deepEqual(columnsWith(9), ["text", "heat words", "words"]);
  assert.deepEqual(columnsWith(10), ["text", "heat", "words"]);
  assert.deepEqual(columnsWith(11), ["text heat", "heat words", "words"], "a column can end within it");
  assert.equal(find("h2").style.getPropertyValue("--inside"), "auto", "Safari does not cut through its letters");
  assert.deepEqual(columnsWith(3), ["text", "heat words"]);
});

test("a heading in a fold is measured when the fold opens", (t) => {
  const fold = `<details><summary>${part("fold")}</summary><div>${HEAT}<p>${words("words", 6)}</p></div></details>`;
  const keep = openColumns(t, `<p>${part("text", 5)}</p>${fold}`);
  keep();
  assert.equal(find("h2").style.getPropertyValue("--below"), "", "a closed fold is left alone");
  find<HTMLDetailsElement>("details").open = true;
  assert.deepEqual(keep(), ["text", "fold heat words"]);
});

test("headings right above each other keep the same lines of a text", (t) => {
  const text = words("words", 6);
  const heading = (name: string, lines: number): string => `<${name}>${words(name, lines)}</${name}>`;
  const cases = {
    "h2 h3 words": `${heading("h2", 4)}${heading("h3", 3)}<p>${text}</p>`,
    "h2 h3 h4 words": `${heading("h2", 2)}${heading("h3", 2)}${heading("h4", 3)}<p>${text}</p>`,
    "h2 dt words": `${heading("h2", 4)}<dl>${heading("dt", 3)}<dd>${text}</dd></dl>`,
    "title h2 words": `${titleOf(4)}<div>${heading("h2", 3)}<p>${text}</p></div>`,
  };
  for (const [first, markup] of Object.entries(cases)) {
    assert.deepEqual(openColumns(t, markup)(), [first, "words"], "a column has room for three lines, not for four");
  }
});

test("a column ends between two headings when it has no room for both and some of the text", (t) => {
  const keep = openColumns(t, `<h2>${words("heat", 5)}</h2><h3>${words("fire", 4)}</h3><p>${words("words", 6)}</p>`);
  assert.deepEqual(keep(), ["heat", "fire words"]);
  assert.deepEqual([canEndBelow("h2"), canEndBelow("h3")], [true, false]);

  const text = `<p>${words("words", 6)}</p>`;
  const keepBelowTitle = openColumns(t, `${titleOf(5)}<div><h2>${words("heat", 4)}</h2>${text}</div>`);
  assert.deepEqual(keepBelowTitle(), ["title", "heat words"]);
  assert.deepEqual([canEndBelow(".chapter-header"), canEndBelow("h2")], [true, false]);
});

test("a heading keeps nothing when it is too high for a column together with the box below it", (t) => {
  const below = `<p>${words("words", 6)}</p>`;
  const keep = openColumns(t, `<h2 class="grows">${words("heat", 6)}</h2>${below}`);
  for (const count of ["once", "again"]) {
    assert.deepEqual(keep(), ["heat words", "words"], count);
    assert.equal(find("h2").style.getPropertyValue("--below"), "0px", count);
    assert.equal(canEndBelow("h2"), true, count);
  }
  openColumns(t, `<h2 class="grows">${words("heat", 5)}</h2>${below}`)();
  assert.equal(find("h2").style.getPropertyValue("--below"), "80px", "a column has room for one line less");
});

test("what is free below a heading does not count with it when the box below it stands in the next column", (t) => {
  const formula = `<p><b class="whole">${part("formula", 6)}</b></p>`;
  const keep = openColumns(t, `<p>${part("text", 5)}</p><h2>${words("heat", 11)}</h2>${formula}`, LOW);
  keep();
  find("h2").innerHTML = words("heat", 1); // It need not be whole yet, since no column has room for 11 lines.
  assert.equal(find("h2").getClientRects().length, 2);
  assert.deepEqual(keep(), ["text", "heat formula"]);
});

test("a heading goes to the next column or back when something has got another size", (t) => {
  const keep = openColumns(t, `${TEXT}${HEAT}<figure>${part("figure", 5)}</figure>`);
  assert.deepEqual(keep(), ["text", "heat figure"]);
  find("p > [data-lines]").dataset.lines = "4";
  assert.deepEqual(keep(), ["text heat figure"]);
  find("figure > [data-lines]").dataset.lines = "6";
  assert.deepEqual(keep(), ["text", "heat figure"]);
});

test("margins, padding, a border and a bar count with what is below a heading", (t) => {
  /** The height of the first box in a chapter. */
  const below = (markup: string): string | undefined => {
    openColumns(t, markup)();
    return document.querySelector<HTMLElement>("[style*='--below']")?.style.getPropertyValue("--below");
  };
  const heading = `<h2 style="margin-bottom: 10px;">${part("heat")}</h2>`;
  const figure = part("figure", 2);
  const text = words("words", 6);
  assert.equal(below(`${heading}<figure>${figure}</figure>`), "50px");
  assert.equal(below(`${heading}<figure style="margin-top: 30px;">${figure}</figure>`), "70px", "the larger margin");
  assert.equal(below(`${HEAT}<p style="margin-top: 0.4px;">${text}</p>`), "81px", "whole pixels");

  const quote = `<p style="margin-top: 25px;">${text}</p>`;
  assert.equal(below(`${HEAT}<div style="margin-top: 10px;">${quote}</div>`), "105px", "the larger margin");
  const edge = "margin-top: 10px; border-top-width: 2px; padding-top: 8px;";
  assert.equal(below(`${HEAT}<div style="${edge}">${quote}</div>`), "125px", "the edge parts the margins");
  const entry = `<div style="border-bottom-width: 2px; padding-bottom: 8px;"><p>${text}</p></div>`;
  assert.equal(below(`${HEAT}<div>${entry}</div>`), "90px", "the lower edge of the box around the text");

  const formula = `<span class="reader-tex"></span>`;
  assert.equal(below(`${HEAT}<p>${text}${formula}</p>`), "90px", "a formula can make its line higher");

  const code = `<div class="highlight"><pre>${text}</pre></div>`;
  const listingWith = (style: string, border = 0): string =>
    `<div style="border-top-width: ${border}px;">
      <div class="code-block__header" style="${style}">${part("header")}</div>${code}
    </div>`;
  const room = (margin: number): string => `<div class="reader__room" style="margin-top: ${margin}px;"></div>`;
  assert.equal(below(`${HEAT}<div>${code}</div>`), "120px", "code without a header has a bar above it");
  assert.equal(below(`${room(30)}${listingWith("")}`), "100px", "nothing stands in this element itself");
  assert.equal(below(`${room(30)}${listingWith("float: right;")}`), "80px", "the label stands beside the code");
  assert.equal(below(`${heading}${room(30)}${listingWith("")}`), "130px", "it has the margin of the listing");
  assert.equal(below(`${HEAT}${room(10.3)}${listingWith("", 0.6)}`), "112px", "its own box has whole pixels");

  const noteWith = (title: string): string =>
    `<div style="padding-top: 8px; padding-bottom: 8px;">${title}<p>${text}</p></div>`;
  const title = `<p class="alert__title" style="margin-bottom: 4px;">${part("title")}</p>`;
  assert.equal(below(`${room(30)}${noteWith("")}`), "96px", "a note without a title");
  assert.equal(below(`${room(30)}${noteWith(title)}`), "120px", "the title of a note stands above the text in it");
  const titleFromOrg = `<div class="alert-heading"><p>${part("title")}</p></div>`;
  assert.equal(below(`${room(30)}${noteWith(titleFromOrg)}`), "116px");
});
