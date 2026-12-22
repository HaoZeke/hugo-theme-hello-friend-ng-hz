import { algoliaSearch } from "./lib/algolia.ts";
import { mountArchiveSearch } from "./lib/archive-page.ts";
import { babblerSearch } from "./lib/babbler.ts";
import { localSearch } from "./lib/local-search.ts";
import { pagefindSearch } from "./lib/pagefind.ts";

mountArchiveSearch({
  babbler: babblerSearch,
  pagefind: pagefindSearch,
  local: localSearch,
  algolia: algoliaSearch,
});
