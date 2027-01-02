// Pages link to their feeds, so people open them too, and get a page with a link to each entry. These tests fit any
// site with this theme. They run in Chrome, or in the engine that ENGINE names: firefox, or webkit, which is the one of
// Safari.

import assert from "node:assert/strict";
import { type TestContext, after, test } from "node:test";
import { contentsOf, decodeText, rawAttribute, withoutCdata } from "../lib/check-site/xml.ts";
import { startChrome } from "./chrome.ts";
import { type Tab, startEngine } from "./playwright.ts";
import { type Look, lookAtRings } from "./rings.ts";
import { openSite, skip } from "./site.ts";

const site = await openSite();
const { ENGINE } = process.env;
const browser = ENGINE ? await startEngine(ENGINE, site.origin) : await startChrome(site.origin);
after(async () => {
  await browser.close();
  site.close();
});

async function openTab(t: TestContext): Promise<Tab> {
  const tab = await browser.openTab();
  t.after(() => tab.close());
  return tab;
}

interface Entry {
  title: string;
  address: string;
}

/** The entries of a feed as a feed reader finds them, or nothing when the site has no such feed. */
async function readEntries(path: string): Promise<Entry[]> {
  const answer = await fetch(site.origin + path);
  if (!answer.ok) return [];
  const xml = withoutCdata(await answer.text());
  return contentsOf(xml, /<(?:item|entry)\b[^>]*>([\s\S]*?)<\/(?:item|entry)>/g).map((entry) => {
    const [title = ""] = contentsOf(entry, /<title>([\s\S]*?)<\/title>/g);
    const [link = ""] = contentsOf(entry, /<link>([\s\S]*?)<\/link>/g);
    const [attributes = ""] = contentsOf(entry, /<link\b([^>]*rel="alternate"[^>]*)>/g);
    return { title: decodeText(title), address: decodeText(link || (rawAttribute(attributes, "href") ?? "")) };
  });
}

/** What a person sees of each entry, and what programs hear of the page. */
const describePage = () => {
  const home = document.querySelector<HTMLAnchorElement>("h1 > a");
  const root = document.documentElement;
  return {
    entries: [...document.querySelectorAll<HTMLAnchorElement>("main li > h2 > a")].map((link) => ({
      title: link.textContent ?? "",
      address: link.href,
    })),
    days: [...document.querySelectorAll("main li time")].filter(({ textContent }) => textContent).length,
    name: document.title,
    language: root.lang,
    heading: home?.textContent ?? "",
    isHomeLinked: home?.href.startsWith("http") ?? false,
    hint: document.querySelector(".notice")?.textContent ?? "",
    isStyled: getComputedStyle(root).maxWidth !== "none",
    sticksOut: root.scrollWidth > innerWidth,
  };
};

const FEEDS = ["/index.xml", "/posts/index.xml", "/atom.xml"];

for (const path of FEEDS) {
  test(`${path} is a page with a link to each of its entries`, async (t) => {
    const entries = await readEntries(path);
    if (!entries.length) return skip(t, `feed at ${path}`);
    const tab = await openTab(t);
    for (const width of [1280, 320]) {
      await tab.resize(width);
      await tab.go(path);
      await tab.until(() => document.querySelector("main li") !== null);
      const page = await tab.run(describePage);
      assert.deepEqual(page.entries, entries);
      assert.equal(page.days, entries.length);
      assert.ok(page.heading && page.isHomeLinked && page.hint && page.language && page.isStyled);
      assert.ok(page.name.includes(page.heading), page.name);
      assert.equal(page.sticksOut, false, `${path} is wider than a window of ${width} px`);
    }
    assert.deepEqual(tab.problems, []);
  });

  test(`${path} shows the titles and addresses of its entries where its script does not run`, async (t) => {
    const entries = await readEntries(path);
    if (!entries.length) return skip(t, `feed at ${path}`);
    const tab = await openTab(t);
    await tab.block(["*/feed-page.*.js"]);
    await tab.go(path);
    const shown = await tab.run(() => {
      const seen = [...document.querySelectorAll("item > *, entry > *")].filter((part) => part.checkVisibility());
      return [...new Set(seen.map(({ nodeName }) => nodeName))].sort().map((name) => ({
        name,
        count: seen.filter(({ nodeName }) => nodeName === name).length,
      }));
    });
    assert.deepEqual(shown, [
      { name: "link", count: entries.length },
      { name: "title", count: entries.length },
    ]);
  });
}

test("the ring of the focus is whole all the way down the page of a feed", async (t) => {
  const [path] = FEEDS;
  if (!path || !(await readEntries(path)).length) return skip(t, `feed at ${path}`);
  const tab = await openTab(t);
  await tab.resize(390, 300); // Even a short list has to scroll here.
  await tab.go(path);
  await tab.press("Tab"); // After a click, there is no ring.
  const look: Look = { most: 60, frames: ENGINE === "webkit" ? 3 : 1, leavesParts: ENGINE === "firefox" };
  const { count, flaws } = await tab.run(lookAtRings, "body", look);
  assert.ok(count, "nothing got the focus");
  assert.deepEqual(flaws, []);
});
