// The pages for people who follow sites: /feeds/ lists the feeds of a language, and /blogroll/
// the sites that its author reads.

import { follow, isWebAddress } from "./addresses.ts";
import { linkedPaths } from "./links.ts";
import type { Site } from "./site.ts";
import type { Language } from "./sitemap.ts";

export function checkFeedsPage({ prefix }: Language, opmlFiles: string[], opdsFiles: string[], site: Site): void {
  const page = site.pages.get(`${prefix}/feeds/`);
  if (!page) return;
  const linked = linkedPaths(page, site);
  for (const feed of [`${prefix}/index.xml`, `${prefix}/atom.xml`, `${prefix}/feed.json`]) {
    if (site.files.exists(feed) && !linked.has(feed)) site.report(page.path, `missing link to ${feed}`);
  }
  if (opmlFiles.length && !opmlFiles.some((file) => linked.has(file))) {
    site.report(page.path, "missing link to OPML feed");
  }
  if (opdsFiles.length && !opdsFiles.some((file) => linked.has(file))) {
    site.report(page.path, "missing link to OPDS catalog");
  }
}

export function checkReaderPage({ prefix }: Language, opdsFiles: string[], site: Site): void {
  const page = site.pages.get(`${prefix}/read/`);
  if (!page || !opdsFiles.length) return;
  const linked = linkedPaths(page, site);
  if (!opdsFiles.some((file) => linked.has(file))) {
    site.report(page.path, "missing link to OPDS catalog");
  }
}

export function checkBlogroll({ prefix }: Language, opmlFiles: string[], site: Site): void {
  const page = site.pages.get(`${prefix}/blogroll/`);
  if (!page) return;
  for (const { href, target, label } of page.directory) {
    if (!href || target !== null) continue;
    if (!isWebAddress(follow(href, page.path, site))) site.report(page.path, `unsafe external link ${href}`);
    if (!label) site.report(page.path, `unlabelled external link ${href}`);
  }
  const linked = linkedPaths(page, site);
  if (opmlFiles.length && !opmlFiles.some((file) => linked.has(file))) {
    site.report(page.path, "missing link to OPML export");
  }
}
