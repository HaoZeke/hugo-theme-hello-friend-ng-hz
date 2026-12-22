// The search index of a language: it has every article once, with the topics that its page shows.

import { linkedPath, withoutLanguage } from "./addresses.ts";
import { articleAt, entryName, fieldsOf, readListing } from "./listing.ts";
import type { Page } from "./page.ts";
import type { Site } from "./site.ts";
import type { Language } from "./sitemap.ts";

/** Checks the search index. Returns the number of articles in it. */
export function checkSearchIndex(language: Language, site: Site): number {
  const path = `${language.prefix}/index.json`;
  const report = (reason: string): void => site.report(path.slice(1), reason);
  const entries = readListing(path, site.options.searchIndex, site);
  if (entries === undefined) return 0;
  if (!Array.isArray(entries)) {
    report("expected array");
    return 0;
  }
  const seen = new Set<Page>();
  for (const entry of entries.map(fieldsOf)) {
    const article = articleAt(entry.link, language, site);
    const section = article && withoutLanguage(article.path, language.prefix).split("/")[1];
    if (!article || seen.has(article) || !entry.title || entry.section !== section) {
      report(`invalid entry ${entryName(entry.link, site)}`);
      continue;
    }
    seen.add(article);
    checkTopics(entry.terms, article, language, site);
  }
  for (const article of language.articles.values()) {
    if (!seen.has(article)) report(`missing ${article.path}`);
  }
  return seen.size;
}

function checkTopics(terms: unknown, article: Page, { prefix }: Language, site: Site): void {
  const report = (reason: string): void => site.report(article.path, reason);
  const seen = new Set<string>();
  for (const term of (Array.isArray(terms) ? terms : []).map(fieldsOf)) {
    const path = linkedPath(String(term.path), "/", site) ?? "";
    const isKnown =
      term.kind &&
      term.title &&
      withoutLanguage(path, prefix).startsWith(`/${term.kind}/`) &&
      site.pages.get(path)?.title === term.title &&
      article.topics.get(path) === term.title;
    if (!isKnown || seen.has(path)) report(`inconsistent topic ${term.path} in search`);
    else seen.add(path);
  }
  if (seen.size !== article.topics.size) report("missing topics in search");
}
