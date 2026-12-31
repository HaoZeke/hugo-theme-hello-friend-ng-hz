// Reads one page. This reports what is wrong with the page alone, and keeps what other checks compare.

import { FORMULA_STYLES } from "../../../assets/js/lib/formula-styles.ts";
import { type Target, targetOf, withoutLanguage } from "./addresses.ts";
import { authorsOf, checkFediverseCreator, checkScholarlyMeta } from "./authors.ts";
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
  withRelation,
  withTag,
} from "../elements.ts";
import { checkJsonLd } from "../json-ld.ts";
import { loadsOf } from "./loads.ts";
import { checkMarkup } from "./markup.ts";
import { checkPolicy } from "./policy.ts";
import { type SeriesLinks, readSeries } from "./series.ts";
import type { Report, Site } from "./site.ts";

/** What is on a page, or in an article that a feed has. */
export interface Content {
  ids: Set<string>;
  /** Where the links lead, as it is written. */
  links: string[];
  /** Where the links lead, and where the feeds, the copies and everything that a browser loads are. */
  addresses: Set<string>;
  /** The paths of styles on this site, without those that MathJax has written for its formulas. */
  stylesheets: string[];
  /** The paths of web manifests on this site. */
  manifests: string[];
  /** The paths of OPML files on this site. */
  opmlFiles: string[];
  /** The paths of OPDS 2.0 catalogs on this site. */
  opdsFiles: string[];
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
  citationKey?: string;
}

const OPML = "text/x-opml";
const OPDS = "application/opds+json";
/** Files that a page names as another form of itself or of its site. Its translations are pages. */
const FORMS = ["application/rss+xml", "application/atom+xml", "application/feed+json", "text/markdown", OPML, OPDS];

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
  checkPolicy(elements, path, site);
  checkJsonLd(elements, report);
  checkFediverseCreator(elements, report);
  const place = withoutLanguage(path, prefix);
  const isArchive = /^\/series\/[^/]+\/$/.test(place);
  const isArticle = isArticlePath(place, sections);
  const authors = isArticle ? authorsOf(elements, strictAuthors, report) : [];
  const citationPdfUrl = isArticle ? checkScholarlyMeta(elements, authors, report) : undefined;
  const citationKey = withClass(elements, "cite-this-page__file")
    .map((link) => attribute(link, "download"))
    .find((name) => name?.endsWith(".bib"))
    ?.slice(0, -4);
  const content = readContent(elements, path, site, isArchive);
  if (citationPdfUrl) content.addresses.add(citationPdfUrl);
  return { ...content, path, title, isArticle, authors, citationKey };
}

/** Whether a page is below one of the sections, and is not a further page of the list of a section. */
function isArticlePath(path: string, sections: string[]): boolean {
  const names = sections.flatMap((section) => (path.startsWith(`/${section}/`) ? path.slice(section.length + 2) : []));
  return names.some((name) => /^.+\/$/.test(name)) && !names.some((name) => /^page\/\d+\/$/.test(name));
}

/** Reads the content of a page. Messages have the name in them, and relative links start there. */
export function readContent(elements: Element[], name: string, site: Site, isArchive = false): Content {
  checkMarkup(elements, site.options, (reason) => site.report(name, reason));
  const target = (link: Element): Target => targetOf(link, name, site);
  const targets = (related: Element[]): string[] => related.flatMap((link) => target(link) ?? []);
  const links = valuesOf(withTag(elements, "a"), "href");
  const loads = loadsOf(elements).map(({ address }) => address);
  const forms = withRelation(elements, "alternate").filter((link) => FORMS.includes(mediaType(link)));
  const descriptions = withRelation(elements, "describedby").filter((link) => mediaType(link) === "application/ld+json");
  const catalogs = withRelation(elements, "catalog").filter((link) => mediaType(link) === OPDS);
  const styles = withRelation(elements, "stylesheet").filter((link) => attribute(link, "id") !== FORMULA_STYLES);
  return {
    ids: new Set(valuesOf(elements, "id")),
    links,
    addresses: new Set([
      ...links,
      ...loads,
      ...valuesOf(forms, "href"),
      ...valuesOf(descriptions, "href"),
      ...valuesOf(catalogs, "href"),
    ]),
    stylesheets: targets(styles),
    manifests: targets(withRelation(elements, "manifest")),
    opmlFiles: targets(forms.filter((link) => mediaType(link) === OPML)),
    opdsFiles: targets([...catalogs, ...forms.filter((link) => mediaType(link) === OPDS)]),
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

function readTopics(elements: Element[], target: (link: Element) => Target): Map<string, string> {
  const topics = new Map<string, string>();
  for (const link of withClass(elements, "article-terms").flatMap(linksIn)) {
    const path = target(link);
    if (path) topics.set(path, labelOf(link));
  }
  return topics;
}
