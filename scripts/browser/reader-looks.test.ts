// What a reader can choose about the look of a book. Only a browser knows which fonts it has loaded, where their
// letters end, which colors lie on each other, and what has room in the options.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Tab } from "./playwright.ts";
import {
  addVoices,
  books,
  chooseSize,
  chooseValue,
  expectNoProblems,
  findCommonWord,
  findPlace,
  openBook,
  openFolds,
  openTab,
  selectWords,
  settle,
} from "./reader-page.ts";
import { skip } from "./site.ts";
import { faintTexts } from "./texts.ts";

/** The fonts that a site has only for readers who choose them, by their names in the options. */
const FONTS = { hyperlegible: "Atkinson Hyperlegible Next", opendyslexic: "OpenDyslexic" };

/** The files of these fonts that a tab has asked for. */
const filesOfFonts = ({ requests }: Tab): string[] =>
  requests.filter((address) => Object.keys(FONTS).some((name) => address.includes(`/fonts/${name}/`)));

/** Chooses something in the options with the mouse. */
async function choose(tab: Tab, name: string, value: string): Promise<void> {
  await tab.press("o");
  await tab.click(`[data-reader-form] [name="${name}"][value="${value}"]`);
  await tab.press("Escape");
  await tab.run(settle);
}

/** What the options have to choose from for something. */
const valuesOf = (name: string): string[] =>
  [...document.querySelectorAll<HTMLInputElement>(`[data-reader-form] [name="${name}"]`)].map(({ value }) => value);

/** The words of a chapter that stand in another font. Code and formulas have fonts of their own. */
const wordsInOtherFonts = (family: string): string[] => {
  const texts = document.createTreeWalker(
    document.querySelector("[data-reader-text]") ?? document.body,
    NodeFilter.SHOW_TEXT,
  );
  const others: string[] = [];
  while (texts.nextNode()) {
    const { data, parentElement } = texts.currentNode as Text;
    if (!/\S/.test(data) || !parentElement || parentElement.closest("pre, code, kbd, samp, mjx-container, svg")) {
      continue;
    }
    const [first = ""] = getComputedStyle(parentElement).fontFamily.split(",");
    if (first.replace(/["']/g, "").toLowerCase() !== family.toLowerCase()) {
      others.push(`${data.trim().slice(0, 40)}: ${first}`);
    }
  }
  return others;
};

/** Whether a font has loaded. Its name can have small letters only in the styles of the site. */
const isLoaded = (family: string): boolean =>
  [...document.fonts].some(
    (font) => font.family.replace(/["']/g, "").toLowerCase() === family.toLowerCase() && font.status === "loaded",
  );

test("a font of the options comes when a reader chooses it, and all words of a chapter have it", async (t) => {
  const [book] = books;
  if (!book) return skip(t, "book to read");
  const tab = await openTab(t);
  await openBook(tab, book.name);
  assert.deepEqual(filesOfFonts(tab), []);
  for (const [name, family] of Object.entries(FONTS)) {
    const before = filesOfFonts(tab).length;
    await choose(tab, "font", name);
    const files = filesOfFonts(tab).slice(before);
    assert.ok(files.length && files.every((address) => address.includes(`/fonts/${name}/`)), files.join(", "));
    assert.equal(await tab.run(isLoaded, family), true, `${family} has loaded`);
    assert.deepEqual(await tab.run(wordsInOtherFonts, family), []);
  }
  // The choice holds on the next visit.
  await tab.go("/read/");
  await openBook(tab, book.name);
  assert.deepEqual(await tab.run(wordsInOtherFonts, FONTS.opendyslexic), []);
});

/** Puts capitals with accents into the title of a chapter, and into a line at the top of another page. */
const addAccents = (): void => {
  const text = document.querySelector("[data-reader-text]");
  const title = text?.querySelector("h1");
  if (!text || !title) throw new Error("The chapter has no title");
  title.textContent = "Ångström, École, Über";
  text.querySelector(".chapter-body")?.insertAdjacentHTML(
    "afterbegin",
    `<div style="block-size: ${text.clientHeight}px; margin: 0; break-inside: avoid"></div>
     <p id="next" style="margin: 0">Ångström, École, Über <strong>Ångström, École, Über</strong></p>`,
  );
};

/**
 * How much room is left above the letters of a line, in pixels: up to the edge that cuts them off, or up to the bar
 * that hides them. It is less than nothing for letters that are not whole.
 */
const roomAbove = (selector: string): number => {
  const line = document.querySelector(selector);
  const view = document.querySelector("[data-reader-view]")?.getBoundingClientRect();
  const bar = document.querySelector("[data-reader-bar]")?.getBoundingClientRect();
  if (!line || !view || !bar) throw new Error(`The book has no ${selector}`);
  // An empty box stands where the letters stand.
  const foot = document.createElement("span");
  foot.style.display = "inline-block";
  line.prepend(foot);
  const { bottom } = foot.getBoundingClientRect();
  foot.remove();
  // In a picture with letters of 200 pixels, the first row with some of their ink is their upper edge.
  const picture = document.createElement("canvas");
  picture.width = 4000;
  picture.height = 400;
  const pen = picture.getContext("2d");
  if (!pen) throw new Error("This browser cannot draw");
  const { fontStyle, fontWeight, fontSize, fontFamily } = getComputedStyle(line);
  pen.font = `${fontStyle} ${fontWeight} 200px ${fontFamily}`;
  pen.fillText(line.textContent ?? "", 0, picture.height);
  const { data } = pen.getImageData(0, 0, picture.width, picture.height);
  const first = data.findIndex((part, index) => index % 4 === 3 && part > 127);
  if (first < 0) throw new Error("The picture has no letters");
  const height = (picture.height - Math.floor(first / 4 / picture.width)) / 200;
  return bottom - height * Number.parseFloat(fontSize) - Math.max(view.top, bar.bottom);
};

test("the edge of a page leaves the accents on all letters, in every font", async (t) => {
  const [book] = books;
  if (!book) return skip(t, "book to read");
  const cut: string[] = [];
  for (const { width, height, size } of [
    { width: 390, height: 844, size: 100 },
    { width: 844, height: 390, size: 220 },
  ]) {
    const tab = await openTab(t, width, height);
    await openBook(tab, book.name);
    await tab.run(chooseSize, size);
    await tab.run(settle);
    await tab.run(addAccents);
    const fonts = await tab.run(valuesOf, "font");
    assert.ok(fonts.length > 2, "the reader has fonts to choose from");
    for (const lines of ["normal", "tight"]) {
      await tab.run(chooseValue, "lines", lines);
      for (const font of fonts) {
        await tab.run(chooseValue, "font", font);
        await tab.run(settle);
        const look = `${size} %, ${font}, ${lines}`;
        // Safari moves such a line down by as much as its letters reach over it.
        const isFirst = await tab.run(() => {
          const [line, text] = ["#next", "[data-reader-text]"].map((part) => document.querySelector(part));
          if (!line || !text) return false;
          const distance = line.getBoundingClientRect().top - text.getBoundingClientRect().top;
          return Math.abs(distance) < Number.parseFloat(getComputedStyle(line).lineHeight) / 2;
        });
        assert.ok(isFirst, `${look}: the line begins its page`);
        for (const line of ["[data-reader-text] h1", "#next", "#next strong"]) {
          const room = await tab.run(roomAbove, line);
          t.diagnostic(`${look}, ${line}: ${room.toFixed(1)} px`);
          if (room < 0) cut.push(`${look}, ${line}: ${room.toFixed(1)} px`);
        }
      }
    }
  }
  assert.deepEqual(cut, []);
});

test("every text of an open book can be read well in all colors of its pages", async (t) => {
  const [book] = books;
  if (!book) return skip(t, "book to read");
  const tab = await openTab(t);
  await tab.reduceMotion(); // No color is on its way to another one.
  await openBook(tab, book.name);
  const papers = await tab.run(valuesOf, "paper");
  const showLook = (theme: string, paper: string): void => {
    const control = document.querySelector<HTMLInputElement>("[data-reader-theme]");
    if (control?.checked !== (theme === "dark")) control?.click();
    document.documentElement.dataset.paper = paper;
  };
  const faint: string[] = [];
  const checkLooks = async (place: string): Promise<void> => {
    await tab.run(openFolds);
    for (const theme of ["light", "dark"]) {
      for (const paper of papers) {
        await tab.run(showLook, theme, paper);
        const texts = await tab.run(faintTexts, 7, 4.5);
        faint.push(...texts.map((text) => `${place}, ${theme}, ${paper}: ${text}`));
      }
    }
  };
  const { chapters } = await tab.run(findPlace);
  for (let chapter = 1; chapter <= chapters; chapter += 1) {
    await checkLooks(`chapter ${chapter}`);
    await tab.press("n");
    await tab.run(settle);
  }

  const word = await tab.run(findCommonWord);
  await tab.press("b"); // The notes have an entry then.
  const parts = {
    contents: () => tab.press("c"),
    search: async () => {
      await tab.press("/");
      await tab.type(word);
      await tab.until(() => document.querySelector(".reader__match") !== null);
      await tab.press("Enter"); // One of them is the current match then, and has another background.
      await tab.until(() => document.querySelector(".reader__match[aria-current]") !== null);
    },
    notes: () => tab.press("m"),
    options: () => tab.press("o"),
    menu: () => tab.click('[popovertarget="reader-menu"]'),
  };
  for (const [name, open] of Object.entries(parts)) {
    await open();
    await checkLooks(name);
    await tab.press("Escape");
  }
  if (await tab.run(() => document.querySelector("[data-reader-cite]") !== null)) {
    await tab.click('[popovertarget="reader-menu"]');
    await tab.click("[data-reader-cite-open]");
    await tab.until(() => document.querySelector(".cite-this-page__copy")?.checkVisibility() === true);
    await checkLooks("citation");
    await tab.press("Escape");
  }
  await tab.run(addVoices);
  await tab.press("r");
  await selectWords(tab);
  await checkLooks("voice and selected words");
  assert.deepEqual(faint, []);
});

test("the colors of the pages hold for the whole window, and neither for paper nor for forced colors", async (t) => {
  const [book] = books;
  if (!book) return skip(t, "book to read");
  const tab = await openTab(t);
  await openBook(tab, book.name);
  const colorsOfPage = (): string => {
    const styles = getComputedStyle(document.body);
    return ["--bg", "--bg-header", "--fg", "--link", "--border"].map((name) => styles.getPropertyValue(name)).join(" ");
  };
  const papers = await tab.run(valuesOf, "paper");
  /** How many different looks the papers have. */
  const countLooks = async (): Promise<number> => {
    const looks = new Set<string>();
    for (const paper of papers) {
      await tab.run(chooseValue, "paper", paper);
      looks.add(await tab.run(colorsOfPage));
    }
    return looks.size;
  };
  assert.ok(papers.length > 1, "the reader has colors to choose from");
  assert.equal(await countLooks(), papers.length);

  await choose(tab, "paper", "sepia");
  const sepia = await tab.run(colorsOfPage);
  await tab.go("/read/");
  assert.notEqual(await tab.run(colorsOfPage), sepia, "the shelf has the colors of the site");
  await openBook(tab, book.name);
  assert.equal(await tab.run(colorsOfPage), sepia, "the choice holds on the next visit");
  const { bar, tags, isKnown } = await tab.run(() => ({
    bar: getComputedStyle(document.querySelector("[data-reader-bar]") ?? document.body).backgroundColor,
    tags: [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].map(({ content }) => content),
    isKnown: CSS.supports("color", "light-dark(red, blue)"),
  }));
  // The bars of the browser go along. Safari before 17.5 does not know a color that has one for each theme.
  if (isKnown) assert.deepEqual(tags, [bar, bar]);

  await tab.showAsPrinted(true);
  assert.equal(await countLooks(), 1);
  await tab.showAsPrinted(false);
  await tab.forceColors();
  // The engine of Safari cannot be told to force colors.
  if (await tab.run(() => matchMedia("(forced-colors: active)").matches)) assert.equal(await countLooks(), 1);
});

test("every choice in the options has room for its name", async (t) => {
  const [book] = books;
  if (!book) return skip(t, "book to read");
  const tab = await openTab(t);
  /** The names that are wider than the button they stand on, and the buttons that reach over the options. */
  const findNarrow = (): string[] => {
    const edge = document.querySelector("#reader-options")?.getBoundingClientRect();
    const buttons = [...document.querySelectorAll<HTMLElement>("#reader-options .reader__choice label")];
    return buttons.flatMap((button) => {
      const words = document.createRange();
      words.selectNodeContents(button.querySelector("span") ?? button);
      const [name, box] = [words.getBoundingClientRect(), button.getBoundingClientRect()];
      const isInside = name.width > 0 && name.left > box.left && name.right < box.right && box.height < 60;
      const hasRoom = isInside && edge !== undefined && box.right < edge.right;
      return hasRoom ? [] : [`${button.textContent}: ${name.width} px in ${box.width} px`];
    });
  };
  for (const width of [320, 390, 1280]) {
    await tab.resize(width);
    await openBook(tab, book.name);
    await tab.press("o");
    assert.deepEqual(await tab.run(findNarrow), [], `${width} px`);
  }
});

expectNoProblems();
