// The Atom 1.0 (RFC 4287) feeds of a language: the one of its home page, and those of its sections with articles.

import { isDeepStrictEqual } from "node:util";
import { linkedPath, ownPath, serverPath } from "./addresses.ts";
import { checkFeedPage } from "./feed-page.ts";
import type { Rule } from "./headers.ts";
import type { Site } from "./site.ts";
import type { Language } from "./sitemap.ts";
import { contentsOf, decodeText, rawAttribute, textsOf, withoutCdata } from "./xml.ts";

const ENTRY = /<entry\b[^>]*>([\s\S]*?)<\/entry>/g;
/** The text of an entry. It can quote markup that says nothing about the entry. */
const BODY = /<(summary|content)\b[^>]*>[\s\S]*?<\/\1>/g;
const LINK_TAG = /<link\b([^>]*)>/g;
const CATEGORY_TAG = /<category\b([^>]*)>/g;
const AUTHOR = /<author\b[^>]*>([\s\S]*?)<\/author>/g;
const AUTHOR_NAME = /<name>([\s\S]*?)<\/name>/g;
const UPDATED = /<updated>([\s\S]*?)<\/updated>/g;
const PUBLISHED = /<published>([\s\S]*?)<\/published>/g;
const ID = /<id>([\s\S]*?)<\/id>/g;
const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

/** Checks the Atom feeds that a language has. Returns their number. */
export function checkAtomFeeds(language: Language, rules: Rule[], site: Site): number {
  const { atom, sections } = site.options;
  if (atom === "skip") return 0;
  const articles = [...language.articles.keys()];
  const folders = ["", ...sections.map((section) => `/${section}`)].map((folder) => `${language.prefix}${folder}/`);
  let feeds = 0;
  for (const folder of folders) {
    const feed = `${folder}atom.xml`;
    if (site.files.exists(feed)) {
      checkFeed(feed, language, rules, site);
      feeds += 1;
    } else if (atom === "require" && articles.some((path) => path.startsWith(folder))) {
      site.report(feed, `missing ${feed}`);
    }
  }
  return feeds;
}

function checkFeed(feed: string, language: Language, rules: Rule[], site: Site): void {
  const xml = withoutCdata(site.files.read(feed));
  if (!/<feed\b[^>]*xmlns="http:\/\/www\.w3\.org\/2005\/Atom"/.test(xml)) {
    site.report(feed, "missing Atom 1.0 namespace");
  }
  checkFeedPage(xml, feed, rules, site);
  const head = xml.replace(ENTRY, "");
  const [feedId] = textsOf(head, ID);
  if (!feedId) site.report(feed, "missing Atom <id>");
  const [feedUpdated] = textsOf(head, UPDATED);
  if (!feedUpdated || !RFC3339.test(feedUpdated)) site.report(feed, "invalid Atom <updated> timestamp");

  const selfHref = linkHref(head, "self");
  if (selfHref !== undefined && linkedPath(selfHref, feed, site) !== feed) {
    site.report(feed, `wrong self link ${selfHref}`);
  }
  const entries = contentsOf(xml, ENTRY);
  if (!entries.length && language.articles.size) site.report(feed, "empty Atom feed");
  for (const entry of entries) checkEntry(entry.replace(BODY, ""), feed, language, site);
}

function linkHref(fragment: string, relation: string): string | undefined {
  const attrs = contentsOf(fragment, LINK_TAG).find((tag) => (rawAttribute(tag, "rel") ?? "alternate") === relation);
  return attrs === undefined ? undefined : decodeText(rawAttribute(attrs, "href") ?? "");
}

function checkEntry(entry: string, feed: string, { articles }: Language, site: Site): void {
  const link = linkHref(entry, "alternate");
  const url = link === undefined ? null : URL.parse(link);
  const path = ownPath(url, site);
  if (path === null) {
    site.report(feed, linkProblem(link, url));
    return;
  }
  const report = (reason: string): void => site.report(`${feed} ${path}`, reason);
  const [entryId] = textsOf(entry, ID);
  if (!entryId) report("missing Atom entry <id>");
  const [updated] = textsOf(entry, UPDATED);
  if (!updated || !RFC3339.test(updated)) report("invalid Atom entry <updated>");
  const [published] = textsOf(entry, PUBLISHED);
  if (published !== undefined && !RFC3339.test(published)) report("invalid Atom entry <published>");

  const categories = contentsOf(entry, CATEGORY_TAG).map((attrs) => decodeText(rawAttribute(attrs, "term") ?? ""));
  if (!categories.every(Boolean)) report("empty Atom <category>");

  const article = articles.get(path);
  if (!article) {
    const isPage = site.options.atom !== "require" && site.files.exists(path);
    if (!isPage) site.report(feed, `invalid entry ${link}`);
    return;
  }

  if (article.topics.size && !categories.length) report("missing Atom <category> for tagged article");
  const authors = contentsOf(entry, AUTHOR).flatMap((block) => textsOf(block, AUTHOR_NAME));
  const mustAgree = site.options.strictAuthors || (authors.length > 0 && article.authors.length > 0);
  const agree = authors.length > 0 && isDeepStrictEqual(authors, article.authors);
  if (mustAgree && !agree) report("wrong Atom author");
}

function linkProblem(link: string | undefined, url: URL | null): string {
  if (link === undefined) return "missing entry link";
  return url && serverPath(url) !== null ? `off-origin or invalid entry link ${link}` : "invalid entry link";
}
