// The site's own search index. A build publishes it as one index.json, or as two
// packed files that need a reader script (see scripts/encode-site-data.ts).

import type * as SiteDataReader from "../site-data-reader.ts";
import { importModule, once } from "./once.ts";
import { type SearchPage, pagesFromJson } from "./search-page.ts";
import { requireSameOriginUrl } from "./urls.ts";

export interface SearchIndex {
  /** Every page. The text may be missing, because it is most of the download. */
  pages(): Promise<SearchPage[]>;
  /** Every page with its text. */
  pagesWithText(): Promise<SearchPage[]>;
}

/**
 * Opens the index that the data attributes name. Nothing is downloaded until it is asked for.
 * When a packed file is missing or damaged, index.json does not stand in for it, because that
 * would hide a broken build.
 */
export function openSearchIndex(settings: DOMStringMap): SearchIndex {
  // Safari before 16.4 and Firefox before 113 cannot unpack the files, and read index.json.
  if (settings.indexReader && typeof DecompressionStream !== "undefined") {
    const open = once(async (failures) => {
      const address = requireSameOriginUrl(settings.indexReader);
      const reader = await importModule<typeof SiteDataReader>(address, failures);
      return reader.openPackedIndex(
        requireSameOriginUrl(settings.indexPages),
        requireSameOriginUrl(settings.indexText),
      );
    });
    return {
      pages: async () => (await open()).pages(),
      pagesWithText: async () => (await open()).pagesWithText(),
    };
  }

  const pages = once(async () => {
    const response = await fetch(requireSameOriginUrl(settings.index));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return pagesFromJson(await response.json());
  });
  return { pages, pagesWithText: pages };
}
