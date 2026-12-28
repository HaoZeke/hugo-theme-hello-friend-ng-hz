// Lists of articles with links to their code. Such a link leads to the box with the code in the
// article, so an article has the link in every list when it has the box, and never without it.

import { type Target, follow, ownPath, targetOf } from "./addresses.ts";
import { type Element, attribute, elementsIn, hasClass, textOf, withClass, withTag } from "../elements.ts";
import type { Site } from "./site.ts";

export interface CodeLinks {
  /** Whether the page has a box with code. */
  hasBox: boolean;
  rows: Row[];
}

/** A row of a list: the article in it, and how many links to code it has. */
interface Row {
  article: Target | undefined;
  codeLinks: number;
}

export function readCodeLinks(elements: Element[], name: string, site: Site): CodeLinks {
  const boxes = withClass(withTag(elements, "aside"), "post-code");
  const rows = elements.filter((element) => hasClass(element, "archive-entry") || hasClass(element, "series-entry"));
  return {
    hasBox: boxes.some((box) => attribute(box, "id") === "article-code"),
    rows: rows.map((row) => readRow(row, name, site)),
  };
}

function titleTextOf(title: Element): string {
  const withoutMeta = ("childNodes" in title ? title.childNodes : [])
    .filter((node) => !("tagName" in node && hasClass(node, "series-meta")))
    .map((node) => textOf(node))
    .join("");
  return withoutMeta.replace(/\s+/g, " ").trim();
}

function readRow(row: Element, name: string, site: Site): Row {
  const isPart = hasClass(row, "series-entry");
  const elements = elementsIn(row);
  const titles = withClass(elements, isPart ? "series-part" : "archive-title");
  const links = withClass(elements, isPart ? "series-source" : "archive-source");
  const [title] = titles;
  const isThisPage = title && attribute(title, "aria-current") === "page";
  const article = isThisPage ? name : title && targetOf(title, name, site);
  if (titles.length !== 1 || !article) site.report(name, "missing or ambiguous article link");
  const titleText = title ? titleTextOf(title) : "";
  for (const link of links) {
    if (!article || !leadsToCode(link, article, titleText, name, site)) {
      site.report(name, `wrong code link for ${article}`);
    }
  }
  return { article, codeLinks: links.length };
}

function leadsToCode(link: Element, article: string, titleText: string, name: string, site: Site): boolean {
  const url = follow(attribute(link, "href") ?? "", name, site);
  const label = attribute(link, "aria-label")?.replace(/\s+/g, " ").trim() ?? "";
  const hasLabel = Boolean(titleText) && label.length > titleText.length && label.includes(titleText);
  return link.tagName === "a" && hasLabel && ownPath(url, site) === article && url?.hash === "#article-code";
}

export function checkCodeLinks({ pages, report }: Site): void {
  for (const [path, page] of pages) {
    for (const { article, codeLinks } of page.code.rows) {
      const box = pages.get(article ?? "")?.code.hasBox;
      if (box === undefined || codeLinks !== Number(box)) report(path, `wrong code link count for ${article}`);
    }
  }
}
