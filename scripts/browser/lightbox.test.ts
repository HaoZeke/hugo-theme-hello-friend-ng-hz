// The image viewer makes a button of each picture. Until a reader uses it, nothing may look
// different: a picture keeps the place and the size that the styles of the page give it.

import assert from "node:assert/strict";
import { type TestContext, after, test } from "node:test";
import { type Tab, startChrome } from "./chrome.ts";
import { openSite } from "./site.ts";

const site = await openSite();
const chrome = await startChrome(site.origin);
after(async () => {
  await chrome.close();
  site.close();
});

const STYLES = [
  "display: block; width: 200px; margin-inline: auto",
  "width: 50%",
  "display: inline-block; width: 40px",
  "float: right; width: 120px",
];

/** Finds a page on which the viewer works, and the address of a picture there. */
async function findPicture(tab: Tab): Promise<{ page: string; address: string }> {
  const rows = (await (await fetch(`${site.origin}/index.json`)).json()) as { link: string }[];
  for (const { link } of rows) {
    const html = await (await fetch(new URL(link, site.origin))).text();
    if (!html.includes("/js/lightbox")) continue;
    await tab.go(link);
    const address = await tab.run(() => document.querySelector<HTMLImageElement>("[data-lightbox-ready]")?.src);
    if (address) return { page: link, address };
  }
  return assert.fail("The viewer has no picture on any page of the site");
}

/** Adds a picture to the end of the text, once in each style, and waits until all of them are there. */
const addPictures = async (address: string, styles: string[]): Promise<void> => {
  const pictures = styles.map((style) => {
    const picture = new Image();
    picture.src = address;
    picture.alt = style;
    picture.style.cssText = style;
    picture.dataset.added = "";
    const paragraph = document.createElement("p");
    paragraph.append("Text before ", picture, " and after it.");
    document.querySelector(".post-content")?.append(paragraph);
    return picture;
  });
  await Promise.all([document.fonts.ready, ...pictures.map((picture) => picture.decode())]);
};

/** The place of each added picture in its paragraph, its size, and the height of the paragraph. */
const measure = (): number[][] =>
  [...document.querySelectorAll("[data-added]")].map((picture) => {
    const { x, y, width, height } = picture.getBoundingClientRect();
    const paragraph = (picture.closest("p") ?? picture).getBoundingClientRect();
    return [x - paragraph.x, y - paragraph.y, width, height, paragraph.height];
  });

/** Runs the script of the viewer that the page names. */
const startViewer = (): Promise<void> =>
  new Promise((resolve, reject) => {
    const named = document.querySelector<HTMLScriptElement>('script[src*="/js/lightbox"]');
    const script = document.createElement("script");
    script.src = named?.src ?? "";
    script.integrity = named?.integrity ?? "";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Not loaded: ${script.src}`));
    document.head.append(script);
  });

/** Opens a page without the viewer, and adds pictures to it. */
async function openPictures(t: TestContext): Promise<Tab> {
  const tab = await chrome.openTab();
  t.after(() => tab.close());
  const { page, address } = await findPicture(tab);
  await tab.block(["*/js/lightbox*"]);
  await tab.go(page);
  await tab.run(addPictures, address, STYLES);
  await tab.block([]);
  return tab;
}

test("the viewer moves no picture and changes no size", async (t) => {
  const tab = await openPictures(t);
  const before = await tab.run(measure);
  assert.equal(before.length, STYLES.length);
  await tab.run(startViewer);
  assert.equal(await tab.run(() => document.querySelectorAll("[data-added][data-lightbox-ready]").length), before.length);
  assert.deepEqual(await tab.run(measure), before);
});

test("a click, Enter and Space open a picture, and Escape gives the focus back to it", async (t) => {
  const tab = await openPictures(t);
  await tab.run(startViewer);
  const isOpen = (): boolean => document.querySelector<HTMLDialogElement>("dialog.lightbox")?.open === true;
  const isBack = (): boolean =>
    document.querySelector<HTMLDialogElement>("dialog.lightbox")?.open === false &&
    document.activeElement === document.querySelector("[data-added]");
  // Not the scroll position: that also changes when something above the picture gets another height.
  const top = (): number => document.querySelector("[data-added]")?.getBoundingClientRect().top ?? Number.NaN;
  const open = {
    click: () => tab.click("[data-added]"),
    Enter: () => tab.press("Enter"),
    Space: () => tab.press(" "),
  };
  for (const [name, act] of Object.entries(open)) {
    const place = await tab.run(top);
    await act();
    // The key that has opened the viewer must not go on to its close button.
    assert.equal(await tab.run(isOpen), true, name);
    await tab.press("Escape");
    await tab.until(isBack);
    // Space would scroll by nearly a window. The browser rounds, so a pixel is nothing.
    const moved = (await tab.run(top)) - place;
    if (name !== "click") assert.ok(Math.abs(moved) <= 1, `${name} has moved the picture by ${moved} px`);
  }
});
