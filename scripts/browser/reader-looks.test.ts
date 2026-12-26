// What a reader can choose about the look of a book. Only a browser knows which fonts it has loaded, where their
// letters end, and what has room in the options.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Tab } from "./playwright.ts";
import { books, chooseSize, chooseValue, expectNoProblems, openBook, openTab, settle } from "./reader-page.ts";
import { skip } from "./site.ts";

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

/**
 * Puts capitals with accents into the title of a chapter, and into a line at the top of another page. Returns the
 * fonts that a reader can choose.
 */
const addAccents = (): string[] => {
  const text = document.querySelector("[data-reader-text]");
  const title = text?.querySelector("h1");
  if (!text || !title) throw new Error("The chapter has no title");
  title.textContent = "Ångström, École, Über";
  text.querySelector(".chapter-body")?.insertAdjacentHTML(
    "afterbegin",
    `<div style="block-size: ${text.clientHeight}px; margin: 0; break-inside: avoid"></div>
     <p id="next" style="margin: 0">Ångström, École, Über <strong>Ångström, École, Über</strong></p>`,
  );
  const choices = document.querySelectorAll<HTMLInputElement>('[data-reader-form] [name="font"]');
  return [...choices].map(({ value }) => value);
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
    const fonts = await tab.run(addAccents);
    assert.ok(fonts.length > 2, "The reader has fonts to choose from");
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
