// Formulas, with MathJax itself. The unit tests have a stand-in for it. Only here does it work under the
// policy of the site, and take its fonts, its other output and its speech from there.

import assert from "node:assert/strict";
import { type TestContext, after, test } from "node:test";
import type {} from "../../assets/js/mathjax-config.ts";
import { type Tab, startChrome } from "./chrome.ts";
import { openSite, skip } from "./site.ts";

const site = await openSite();
const chrome = await startChrome(site.origin);
after(async () => {
  await chrome.close();
  site.close();
});

/** The script of a site that has its own copy of MathJax. */
const SCRIPT = /<script id="?MathJax-script"? src="?\/[^\s>]+\/tex-chtml\.js/;
const article = await site.postWith(SCRIPT);

/** Opens an article, and waits until its formulas are drawn. MathJax writes all of them at once. */
async function openArticle(t: TestContext): Promise<Tab> {
  const tab = await chrome.openTab();
  t.after(() => tab.close());
  await tab.go(article);
  await tab.until(isDrawn);
  return tab;
}

const isDrawn = (): boolean => document.querySelector(".post-content mjx-container") !== null;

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
  if (!article) return skip(t, "copy of MathJax");
  const tab = await openArticle(t);
  await tab.until(() => [...document.fonts].some(({ family, status }) => /MJX/.test(family) && status === "loaded"));
  const { formulas, copies, errors } = await tab.run(() => {
    const count = (selector: string): number => document.querySelectorAll(selector).length;
    return {
      formulas: count("mjx-container"),
      copies: count("mjx-container > mjx-assistive-mml > math"),
      errors: count("[data-mjx-error]"),
    };
  });
  t.diagnostic(`${formulas} formulas in ${article}`);
  assert.deepEqual({ copies, errors }, { copies: formulas, errors: 0 });
  const isElsewhere = (address: string): boolean => /mathjax/i.test(address) && !address.startsWith(site.origin);
  assert.deepEqual(tab.requests.filter(isElsewhere), []);
  assert.deepEqual(tab.problems, []);
});

test("the wheel over a formula moves the page, not the formula", async (t) => {
  if (!article) return skip(t, "copy of MathJax");
  const tab = await openArticle(t);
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
  if (!article) return skip(t, "copy of MathJax");
  const tab = await openArticle(t);
  const isSvg = (): boolean => document.querySelector("mjx-container svg") !== null;
  assert.equal(await tab.run(isSvg), false);
  await choose(tab, "renderer", "SVG");
  await tab.until(isSvg);
  await tab.go(article);
  await tab.until(isSvg);
  assert.deepEqual(tab.problems, []);
});

test("a reader can have the formulas in words, on the next page as well", async (t) => {
  if (!article) return skip(t, "copy of MathJax");
  const tab = await openArticle(t);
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
  const post = await site.postWith(new RegExp(`/read/\\?book=[^]*${SCRIPT.source}`));
  if (!post) return skip(t, "copy of MathJax");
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
