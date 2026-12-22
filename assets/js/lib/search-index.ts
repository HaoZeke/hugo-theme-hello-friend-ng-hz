// The site's own search index: one index.json, or two packed files.

import { once } from "./once.ts";
import { type SearchPage, pagesFromJson } from "./search-page.ts";
import { canUnpack, fetchJsonFile, importReader } from "./site-files.ts";
import { requireSameOriginUrl } from "./urls.ts";

export interface SearchIndex {
  /** Every page. The text may be missing, because it is most of the download. */
  pages(): Promise<SearchPage[]>;
  /** Every page with its text. */
  pagesWithText(): Promise<SearchPage[]>;
}

/** Opens the index that the data attributes name. Nothing is downloaded until it is asked for. */
export function openSearchIndex(settings: DOMStringMap): SearchIndex {
  const { index, indexReader, indexPages, indexText } = settings;
  if (indexReader && canUnpack()) {
    const open = once(async (failures) => {
      const { openPackedIndex } = await importReader(indexReader, failures);
      return openPackedIndex(requireSameOriginUrl(indexPages), requireSameOriginUrl(indexText));
    });
    return {
      pages: async () => (await open()).pages(),
      pagesWithText: async () => (await open()).pagesWithText(),
    };
  }

  const pages = once(async (failures) => pagesFromJson(await fetchJsonFile(index, failures)));
  return { pages, pagesWithText: pages };
}
