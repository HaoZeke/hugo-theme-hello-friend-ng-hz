// Reads one page. This reports what is wrong with the page alone, and keeps what other checks compare.

import { type Target, targetOf, withoutLanguage } from "./addresses.ts";
import { authorsOf } from "./authors.ts";
import { type CodeLinks, readCodeLinks } from "./code-links.ts";
import {
  type Element,
  accessibleName,
  attribute,
  elementsIn,
  labelOf,
  linksIn,
  mediaType,
  valuesOf,
  withClass,
  withTag,
  wordsOf,
} from "../elements.ts";
import { checkMarkup } from "./markup.ts";
import { type SeriesLinks, readSeries } from "./series.ts";
import type { Report, Site } from "./site.ts";

/** What is on a page, or in an article that a feed has. */
export interface Content {
  ids: Set<string>;
  /** Where the links lead, as it is written. */
  links: string[];
  /** Where the links lead, and where the scripts, images, media, styles and feeds are. */
  addresses: Set<string>;
  /** The paths of styles on this site. */
  stylesheets: string[];
  /** The paths of OPML files on this site. */
  opmlFiles: string[];
  /** The links in a list of sites. */
  directory: { href: string; target: Target; label: string }[];
  /** The names of the topics of an article, by the paths of their pages. */
  topics: Map<string, string>;
  series: SeriesLinks;
  code: CodeLinks;
}

export interface Page extends Content {
  path: string;
  title: string;
  isArticle: boolean;
  authors: string[];
}

const OPML = "text/x-opml";
const FEED_TYPES = ["application/rss+xml", "application/atom+xml", "application/feed+json", OPML];

/** Reads the page at a path. `prefix` is the folder of its language, such as "/en", or "". */
export function readPage(path: string, prefix: string, site: Site): Page {
  const { sections, strictAuthors } = site.options;
  const report: Report = (reason) => site.report(path, reason);
  const elements = elementsIn(site.parser.parse(site.files.read(path)));
  const headings = withTag(elements, "h1").map(labelOf);
  const title = headings.at(-1) ?? "";
  if (withTag(elements, "main").length !== 1 || headings.length !== 1 || !title) {
    report("expected one main and one named h1");
  }
  const place = withoutLanguage(path, prefix);
  const isArchive = /^\/series\/[^/]+\/$/.test(place);
  const isArticle = isArticlePath(place, sections);
  const authors = isArticle ? authorsOf(elements, strictAuthors, report) : [];
  return { ...readContent(elements, path, site, isArchive), path, title, isArticle, authors };
}

/** Whether a page is below one of the sections, and is not a further page of the list of a section. */
function isArticlePath(path: string, sections: string[]): boolean {
  const names = sections.flatMap((section) => (path.startsWith(`/${section}/`) ? path.slice(section.length + 2) : []));
  return names.some((name) => /^.+\/$/.test(name)) && !names.some((name) => /^page\/\d+\/$/.test(name));
}

/** Reads the content of a page. Messages have the name in them, and relative links start there. */
export function readContent(elements: Element[], name: string, site: Site, isArchive = false): Content {
  checkMarkup(elements, (reason) => site.report(name, reason));
  const target = (link: Element): Target => targetOf(link, name, site);
  const links = valuesOf(withTag(elements, "a"), "href");
  const media = valuesOf(withTag(elements, "script", "img", "source", "audio", "video"), "src");
  const related = withTag(elements, "link");
  const stylesheets = related.filter((link) => hasRelation(link, "stylesheet"));
  const feeds = related.filter((link) => hasRelation(link, "alternate") && FEED_TYPES.includes(mediaType(link)));
  const opmlFeeds = feeds.filter((link) => mediaType(link) === OPML);
  return {
    ids: new Set(valuesOf(elements, "id")),
    links,
    addresses: new Set([...links, ...media, ...valuesOf([...stylesheets, ...feeds], "href")]),
    stylesheets: stylesheets.flatMap((link) => target(link) ?? []),
    opmlFiles: opmlFeeds.flatMap((link) => target(link) ?? []),
    directory: withClass(elements, "directory-list").flatMap(linksIn).map((link) => ({
      href: attribute(link, "href") ?? "",
      target: target(link),
      label: accessibleName(link),
    })),
    topics: readTopics(elements, target),
    series: readSeries(elements, name, isArchive, site),
    code: readCodeLinks(elements, name, site),
  };
}

function hasRelation(link: Element, relation: string): boolean {
  return wordsOf(link, "rel").some((word) => word.toLowerCase() === relation);
}

function readTopics(elements: Element[], target: (link: Element) => Target): Map<string, string> {
  const topics = new Map<string, string>();
  for (const link of withClass(elements, "article-terms").flatMap(linksIn)) {
    const path = target(link);
    if (path) topics.set(path, labelOf(link));
  }
  return topics;
}
