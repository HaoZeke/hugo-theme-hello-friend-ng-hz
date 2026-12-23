// Links within the site: each one needs a page or a file, and an anchor needs an element with its ID.

import { type Target, decode, follow, isOnServer, linkedPath, pathBelow, serverPath } from "./addresses.ts";
import type { Page } from "./page.ts";
import type { Site } from "./site.ts";

/** Checks what the page at `path` refers to. Messages name the page, unless they get another name. */
export function checkLinks(addresses: Iterable<string>, path: string, site: Site, name = path): void {
  for (const address of addresses) {
    const problem = linkProblem(address, path, site);
    if (problem) site.report(name, problem);
  }
}

function linkProblem(address: string, from: string, site: Site): string | undefined {
  const { basePath, files, pages } = site;
  const url = follow(address, from, site);
  if (!url) return `invalid URL ${address}`;
  if (!isOnServer(url, site)) return undefined;
  if (serverPath(url) === null) return `unsafe URL ${address}`;
  const path = pathBelow(basePath, url);
  if (path === null) return `missing base path ${basePath} in ${address}`;

  const page = pages.get(path) ?? pages.get(`${path}/`) ?? pages.get(path.replace(/\/index\.html$/, "/"));
  if (!page) return files.exists(path) ? undefined : `missing ${path}`;
  const anchor = decode(url.hash.slice(1));
  if (anchor === null) return `malformed anchor ${url.hash}`;
  const [id] = anchor.split(":~:text=");
  return id && !page.ids.has(id) ? `missing ${path}#${id}` : undefined;
}

/** The paths on this site that a page links to. */
export function linkedPaths(page: Page, site: Site): Set<Target> {
  return new Set(page.links.map((href) => linkedPath(href, page.path, site)));
}
