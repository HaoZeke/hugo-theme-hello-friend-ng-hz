// The scripts of a page come after it is painted. Nothing may move then, and the header has to
// work before the scripts of other hosts have answered.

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

/** The scripts of every page have run. */
const hasButtons = (): boolean => document.querySelector("#toggleTheme:not([hidden])") !== null;

/** Opens a page at every width, lets its scripts come once it is painted, and compares the places of its parts. */
async function expectNoJump(t: TestContext, path: string, parts: string[]): Promise<void> {
  const compare = async (width: number): Promise<void> => {
    const tab = await openTab(t, width);
    // This one gives the page its theme before anything of it is drawn.
    const letCome = await tab.holdScripts((address) => !address.includes("/theme-init."));
    await tab.go(path, "painted");
    assert.equal(await tab.run(hasButtons), false, "The scripts have not waited");
    const places = await tab.run(measure, parts);
    const start = await tab.run(() => performance.now());
    await letCome();
    await tab.until(hasButtons);
    await tab.until(() => document.readyState === "complete");
    await pause(500); // For a script that reads a file of the site first.
    const jumps = await tab.run(jumpsSince, start);
    assert.deepEqual({ width, ...(await tab.run(measure, parts)), jumps }, { width, ...places, jumps: [] });
  };
  await Promise.all(WIDTHS.map(compare));
}

for (const path of ["/", "/posts/", "/series/", "/categories/", "/tags/", "/stats/", "/packages/", "/search/"]) {
  test(`nothing on ${path} moves when the scripts come`, async (t) => {
    if (!(await fetch(new URL(path, site.origin))).ok) return skip(t, path);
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

test("the header works while the scripts of other hosts have not come", async (t) => {
  const link = await site.postWith(/<script\b[^>]*\ssrc="?https:/);
  if (!link) return skip(t, "script of another host");
  const tab = await openTab(t, 380);
  await tab.holdScripts((address) => !address.startsWith(site.origin));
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
  assert.notEqual(await tab.run(() => document.readyState), "complete", "The other hosts have answered");
});
