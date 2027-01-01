// Formulas, drawn by MathJax itself: in the browser, or when the site was built. The unit tests have a stand-in for
// the one in the browser. Only here does it work under the policy of the site, and take its fonts, its other output
// and its speech from there.

import assert from "node:assert/strict";
import { type TestContext, after, test } from "node:test";
import type {} from "../../assets/js/mathjax-config.ts";
import { type Tab, startChrome } from "./chrome.ts";
import { openSite, skip } from "./site.ts";
import { brokenFormulas } from "./texts.ts";

const site = await openSite();
const chrome = await startChrome(site.origin);
after(async () => {
  await chrome.close();
  site.close();
});

/** An article with the script of MathJax, which the site has a copy of. */
const article = await site.postWith(/<script id="?MathJax-script"? src="?\/[^\s>]+\/tex-chtml\.js/);
/** An article that has its formulas in its HTML. */
const built = await site.postWith(/<mjx-container/);

/** Opens an article, and waits until its formulas are there. MathJax writes all of them at once. */
async function openArticle(t: TestContext, path: string): Promise<Tab> {
  const tab = await chrome.openTab();
  t.after(() => tab.close());
  await tab.go(path);
  await tab.until(() => document.querySelector(".post-content mjx-container") !== null);
  return tab;
}

/** Fails unless the letters come, and every formula has a copy for screen readers and no mistake. */
async function checkFormulas(t: TestContext, tab: Tab): Promise<void> {
  await tab.until(() => [...document.fonts].some(({ family, status }) => /MJX/.test(family) && status === "loaded"));
  const { path, formulas, copies, errors } = await tab.run(() => {
    const count = (selector: string): number => document.querySelectorAll(selector).length;
    return {
      path: location.pathname,
      formulas: count("mjx-container"),
      copies: count("mjx-container > mjx-assistive-mml > math"),
      errors: count("[data-mjx-error]"),
    };
  });
  t.diagnostic(`${formulas} formulas in ${path}`);
  assert.deepEqual({ copies, errors }, { copies: formulas, errors: 0 });
  assert.deepEqual(await tab.run(brokenFormulas), []);
}

/** The part of MathJax that knows what a reader has chosen in the menu of a formula. */
interface Choices {
  startup: { document: { menu: { menu: { pool: { lookup(name: string): { setValue(value: unknown): void } } } } } };
}

/** Chooses something in the menu of a formula. MathJax remembers it for every page of the site. */
const choose = (tab: Tab, name: string, value: string | boolean): Promise<void> =>
  tab.run(
    (entry, chosen) => {
      const { startup } = window.MathJax as unknown as Choices;
      startup.document.menu.menu.pool.lookup(entry).setValue(chosen);
    },
    name,
    value,
  );

test("the copy of MathJax on the site draws every formula, and gives screen readers MathML for it", async (t) => {
  if (!article) return skip(t, "article with MathJax");
  const tab = await openArticle(t, article);
  await checkFormulas(t, tab);
  const isElsewhere = (address: string): boolean => /mathjax/i.test(address) && !address.startsWith(site.origin);
  assert.deepEqual(tab.requests.filter(isElsewhere), []);
  assert.deepEqual(tab.problems, []);
});

/** Where each formula starts, and its size. */
const boxesOf = async (): Promise<number[][]> => {
  // The page looks for formulas that are too wide in the first frame after its size has changed.
  for (let frame = 0; frame < 2; frame += 1) await new Promise(requestAnimationFrame);
  return [...document.querySelectorAll("mjx-container")].map((formula) => {
    const { x, width, height } = formula.getBoundingClientRect();
    return [x, width, height];
  });
};

/** The fonts for formulas that a page names in its head, and how many of them it uses. */
const fontsOf = async (): Promise<{ named: string[]; used: number }> => {
  const fonts = await document.fonts.ready;
  const links = document.querySelectorAll<HTMLLinkElement>('link[rel="preload"][as="font"]');
  return {
    named: [...links].map(({ href }) => href).filter((address) => /mathjax/i.test(address)),
    used: [...fonts].filter(({ family, status }) => /MJX/.test(family) && status === "loaded").length,
  };
};

/** Puts the TeX of the formulas back, and lets MathJax draw them here. The reader of books has its scripts. */
const drawAgain = async (): Promise<void> => {
  // The policy of the site cleans markup that comes as text, and takes the scripts out of it.
  const reader = await new Promise<Document | null>((resolve) => {
    const request = new XMLHttpRequest();
    request.responseType = "document";
    request.addEventListener("loadend", () => resolve(request.responseXML));
    request.open("GET", "/read/");
    request.send();
  });
  const template = reader?.querySelector<HTMLTemplateElement>("[data-reader-math]");
  document.getElementById("formula-styles")?.remove();
  for (const formula of document.querySelectorAll("mjx-container")) {
    const tex = formula.querySelector("math")?.getAttribute("data-latex") ?? "";
    const [start, end] = formula.getAttribute("display") === "true" ? ["\\[", "\\]"] : ["\\(", "\\)"];
    formula.replaceWith(/^\\begin\{(?:align|equation|gather|multline)/.test(tex) ? tex : start + tex + end);
  }
  const isDrawn = new Promise((resolve) => document.addEventListener("mathjax:typeset", resolve, { once: true }));
  for (const { attributes } of template?.content.querySelectorAll("script") ?? []) {
    const script = document.createElement("script");
    for (const { name, value } of attributes) script.setAttribute(name, value);
    script.async = false;
    document.body.append(script);
  }
  await isDrawn;
};

test("formulas from the build need no script, and look as MathJax draws them in the browser", async (t) => {
  if (!built) return skip(t, "formula from the build");
  const tab = await openArticle(t, built);
  await checkFormulas(t, tab);
  assert.deepEqual(tab.requests.filter((address) => /mathjax.*\.js/i.test(address)), []);
  const { named, used } = await tab.run(fontsOf);
  assert.equal(used, named.length);
  assert.deepEqual(tab.requests.filter((address) => /mathjax.*\.woff2/i.test(address)).sort(), named.sort());

  const measure = async (): Promise<number[][]> => {
    const boxes: number[][] = [];
    for (const width of [1280, 390]) {
      await tab.resize(width);
      boxes.push(...(await tab.run(boxesOf)));
    }
    return boxes;
  };
  const boxes = await measure();
  await tab.run(drawAgain);
  const wanted = await measure();
  assert.equal(boxes.length, wanted.length);
  // In a browser, MathJax rounds the size of its letters. That is less than a pixel for a whole formula.
  const isElsewhere = (box: number[], at: number): boolean =>
    box.some((value, part) => Math.abs(value - (wanted[at]?.[part] ?? 0)) > 1);
  assert.deepEqual(boxes.filter(isElsewhere), []);
  assert.deepEqual(tab.problems, []);
});

test("the wheel over a formula moves the page, not the formula", async (t) => {
  const path = article || built;
  if (!path) return skip(t, "formula");
  const tab = await openArticle(t, path);
  const count = await tab.run(() => {
    const formulas = document.querySelectorAll('.post-content mjx-container[display="true"]');
    formulas.forEach((formula, index) => {
      formula.id = `formula-${index}`;
    });
    return formulas.length;
  });
  assert.ok(count, "No formula has a line of its own");
  // The wheel turns when the formula is in the middle of the window.
  const hasMoved = (id: string): boolean => {
    const { y, height } = document.getElementById(id)?.getBoundingClientRect() ?? new DOMRect();
    return y + height / 2 < window.innerHeight / 2 - 50;
  };
  for (let index = 0; index < count; index += 1) {
    await tab.wheel(`#formula-${index}`, 100);
    await tab.until(hasMoved, `formula-${index}`);
  }
});

test("a reader can have the formulas as SVG, on the next page as well", async (t) => {
  if (!article) return skip(t, "article with MathJax");
  const tab = await openArticle(t, article);
  const isSvg = (): boolean => document.querySelector("mjx-container svg") !== null;
  assert.equal(await tab.run(isSvg), false);
  await choose(tab, "renderer", "SVG");
  await tab.until(isSvg);
  await tab.go(article);
  await tab.until(isSvg);
  assert.deepEqual(tab.problems, []);
});

test("a reader can have the formulas in words, on the next page as well", async (t) => {
  if (!article) return skip(t, "article with MathJax");
  const tab = await openArticle(t, article);
  await choose(tab, "enrich", true);
  await tab.until(() => document.querySelector("mjx-container [data-semantic-type]") !== null);
  await choose(tab, "speech", true);
  const isSpoken = (): boolean => {
    const formulas = [...document.querySelectorAll("mjx-container")];
    return formulas.length > 0 && formulas.every(({ outerHTML }) => /aria-label="[^"]/.test(outerHTML));
  };
  await tab.until(isSpoken);
  await tab.go(article);
  await tab.until(isSpoken);
  assert.deepEqual(tab.problems, []);
});

test("a book has its formulas drawn as well", async (t) => {
  const post = await site.postWith(/^(?=[^]*\/read\/\?book=)[^]*(?:\/tex-chtml\.js|<mjx-container)/);
  if (!post) return skip(t, "book with formulas");
  const tab = await chrome.openTab();
  t.after(() => tab.close());
  await tab.go(post);
  await tab.click('a[href*="/read/?book="]');
  await tab.until(() => {
    const formulas = [...document.querySelectorAll("[data-reader-text] .reader-tex")];
    return formulas.length > 0 && formulas.every((formula) => formula.querySelector("mjx-container") !== null);
  });
  assert.equal(await tab.run(() => document.querySelectorAll("[data-mjx-error]").length), 0);
  assert.deepEqual(tab.problems, []);
});

test("rapid chapter switches keep formula rendering intact without uncaught errors", async (t) => {
  const post = await site.postWith(/^(?=[^]*\/read\/\?book=)[^]*(?:\/tex-chtml\.js|<mjx-container)/);
  if (!post) return skip(t, "book with formulas");
  const tab = await chrome.openTab();
  t.after(() => tab.close());
  await tab.go(post);
  await tab.click('a[href*="/read/?book="]');
  await tab.until(() => document.querySelector("[data-reader-text] article") !== null);
  for (let step = 0; step < 4; step += 1) await tab.press("n");
  for (let step = 0; step < 4; step += 1) await tab.press("p");
  await tab.until(() => {
    const formulas = [...document.querySelectorAll("[data-reader-text] .reader-tex")];
    return formulas.every((formula) => formula.querySelector("mjx-container") !== null);
  });
  assert.equal(await tab.run(() => document.querySelectorAll("[data-mjx-error]").length), 0);
  assert.deepEqual(tab.problems, []);
});
