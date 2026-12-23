// The pages of a site, as its sitemap lists them. The sitemap of a site with several languages
// is an index of other sitemaps: one for each language.

import type { Parser } from "../html.ts";
import { decode, ownPath, pathBelow, serverPath } from "./addresses.ts";
import { elementsIn, labelOf, withTag } from "../elements.ts";
import { type Page, readPage } from "./page.ts";
import type { Site, SiteFiles } from "./site.ts";

export interface Sitemap {
  name: string;
  /** Whether its addresses are those of other sitemaps. */
  isIndex: boolean;
  addresses: string[];
}

export interface Language {
  /** The name of its sitemap. */
  sitemap: string;
  /** The folder of its pages, such as "/en", or "" when they are at the root of the site. */
  prefix: string;
  /** By their paths. */
  articles: Map<string, Page>;
}

export function readSitemap(name: string, xml: string, parser: Parser): Sitemap {
  const elements = elementsIn(parser.parseFragment(xml));
  return {
    name,
    isIndex: withTag(elements, "sitemapindex", "sitemap").length > 0,
    addresses: withTag(elements, "loc").map(labelOf).filter(Boolean),
  };
}

/** The folder of the site on its server: one that has all addresses in it, and where the first one leads to a file. */
export function detectBasePath(first: URL, { addresses, isIndex }: Sitemap, files: SiteFiles): string {
  let shared = foldersOf(first);
  for (const address of addresses.slice(1)) {
    const url = URL.parse(address);
    if (url?.origin !== first.origin) continue;
    const folders = foldersOf(url);
    shared = shared.filter((folder) => folders.includes(folder));
    if (shared.length === 1) break;
  }
  const fits = (folder: string): boolean => {
    const path = pathBelow(folder, first);
    // The file /sitemap.xml is the index itself, and not the sitemap of a language.
    return path !== null && !(isIndex && path === "/sitemap.xml") && files.exists(path);
  };
  return shared.find(fits) ?? shared[0] ?? "/";
}

/** The folders that an address is in, from the innermost one up to the root of the server. */
function foldersOf(url: URL): string[] {
  const path = serverPath(url);
  if (path === null) throw new Error(`${decode(url.pathname) === null ? "Malformed" : "Unsafe"} URL ${url}`);
  const names = path.split("/").slice(0, -1).filter(Boolean);
  const folders = ["/"];
  for (const name of names) folders.unshift(`${folders[0]}${name}/`);
  return folders;
}

/** Reads the pages of the site, and sorts its articles by language. */
export function readLanguages(root: Sitemap, site: Site): Language[] {
  const sitemaps = root.isIndex ? childrenOf(root, site) : [root];
  return sitemaps.map((sitemap) => {
    const paths = pagePathsIn(sitemap, site);
    const prefix = root.isIndex ? languagePrefix(paths) : "";
    const articles = new Map<string, Page>();
    for (const path of new Set(paths)) {
      const page = readPage(path, prefix, site);
      site.pages.set(path, page);
      if (page.isArticle) articles.set(path, page);
    }
    return { sitemap: sitemap.name, prefix, articles };
  });
}

/** The sitemaps with pages. An index can name further indexes. */
function childrenOf(root: Sitemap, site: Site): Sitemap[] {
  const indexes = [root];
  const children: Sitemap[] = [];
  const known = new Set(["/sitemap.xml"]);
  for (const index of indexes) {
    for (const address of index.addresses) {
      const path = ownPath(URL.parse(address), site);
      if (path === null || known.has(path)) {
        site.report(index.name, `invalid child sitemap ${address}`);
        continue;
      }
      known.add(path);
      if (!site.files.exists(path)) {
        site.report(index.name, `missing child sitemap ${path}`);
        continue;
      }
      const child = readSitemap(path, site.files.read(path), site.parser);
      (child.isIndex ? indexes : children).push(child);
    }
  }
  return children;
}

/** The pages in a sitemap. A page that an earlier sitemap has is not one of them. */
function pagePathsIn({ name, addresses }: Sitemap, site: Site): string[] {
  const paths: string[] = [];
  for (const address of addresses) {
    const path = ownPath(URL.parse(address), site);
    if (path === null || site.pages.has(path)) site.report(name, `invalid entry ${address}`);
    else if (!site.files.exists(path)) site.report(name, `missing file for ${path}`);
    else paths.push(path);
  }
  return paths;
}

/** The folder of a language: the one page at the top of it is its home page. */
function languagePrefix(paths: string[]): string {
  if (paths.includes("/")) return "";
  const [home = "/", ...others] = paths.filter((path) => /^\/[\w-]+\/$/.test(path));
  const isHome = !others.length || paths.every((path) => path.startsWith(home));
  return isHome ? home.slice(0, -1) : "";
}
