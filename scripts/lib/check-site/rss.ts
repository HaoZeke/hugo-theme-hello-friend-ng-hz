// The RSS feeds of a language: the one of its home page, and those of its sections with articles.

import { isDeepStrictEqual } from "node:util";
import { linkedPath, ownPath, serverPath } from "./addresses.ts";
import type { Site } from "./site.ts";
import type { Language } from "./sitemap.ts";
import { contentsOf, decodeText, rawAttribute, textsOf, withoutCdata } from "./xml.ts";

const STYLESHEET = /<\?xml-stylesheet\b([\s\S]*?)\?>/g;
const CHANNEL_LINK = /<atom:link\b([^>]*)>/g;
const ITEM = /<item\b[^>]*>([\s\S]*?)<\/item>/g;
/** The text of an item. It can quote markup that says nothing about the item. */
const BODY = /<(description|content:encoded)\b[^>]*>[\s\S]*?<\/\1>/g;
const LINK = /<link>([\s\S]*?)<\/link>/g;
const CATEGORY = /<category\b[^>]*>([\s\S]*?)<\/category>/g;
const CREATOR = /<dc:creator>([\s\S]*?)<\/dc:creator>/g;

/** Checks the feeds that a language has. Returns their number. */
export function checkRssFeeds(language: Language, site: Site): number {
  const { rss, sections } = site.options;
  if (rss === "skip") return 0;
  const articles = [...language.articles.keys()];
  const folders = ["", ...sections.map((section) => `/${section}`)].map((folder) => `${language.prefix}${folder}/`);
  let feeds = 0;
  for (const folder of folders) {
    const feed = `${folder}index.xml`;
    if (site.files.exists(feed)) {
      checkFeed(feed, language, site);
      feeds += 1;
    } else if (rss === "require" && articles.some((path) => path.startsWith(folder))) {
      site.report(feed, `missing ${feed}`);
    }
  }
  return feeds;
}

function checkFeed(feed: string, language: Language, site: Site): void {
  const xml = withoutCdata(site.files.read(feed));
  const problem = stylesheetProblem(xml, feed, site);
  if (problem) site.report(feed, problem);
  const address = ownAddress(xml.replace(ITEM, ""));
  if (address !== undefined && linkedPath(address, feed, site) !== feed) {
    site.report(feed, `wrong self link ${address}`);
  }
  const items = contentsOf(xml, ITEM);
  if (!items.length && language.articles.size) site.report(feed, "empty RSS feed");
  for (const item of items) checkItem(item.replace(BODY, ""), feed, language, site);
}

/** With a stylesheet, a browser shows a feed as a page. Without one, it shows the source. */
function stylesheetProblem(xml: string, feed: string, site: Site): string | undefined {
  const [instruction] = contentsOf(xml, STYLESHEET);
  if (instruction === undefined) return "missing <?xml-stylesheet?> XSLT processing instruction";
  const address = rawAttribute(instruction, "href");
  if (rawAttribute(instruction, "type")?.toLowerCase() !== "text/xsl" || !address) {
    return "invalid <?xml-stylesheet?> attributes";
  }
  const href = decodeText(address);
  const path = linkedPath(href, feed, site);
  if (path === null || !site.files.exists(path)) return `missing XSLT stylesheet ${href}`;
  const isStylesheet = /<xsl:(?:stylesheet|transform)\b/.test(site.files.read(path));
  return isStylesheet ? undefined : `invalid XSLT stylesheet ${path}`;
}

/** The address that a feed gives as its own. A reader subscribes to it, and a hub knows the feed by it. */
function ownAddress(channel: string): string | undefined {
  const link = contentsOf(channel, CHANNEL_LINK).find((attributes) => rawAttribute(attributes, "rel") === "self");
  return link && decodeText(rawAttribute(link, "href") ?? "");
}

function checkItem(item: string, feed: string, { articles }: Language, site: Site): void {
  const [link] = textsOf(item, LINK);
  const url = link === undefined ? null : URL.parse(link);
  const path = ownPath(url, site);
  if (path === null) {
    site.report(feed, linkProblem(link, url));
    return;
  }
  const report = (reason: string): void => site.report(`${feed} ${path}`, reason);
  const categories = textsOf(item, CATEGORY);
  if (!categories.every(Boolean)) report("empty RSS <category>");
  const article = articles.get(path);
  if (!article) {
    const isPage = site.options.rss !== "require" && site.files.exists(path);
    if (!isPage) site.report(feed, `invalid item ${link}`);
    return;
  }

  if (article.topics.size && !categories.length) report("missing RSS <category> for tagged article");
  const creators = textsOf(item, CREATOR);
  const mustAgree = site.options.strictAuthors || (creators.length > 0 && article.authors.length > 0);
  const agree = creators.length > 0 && isDeepStrictEqual(creators, article.authors);
  if (mustAgree && !agree) report("wrong RSS creator");
}

/** Why an item does not lead to a page of this site. */
function linkProblem(link: string | undefined, url: URL | null): string {
  if (link === undefined) return "missing item link";
  return url && serverPath(url) !== null ? `off-origin or invalid item link ${link}` : "invalid item link";
}
