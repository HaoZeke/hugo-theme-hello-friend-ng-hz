// Global search across all books on the reader shelf. Streams each EPUB up to its text files only
// (before images), one book at a time until the first match renders, and caches parsed chapter text
// in memory so follow-up queries make zero network requests.

import { append, isPlainKey } from "../dom.ts";
import { t, tn } from "../i18n.ts";
import { listStatus } from "../status.ts";
import { requireSameOriginUrl } from "../urls.ts";
import { canUnzip } from "../zip.ts";
import { writeAddress } from "./address.ts";
import { type Book, loadBook } from "./book.ts";
import { type Letters, lettersIn } from "./letters.ts";
import { findInBook, hasSearchPattern, inContext, type Match } from "./search.ts";
import { encodeQuoteHash } from "./share.ts";
import { readText } from "./text.ts";

const TYPING_PAUSE = 150;
/** Matches shown per book before the reader expands that book's list. */
const PREVIEW_PER_BOOK = 5;
/** Cap on rendered matches per book, matching in-book search. */
const BOOK_LIST_LIMIT = 500;
/** Parallel EPUB text streams used once the first match has rendered. */
const CONCURRENCY = 3;

export interface ShelfBookRef {
  name: string;
  title: string;
  epub: string;
}

export interface IndexedChapter {
  name: string;
  title: string;
  text: string;
}

export interface IndexedBook {
  name: string;
  title: string;
  chapters: IndexedChapter[];
  texts: string[];
}

export interface BookSearchHit {
  book: IndexedBook;
  matches: Match[];
}

/** Extracts lightweight chapter text from a loaded book for search and quote-link encoding. */
export function indexBookText(name: string, title: string, book: Book): IndexedBook {
  const chapters = book.chapters.map((chapter) => ({
    name: chapter.name,
    title: chapter.title,
    text: readText(chapter.content).text,
  }));
  return {
    name,
    title: title || book.title,
    chapters,
    texts: chapters.map(({ text }) => text),
  };
}

/** Runs the exact same search algorithm as in-book search against an indexed book. */
export function searchIndexedBook(book: IndexedBook, query: string): Match[] {
  return findInBook(book.texts, query);
}

/** Builds a direct reader link to a match inside a chapter, encoding a quote anchor when possible. */
export function matchAddress(
  book: IndexedBook,
  match: Match,
  lettersCache: Map<number, Letters>,
): string {
  const chapter = book.chapters[match.chapter];
  if (!chapter) return writeAddress({ book: book.name, chapter: "", id: "" });
  let letters = lettersCache.get(match.chapter);
  if (!letters) {
    letters = lettersIn(chapter.text);
    lettersCache.set(match.chapter, letters);
  }
  const quote = encodeQuoteHash(chapter.text, match, letters);
  return writeAddress({ book: book.name, chapter: chapter.name, id: quote });
}

/** Mounts global search on the reader shelf when the page includes it and the browser can unzip EPUBs. */
export function mountShelfSearch(shelf: HTMLElement, origins: ReadonlySet<string> = new Set()): void {
  const section = shelf.querySelector<HTMLElement>("[data-reader-shelf-search]");
  const field = section?.querySelector<HTMLInputElement>("[data-reader-shelf-query]");
  const clearButton = section?.querySelector<HTMLButtonElement>("[data-reader-shelf-clear]");
  const countEl = section?.querySelector<HTMLElement>("[data-reader-shelf-count]");
  const results = section?.querySelector<HTMLElement>("[data-reader-shelf-results]");
  if (!section || !field || !countEl || !results) return;

  const readShelfBooks = (): ShelfBookRef[] =>
    [...shelf.querySelectorAll<HTMLElement>("[data-reader-book]")]
      .map(({ dataset }) => ({
        name: dataset.readerBook ?? "",
        title: dataset.title ?? "",
        epub: dataset.epub ?? "",
      }))
      .filter(({ name, epub }) => name !== "" && epub !== "");

  if (!readShelfBooks().length || !canUnzip()) {
    section.hidden = true;
    section.style.display = "none";
    return;
  }
  section.hidden = false;
  section.dataset.searchState = "idle";

  const report = listStatus(countEl);
  const cache = new Map<string, IndexedBook>();
  let runId = 0;
  let controller: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const syncClear = (): void => {
    if (clearButton) clearButton.hidden = field.value === "";
  };

  const resetResults = (immediateStatus = true): void => {
    controller?.abort();
    controller = undefined;
    runId += 1;
    section.dataset.searchState = "idle";
    results.replaceChildren();
    results.hidden = true;
    report("", immediateStatus);
  };

  const runSearch = async (query: string): Promise<void> => {
    clearTimeout(timer);
    syncClear();
    if (!hasSearchPattern(query)) {
      resetResults(true);
      return;
    }

    controller?.abort();
    runId += 1;
    const myRun = runId;
    const myController = new AbortController();
    controller = myController;
    section.dataset.searchState = "searching";

    const books = readShelfBooks();
    results.replaceChildren();
    results.hidden = true;

    let totalMatches = 0;
    let matchingBooks = 0;
    let searchedBooks = 0;
    let failedBooks = 0;

    const uncached: Array<{ book: ShelfBookRef; order: number }> = [];
    for (let order = 0; order < books.length; order += 1) {
      const book = books[order];
      if (!book) continue;
      const cached = cache.get(book.name);
      if (cached) {
        searchedBooks += 1;
        const matches = searchIndexedBook(cached, query);
        if (matches.length > 0) {
          totalMatches += matches.length;
          matchingBooks += 1;
          renderBookGroup(results, cached, matches, order);
          results.hidden = false;
        }
      } else {
        uncached.push({ book, order });
      }
    }

    if (!uncached.length) {
      section.dataset.searchState = "done";
      report(formatSummary(totalMatches, matchingBooks, books.length, failedBooks), true);
      return;
    }

    report(formatProgress(totalMatches, matchingBooks, searchedBooks, books.length, failedBooks), false);

    let nextIndex = 0;
    const loadOne = async (entry: { book: ShelfBookRef; order: number }): Promise<void> => {
      try {
        const address = requireSameOriginUrl(entry.book.epub);
        const loaded = await loadBook(address, entry.book.name, origins, myController.signal);
        const indexed = indexBookText(entry.book.name, entry.book.title, loaded);
        cache.set(entry.book.name, indexed);
        if (myRun !== runId || !shelf.isConnected) return;
        searchedBooks += 1;
        const matches = searchIndexedBook(indexed, query);
        if (matches.length > 0) {
          totalMatches += matches.length;
          matchingBooks += 1;
          renderBookGroup(results, indexed, matches, entry.order);
          results.hidden = false;
        }
        report(formatProgress(totalMatches, matchingBooks, searchedBooks, books.length, failedBooks), false);
      } catch (error) {
        if (myController.signal.aborted || myRun !== runId || !shelf.isConnected) return;
        if (error instanceof DOMException && error.name === "AbortError") return;
        searchedBooks += 1;
        failedBooks += 1;
        report(formatProgress(totalMatches, matchingBooks, searchedBooks, books.length, failedBooks), false);
      }
    };

    // Load one book at a time until the first match appears, keeping first-result transfer minimal.
    while (nextIndex < uncached.length && totalMatches === 0) {
      if (myRun !== runId || !shelf.isConnected) return;
      const entry = uncached[nextIndex];
      nextIndex += 1;
      if (entry) await loadOne(entry);
    }
    if (myRun !== runId || !shelf.isConnected) return;

    const worker = async (): Promise<void> => {
      while (nextIndex < uncached.length) {
        if (myRun !== runId || !shelf.isConnected) return;
        const entry = uncached[nextIndex];
        nextIndex += 1;
        if (entry) await loadOne(entry);
      }
    };
    const remaining = uncached.length - nextIndex;
    const workers = Array.from({ length: Math.min(CONCURRENCY, remaining) }, () => worker());
    await Promise.all(workers);
    if (myRun !== runId || !shelf.isConnected) return;
    section.dataset.searchState = "done";
    report(formatSummary(totalMatches, matchingBooks, books.length, failedBooks), true);
  };

  field.addEventListener("input", () => {
    syncClear();
    clearTimeout(timer);
    if (!hasSearchPattern(field.value)) {
      resetResults(true);
      return;
    }
    timer = setTimeout(() => void runSearch(field.value), TYPING_PAUSE);
  });

  field.addEventListener("keydown", (event) => {
    if (!isPlainKey(event)) return;
    if (event.key === "Enter") {
      event.preventDefault();
      void runSearch(field.value);
      return;
    }
    if (event.key === "Escape" && field.value !== "") {
      event.preventDefault();
      field.value = "";
      syncClear();
      resetResults(true);
      return;
    }
    if (event.key === "ArrowDown" && !results.hidden) {
      const firstLink = results.querySelector<HTMLElement>("a.reader-shelf__match");
      if (firstLink) {
        event.preventDefault();
        firstLink.focus();
      }
    }
  });

  field.form?.addEventListener("submit", (event) => {
    event.preventDefault();
    void runSearch(field.value);
  });

  // Safari can leave the next title or match below the window. Let its own scroll go first.
  results.addEventListener("focusin", ({ target }) => {
    if (!(target instanceof HTMLElement)) return;
    requestAnimationFrame(() => {
      if (target.ownerDocument.activeElement !== target || !target.matches(":focus-visible:not([data-quiet])")) return;
      target.scrollIntoView({ block: "nearest" });
    });
  });

  clearButton?.addEventListener("click", () => {
    field.value = "";
    syncClear();
    resetResults(true);
    field.focus();
  });

  window.addEventListener("pagehide", () => {
    clearTimeout(timer);
    controller?.abort();
    controller = undefined;
    runId += 1;
  });

  syncClear();
}

function renderBookGroup(
  results: HTMLElement,
  book: IndexedBook,
  matches: readonly Match[],
  order: number,
): void {
  const group = document.createElement("li");
  group.className = "reader-shelf__book-group";
  group.dataset.searchBook = book.name;
  group.dataset.searchOrder = String(order);

  const head = append(group, "div", "reader-shelf__book-head");
  const titleHeading = append(head, "h3", "reader-shelf__book-title");
  const titleLink = append(titleHeading, "a", "", book.title);
  titleLink.href = writeAddress({ book: book.name, chapter: "", id: "" });
  const countLabel =
    matches.length > BOOK_LIST_LIMIT
      ? t("readerShelfMatchesCapped", "{count} matches (first {limit} listed)", {
          count: matches.length,
          limit: BOOK_LIST_LIMIT,
        })
      : tn("matchCount", matches.length, { one: "1 match", other: "{count} matches" });
  append(head, "span", "reader-shelf__book-count", countLabel);

  const list = append(group, "ol", "reader-shelf__book-matches");
  list.setAttribute("role", "list");
  const lettersCache = new Map<number, Letters>();
  const listed = Math.min(matches.length, BOOK_LIST_LIMIT);
  const initialCount = Math.min(listed, PREVIEW_PER_BOOK);

  const appendMatchItem = (match: Match): HTMLAnchorElement => {
    const chapter = book.chapters[match.chapter];
    const item = append(list, "li");
    const link = append(item, "a", "reader__match reader-shelf__match");
    link.href = matchAddress(book, match, lettersCache);
    if (chapter?.title) append(link, "span", "reader-shelf__match-chapter", chapter.title);
    const snippet = append(link, "span", "reader-shelf__match-snippet");
    const { before, found, after } = inContext(chapter?.text ?? "", match);
    if (before) snippet.append(before);
    append(snippet, "mark", "", found);
    if (after) snippet.append(after);
    return link;
  };

  for (let i = 0; i < initialCount; i += 1) {
    const match = matches[i];
    if (match) appendMatchItem(match);
  }

  if (listed > initialCount) {
    const more = append(
      group,
      "button",
      "reader-shelf__more",
      matches.length > BOOK_LIST_LIMIT
        ? t("readerShelfShowAllListed", "Show all {listed} listed matches in {book}", { listed, book: book.title })
        : t("readerShelfShowAll", "Show all {listed} matches in {book}", { listed, book: book.title }),
    );
    more.type = "button";
    more.dataset.readerShelfMore = "";
    more.addEventListener("click", () => {
      let firstAdded: HTMLAnchorElement | undefined;
      for (let i = initialCount; i < listed; i += 1) {
        const match = matches[i];
        if (!match) continue;
        const link = appendMatchItem(match);
        firstAdded ??= link;
      }
      more.remove();
      firstAdded?.focus();
    });
  }

  insertOrdered(results, group, order);
}

/** Inserts a book group into the result list in shelf order without moving existing items. */
function insertOrdered(container: HTMLElement, group: HTMLElement, order: number): void {
  for (const existing of container.children) {
    const existingOrder = Number((existing as HTMLElement).dataset.searchOrder ?? Infinity);
    if (order < existingOrder) {
      container.insertBefore(group, existing);
      return;
    }
  }
  container.append(group);
}

function formatProgress(
  totalMatches: number,
  matchingBooks: number,
  searched: number,
  totalBooks: number,
  failed: number,
): string {
  const base =
    totalMatches > 0
      ? t("readerShelfSearchProgressMatches", "{matches} in {books} ({searched} of {total} searched)…", {
          matches: matchPhrase(totalMatches),
          books: bookPhrase(matchingBooks),
          searched,
          total: totalBooks,
        })
      : t("readerShelfSearchProgress", "Searching books ({searched} of {total})…", {
          searched,
          total: totalBooks,
        });
  return failed ? `${base} ${failedPhrase(failed)}` : base;
}

function formatSummary(totalMatches: number, matchingBooks: number, totalBooks: number, failed: number): string {
  const base =
    totalMatches > 0
      ? t("readerShelfSearchSummaryMatches", "{matches} in {books}", {
          matches: matchPhrase(totalMatches),
          books: bookPhrase(matchingBooks),
        })
      : t("readerShelfSearchSummaryEmpty", "No matches in {books}", {
          books: bookPhrase(totalBooks),
        });
  return failed ? `${base} (${failedPhrase(failed)})` : base;
}

function matchPhrase(count: number): string {
  return tn("matchCount", count, { one: "1 match", other: "{count} matches" });
}

function bookPhrase(count: number): string {
  return tn("readerBookCount", count, { one: "1 book", other: "{count} books" });
}

function failedPhrase(count: number): string {
  return tn("readerBooksFailedCount", count, {
    one: "1 book could not be searched",
    other: "{count} books could not be searched",
  });
}
