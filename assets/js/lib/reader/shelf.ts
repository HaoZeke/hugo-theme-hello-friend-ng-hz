// The books that can be read here. Those that the reader has opened come first in the default
// recent order, with reading progress, annotation badges, status filters, sorting, and offline caching.

import { append, onReturn } from "../dom.ts";
import { pageLanguage, t, tn } from "../i18n.ts";
import { announce } from "../status.ts";
import { openDeck } from "./cards.ts";
import { mountCardsDialogs } from "./cards-ui.ts";
import { type MarkCounts, readMarkCounts } from "./marks.ts";
import { partOf } from "./parts.ts";
import { percent, readProgress } from "./progress.ts";
import { mountShelfOffline } from "./shelf-offline.ts";
import { mountShelfSearch } from "./shelf-search.ts";

type ShelfFilter = "all" | "reading" | "unread" | "annotated";
type ShelfSort = "recent" | "alpha" | "length";

export function mountShelf(shelf: HTMLElement, origins: ReadonlySet<string> = new Set()): void {
  const books = [...shelf.querySelectorAll<HTMLElement>("[data-reader-book]")];
  const originalOrder = new Map(books.map((book, index) => [book, index]));
  const deckBooks = books
    .map(({ dataset }) => ({ name: dataset.readerBook ?? "", title: dataset.title ?? "" }))
    .filter(({ name }) => name !== "");
  const cardsBar = partOf(shelf, "cards-shelf");
  const cardsSummary = partOf(cardsBar, "cards-shelf-summary");
  const reviewButton = partOf<HTMLButtonElement>(cardsBar, "cards-shelf-review");
  const exportButton = partOf<HTMLButtonElement>(cardsBar, "cards-shelf-export");
  const cardsStatus = partOf(shelf, "cards-status");

  const controls = shelf.querySelector<HTMLElement>("[data-reader-shelf-controls]");
  const filterButtons = [...shelf.querySelectorAll<HTMLButtonElement>("[data-reader-shelf-filter]")];
  const sortSelect = shelf.querySelector<HTMLSelectElement>("[data-reader-shelf-sort]");
  const emptyNotice = shelf.querySelector<HTMLElement>("[data-reader-shelf-filter-empty]");
  const shelfStatus = shelf.querySelector<HTMLElement>("[data-reader-shelf-status]") ?? cardsStatus;

  let activeFilter: ShelfFilter = "all";
  let activeSort: ShelfSort = "recent";
  let ready = false;

  const updateCards = (): void => {
    const all = deck.all();
    cardsBar.hidden = all.length === 0;
    if (!all.length) return;
    const due = deck.due();
    const bookCount = deck.books().length;
    const cardsLabel = tn("readerCardCount", all.length, { one: "1 card", other: "{count} cards" });
    const statusLabel = due.length
      ? t("readerCardsDue", "{count} due", { count: due.length })
      : t("readerCardsAllCaughtUp", "all caught up");
    cardsSummary.textContent =
      bookCount > 1
        ? t("readerShelfCardsSummaryMulti", "Flashcards: {cards} across {books} books · {status}", {
            cards: cardsLabel,
            books: bookCount,
            status: statusLabel,
          })
        : t("readerShelfCardsSummary", "Flashcards: {cards} · {status}", {
            cards: cardsLabel,
            status: statusLabel,
          });
  };

  const deck = openDeck(deckBooks, () => {
    if (ready) update();
  });
  const dialogs = mountCardsDialogs(document, deck, { status: cardsStatus });
  reviewButton.addEventListener("click", () => dialogs.openReview("", reviewButton));
  exportButton.addEventListener("click", () => void dialogs.exportAnki());

  const offline = mountShelfOffline(shelf, origins, {
    status: shelfStatus,
    onChange: () => {
      if (ready) update();
    },
  });

  const update = (): number => {
    const language = pageLanguage();
    const entries = books.map((book) => {
      const name = book.dataset.readerBook ?? "";
      const title = book.dataset.title ?? "";
      const minutes = Number(book.dataset.minutes) || 0;
      const progress = readProgress(name);
      const marks = readMarkCounts(name);
      const cards = deck.all(name).length;
      const isOffline = offline.isKept(name);
      showShare(book, progress?.share);
      showBadges(book, marks, cards, isOffline);
      const visible =
        activeFilter === "all" ||
        (activeFilter === "reading" && progress !== null) ||
        (activeFilter === "unread" && progress === null) ||
        (activeFilter === "annotated" && (marks.total > 0 || cards > 0));
      return { book, title, minutes, progress, index: originalOrder.get(book) ?? 0, visible };
    });

    entries.sort((a, b) => {
      if (activeSort === "alpha") {
        return a.title.localeCompare(b.title, language, { sensitivity: "base" }) || a.index - b.index;
      }
      if (activeSort === "length") {
        return b.minutes - a.minutes || a.title.localeCompare(b.title, language, { sensitivity: "base" }) || a.index - b.index;
      }
      // Recent: opened books first (latest opened at front), then unopened books in their original order.
      if (a.progress && b.progress) return b.progress.at - a.progress.at || a.index - b.index;
      if (a.progress) return -1;
      if (b.progress) return 1;
      return a.index - b.index;
    });

    const list = books[0]?.parentElement;
    const focused = document.activeElement;
    let moved = false;
    if (list) {
      const desired = entries.map(({ book }) => book);
      const current = [...list.children];
      if (desired.some((book, at) => current[at] !== book)) {
        moved = true;
        for (const book of desired) list.append(book);
      }
    }
    for (const { book, visible } of entries) book.hidden = !visible;
    // A link that is moved loses the focus.
    if (moved && focused instanceof HTMLElement && shelf.contains(focused)) focused.focus({ preventScroll: true });

    for (const button of filterButtons) {
      button.setAttribute("aria-pressed", String(button.dataset.readerShelfFilter === activeFilter));
    }

    const visibleCount = entries.filter(({ visible }) => visible).length;
    if (emptyNotice) {
      const isEmpty = books.length > 0 && visibleCount === 0;
      emptyNotice.hidden = !isEmpty;
      emptyNotice.textContent = isEmpty ? t("readerShelfFilterEmpty", "No books match this filter.") : "";
    }
    updateCards();
    return visibleCount;
  };

  if (controls) controls.hidden = books.length === 0;
  for (const button of filterButtons) {
    button.addEventListener("click", () => {
      const next = asFilter(button.dataset.readerShelfFilter);
      if (next === activeFilter) return;
      activeFilter = next;
      const shown = update();
      announce(
        shelfStatus,
        shown > 0
          ? tn("readerShelfShowingCount", shown, { one: "Showing 1 book", other: "Showing {count} books" })
          : t("readerShelfFilterEmpty", "No books match this filter."),
      );
    });
  }
  if (sortSelect) {
    sortSelect.value = activeSort;
    sortSelect.addEventListener("change", () => {
      activeSort = asSort(sortSelect.value);
      update();
      const order = sortSelect.selectedOptions[0]?.textContent?.trim() ?? activeSort;
      announce(shelfStatus, t("readerShelfSortedBy", "Books sorted by {order}", { order }));
    });
  }

  ready = true;
  update();
  mountShelfSearch(shelf, origins);
  window.addEventListener("storage", ({ key }) => {
    if (key === null || key.startsWith("hf-book:") || key.startsWith("hf-marks:") || key.startsWith("hf-cards:")) {
      update();
    }
  });
  onReturn(() => {
    update();
    void offline.refresh();
  });
}

function asFilter(value: string | undefined): ShelfFilter {
  return value === "reading" || value === "unread" || value === "annotated" ? value : "all";
}

function asSort(value: string | undefined): ShelfSort {
  return value === "alpha" || value === "length" ? value : "recent";
}

function showShare(book: HTMLElement, share: number | undefined): void {
  const label = book.querySelector<HTMLElement>("[data-reader-progress]");
  if (!label) return;
  if (share === undefined) {
    label.hidden = true;
    return;
  }
  label.textContent = t("readerPercentRead", "{percent} read", { percent: percent(share) });
  label.style.setProperty("--share", String(share));
  label.hidden = false;
}

function showBadges(book: HTMLElement, marks: MarkCounts, cards: number, isOffline: boolean): void {
  const list = book.querySelector<HTMLElement>("[data-reader-badges]");
  if (!list) return;
  const items: HTMLElement[] = [];
  const add = (label: string, extraClass = ""): void => {
    const item = document.createElement("li");
    item.className = extraClass ? `reader-book__badge ${extraClass}` : "reader-book__badge";
    append(item, "span", "", label);
    items.push(item);
  };
  if (marks.highlights > 0) {
    add(tn("readerBadgeHighlights", marks.highlights, { one: "1 highlight", other: "{count} highlights" }));
  }
  if (marks.notes > 0) {
    add(tn("readerBadgeNotes", marks.notes, { one: "1 note", other: "{count} notes" }));
  }
  if (marks.bookmarks > 0) {
    add(tn("readerBadgeBookmarks", marks.bookmarks, { one: "1 bookmark", other: "{count} bookmarks" }));
  }
  if (cards > 0) {
    add(tn("readerCardCount", cards, { one: "1 card", other: "{count} cards" }));
  }
  if (isOffline) {
    add(t("readerOfflineBadge", "Saved offline"), "reader-book__badge--offline");
  }
  list.replaceChildren(...items);
  list.hidden = items.length === 0;
}
