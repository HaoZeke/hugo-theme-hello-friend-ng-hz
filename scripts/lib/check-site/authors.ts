// The authors of an article: its byline, its metadata, scholarly citation_* tags, Fediverse creator,
// and the JSON-LD that search engines read.

import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../../assets/js/lib/json.ts";
import { type Element, attribute, elementsIn, labelOf, withClass, withTag, wordsOf } from "../elements.ts";
import { blogPostings } from "../json-ld.ts";
import type { Report } from "./site.ts";

const FEDIVERSE_HANDLE = /^@[A-Za-z0-9._-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const BARE_ORCID = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/;
const CITATION_DATE = /^\d{4}(?:\/\d{2}(?:\/\d{2})?)?$/;
const HTTP_URL = /^https?:\/\/[^/\s]+/;

/**
 * The authors of an article. When they must agree, everything on the page has to name those
 * of the byline, and the page has to say that it is a blog post. Otherwise the first place
 * that has names is enough.
 */
export function authorsOf(elements: Element[], mustAgree: boolean, report: Report): string[] {
  const byline = bylineIn(elements);
  const hasByline = byline.length > 0 && byline.every(Boolean);
  const metadata = metadataOf(elements, "author");
  const postings = blogPostings(elements, () => report("invalid JSON-LD"));
  const posted = postings.length === 1 ? namesOf(postings[0]?.author) : undefined;

  if (mustAgree) {
    const isOneEntry = withClass(elements, "h-entry").length === 1;
    if (!isOneEntry || !hasByline || metadata !== byline.join(", ")) report("inconsistent article byline");
    if (!isDeepStrictEqual(posted, byline)) report("wrong BlogPosting author");
    // Reference managers such as Zotero take the kind of the page from this.
    if (metadataOf(elements, "prism.genre") !== "blogentry") report('expected prism.genre "blogentry"');
    return byline;
  }
  if (hasByline) return byline;
  if (posted?.length) return posted;
  return metadata.split(",").map((name) => name.trim()).filter(Boolean);
}

/** Validates <meta name="fediverse:creator"> handle format whenever present on a page. */
export function checkFediverseCreator(elements: Element[], report: Report): void {
  for (const value of metadataValues(elements, "fediverse:creator")) {
    if (!FEDIVERSE_HANDLE.test(value)) report(`invalid fediverse:creator ${value}`);
  }
}

/**
 * Validates Highwire Press citation_* metadata when present on an article page.
 * Returns any valid citation_pdf_url so link checking can verify same-origin PDFs exist.
 */
export function checkScholarlyMeta(elements: Element[], expectedAuthors: string[], report: Report): string | undefined {
  const citationAuthors = metadataValues(elements, "citation_author");
  if (citationAuthors.length && expectedAuthors.length && !isDeepStrictEqual(citationAuthors, expectedAuthors)) {
    report("wrong citation_author");
  }
  for (const orcid of metadataValues(elements, "citation_author_orcid")) {
    if (!BARE_ORCID.test(orcid)) report(`invalid citation_author_orcid ${orcid}`);
  }
  for (const field of ["citation_publication_date", "citation_online_date"] as const) {
    for (const date of metadataValues(elements, field)) {
      if (!CITATION_DATE.test(date)) report(`invalid ${field} ${date}`);
    }
  }
  for (const url of metadataValues(elements, "citation_public_url")) {
    if (!HTTP_URL.test(url)) report(`invalid citation_public_url ${url}`);
  }
  let pdfUrl: string | undefined;
  for (const url of metadataValues(elements, "citation_pdf_url")) {
    if (!HTTP_URL.test(url)) report(`invalid citation_pdf_url ${url}`);
    else pdfUrl = url;
  }
  return pdfUrl;
}

/** The authors that the article itself names. A webmention is an item of its own, with its own author. */
function bylineIn(elements: Element[]): string[] {
  const [article] = withClass(elements, "h-entry");
  const inside = article ? elementsIn(article).slice(1) : elements;
  const items = inside.filter((element) => wordsOf(element, "class").some((name) => /^h-[a-z]/.test(name)));
  const nested = new Set(items.flatMap((item) => elementsIn(item).slice(1)));
  return withClass(inside, "p-author").filter((author) => !nested.has(author)).map(labelOf);
}

/** The content of a <meta> element. The last one counts. */
function metadataOf(elements: Element[], name: string): string {
  return metadataValues(elements, name).at(-1) ?? "";
}

/** All content attributes of <meta name="..."> elements in document order. */
function metadataValues(elements: Element[], name: string): string[] {
  return withTag(elements, "meta")
    .filter((tag) => attribute(tag, "name") === name)
    .map((tag) => (attribute(tag, "content") ?? "").trim());
}

/** The names in an author field of JSON. Nothing when an author has no name. */
export function namesOf(authors: unknown): string[] | undefined {
  const names = authors == null ? [] : [authors].flat().map(nameOf);
  return names.every(Boolean) ? names : undefined;
}

function nameOf(author: unknown): string {
  const name = isRecord(author) ? author.name : author;
  return typeof name === "string" ? name.trim() : "";
}
