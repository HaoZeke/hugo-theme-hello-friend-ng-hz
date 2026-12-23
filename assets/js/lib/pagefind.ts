// Pagefind as a backend for the search page. Its bundle is built from the finished site.

import { importModule, once } from "./once.ts";
import {
  type BackendFactory,
  FIRST_BATCH,
  type SearchResult,
  type SearchResults,
  type SubResult,
} from "./search-results.ts";
import { headingText, plainText } from "./text.ts";
import { requireSameOriginUrl, sameOriginUrl } from "./urls.ts";

/** The part of Pagefind's own interface that is used here. */
interface Pagefind {
  options(options: { baseUrl: string }): Promise<void>;
  init(): Promise<void>;
  search(query: string, options: { filters: { section?: { any: string[] } } }): Promise<{
    results: { data(): Promise<PagefindPage> }[];
  }>;
}

interface PagefindPage {
  url: string;
  excerpt?: string;
  meta?: { title?: string; section?: string; date?: string; readingTime?: string };
  filters?: { section?: string[] };
  sub_results?: PagefindPart[];
}

interface PagefindPart {
  url: string;
  title?: string;
  excerpt?: string;
}

const DEFAULT_BUNDLE = "/pagefind/pagefind.js";
const MAX_SUB_RESULTS = 3;

export const pagefindSearch: BackendFactory = (settings) => {
  // Pagefind runs a script to tidy up after each result that is no longer in use. The browser may
  // notice such a result while the page waits for the Back button. No script may run in the page
  // then, so the browser throws it away, and going back starts the search over. So all stay in use.
  const inUse: unknown[] = [];

  const load = once(async (failures) => {
    const bundle = requireSameOriginUrl(settings.pagefindBundle || DEFAULT_BUNDLE);
    const pagefind = await importModule<Pagefind>(bundle, failures);
    const base = sameOriginUrl(settings.pagefindBase);
    if (base) await pagefind.options({ baseUrl: new URL(base).pathname });
    await pagefind.init();
    return pagefind;
  });

  return async ({ query, sections, allSections }) => {
    if (allSections.length && !sections.length) return { results: [], total: 0 };
    const pagefind = await load();
    const filters = sections.length ? { section: { any: sections } } : {};
    const { results: hits } = await pagefind.search(query, { filters });
    inUse.push(hits);

    /** Reads the next pages. This changes nothing, so a batch that failed or took too long can be read again. */
    const read = async (start: number, shown: number, count: number): Promise<SearchResults> => {
      const batch = hits.slice(start, start + count);
      const settled = await Promise.allSettled(batch.map((hit) => hit.data()));
      const pages = settled.flatMap((outcome) => (outcome.status === "fulfilled" ? [outcome.value] : []));
      const failure = settled.find((outcome) => outcome.status === "rejected");
      if (failure && !pages.length) throw failure.reason;
      const results = pages.map(toResult).filter((result) => result.link);
      const end = start + batch.length;
      const total = shown + results.length;
      if (end === hits.length) return { results, total };
      return { results, total: hits.length, more: (next) => read(end, total, next) };
    };
    return read(0, 0, FIRST_BATCH);
  };
};

function toResult(page: PagefindPage): SearchResult {
  const { title, section, date, readingTime } = page.meta ?? {};
  const link = sameOriginUrl(page.url);
  return {
    title: title?.trim() || page.url,
    link,
    snippet: plainText(page.excerpt),
    section: page.filters?.section?.[0] ?? section,
    date,
    readingTime: Number(readingTime) || undefined,
    subResults: toSubResults(page.sub_results ?? [], link),
  };
}

function toSubResults(parts: PagefindPart[], pageLink: string): SubResult[] {
  const seen = new Set([pageLink, pageLink.split("#")[0]]);
  const found: SubResult[] = [];
  for (const part of parts) {
    const link = sameOriginUrl(part.url);
    const title = headingText(plainText(part.title));
    if (!link || !title || seen.has(link)) continue;
    seen.add(link);
    found.push({ title, link, snippet: plainText(part.excerpt) });
    if (found.length === MAX_SUB_RESULTS) break;
  }
  return found;
}
