// What the search page asks a search backend for, and what it gets back.

import { t } from "./i18n.ts";

/** How many results there are before the reader asks for more. */
export const FIRST_BATCH = 30;

export interface SearchRequest {
  query: string;
  /** The sections to search. */
  sections: string[];
  /** Every section on offer. A backend filters only when some are left out. */
  allSections: string[];
  /** The taxonomies that count as a match, where the backend lets the reader choose. */
  topicKinds: string[];
  /** Whether to include comments, where the backend has them. */
  comments: boolean;
  /** Aborted when the query changes. */
  signal: AbortSignal;
}

export interface Topic {
  title: string;
  path?: string;
}

export interface SubResult {
  title: string;
  link: string;
  snippet: string;
}

export interface SearchResult {
  title: string;
  link: string;
  snippet: string;
  section?: string;
  date?: string;
  isoDate?: string;
  /** Minutes. */
  readingTime?: number;
  topics?: Topic[];
  /** Matches further down the same page. */
  subResults?: SubResult[];
  /** The author, when the result is a comment. */
  commentBy?: string;
}

export interface SearchResults {
  results: SearchResult[];
  total: number;
  /** Fetches the next results. Absent when there are none left. */
  more?: (count: number) => Promise<SearchResults>;
}

export type SearchBackend = (request: SearchRequest) => Promise<SearchResults>;

/** Makes a backend from the data attributes of the search form. */
export type BackendFactory = (settings: DOMStringMap) => SearchBackend;

/** The line under a title, for example "posts · Dec 21, 2026 · 4 min". */
export function metaLine({ section, date, readingTime }: SearchResult): string {
  return [section, date, readingTime ? t("searchReadingMinutes", "{minutes} min", { minutes: readingTime }) : ""]
    .filter(Boolean)
    .join(" · ");
}
