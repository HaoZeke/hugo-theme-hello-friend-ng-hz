// The authors of an article: its byline, its metadata, and the JSON-LD that search engines read.

import { isDeepStrictEqual } from "node:util";
import { isRecord, records } from "../../../assets/js/lib/json.ts";
import { type Element, attribute, elementsIn, labelOf, textOf, withClass, withTag, wordsOf } from "../elements.ts";
import type { Report } from "./site.ts";

/**
 * The authors of an article. When they must agree, everything on the page has to name those
 * of the byline, and the page has to say that it is a blog post. Otherwise the first place
 * that has names is enough.
 */
export function authorsOf(elements: Element[], mustAgree: boolean, report: Report): string[] {
  const byline = bylineIn(elements);
  const hasByline = byline.length > 0 && byline.every(Boolean);
  const metadata = metadataOf(elements, "author");
  const postings = blogPostings(elements, report);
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
  const tags = withTag(elements, "meta").filter((tag) => attribute(tag, "name") === name);
  return tags.map((tag) => attribute(tag, "content") ?? "").at(-1) ?? "";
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

function blogPostings(elements: Element[], report: Report): Record<string, unknown>[] {
  return withTag(elements, "script")
    .filter((script) => attribute(script, "type") === "application/ld+json")
    .flatMap((script) => {
      try {
        return thingsIn(JSON.parse(textOf(script)));
      } catch {
        report("invalid JSON-LD");
        return [];
      }
    })
    .filter((thing) => [thing["@type"]].flat().includes("BlogPosting"));
}

/** What JSON-LD describes: one thing, a list of them, or those in its graph. */
function thingsIn(schema: unknown): Record<string, unknown>[] {
  const graph = isRecord(schema) ? schema["@graph"] : undefined;
  return records(Array.isArray(graph) ? graph : [schema].flat());
}
