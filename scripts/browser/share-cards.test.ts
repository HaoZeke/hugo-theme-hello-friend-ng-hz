// Beside a link to a page, other sites show a picture with the title of the page on it. A title can
// have any length, so this looks at the pixels: the text has to keep the margins, and the title must
// not reach the names below it.

import assert from "node:assert/strict";
import { after, test } from "node:test";
import { startChrome } from "./chrome.ts";
import { openSite, skip } from "./site.ts";

const site = await openSite();
const chrome = await startChrome(site.origin);
after(async () => {
  await chrome.close();
  site.close();
});

type Part = [x: number, y: number, width: number, height: number];

// Lists have no date, and the home page has no authors.
const TEXTS: Record<string, Part> = {
  date: [80, 72, 1040, 34],
  title: [80, 124, 1040, 90],
  authors: [80, 482, 800, 40],
  site: [80, 528, 800, 34],
};
const GAPS: Record<string, Part> = {
  "left margin": [20, 0, 58, 630],
  "right margin": [1122, 0, 78, 630],
  "space below the title": [80, 466, 800, 14],
};

/** The paths of all pages in a sitemap, lists included. That of a site with several languages names one for each. */
async function pagesIn(sitemap: string): Promise<string[]> {
  const xml = await (await fetch(new URL(sitemap, site.origin))).text();
  const paths = [...xml.matchAll(/<loc>([^<]+)/g)].map(([, address = ""]) => new URL(address).pathname);
  return (await Promise.all(paths.map((path) => (path.endsWith(".xml") ? pagesIn(path) : [path])))).flat();
}

/** The path of the card of a page, or nothing if the page has a picture of its own. */
async function cardOf(page: string): Promise<string | undefined> {
  const html = await (await fetch(new URL(page, site.origin))).text();
  const address = /<meta property="?og:image"? content="?([^">\s]*\/og-base[^">\s]*)/.exec(html)?.[1];
  return address && new URL(address).pathname;
}

/** The names of the parts of a picture that have something drawn on them. */
const drawnParts = async (address: string, parts: Record<string, Part>): Promise<string[]> => {
  const picture = new Image();
  picture.src = address;
  await picture.decode();
  const context = new OffscreenCanvas(picture.naturalWidth, picture.naturalHeight).getContext("2d");
  context?.drawImage(picture, 0, 0);
  return Object.entries(parts).flatMap(([name, [x, y, width, height]]) => {
    const pixels = context?.getImageData(x, y, width, height).data ?? [];
    // The background can change from top to bottom, so each row is compared with its first pixel.
    const row = 4 * width;
    return pixels.some((value, at) => value !== pixels[at - (at % row) + (at % 4)]) ? [name] : [];
  });
};

test("The text of a share card stays in its place", async (t) => {
  const articles = new Set(site.rows.map(({ link }) => new URL(link, site.origin).pathname));
  const tab = await chrome.openTab();
  t.after(() => tab.close());
  await tab.go("/");
  let count = 0;
  for (const page of await pagesIn("/sitemap.xml")) {
    const card = await cardOf(page);
    if (!card) continue;
    count += 1;
    const isCertain = (part: string) => articles.has(page) || (part !== "date" && part !== "authors");
    const drawn = await tab.run(drawnParts, card, { ...TEXTS, ...GAPS });
    assert.deepEqual(drawn.filter(isCertain), Object.keys(TEXTS).filter(isCertain), page);
  }
  if (count === 0) skip(t, "share cards");
});
