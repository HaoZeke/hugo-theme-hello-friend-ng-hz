// The books that can be read here. Those that the reader has opened come first, the latest one at the
// front, and show how much of them is read.

import { onReturn } from "../dom.ts";
import { t, tn } from "../i18n.ts";
import { openDeck } from "./cards.ts";
import { mountCardsDialogs } from "./cards-ui.ts";
import { partOf } from "./parts.ts";
import { percent, readProgress } from "./progress.ts";

import { mountShelfSearch } from "./shelf-search.ts";

export function mountShelf(shelf: HTMLElement, origins: ReadonlySet<string> = new Set()): void {
  const books = [...shelf.querySelectorAll<HTMLElement>("[data-reader-book]")];
  const deckBooks = books
    .map(({ dataset }) => ({ name: dataset.readerBook ?? "", title: dataset.title ?? "" }))
    .filter(({ name }) => name !== "");
  const cardsBar = partOf(shelf, "cards-shelf");
  const cardsSummary = partOf(cardsBar, "cards-shelf-summary");
  const reviewButton = partOf<HTMLButtonElement>(cardsBar, "cards-shelf-review");
  const exportButton = partOf<HTMLButtonElement>(cardsBar, "cards-shelf-export");
  const cardsStatus = partOf(shelf, "cards-status");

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
  const deck = openDeck(deckBooks, updateCards);
  const dialogs = mountCardsDialogs(document, deck, { status: cardsStatus });
  reviewButton.addEventListener("click", () => dialogs.openReview("", reviewButton));
  exportButton.addEventListener("click", () => void dialogs.exportAnki());

  const update = (): void => {
    const opened = books.flatMap((book) => {
      const progress = readProgress(book.dataset.readerBook ?? "");
      return progress ? [{ book, ...progress }] : [];
    });
    opened.sort((a, b) => a.at - b.at);

    const focused = document.activeElement;
    for (const { book, share } of opened) {
      showShare(book, share);
      book.parentElement?.prepend(book);
    }
    // A link that is moved loses the focus.
    if (focused instanceof HTMLElement && shelf.contains(focused)) focused.focus({ preventScroll: true });
    updateCards();
  };
  update();
  mountShelfSearch(shelf, origins);
  window.addEventListener("storage", ({ key }) => {
    if (key?.startsWith("hf-book:")) update();
  });
  onReturn(update);
}

function showShare(book: HTMLElement, share: number): void {
  const label = book.querySelector<HTMLElement>("[data-reader-progress]");
  if (!label) return;
  label.textContent = t("readerPercentRead", "{percent} read", { percent: percent(share) });
  label.style.setProperty("--share", String(share));
  label.hidden = false;
}
