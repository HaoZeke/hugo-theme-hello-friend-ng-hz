// The pages of a book in the reader. Only a browser knows which line stands on which page.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import {
  books,
  chooseSize,
  expectNoProblems,
  findChapter,
  findPlace,
  openBook,
  openFolds,
  openTab,
  settle,
  waitForBook,
} from "./reader-page.ts";
import { skip } from "./site.ts";
import { strayMarks } from "./texts.ts";

interface Look {
  width: number;
  height: number;
  /** The size of the letters when a chapter opens, in percent. */
  size: number;
  /** The size that the reader chooses then. */
  next?: number;
  /** The space between the letters, when that is not the usual one. */
  letters?: "wider";
  /** The font, when that is not the usual one. */
  font?: "hyperlegible" | "opendyslexic";
}

/**
 * A phone, a window with one column, one with two, the same with larger letters that stand apart, a phone on its
 * side with larger letters and with the largest, a phone whose reader wants larger letters in every chapter, a
 * window whose reader wants smaller ones, a phone with letters that stand apart, and both fonts that a site has
 * only for readers who choose them.
 */
const LOOKS: Look[] = [
  { width: 390, height: 844, size: 100 },
  { width: 900, height: 800, size: 110 },
  { width: 1280, height: 800, size: 100 },
  { width: 1700, height: 800, size: 160, letters: "wider" },
  { width: 844, height: 390, size: 140 },
  { width: 844, height: 390, size: 220 },
  { width: 390, height: 844, size: 100, next: 160 },
  { width: 1280, height: 800, size: 220, next: 100 },
  { width: 390, height: 844, size: 100, letters: "wider" },
  { width: 1280, height: 800, size: 100, font: "hyperlegible" },
  { width: 390, height: 844, size: 100, font: "opendyslexic" },
];

/**
 * The lines and pictures that are not whole on one page, the headings that stand alone at the end of
 * a column, and the number of the last page that has something.
 */
const lookAtPages = (): { cut: string[]; alone: string[]; last: number } => {
  const text = document.querySelector("[data-reader-text]");
  const view = document.querySelector("[data-reader-view]")?.getBoundingClientRect();
  if (!text || !view) throw new Error("No book is open");
  const page = text.getBoundingClientRect(); // The first page of the chapter, wherever the view is.
  const { columnCount, columnGap } = getComputedStyle(text);
  const columns = Number.parseInt(columnCount, 10);
  const gap = Number.parseFloat(columnGap);
  const step = window.pageStep() / columns; // From one column to the next one.
  const leftOf = (box: DOMRect): number => box.left - page.left;
  const columnOf = (box: DOMRect): number => Math.floor((leftOf(box) + 1) / step);

  const cut: string[] = [];
  let last = 0;
  const check = (box: DOMRect, name: string): void => {
    if (!box.width) return;
    const column = columnOf(box);
    last = Math.max(last, Math.floor(column / columns) + 1);
    const over = {
      right: leftOf(box) + box.width - ((column + 1) * step - gap),
      top: view.top - box.top, // Above the text is some room for letters that are higher than their line.
      bottom: box.bottom - page.bottom,
    };
    // The box of a word can be a little higher than its line, with nothing of a letter at its lower edge.
    const isWhole = over.right < 1 && over.top < 1 && over.bottom < 1 + box.height / 10;
    const sides = Object.entries(over).map(([side, pixels]) => `${side} ${pixels.toFixed(1)}`);
    if (!isWhole) cut.push(`${name} (${sides.join(", ")})`);
  };

  // What scrolls in a box of its own can be read there, also when it is higher than the page.
  const boxes = [...text.querySelectorAll("*")].filter((part) => /auto|scroll/.test(getComputedStyle(part).overflow));
  for (const part of [...boxes, ...text.querySelectorAll("img, svg, video, iframe")]) {
    if (boxes.some((box) => box !== part && box.contains(part))) continue;
    const { x, y, width, height } = part.getBoundingClientRect();
    // The box of a formula in the text has empty room at its edges, which reaches over those of the line.
    const room = part.matches(".is-wide") ? Number.parseFloat(getComputedStyle(part).paddingLeft) : 0;
    check(new DOMRect(x + room, y + room, width - 2 * room, height - 2 * room), part.outerHTML.slice(0, 80));
  }
  // A formula in the text can go on in the next line, as words do. Its letters and lines are what is seen
  // of it. It also has empty room, such as the one after an index, and a hidden copy of its text.
  const formulas = [...text.querySelectorAll("mjx-container")];
  for (const formula of formulas) {
    if (boxes.some((box) => box.contains(formula))) continue;
    const parts = formula.querySelectorAll("mjx-math :not(:has(*), mjx-break, mjx-mspace)");
    for (const part of parts) check(part.getBoundingClientRect(), formula.parentElement?.dataset.tex ?? "A formula");
  }
  const texts = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  while (texts.nextNode()) {
    const node = texts.currentNode as Text;
    const isRead = node.parentElement?.checkVisibility() && !node.parentElement.closest(".screen-reader-text");
    if (!isRead || [...boxes, ...formulas].some((box) => box.contains(node))) continue;
    // The spaces at the end of a line of code hang over its edge, where nobody sees them.
    const words = node.parentElement?.closest("pre") ? /\S+/g : /\S.*/gs;
    for (const { 0: part, index } of node.data.matchAll(words)) {
      range.setStart(node, index);
      range.setEnd(node, index + part.length);
      for (const box of range.getClientRects()) check(box, part.slice(0, 40));
    }
  }

  const HEADINGS = "h2, h3, h4, h5, h6, dt, summary, .chapter-header, .code-tabs__label, .table-caption";
  const ABOVE = `${HEADINGS}, .code-block__header, .alert__title, .alert-heading`;
  const BOXES = ".code-block, .highlight, pre, blockquote, .alert, .sidenote";
  const boxesOf = (node: Node): DOMRect[] => {
    range.selectNode(node);
    return [...range.getClientRects()].filter(({ width, height }) => width && height);
  };
  /** The first line or picture below a heading. Another heading does not count, nor does a button. */
  const firstBelow = (heading: Element): { box: DOMRect; parent: Element } | undefined => {
    const around = heading.parentElement ?? text;
    const nodes = document.createTreeWalker(around, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    nodes.currentNode = heading;
    for (let node = nodes.nextSibling(); node; node = nodes.nextNode()) {
      const parent = node.parentElement ?? text;
      const isWord = node instanceof Text && /\S/.test(node.data);
      const isPicture = node instanceof Element && node.matches("img, svg, video, iframe, mjx-container");
      if ((!isWord && !isPicture) || parent.closest(`${ABOVE}, button, .screen-reader-text`)) continue;
      const [box] = boxesOf(node);
      if (box) return { box, parent };
    }
    return undefined;
  };
  /** How much of a column a heading needs together with that. A copy which stands in no column tells. */
  const heightWithFirst = (heading: Element, end: Element): number => {
    // The title of a fold has its marker in a fold only, and can need another line for that.
    const copy = document.createElement(heading.matches("summary") ? "details" : "div");
    copy.setAttribute("open", "");
    copy.style.cssText = `position: absolute; inline-size: ${step - gap}px;`;
    // A box that begins with its title has its upper edge in the same column.
    let start = heading;
    while (!start.previousElementSibling && start.parentElement?.matches(BOXES)) start = start.parentElement;
    for (let part: Element | null = start; part; part = part.nextElementSibling) {
      copy.append(part.cloneNode(true));
      if (part.contains(end)) break;
    }
    start.parentElement?.append(copy);
    const first = firstBelow(copy.querySelector(ABOVE) ?? copy);
    let bottom = first?.box.bottom ?? Number.POSITIVE_INFINITY;
    // The first lines of a text are needed together. Firefox lets a column end below a single one.
    let block = first?.parent ?? copy;
    while (getComputedStyle(block).display.startsWith("inline")) block = block.parentElement ?? copy;
    const { orphans, lineHeight } = getComputedStyle(block);
    const line = Number.parseFloat(lineHeight);
    const lines = bottom + ((Number(orphans) || 1) - 1) * line;
    bottom = Math.max(bottom, Math.min(lines, block.getBoundingClientRect().bottom));
    // All of something is needed when it stays whole, and the lower edge of what ends with these lines. The
    // words in a box have such an edge in every column.
    for (let around = first?.parent ?? copy; around !== copy; around = around.parentElement ?? copy) {
      const { breakInside, paddingBottom, borderBottomWidth } = getComputedStyle(around);
      const end = around.getBoundingClientRect().bottom;
      if (breakInside === "avoid" || end < bottom + 0.9 * line) bottom = Math.max(bottom, end);
      else if (around.matches(BOXES)) {
        bottom += Number.parseFloat(paddingBottom) + Number.parseFloat(borderBottomWidth);
      }
    }
    const height = bottom - (copy.firstElementChild ?? copy).getBoundingClientRect().top;
    copy.remove();
    return height;
  };
  const alone: string[] = [];
  for (const heading of text.querySelectorAll(ABOVE)) {
    range.selectNodeContents(heading);
    const end = [...range.getClientRects()].filter(({ width, height }) => width && height).at(-1);
    const first = firstBelow(heading);
    if (!end || !first || columnOf(end) === columnOf(first.box)) continue;
    // A low page has no room for some of them together. A line is a few pixels higher than its letters.
    const room = Math.round(text.clientHeight - heightWithFirst(heading, first.parent));
    if (room > 10) alone.push(`${heading.textContent?.trim().slice(0, 40)}, with room for ${room} pixels`);
  }
  return { cut, alone, last };
};

for (const { name, title } of books) {
  // A long book with large pictures takes up to 2.5 GB in Firefox, for each look.
  test(`every line of "${title}" is whole on one page`, { concurrency: 3 }, async (t) => {
    const checkLook = async (t: TestContext, { width, height, size, next, letters, font }: Look): Promise<void> => {
      const tab = await openTab(t, width, height);
      await tab.go("/read/");
      await tab.run((choices) => localStorage.setItem("hf-reader", choices), JSON.stringify({ size, letters, font }));
      await openBook(tab, name);
      const { chapters } = await tab.run(findPlace);
      const findings: string[] = [];
      let count = 0;
      for (let chapter = 1; chapter <= chapters; chapter += 1) {
        await tab.run(settle, true);
        await tab.run(openFolds);
        await tab.run(settle, true);
        if (next) {
          await tab.run(chooseSize, next);
          await tab.run(settle);
        }
        const { pages } = await tab.run(findPlace);
        const { cut, alone, last } = await tab.run(lookAtPages);
        if (last !== pages) cut.push(`${pages} pages are counted, and page ${last} is the last one with text`);
        cut.push(...alone.map((heading) => `${heading} (alone at the end of a column)`));
        cut.push(...(await tab.run(strayMarks)).map((words) => `${words} (not beside each other)`));
        findings.push(...cut.map((line) => `chapter ${chapter}: ${line}`));
        count += pages;
        if (next) await tab.run(chooseSize, size);
        await tab.press("n");
      }
      t.diagnostic(`${count} pages`);
      assert.deepEqual(findings, []);
    };
    const checks = LOOKS.map((look) => {
      const { width, size, next, letters, font } = look;
      const more = [next && `then ${next} %`, letters && "letters apart", font].filter(Boolean);
      return t.test([`${width} px, ${size} %`, ...more].join(", "), (t) => checkLook(t, look));
    });
    await Promise.all(checks);
  });
}

/** The first words of each text in a chapter, and the column that they stand in. */
const findColumns = (): [string, number][] => {
  const texts = document.createTreeWalker(
    document.querySelector("[data-reader-text]") ?? document.body,
    NodeFilter.SHOW_TEXT,
  );
  const range = document.createRange();
  const columns: [string, number][] = [];
  while (texts.nextNode()) {
    const { data, parentElement } = texts.currentNode as Text;
    if (!/\S/.test(data) || !parentElement?.checkVisibility()) continue;
    range.selectNodeContents(texts.currentNode);
    const box = [...range.getClientRects()].find(({ width }) => width > 0);
    if (box) columns.push([data.trim().slice(0, 40), window.columnOf(box)]);
  }
  return columns;
};

/** The window of a phone, and one that shows two columns. */
const WINDOWS = [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
];

/** Code of four to nine rows. */
const CODE = [4, 5, 6, 7, 8, 9]
  .map((rows) => `<div class="code-block" data-rows="${rows}"><pre><code>${"code\n".repeat(rows)}</code></pre></div>`)
  .join("");

/** Which boxes of a chapter have to be whole in one column. The styles tell it, by the size of the letters. */
const findWhole = (): string[] => {
  const boxes = document.querySelectorAll<HTMLElement>(
    "[data-reader-text] :is(figure, blockquote, .alert, .sidenote, .code-block)",
  );
  return [...boxes].map((box, index) => {
    const name = `${index}: ${box.localName}.${box.classList[0] ?? ""}, ${box.dataset.rows ?? "no"} rows`;
    return `${name}, ${getComputedStyle(box).breakInside}`;
  });
};

test("a chapter has the same pages whatever size its letters or the window had before", async (t) => {
  if (!books.length) return skip(t, "book to read");
  const checkWindow = async (width: number, height: number): Promise<void> => {
    const tab = await openTab(t, width, height);
    for (const { name, title } of books.slice(0, 2)) {
      await openBook(tab, name);
      // Whether code stays whole depends on the size of the letters. Nobody opens the fold.
      await tab.run(beginWith, `<details><summary>Code</summary>${CODE}</details>${CODE}`);
      await tab.run(moveDown, 0);
      const { chapters } = await tab.run(findPlace);
      for (let chapter = 1; chapter <= chapters; chapter += 1) {
        await tab.run(settle, true);
        const whole = await tab.run(findWhole);
        const columns = await tab.run(findColumns);
        const compare = async (change: string): Promise<void> => {
          const look = `${width} x ${height}, "${title}", chapter ${chapter}, after ${change}`;
          const others = (await tab.run(findWhole)).filter((box, index) => box !== whole[index]);
          assert.deepEqual(others.slice(0, 3), [], look);
          const moved = (await tab.run(findColumns)).filter(([, column], index) => column !== columns[index]?.[1]);
          assert.deepEqual(moved.slice(0, 3), [], look);
        };
        for (const size of [160, 220, 80]) {
          for (const next of [size, 100]) {
            await tab.run(chooseSize, next);
            await tab.run(settle);
          }
          await compare(`${size} %`);
        }
        await tab.resize(height, width);
        await tab.run(settle);
        await tab.resize(width, height);
        await tab.run(settle);
        await compare("a turn of the window");
        await tab.press("n");
      }
    }
  };
  await Promise.all([checkWindow(390, 844), checkWindow(844, 390), checkWindow(1280, 800)]);
});

/** Begins a chapter with this, and with an empty box above it. */
const beginWith = (markup: string): void => {
  const body = document.querySelector("[data-reader-text] .chapter-body");
  if (!body) throw new Error("The chapter has no body");
  body.insertAdjacentHTML("afterbegin", `<div id="empty"></div>${markup}`);
};

/** Repeats a sentence in the paragraph of a box until the box is this high, compared with a page. */
const fill = (box: string, sentence: string, share: number): void => {
  const element = document.querySelector(box);
  const page = document.querySelector("[data-reader-text]")?.clientHeight ?? 0;
  const heightOf = (part: Element): number =>
    [...part.getClientRects()].reduce((sum, { height }) => sum + height, 0);
  while (element && heightOf(element) < share * page) element.querySelector("p")?.append(sentence);
};

/** Makes the empty box this high, compared with a page, and lets the reader count the pages. */
const moveDown = (share: number): void => {
  const empty = document.querySelector<HTMLElement>("#empty");
  const page = document.querySelector("[data-reader-text]")?.clientHeight ?? 0;
  if (empty) empty.style.blockSize = `${share * page}px`;
  document.dispatchEvent(new Event("mathjax:typeset"));
};

test("a quote that is higher than a page begins below its heading, and stays there", async (t) => {
  for (const { width, height } of WINDOWS) {
    const tab = await openTab(t, width, height);
    if (!(await findChapter(tab, ({ pages }) => pages > 2))) return skip(t, "chapter of several pages");
    await tab.run(
      beginWith,
      '<h2>The heading</h2><div class="reader__room"></div><blockquote id="quote"><p></p></blockquote>',
    );
    await tab.run(fill, "#quote", "These are the words of a quote. ", 1.3);
    for (let share = 0; share < 1; share += 0.15) {
      const look = `${width} px, with ${share.toFixed(2)} of a page above the heading`;
      await tab.run(moveDown, share);
      const columns = await tab.run(findColumns);
      const columnOf = (words: string): number | undefined => columns.find(([text]) => text === words)?.[1];
      assert.equal(columnOf("These are the words of a quote."), columnOf("The heading"), look);
      await tab.run(moveDown, share); // Nothing moves when the pages are counted again.
      assert.deepEqual(await tab.run(findColumns), columns, look);
    }
  }
});

test("a picture stays with its caption when a heading above it goes to the next page", async (t) => {
  /** The columns that have some of the figure's picture or words. */
  const findFigure = (): number[] => {
    const figure = document.createRange();
    figure.selectNodeContents(document.querySelector("#figure") ?? document.body);
    const boxes = [...figure.getClientRects()].filter(({ width }) => width > 0);
    return [...new Set(boxes.map((box) => window.columnOf(box)))];
  };
  /** Makes the picture this high, compared with a page. */
  const sizePicture = (share: number): void => {
    const page = document.querySelector("[data-reader-text]")?.clientHeight ?? 0;
    const picture = document.querySelector<SVGElement>("#figure svg");
    if (picture) picture.style.cssText = `display: block; inline-size: 50%; block-size: ${share * page}px;`;
  };
  const caption = "<figcaption><p>The first line<br>The second line<br>The third line</p></figcaption>";
  const figure = `<figure id="figure"><svg viewBox="0 0 1 1"></svg>${caption}</figure>`;
  const checkWindow = async ({ width, height }: (typeof WINDOWS)[number]): Promise<void> => {
    const tab = await openTab(t, width, height);
    if (!(await findChapter(tab, ({ pages }) => pages > 2))) return skip(t, "chapter of several pages");
    await tab.run(beginWith, `<h2>A heading</h2><div id="text"><p></p></div>${figure}`);
    await tab.run(sizePicture, 0.8);
    // With the heading at the top of a page, two lines of the text go to the next one. That has room for the
    // picture below them, but not for the caption as well. The heading is there at most of these places.
    await tab.run(fill, "#text", "These are the words below it. ", 0.96);
    for (let share = 0.3; share < 0.75; share += 0.05) {
      await tab.run(moveDown, share);
      // A heading is measured anew for letters of another size, and can move all that comes after it.
      for (const size of [160, 100]) {
        await tab.run(chooseSize, size);
        await tab.run(settle);
      }
      const columns = await tab.run(findFigure);
      assert.equal(columns.length, 1, `${width} px, with ${share.toFixed(2)} of a page above the heading`);
    }
  };
  await Promise.all(WINDOWS.map(checkWindow));
});

test("a picture is in one piece, and with its caption when a page has room for both", async (t) => {
  /** Makes the picture half as high as a page, or so many pixels less. */
  const sizePicture = (less = 0): void => {
    const page = document.querySelector("[data-reader-text]")?.clientHeight ?? 0;
    const picture = document.querySelector<SVGElement>("#figure svg");
    if (picture) picture.style.cssText = `display: block; inline-size: 50%; block-size: ${page / 2 - less}px;`;
  };
  /** Puts a copy in the place of the figure. The browser does not know how high that is. */
  const renew = (): void => {
    const figure = document.querySelector("#figure");
    figure?.replaceWith(figure.cloneNode(true));
  };
  /** The columns with a part of the picture, and those with a part of the picture or of its caption. */
  const lookAtFigure = (): { picture: number[]; all: number[] } => {
    const columnsOf = (parts: Iterable<Element | Range>): number[] => {
      const boxes = [...parts].flatMap((part) => [...part.getClientRects()]).filter(({ width }) => width > 0);
      return [...new Set(boxes.map((box) => window.columnOf(box)))];
    };
    const caption = document.createRange();
    caption.selectNodeContents(document.querySelector("#figure p") ?? document.body);
    const pictures = document.querySelectorAll("#figure svg");
    return { picture: columnsOf(pictures), all: columnsOf([...pictures, caption]) };
  };
  for (const { width, height } of WINDOWS) {
    const tab = await openTab(t, width, height);
    if (!(await findChapter(tab, ({ pages }) => pages > 2))) return skip(t, "chapter of several pages");
    await tab.run(
      beginWith,
      '<figure id="figure"><svg viewBox="0 0 1 1"></svg><figcaption><p></p></figcaption></figure>',
    );
    await tab.run(sizePicture);
    await tab.run(fill, "#figure", "These are the words of a caption. ", 0.93);
    for (let share = 0; share < 1; share += 0.05) {
      await tab.run(renew);
      await tab.run(moveDown, share);
      const { all } = await tab.run(lookAtFigure);
      assert.equal(all.length, 1, `${width} px, with ${share.toFixed(2)} of a page above the picture`);
    }
    for (let share = 0; share < 1; share += 0.2) {
      const look = `${width} px, with ${share.toFixed(2)} of a page above the picture`;
      await tab.run(moveDown, share);
      for (const size of [160, 100]) {
        await tab.run(chooseSize, size);
        await tab.run(settle);
        // The browser lays the figure out once more for each of these sizes, and has to find the same place.
        for (const less of [0, 1, 2]) {
          await tab.run(sizePicture, less);
          const { picture, all } = await tab.run(lookAtFigure);
          assert.equal(picture.length, 1, `${look}, ${size} %, ${less} px less`);
          if (size === 100) assert.equal(all.length, 1, `${look}, ${less} px less, with its caption`);
        }
      }
    }
  }
});

test("the last letters of a line with code in it are not cut", async (t) => {
  /** Fills a chapter with code. Each paragraph begins a little further in, so a line ends at every place of it. */
  const writeCode = (): void => {
    const body = document.querySelector("[data-reader-text] .chapter-body");
    if (!body) throw new Error("The chapter has no body");
    const names = "<code>a_name</code>. ".repeat(9);
    body.innerHTML = `<p>${names}<code>/a/long/path/that/goes/on/in/the/next/line.txt</code></p>`.repeat(80);
    for (const [index, paragraph] of body.querySelectorAll("p").entries()) {
      paragraph.style.textIndent = `${1.5 * index}px`;
    }
  };
  const tab = await openTab(t, 390, 844);
  if (!(await findChapter(tab, ({ pages }) => pages > 2))) return skip(t, "chapter of several pages");
  await tab.run(writeCode);
  for (const size of [100, 160, 220]) {
    await tab.run(chooseSize, size);
    await tab.run(settle);
    const { cut } = await tab.run(lookAtPages);
    assert.deepEqual(cut.slice(0, 5), [], `${size} %, ${cut.length} lines`);
  }
});

test("a formula and the number of a footnote stay beside what belongs to them, whatever the width", async (t) => {
  const tab = await openTab(t);
  const hasBoth = (): boolean =>
    [".footnote-ref, .footnote-popover__btn", "mjx-container"].every(
      (part) => document.querySelector(`[data-reader-text] :is(${part})`) !== null,
    );
  const chapter = await findChapter(tab, () => tab.run(hasBoth));
  if (!chapter) return skip(t, "chapter with formulas and footnotes");
  t.diagnostic(`${chapter.title}, chapter ${chapter.chapter}`);
  const found: string[] = [];
  for (let width = 320; width <= 1280; width += 20) {
    await tab.resize(width, 800);
    await tab.run(settle);
    found.push(...(await tab.run(strayMarks)).map((words) => `${width} px: ${words}`));
  }
  assert.deepEqual(found, []);
});

test("the number of a footnote in a heading is whole at the top of a page", async (t) => {
  const NUMBER = "[data-reader-text] :is(h2, h3) :is(.footnote-ref, .footnote-popover__btn)";
  const tab = await openTab(t);
  const isThere = (part: string): boolean => document.querySelector(part) !== null;
  if (!(await findChapter(tab, () => tab.run(isThere, NUMBER)))) return skip(t, "heading with a footnote");
  /** Fills the page above the heading. Returns where each part of its number begins on the next page. */
  const measureNumber = (part: string): number[] => {
    const number = document.querySelector(part);
    const page = document.querySelector("[data-reader-text]")?.getBoundingClientRect();
    if (!number || !page) throw new Error("The chapter has no such heading");
    const room = document.createElement("div");
    room.style.blockSize = "1px";
    number.closest("h2, h3")?.before(room);
    // Too little for a line is left below it.
    room.style.blockSize = `${page.bottom - room.getBoundingClientRect().top - 2}px`;
    return [...number.getClientRects()].map(({ top }) => top - page.top);
  };
  const [top, ...others] = await tab.run(measureNumber, NUMBER);
  assert.deepEqual(others, [], "the number is in one piece");
  assert.ok(top !== undefined && top >= 0 && top < 10, `the number begins ${top} px below the edge of the page`);
});

test("a page that begins with the rest of a formula stays in view when the chapter is laid out afresh", async (t) => {
  const tab = await openTab(t, 390, 844);
  /** Moves a formula down until it begins on one page and ends on the next one. Returns the number of that page. */
  const splitFormula = (): number => {
    for (const formula of document.querySelectorAll("[data-reader-text] p .reader-tex")) {
      if (formula.getClientRects().length < 2) continue; // It is in one line.
      const room = document.createElement("div");
      formula.closest("p")?.before(room);
      for (let height = 0; height < innerHeight; height += 10) {
        room.style.blockSize = `${height}px`;
        const columns = [...formula.getClientRects()].map((box) => window.columnOf(box));
        const last = columns.at(-1) ?? 0;
        if (last !== columns[0]) return last + 1;
      }
      room.remove();
    }
    return 0;
  };
  const layOut = async (): Promise<number> => {
    await tab.run(() => document.dispatchEvent(new Event("mathjax:typeset"))); // The pages are counted again then.
    await tab.run(settle);
    return (await tab.run(findPlace)).page;
  };
  let wanted = 0;
  const hasSplit = async (): Promise<boolean> => {
    wanted = await tab.run(splitFormula);
    return wanted > 0;
  };
  if (!(await findChapter(tab, hasSplit))) return skip(t, "formula in two lines");
  assert.equal(await layOut(), 1);
  for (let page = 1; page < wanted; page += 1) {
    await tab.press("ArrowRight");
    await tab.run(settle);
  }
  assert.equal((await tab.run(findPlace)).page, wanted);
  assert.equal(await layOut(), wanted);
});

test("a narrow page has a width for its column, without which Safari before 26.2 makes no pages", async (t) => {
  const [book] = books;
  if (!book) return skip(t, "book to read");
  const tab = await openTab(t, 390, 844);
  await openBook(tab, book.name);
  const { columnCount, columnWidth } = await tab.run(() => {
    const { columnCount, columnWidth } = getComputedStyle(document.querySelector("[data-reader-text]") ?? document.body);
    return { columnCount, columnWidth };
  });
  assert.equal(columnCount, "1");
  assert.notEqual(columnWidth, "auto");
});

test("what keeps a heading on the page of its text takes no room", async (t) => {
  const tab = await openTab(t);
  if (!(await findChapter(tab, ({ pages }) => pages > 2))) return skip(t, "chapter of several pages");
  /** Begins the chapter with a table. The caption is a paragraph, as in a book from Org. */
  const addTable = (): void => {
    document.querySelector("[data-reader-text] .chapter-body")?.insertAdjacentHTML(
      "afterbegin",
      `<div class="table-caption"><p>The caption</p></div>
       <div class="table-scroll"><table><tbody><tr><td>The table</td></tr></tbody></table></div>`,
    );
    document.dispatchEvent(new Event("mathjax:typeset")); // The pages are counted again then.
  };
  /** How far below its words the next element stands. It says nothing about one that begins another column. */
  const measureGaps = (): Record<string, number> => {
    const headings = document.querySelectorAll(
      "[data-reader-text] :is(h2, h3, h4, h5, h6, dt, summary, .code-tabs__label, .table-caption)",
    );
    const words = document.createRange();
    const gaps = [...headings].flatMap((heading, index): [string, number][] => {
      words.selectNodeContents(heading);
      const line = [...words.getClientRects()].filter(({ width }) => width).at(-1);
      const next = heading.nextElementSibling?.getClientRects()[0];
      if (!line || !next || next.left > line.right) return [];
      return [[`${index}: ${heading.textContent?.trim()}`, next.top - line.bottom]];
    });
    return Object.fromEntries(gaps);
  };
  const removeBoxes = (): void => {
    const headings = document.querySelectorAll<HTMLElement>("[data-reader-text] [style*='--below']:not(.reader__room)");
    for (const { style } of headings) style.setProperty("--below", "0px");
  };
  await tab.run(addTable);
  const kept = await tab.run(measureGaps);
  await tab.run(removeBoxes);
  const free = await tab.run(measureGaps);
  const both = Object.entries(kept).flatMap(([name, gap]) => (name in free ? [{ name, gap, other: free[name] }] : []));
  assert.ok(both.some(({ name }) => name.endsWith(": The caption")), "the caption and its table stand in one column");
  assert.deepEqual(both.filter(({ gap, other = 0 }) => Math.abs(gap - other) > 1), []);
});

test("the title of a fold stays in view when it moves because the reader opens or closes the fold", async (t) => {
  const tab = await openTab(t, 900);
  const countFolds = (): number => document.querySelectorAll("[data-reader-text] summary").length;
  if (!(await findChapter(tab, async () => (await tab.run(countFolds)) > 0))) return skip(t, "fold in a book");
  await tab.run(settle, true);
  /** Puts a fold at the end of its page, and shows its title. What it folds away has no room there. */
  const putAtEnd = (index: number): string => {
    const title = document.querySelectorAll<HTMLElement>("[data-reader-text] summary")[index];
    const fold = title?.closest("details");
    const page = document.querySelector("[data-reader-text]")?.getBoundingClientRect();
    if (!title || !fold || !page) throw new Error("The chapter has no such fold");
    // The empty element that keeps the start of a note in one column stays right before the note.
    const room = fold.previousElementSibling;
    const above = document.createElement("div");
    above.style.blockSize = "1px";
    (room?.matches(".reader__room") ? room : fold).before(above);
    title.focus();
    // The fold can begin at the end of the page before, with nothing in it. Its title is in the last part.
    const end = [...fold.getClientRects()].at(-1)?.bottom ?? page.bottom;
    // The empty element can be a pixel higher than the title.
    above.style.blockSize = `${Math.floor(page.bottom - end - 1)}px`;
    return title.innerText;
  };
  for (let index = (await tab.run(countFolds)) - 1; index >= 0; index -= 1) {
    const title = await tab.run(putAtEnd, index);
    await tab.run(settle);
    const { page } = await tab.run(findPlace);
    for (const next of [page + 1, page]) {
      await tab.press("Enter");
      await tab.run(settle);
      const isShown = await tab.run(() => window.isInView(document.activeElement));
      assert.deepEqual([(await tab.run(findPlace)).page, isShown], [next, true], title);
    }
  }
});

test("the pages are counted again when the fonts come after the text", async (t) => {
  const other = await openTab(t);
  /** A formula finishing later can also cause a recount. Isolate the change of font. */
  const isPlain = (): boolean => {
    const texts = [...document.querySelectorAll("[data-reader-text] p")].map(({ textContent }) => textContent);
    return texts.join("").length > 15_000 && document.querySelector(".reader-tex") === null;
  };
  if (!(await findChapter(other, () => other.run(isPlain)))) return skip(t, "long chapter without formulas");
  const address = await other.run(() => location.href);

  // The same number of pages can fit a different number of words on each page.
  // In the sample, the narrow letters take up a whole space each in the fallback font.
  const widen = (sample: boolean): boolean => {
    const text = document.querySelector<HTMLElement>("[data-reader-text]");
    if (!text) throw new Error("No book is open");
    if (sample) {
      const line = document.createElement("p");
      line.textContent = "It is still a little ill lit. ".repeat(640);
      line.style.fontFamily = "inherit";
      text.replaceChildren(line);
    }
    text.style.fontFamily = `${getComputedStyle(text).fontFamily.split(",")[0]}, monospace`;
    document.dispatchEvent(new Event("mathjax:typeset")); // Count the pages with the fallback font.
    return document.fonts.status === "loading";
  };
  for (const [width, height] of [[1280, 800], [390, 844]] as const) {
    for (const sample of [false, true]) {
      const tab = await openTab(t, width, height);
      const letCome = await tab.holdFonts();
      await tab.go(address, "begun");
      await tab.until(() => document.querySelector('[data-reader][data-state="open"]') !== null);
      const loading = await tab.run(widen, sample);
      const { pages: before } = await tab.run(findPlace);
      await letCome();
      if (!loading && !sample && width === 1280) return skip(t, "web font in its books");
      const where = `${sample ? "sample" : "chapter"} at ${width} by ${height}`;
      assert.ok(loading, `no font is waiting for the ${where}`);
      assert.ok(before > 1, `the ${where} needs a second page before the font arrives`);
      await waitForBook(tab);
      const { pages } = await tab.run(findPlace);
      if (sample) assert.notEqual(pages, before, `the letters of the web font need as much room in the ${where}`);
      assert.equal((await tab.run(lookAtPages)).last, pages, where);
    }
  }
});

test("no page is missing when the pictures do not come", async (t) => {
  const tab = await openTab(t, 390, 844);
  await tab.block(["gif", "jpeg", "jpg", "png", "svg", "webp"].map((type) => `*.${type}*`));
  const hasPicture = (): boolean => document.querySelector("[data-reader-text] img") !== null;
  if (!(await findChapter(tab, () => tab.run(hasPicture)))) return skip(t, "picture in a book");
  await tab.run(settle, true);
  const { pages } = await tab.run(findPlace);
  assert.equal((await tab.run(lookAtPages)).last, pages);
});

expectNoProblems();
