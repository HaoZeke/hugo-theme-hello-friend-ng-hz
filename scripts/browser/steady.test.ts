// The scripts and the fonts of a page can come after it is painted. Nothing may move then, and the
// header has to work before the scripts of other hosts have answered.

import assert from "node:assert/strict";
import { type TestContext, after, test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { type Tab, startChrome } from "./chrome.ts";
import { openSite, skip } from "./site.ts";

const site = await openSite();
const chrome = await startChrome(site.origin);
after(async () => {
  await chrome.close();
  site.close();
});

/** A wide screen, a tablet, a phone and a small phone. */
const WIDTHS = [1000, 900, 380, 330];

const HEADER = [".header", ".logo", ".header__mid .button", "#toggleMenu", "#toggleTheme", "h1"];

/** Opens a tab for a test. */
async function openTab(t: TestContext, width: number): Promise<Tab> {
  const tab = await chrome.openTab();
  t.after(() => tab.close());
  await tab.resize(width);
  return tab;
}

/** The place and the size of each part. */
const measure = (parts: string[]): Record<string, number[]> =>
  Object.fromEntries(
    parts.map((part) => {
      const { x, y, width, height } = document.querySelector(part)?.getBoundingClientRect() ?? new DOMRect();
      return [part, [x, y, width, height].map(Math.round)];
    }),
  );

/** What the browser reports when a part of the page jumps. TypeScript does not know it. */
interface LayoutShift extends PerformanceEntry {
  value: number;
  sources: { node: Node | null }[];
}

/** The parts that have jumped since then, each time with the score that the browser gives it. */
const jumpsSince = (start: number): string[] => {
  const observer = new PerformanceObserver(() => {});
  observer.observe({ type: "layout-shift", buffered: true });
  const jumps = (observer.takeRecords() as LayoutShift[]).filter(({ startTime }) => startTime > start);
  observer.disconnect();
  return jumps.map(({ value, sources }) => {
    const parts = sources.map(({ node }) => (node instanceof Element ? node : node?.parentElement));
    return [value.toFixed(4), ...parts.map((part) => part?.outerHTML.slice(0, 80))].join(" ");
  });
};

declare global {
  interface Window {
    /** How high the elements of the main part were. */
    heights?: Map<HTMLElement, number>;
  }
}

const rememberHeights = (): void => {
  const elements = document.querySelectorAll<HTMLElement>("main *");
  window.heights = new Map(Array.from(elements, (element) => [element, element.offsetHeight]));
};

/** The innermost elements that have another height since then. They tell why the others have moved. */
const newHeights = (): string[] => {
  const grown = [...(window.heights ?? [])].filter(([element, height]) => element.offsetHeight !== height);
  const innermost = grown.filter(([element]) => !grown.some(([other]) => other !== element && element.contains(other)));
  return innermost.map(([element, height]) => {
    const start = element.outerHTML.slice(0, 80);
    return `${height} to ${element.offsetHeight} px high: ${start}`;
  });
};

/** All scripts but those that run before anything of the page is drawn. They give it its theme, or open a book. */
const isLate = (address: string): boolean => !/\/(?:theme|reader)-init\./.test(address);

/** The scripts of every page have run. */
const hasButtons = (): boolean => document.querySelector("#toggleTheme:not([hidden])") !== null;

/** Opens a page at every width, lets its scripts come once it is painted, and compares the places of its parts. */
async function expectNoJump(t: TestContext, path: string, parts: string[]): Promise<void> {
  const changesAt = async (width: number): Promise<string[]> => {
    const tab = await openTab(t, width);
    const letCome = await tab.holdScripts(isLate);
    await tab.go(path, "painted");
    assert.equal(await tab.run(hasButtons), false, "The scripts have not waited");
    const places = await tab.run(measure, parts);
    await tab.run(rememberHeights);
    const start = await tab.run(() => performance.now());
    await letCome();
    await tab.until(hasButtons);
    await tab.until(() => document.readyState === "complete");
    await pause(500); // For a script that reads a file of the site first.
    const now = await tab.run(measure, parts);
    const moved = parts.filter((part) => String(now[part]) !== String(places[part]));
    const changes = moved.map((part) => `${part} from ${places[part]} to ${now[part]}`);
    changes.push(...(await tab.run(jumpsSince, start)));
    if (changes.length) changes.push(...(await tab.run(newHeights)));
    return changes.map((change) => `at ${width} px: ${change}`);
  };
  assert.deepEqual((await Promise.all(WIDTHS.map(changesAt))).flat(), []);
}

const isOnSite = async (path: string): Promise<boolean> => (await fetch(new URL(path, site.origin))).ok;

for (const path of ["/", "/posts/", "/series/", "/categories/", "/tags/", "/stats/", "/packages/", "/search/"]) {
  test(`nothing on ${path} moves when the scripts come`, async (t) => {
    if (!(await isOnSite(path))) return skip(t, path);
    await expectNoJump(t, path, [...HEADER, "#main-content", ".footer"]);
  });
}

// Pages that not every site has. The site is asked within the tests: Node takes a file as finished when
// it waits for something between them and a pattern for their names has left out all of those before.
for (const path of ["/about/", "/colophon/", "/read/", "/tools/"]) {
  test(`nothing on ${path} moves when the scripts come`, async (t) => {
    if (!(await isOnSite(path))) return t.skip(`Not every site has ${path}`);
    await expectNoJump(t, path, [...HEADER, "#main-content", ".footer"]);
  });
}

test("what is on the page for a wrong address stays in its place when suggestions come", async (t) => {
  const link = site.rows.find(({ section }) => section === "posts")?.link;
  if (!link) return skip(t, "post");
  await expectNoJump(t, link.replace(/.\/?$/, "/"), [...HEADER, ".btn-404", "#not-found-search-input"]);
});

test("the start of the latest post does not move when the scripts come", async (t) => {
  const link = await site.postWith(/\sclass="?post-content\b/);
  if (!link) return skip(t, "post");
  await expectNoJump(t, link, [...HEADER, ".post-content > *"]);
});

test("the number of a footnote takes the same room as a link and as a button", async (t) => {
  const link = await site.postWith(/\sclass="?footnote-ref\b/);
  if (!link) return skip(t, "footnote");
  await expectNoJump(t, link, [...HEADER, "sup:has(> .footnote-ref, > .footnote-popover__btn)"]);
});

/** Whether each sentence after the first starts at the left edge of its paragraph, and what a copy of one gets. */
const lookAtSentences = (): { starts: boolean[]; copy: string } => {
  const marks = [...document.querySelectorAll(".post-content > p:not(:has(br)) > .snapper-br")];
  const starts = marks.map((mark) => {
    const text = document.createRange();
    text.setStartAfter(mark);
    if (mark.parentElement?.lastChild) text.setEndAfter(mark.parentElement.lastChild);
    const left = text.getClientRects()[0]?.left ?? Number.NaN;
    return Math.abs(left - (mark.parentElement?.getBoundingClientRect().left ?? 0)) < 1;
  });
  const paragraph = marks[0]?.parentElement;
  if (paragraph) getSelection()?.selectAllChildren(paragraph);
  return { starts, copy: String(getSelection()) };
};

test("each sentence has its line before the scripts come, and a copy of the text has no more lines", async (t) => {
  const link = await site.postWith(/\sclass="?snapper-br\b/);
  if (!link) return skip(t, "sentences on lines of their own");
  await expectNoJump(t, link, [...HEADER, ".snapper-br"]);

  const tab = await openTab(t, 1000);
  const letCome = await tab.holdScripts(isLate);
  await tab.go(link, "painted");
  const { starts, copy } = await tab.run(lookAtSentences);
  assert.ok(starts.length, "No paragraph has two sentences");
  assert.deepEqual(starts.filter((isAtStart) => !isAtStart), []);
  assert.match(copy, /[^\n]{20}/);
  assert.doesNotMatch(copy, /\n/);

  await letCome();
  await tab.until(() => document.querySelector(".sembr-toggle:not([hidden])") !== null);
  await tab.click(".sembr-toggle");
  const joined = await tab.run(lookAtSentences);
  assert.ok(joined.starts.includes(false), "The button has not joined the lines");
  assert.equal(joined.copy, copy);
});

/** How a web font compares with its stand-in. */
interface StandIn {
  name: string;
  /** Whether this computer has a font for it. Otherwise the browser takes any other one. */
  isThere: boolean;
  /** The width, the ascent and the descent of a text, in percent of those in the web font. */
  sizes: number[];
}

/**
 * How large text is in the stand-in for each web font. The computer needs one font of each kind, for
 * example the Liberation fonts. Slanted faces do not count, since they are for single words.
 */
const compareStandIns = async (): Promise<StandIn[]> => {
  const canvas = document.createElement("canvas").getContext("2d");
  const text = document.querySelector("main")?.innerText.replace(/\s+/g, " ") ?? "";
  const measure = async (font: string): Promise<number[]> => {
    // This also fails when only one of several rules for a stand-in has a font.
    await document.fonts.load(font).catch(() => {});
    if (!canvas) return [];
    canvas.font = font;
    const { width, fontBoundingBoxAscent, fontBoundingBoxDescent } = canvas.measureText(text);
    return [width, fontBoundingBoxAscent, fontBoundingBoxDescent];
  };
  const nameOf = ({ family }: FontFace): string => family.replaceAll('"', "").toLowerCase();
  const faces = [...document.fonts].map((face) => ({
    family: nameOf(face),
    style: face.style,
    weight: face.weight.split(" ")[0],
  }));
  const rows: StandIn[] = [];
  for (const { family, style, weight } of faces) {
    if (style !== "normal" || !faces.some((face) => face.family === `${family} fallback`)) continue;
    const own = await measure(`${weight} 1000px "${family}"`);
    const other = await measure(`${weight} 1000px "${family} fallback"`);
    rows.push({
      name: `${family} ${weight}`,
      isThere: [...document.fonts].some((face) => nameOf(face) === `${family} fallback` && face.status === "loaded"),
      sizes: other.map((size, index) => Math.round((100 * size) / (own[index] ?? 0))),
    });
  }
  return rows;
};

test("text takes as much room in the stand-in for a web font as in the font", async (t) => {
  const tab = await openTab(t, 1000);
  await tab.go("/posts/");
  const rows = await tab.run(compareStandIns);
  if (!rows.length) return skip(t, "stand-in for a font");
  const missing = rows.filter(({ isThere }) => !isThere).map(({ name }) => name);
  assert.deepEqual(missing, [], "This computer has no font for these stand-ins, or only a link to one that is gone");
  assert.deepEqual(rows.filter(({ sizes }) => sizes.some((size) => !(Math.abs(size - 100) <= 3))), []);
});

/** Takes the web fonts out of the styles, so that the fonts of the system stand in for them. */
const removeWebFonts = (): void => {
  for (const sheet of [...document.styleSheets].filter(({ href }) => href?.startsWith(location.origin))) {
    for (let index = sheet.cssRules.length - 1; index >= 0; index--) {
      const rule = sheet.cssRules[index];
      if (!(rule instanceof CSSFontFaceRule)) continue;
      if (!/fallback/i.test(rule.style.getPropertyValue("font-family"))) sheet.deleteRule(index);
    }
  }
};

/** How many lines the row of a series has at each width that an article has on phones. */
const seriesLines = (): Record<number, number> => {
  const parts = [...document.querySelectorAll(".series-position > *")];
  const lines: Record<number, number> = {};
  for (let width = 280; width <= 560; width += 4) {
    document.querySelector("main")?.style.setProperty("inline-size", `${width}px`);
    const middles = parts.map((part) => part.getBoundingClientRect()).map(({ top, bottom }) => (top + bottom) / 2);
    lines[width] = 1 + middles.filter((middle, index) => middle > (middles[index - 1] ?? middle) + 10).length;
  }
  return lines;
};

test("the row of a series has as many lines in the stand-in for its font as in the font", async (t) => {
  const link = await site.postWith(/\sclass="?series-position\b/);
  if (!link) return skip(t, "series");
  const tab = await openTab(t, 1000);
  await tab.go(link);
  await tab.run(() => document.fonts.ready.then(() => true));
  const lines = await tab.run(seriesLines);
  await tab.run(removeWebFonts);
  assert.deepEqual(await tab.run(seriesLines), lines);
});

/** The fonts that a page asks for before it has read its style sheet, but does not use. */
const unusedPreloads = async (): Promise<string[]> => {
  await document.fonts.ready;
  const keyOf = (family: string, style: string, weight: string): string =>
    [family.replaceAll('"', ""), style || "normal", weight || "normal"].join(" ");
  const loaded = [...document.fonts].filter(({ status }) => status === "loaded");
  const keys = new Set(loaded.map(({ family, style, weight }) => keyOf(family, style, weight)));
  const files = [...document.styleSheets]
    .filter(({ href }) => href?.startsWith(location.origin))
    .flatMap(({ cssRules }) => [...cssRules])
    .filter((rule) => rule instanceof CSSFontFaceRule)
    .map(({ style }) => ["font-family", "font-style", "font-weight", "src"].map((name) => style.getPropertyValue(name)))
    .filter(([family = "", style = "", weight = ""]) => keys.has(keyOf(family, style, weight)))
    .map(([, , , source]) => source)
    .join();
  return [...document.querySelectorAll<HTMLLinkElement>('link[rel="preload"][as="font"]')]
    .map(({ href }) => href.slice(href.lastIndexOf("/")))
    .filter((file) => !files.includes(file));
};

test("a page uses every font that it asks for first", async (t) => {
  const link = site.rows.find(({ section }) => section === "posts")?.link;
  for (const path of ["/", "/posts/", ...(link ? [link] : [])]) {
    const tab = await openTab(t, 1000);
    await tab.go(path);
    assert.deepEqual({ path, unused: await tab.run(unusedPreloads) }, { path, unused: [] });
  }
});

test("a list loads the font of the headings only in their weight", async (t) => {
  for (const path of ["/posts/", "/packages/"]) {
    if (!(await isOnSite(path))) continue;
    const tab = await openTab(t, 1000);
    await tab.go(path);
    await tab.run(() => document.fonts.ready.then(() => true));
    const regular = tab.requests.filter((address) => address.endsWith("/Bookerly-Regular.woff2"));
    assert.deepEqual({ path, regular }, { path, regular: [] });
  }
});

test("a page loads the second part of the font for code only for a letter from there", async (t) => {
  const tab = await openTab(t, 1000);
  await tab.go("/");
  const parts = (name: string): number => tab.requests.filter((address) => address.endsWith(`-${name}.woff2`)).length;
  if (!parts("latin")) return skip(t, "font in two parts");
  assert.equal(parts("rest"), 0);
  await tab.run(() => document.querySelector("main")?.insertAdjacentHTML("beforeend", "<code>\u03c3</code>"));
  await tab.until(() => document.fonts.check("16px Cascadia", "\u03c3"));
  assert.equal(parts("rest"), 1);
});

test("the fonts that stand in for others are loaded only for characters that they have", async (t) => {
  const tab = await openTab(t, 1000);
  await tab.go("/");
  const hasPart = (): boolean =>
    [...document.styleSheets]
      .filter(({ href }) => href?.startsWith(location.origin))
      .some(({ cssRules }) => [...cssRules].some(({ cssText }) => cssText.includes("Inter-UI-Italic-signs.woff2")));
  if (!(await tab.run(hasPart))) return skip(t, "font with a part for signs");
  /** Writes text on the page. Returns when the browser has the fonts for it. */
  const write = async (text: string, font: string): Promise<void> => {
    const line = document.createElement("p");
    line.style.font = font;
    line.textContent = text;
    document.querySelector("main")?.append(line);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await document.fonts.ready;
  };
  const files = (): string[] =>
    tab.requests
      .map((address) => address.slice(address.lastIndexOf("/") + 1))
      .filter((file) => /^(?:Inter-UI-Italic|Hack-Italic)/.test(file));
  // No page of the theme has these two in italics by itself.
  const [text, code] = ['italic 1rem geomanist, "Inter UI"', "italic 1rem Cascadia, Hack"];

  for (const font of [text, code]) await tab.run(write, "\u{1F680}", font); // A rocket, which is in neither.
  assert.deepEqual(files(), []);
  await tab.run(write, "\u2192", text);
  assert.deepEqual(files(), ["Inter-UI-Italic-signs.woff2"]);
  await tab.run(write, "\u0416", text);
  assert.deepEqual(files(), ["Inter-UI-Italic-signs.woff2", "Inter-UI-Italic.woff2"]);
  await tab.run(write, "\u22c6", code);
  assert.deepEqual(files().slice(2), ["Hack-Italic.woff2"]);
});

test("the header works while MathJax and the scripts of other hosts have not come", async (t) => {
  // A script in a template waits for the reader, and nothing waits for it.
  const link = await site.postWith(/(?<!<template[^>]*>)<script\b[^>]*\ssrc="?(?:https:|[^\s>]*\/tex-chtml\.js)/);
  if (!link) return skip(t, "article with MathJax");
  const tab = await openTab(t, 380);
  await tab.holdScripts((address) => !address.startsWith(site.origin) || address.endsWith("/tex-chtml.js"));
  await tab.go(link, "painted");
  await tab.until(hasButtons);

  const theme = (): string | undefined => document.documentElement.dataset.theme;
  const first = await tab.run(theme);
  await tab.click("#toggleTheme");
  assert.notEqual(await tab.run(theme), first);

  const hasMenu = (): boolean => document.querySelector("#menu")?.checkVisibility() ?? false;
  await tab.click("#toggleMenu");
  assert.equal(await tab.run(hasMenu), true);
  await tab.press("Escape");
  assert.equal(await tab.run(hasMenu), false);
  assert.notEqual(await tab.run(() => document.readyState), "complete", "All scripts have come");
});
