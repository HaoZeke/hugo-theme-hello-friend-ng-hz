// Checks a whole site: every page in its sitemap, what the pages say about each other, and the
// files that list them. The other files in this folder have one part of this each.

import type { Parser } from "../html.ts";
import { checkAtomFeeds } from "./atom.ts";
import { checkCodeLinks } from "./code-links.ts";
import { checkBlogroll, checkFeedsPage, checkReaderPage } from "./directories.ts";
import { checkWorker, readRules } from "./headers.ts";
import { checkJsonFeed } from "./json-feed.ts";
import { checkLinks, linkedPaths } from "./links.ts";
import { checkManifest } from "./manifest.ts";
import { checkOpds, opdsFilesOf } from "./opds.ts";
import { checkOpml, opmlFilesOf } from "./opml.ts";
import { type Page, readPage } from "./page.ts";
import { type Policy, readPolicy } from "./policy.ts";
import { checkRssFeeds } from "./rss.ts";
import { checkSearchIndex } from "./search-index.ts";
import { checkSeries } from "./series.ts";
import { detectBasePath, readLanguages, readSitemap } from "./sitemap.ts";
import { checkSpeculationRules } from "./speculation-rules.ts";
import { checkStylesheets } from "./styles.ts";

/** The files of a site. A path that ends with a slash is that of a page. */
export interface SiteFiles {
  exists(path: string): boolean;
  read(path: string): string;
}

/** Whether a file has to be there. With "auto" it is checked when it is. */
export type Presence = "require" | "auto" | "skip";

export interface Options {
  /** The folders with articles, such as "posts". */
  sections: string[];
  /** The folder of the site on its server, such as "/blog/". Without it, the sitemap tells. */
  basePath?: string;
  searchIndex: Presence;
  jsonFeed: Presence;
  /** The number of items in the JSON feed of a site that has as many articles. */
  feedLimit?: number;
  /** With "require", every item in an RSS feed is an article. */
  rss: Presence;
  /** With "require", every entry in an Atom feed is an article. */
  atom: Presence;
  require404: boolean;
  /** Whether an image needs a text even when its page marks it as decoration with an empty one. */
  requireAlt: boolean;
  /** The paths of styles that may have !important. */
  ignoreCss?: RegExp;
  /** Whether everything that names the authors of an article must name the same. */
  strictAuthors: boolean;
}

/** What the checks share. */
export interface Site {
  /** The address of the home page. */
  home: URL;
  basePath: string;
  files: SiteFiles;
  options: Options;
  parser: Parser;
  /** What the pages may load. */
  policy: Policy;
  /** The pages in the sitemap, by their paths. */
  pages: Map<string, Page>;
  report(name: string, reason: string): void;
}

/** Takes what is wrong with the page or the file that is being checked. */
export type Report = (reason: string) => void;

/** How much was checked, and what is wrong. */
export interface Result {
  pages: number;
  articles: number;
  searchEntries: number;
  feedItems: number;
  rssFeeds: number;
  atomFeeds: number;
  opmlFeeds: number;
  opdsFeeds: number;
  errors: string[];
}

export function checkSite(files: SiteFiles, options: Options, parser: Parser): Result {
  const result: Result = {
    pages: 0,
    articles: 0,
    searchEntries: 0,
    feedItems: 0,
    rssFeeds: 0,
    atomFeeds: 0,
    opmlFeeds: 0,
    opdsFeeds: 0,
    errors: [],
  };
  const fail = (reason: string): Result => ({ ...result, errors: [`sitemap.xml: ${reason}`] });
  if (!files.exists("/sitemap.xml")) return fail("missing sitemap.xml");
  const sitemap = readSitemap("sitemap.xml", files.read("/sitemap.xml"), parser);
  const [address] = sitemap.addresses;
  if (!address) return fail("no URLs in sitemap.xml");
  const first = URL.parse(address);
  if (!first) return fail(`invalid first URL ${address}`);

  const basePath = options.basePath ?? detectBasePath(first, sitemap, files);
  const rules = readRules(files.exists("/_headers") ? files.read("/_headers") : "");
  // Many pages can have the same thing wrong with a file. One message is enough.
  const errors = new Set<string>();
  const site: Site = {
    home: new URL(basePath, first.origin),
    basePath,
    files,
    options,
    parser,
    policy: readPolicy(rules),
    pages: new Map(),
    report: (name, reason) => void errors.add(`${name}: ${reason}`),
  };
  const languages = readLanguages(sitemap, site);
  const pages = [...site.pages.values()];
  for (const page of pages) checkLinks(page.addresses, page.path, site);
  checkCodeLinks(site);
  checkSeries(site);
  checkStylesheets(new Set(pages.flatMap((page) => page.stylesheets)), site);
  for (const manifest of new Set(pages.flatMap((page) => page.manifests))) checkManifest(manifest, site);
  checkNotFoundPage(languages[0]?.prefix ?? "", site);
  checkWorker(rules, site);
  checkSpeculationRules(rules, site);

  const opmlFiles = new Set(pages.flatMap((page) => page.opmlFiles).filter((path) => files.exists(path)));
  const opdsFiles = new Set(pages.flatMap((page) => page.opdsFiles).filter((path) => files.exists(path)));
  for (const language of languages) {
    const home = `${language.prefix}/`;
    if (!site.pages.has(home)) site.report(language.sitemap, `missing home page ${home}`);
    result.articles += language.articles.size;
    const cited = new Map<string, string>();
    for (const { path, citationKey } of language.articles.values()) {
      if (!citationKey) continue;
      const other = cited.get(citationKey);
      if (other) site.report(path, `citation key ${citationKey} also belongs to ${other}`);
      else cited.set(citationKey, path);
    }
    result.searchEntries += checkSearchIndex(language, site);
    result.feedItems += checkJsonFeed(language, site);
    result.rssFeeds += checkRssFeeds(language, rules, site);
    result.atomFeeds += checkAtomFeeds(language, rules, site);
    const ownFiles = opmlFilesOf(language, site);
    for (const file of ownFiles) opmlFiles.add(file);
    const ownOpds = opdsFilesOf(language, site);
    for (const file of ownOpds) opdsFiles.add(file);
    checkFeedsPage(language, ownFiles, ownOpds, site);
    checkReaderPage(language, ownOpds, site);
    checkBlogroll(language, ownFiles, site);
  }
  for (const file of opmlFiles) checkOpml(file, site);
  for (const file of opdsFiles) checkOpds(file, rules, site);
  // Without articles there is nothing that a required file could leave out.
  const needsArticles = [options.searchIndex, options.jsonFeed, options.rss, options.atom].includes("require");
  if (needsArticles && !result.articles) site.report("sitemap.xml", `no articles in ${options.sections.join(", ")}`);
  return {
    ...result,
    pages: pages.length,
    opmlFeeds: opmlFiles.size,
    opdsFeeds: opdsFiles.size,
    errors: [...errors],
  };
}

/** Checks the page for addresses that lead nowhere. It is in no sitemap. */
function checkNotFoundPage(prefix: string, site: Site): void {
  const path = "/404.html";
  if (!site.files.exists(path)) {
    if (site.options.require404) site.report(path, `missing ${path}`);
    return;
  }
  const page = readPage(path, prefix, site);
  checkLinks(page.addresses, path, site);
  checkStylesheets(page.stylesheets, site);
  const linked = linkedPaths(page, site);
  if (!linked.has("/") && !linked.has(`${prefix}/`)) site.report(path, "missing recovery link to home");
}
