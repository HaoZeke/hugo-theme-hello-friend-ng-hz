// The JSON feed of a language, in version 1.1 of the format: https://www.jsonfeed.org/version/1.1/

import { isDeepStrictEqual } from "node:util";
import { text } from "../../../assets/js/lib/json.ts";
import { linkedPath } from "./addresses.ts";
import { namesOf } from "./authors.ts";
import { elementsIn } from "../elements.ts";
import { checkLinks } from "./links.ts";
import { articleAt, entryName, fieldsOf, readListing } from "./listing.ts";
import { type Page, readContent } from "./page.ts";
import type { Site } from "./site.ts";
import type { Language } from "./sitemap.ts";

type Fields = Record<string, unknown>;

const RFC_3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

/** Checks the JSON feed. Returns the number of articles in it. */
export function checkJsonFeed(language: Language, site: Site): number {
  const path = `${language.prefix}/feed.json`;
  const name = path.slice(1);
  const report = (reason: string): void => site.report(name, reason);
  const file = readListing(path, site.options.jsonFeed, site);
  if (file === undefined) return 0;
  const feed = fieldsOf(file);
  if (!Array.isArray(feed.items)) {
    report("expected items array");
    return 0;
  }
  checkFeed(feed, path, language, site);
  if (!isExpectedCount(feed.items.length, language.articles.size, site.options.feedLimit)) {
    report("unexpected entry count");
  }

  const seen = new Set<Page>();
  let last = Infinity;
  for (const item of feed.items.map(fieldsOf)) {
    const article = articleAt(item.url, language, site);
    const date = timeOf(item.date_published);
    const isComplete = item.id === item.url && item.title && item.content_html && date <= last;
    if (!article || seen.has(article) || !isComplete) {
      report(`invalid entry ${entryName(item.url, site)}`);
      continue;
    }
    seen.add(article);
    last = date;
    checkItem(item, article, `${name} ${article.path}`, site);
  }
  return seen.size;
}

/** Checks what a feed says about itself. */
function checkFeed(feed: Fields, path: string, { prefix }: Language, site: Site): void {
  const report = (reason: string): void => site.report(path.slice(1), reason);
  const leadsTo = (address: unknown, page: string): boolean => linkedPath(String(address), "/", site) === page;
  if (feed.version !== "https://jsonfeed.org/version/1.1") report("expected JSON Feed 1.1 version");
  if (typeof feed.title !== "string" || !feed.title.trim()) report("missing feed title");
  if (feed.author !== undefined) report("deprecated JSON Feed 1.0 singular author");
  if (!leadsTo(feed.home_page_url, `${prefix}/`)) report(`wrong home_page_url ${feed.home_page_url}`);
  if (!leadsTo(feed.feed_url, path)) report(`wrong feed_url ${feed.feed_url}`);
}

/** Whether a feed has as many items as it should. Without a limit, it may leave out older articles. */
function isExpectedCount(items: number, articles: number, limit?: number): boolean {
  if (limit !== undefined) return items === Math.min(limit, articles);
  return items <= articles && (items > 0 || articles === 0);
}

/** The time of a date in a feed, or NaN when it is not one. */
function timeOf(date: unknown): number {
  return RFC_3339.test(text(date)) ? Date.parse(text(date)) : Number.NaN;
}

function checkItem(item: Fields, article: Page, name: string, site: Site): void {
  const report = (reason: string): void => site.report(name, reason);
  if (item.author !== undefined) report("deprecated JSON Feed 1.0 singular author");
  if (item.tags !== undefined && !areTags(item.tags)) report("invalid JSON Feed tags");
  const needsByline = site.options.strictAuthors || (article.authors.length > 0 && item.authors != null);
  if (needsByline && !isDeepStrictEqual(namesOf(item.authors), article.authors)) report("wrong feed byline");

  const elements = elementsIn(site.parser.parseFragment(text(item.content_html)));
  checkLinks(readContent(elements, name, site).addresses, article.path, site, name);
}

function areTags(tags: unknown): boolean {
  return Array.isArray(tags) && tags.every((tag) => typeof tag === "string" && tag.trim());
}
