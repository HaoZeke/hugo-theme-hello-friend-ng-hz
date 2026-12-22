// Search in the browser over the pages of the site's own index.

import { once } from "./once.ts";
import { openSearchIndex } from "./search-index.ts";
import type { SearchPage } from "./search-page.ts";
import type { BackendFactory } from "./search-results.ts";
import { excerpt, wordsOf } from "./text.ts";

/** A page with lower-case copies of what is searched, made once per load. */
export interface Entry {
  page: SearchPage;
  title: string;
  text: string;
  topics: { tags: string; categories: string };
}

/** The points for a word by the best place it was found, and for the whole phrase in the text. */
export interface Weights {
  title: number;
  topics: number;
  text: number;
  phrase: number;
}

export interface Match {
  page: SearchPage;
  score: number;
  /** Where the match is in the text, or -1. */
  offset: number;
}

const TITLE_HAS_QUERY = 6;
const PAGE_WEIGHTS: Weights = { title: 4, topics: 2, text: 1, phrase: 3 };

export function prepare(pages: SearchPage[]): Entry[] {
  return pages.map((page) => ({
    page,
    title: page.title.toLowerCase(),
    text: (page.contents || page.snippet).toLowerCase(),
    topics: {
      tags: page.tags.join(" ").toLowerCase(),
      categories: page.categories.join(" ").toLowerCase(),
    },
  }));
}

/** The pages that have every word of the query, best first. */
export function matchPages(
  entries: Entry[],
  query: string,
  weights: Weights,
  topicKinds: readonly string[] = ["tags", "categories"],
): Match[] {
  const words = wordsOf(query);
  if (!words.length) return [];
  const phrase = words.join(" ");
  const matches: Match[] = [];
  for (const { page, title, text, topics } of entries) {
    const topicText = [
      topicKinds.includes("tags") ? topics.tags : "",
      topicKinds.includes("categories") ? topics.categories : "",
    ].join(" ");
    let score = title.includes(phrase) ? TITLE_HAS_QUERY : 0;
    let offset = -1;
    const hasEveryWord = words.every((word) => {
      const at = text.indexOf(word);
      const points = title.includes(word)
        ? weights.title
        : topicText.includes(word)
          ? weights.topics
          : at >= 0
            ? weights.text
            : 0;
      score += points;
      if (at >= 0 && (offset < 0 || at < offset)) offset = at;
      return points > 0;
    });
    if (!hasEveryWord) continue;
    const phraseAt = words.length > 1 ? text.indexOf(phrase) : -1;
    if (phraseAt >= 0) {
      score += weights.phrase;
      offset = phraseAt;
    }
    matches.push({ page, score, offset });
  }
  return matches.sort((a, b) => b.score - a.score);
}

/** The site's own index as a backend for the search page. */
export const localSearch: BackendFactory = (settings) => {
  const index = openSearchIndex(settings);
  const load = once(async () => prepare(await index.pagesWithText()));

  return async ({ query, sections, topicKinds }) => {
    const entries = (await load()).filter(({ page }) => sections.includes(page.section));
    const results = matchPages(entries, query, PAGE_WEIGHTS, topicKinds).map(({ page, offset }) => ({
      ...page,
      snippet: excerpt(page.contents, offset) || page.snippet,
      topics: page.terms,
    }));
    return { results, total: results.length };
  };
};
