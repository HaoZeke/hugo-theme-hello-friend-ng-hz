// Dialogs for creating, editing, reviewing (FSRS-6), and exporting flashcards.
// Works both on the shelf (/read/) and inside an open book (/read/?book=...).

import { mountDialog, openDialog } from "../dialog.ts";
import { append, takesLetters } from "../dom.ts";
import { download } from "../download.ts";
import { t, tn } from "../i18n.ts";
import { announce } from "../status.ts";
import { type Deck, exportAnkiText, type Flashcard } from "./cards.ts";
import { formatInterval, previewCard, RATING, type Rating, RATINGS } from "./fsrs.ts";
import { partOf } from "./parts.ts";

export interface CardDraft {
  book: string;
  chapter?: string | undefined;
  chapterTitle?: string | undefined;
  quote?: string | undefined;
  front?: string | undefined;
  back?: string | undefined;
}

export interface CardsDialogs {
  /** Opens the editor to create a new flashcard, optionally prefilled from selected text or a note. */
  openCreate(draft: CardDraft, opener?: HTMLElement): void;
  /** Opens the editor for an existing flashcard. */
  openEdit(card: Flashcard, opener?: HTMLElement): void;
  /** Opens the FSRS-6 review dialog, optionally pre-filtered to one book ("" for all books). */
  openReview(book?: string, opener?: HTMLElement): void;
  /** Downloads an Anki plain-text import file for all cards or one book's cards. */
  exportAnki(book?: string): number;
}

export interface CardsDialogOptions {
  /** Status live region on the page behind the dialogs (used for export / save feedback when closed). */
  status?: HTMLElement | undefined;
  /** Default book slug when inside an open book (used by "New card" inside the review empty state). */
  currentBook?: string | undefined;
  /** Resolves a chapter title for display inside the dialogs. */
  chapterTitleOf?(book: string, chapter: string): string;
}

function ratingName(rating: Rating): string {
  switch (rating) {
    case RATING.Again:
      return t("readerRateAgain", "Again");
    case RATING.Hard:
      return t("readerRateHard", "Hard");
    case RATING.Good:
      return t("readerRateGood", "Good");
    case RATING.Easy:
      return t("readerRateEasy", "Easy");
  }
}

/** Mounts #reader-card-dialog and #reader-review-dialog against a shared cross-book deck. */
export function mountCardsDialogs(
  root: ParentNode,
  deck: Deck,
  { status, currentBook, chapterTitleOf }: CardsDialogOptions = {},
): CardsDialogs {
  const cardDialog = partOf<HTMLDialogElement>(root, "card-dialog");
  const cardTitle = partOf(cardDialog, "card-dialog-title");
  const cardForm = partOf<HTMLFormElement>(cardDialog, "card-form");
  const cardContext = partOf(cardDialog, "card-context");
  const frontField = partOf<HTMLTextAreaElement>(cardDialog, "card-front");
  const backField = partOf<HTMLTextAreaElement>(cardDialog, "card-back");
  const cardError = partOf(cardDialog, "card-error");
  const swapButton = partOf<HTMLButtonElement>(cardDialog, "card-swap");
  const deleteButton = partOf<HTMLButtonElement>(cardDialog, "card-delete");

  const reviewDialog = partOf<HTMLDialogElement>(root, "review-dialog");
  const bookSelect = partOf<HTMLSelectElement>(reviewDialog, "review-book");
  const progressText = partOf(reviewDialog, "review-progress");
  const cardBox = partOf(reviewDialog, "review-card");
  const metaText = partOf(reviewDialog, "review-meta");
  const frontText = partOf(reviewDialog, "review-front");
  const showButton = partOf<HTMLButtonElement>(reviewDialog, "review-show");
  const answerBox = partOf(reviewDialog, "review-answer");
  const backText = partOf(reviewDialog, "review-back");
  const editButton = partOf<HTMLButtonElement>(reviewDialog, "review-edit");
  const exportButton = partOf<HTMLButtonElement>(reviewDialog, "review-export");
  const doneBox = partOf(reviewDialog, "review-done");
  const doneTitle = partOf(reviewDialog, "review-done-title");
  const doneDetail = partOf(reviewDialog, "review-done-detail");
  const aheadButton = partOf<HTMLButtonElement>(reviewDialog, "review-ahead");
  const newButton = partOf<HTMLButtonElement>(reviewDialog, "review-new");
  const exportDoneButton = partOf<HTMLButtonElement>(reviewDialog, "review-export-done");
  const closeDoneButton = partOf<HTMLButtonElement>(reviewDialog, "review-done-close");
  const reviewStatus = partOf(reviewDialog, "review-status");
  const rateButtons = RATINGS.map((rating) => {
    const button = reviewDialog.querySelector<HTMLButtonElement>(`[data-reader-rate="${rating}"]`);
    const due = reviewDialog.querySelector<HTMLElement>(`[data-reader-rate-due="${rating}"]`);
    if (!button || !due) throw new Error(`The page has no rating button for ${rating}.`);
    return { rating, button, due };
  });

  mountDialog(cardDialog);
  mountDialog(reviewDialog);

  let mode: { kind: "create"; draft: CardDraft } | { kind: "edit"; card: Flashcard } | undefined;
  /** When the card editor was opened from inside the review session, reopen review afterwards. */
  let returnToReview: { book: string; opener?: HTMLElement | undefined; ahead: boolean } | undefined;

  let activeBook = "";
  let reviewOpener: HTMLElement | undefined;
  let queue: Flashcard[] = [];
  let practicedAhead = false;
  let reviewedCount = 0;
  let isRevealed = false;

  const formatContext = (book: string, chapter: string, explicitTitle?: string): string => {
    const bookTitle = deck.titleOf(book);
    const chapterTitle = explicitTitle || (chapter ? chapterTitleOf?.(book, chapter) || chapter : "");
    return [bookTitle, chapterTitle].filter(Boolean).join(" · ");
  };

  const showError = (message: string): void => {
    cardError.textContent = message;
    cardError.hidden = !message;
  };

  const openEditor = (
    nextMode: { kind: "create"; draft: CardDraft } | { kind: "edit"; card: Flashcard },
    opener?: HTMLElement,
  ): void => {
    mode = nextMode;
    showError("");
    if (nextMode.kind === "create") {
      const { draft } = nextMode;
      cardTitle.textContent = t("readerNewCard", "New flashcard");
      frontField.value = draft.front ?? "";
      backField.value = draft.back ?? "";
      deleteButton.hidden = true;
      const context = formatContext(draft.book, draft.chapter ?? "", draft.chapterTitle);
      cardContext.textContent = context;
      cardContext.hidden = !context;
    } else {
      const { card } = nextMode;
      cardTitle.textContent = t("readerEditFlashcard", "Edit flashcard");
      frontField.value = card.front;
      backField.value = card.back;
      deleteButton.hidden = false;
      const context = formatContext(card.book, card.chapter);
      cardContext.textContent = context;
      cardContext.hidden = !context;
    }
    openDialog(cardDialog, opener);
    const target = frontField.value.trim() && !backField.value.trim() ? backField : frontField;
    target.focus({ preventScroll: true });
    target.setSelectionRange(target.value.length, target.value.length);
  };

  const submitCard = (): void => {
    if (!mode) return;
    const front = frontField.value.trim();
    const back = backField.value.trim();
    if (!front || !back) {
      showError(t("readerCardBothRequired", "Enter both front and back text."));
      (front ? backField : frontField).focus({ preventScroll: true });
      return;
    }
    if (mode.kind === "create") {
      const { draft } = mode;
      deck.create(draft.book, {
        front,
        back,
        chapter: draft.chapter,
        quote: draft.quote,
      });
      if (status) announce(status, t("readerCardSaved", "Flashcard saved"));
    } else {
      deck.edit(mode.card.book, mode.card.id, { front, back });
      if (status) announce(status, t("readerCardUpdated", "Flashcard updated"));
    }
    cardDialog.close();
  };

  cardForm.addEventListener("submit", (event) => {
    event.preventDefault();
    submitCard();
  });
  for (const field of [frontField, backField]) {
    field.addEventListener("input", () => showError(""));
    field.addEventListener("keydown", (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        submitCard();
      }
    });
  }
  swapButton.addEventListener("click", () => {
    const previousFront = frontField.value;
    frontField.value = backField.value;
    backField.value = previousFront;
    showError("");
    frontField.focus({ preventScroll: true });
  });
  deleteButton.addEventListener("click", () => {
    if (mode?.kind !== "edit") return;
    if (!window.confirm(t("readerConfirmDeleteCard", "Delete this flashcard?"))) return;
    deck.remove(mode.card.book, mode.card.id);
    if (status) announce(status, t("readerCardDeleted", "Flashcard deleted"));
    cardDialog.close();
  });
  cardDialog.addEventListener("close", () => {
    const resume = returnToReview;
    returnToReview = undefined;
    mode = undefined;
    if (resume) openReviewSession(resume.book, resume.opener, false, resume.ahead);
  });

  const syncBookOptions = (): void => {
    const books = deck.books();
    bookSelect.replaceChildren();
    const allOption = append(bookSelect, "option", "", t("readerAllBooks", "All books"));
    allOption.value = "";
    for (const book of books) {
      const dueCount = deck.due(book.name).length;
      const totalCount = deck.all(book.name).length;
      const label =
        dueCount > 0
          ? t("readerDeckDueOption", "{title} ({count} due)", { title: book.title, count: dueCount })
          : `${book.title} (${totalCount})`;
      const option = append(bookSelect, "option", "", label);
      option.value = book.name;
    }
    if (activeBook && !books.some((book) => book.name === activeBook)) {
      const option = append(bookSelect, "option", "", deck.titleOf(activeBook));
      option.value = activeBook;
    }
    bookSelect.value = activeBook;
  };

  const loadQueue = (ahead: boolean): void => {
    practicedAhead = ahead;
    const now = Date.now();
    queue = ahead
      ? [...deck.all(activeBook || undefined)].sort((one, other) => one.fsrs.dueAt - other.fsrs.dueAt || one.at - other.at)
      : deck.due(activeBook || undefined, now);
    isRevealed = false;
  };

  const renderReview = (prefixAnnouncement = "", focusTarget: "show" | "done" | "none" = "none"): void => {
    syncBookOptions();
    const totalCards = deck.all(activeBook || undefined).length;
    const current = queue[0];
    if (!current) {
      cardBox.hidden = true;
      doneBox.hidden = false;
      progressText.textContent =
        reviewedCount > 0
          ? tn("readerCardsReviewedCount", reviewedCount, { one: "1 card reviewed", other: "{count} cards reviewed" })
          : "";
      const nextDue = deck.nextDueAt(activeBook || undefined);
      if (totalCards === 0) {
        doneTitle.textContent = t("readerNoCardsYet", "No flashcards yet.");
        doneDetail.textContent = t(
          "readerNoCardsHint",
          "Select words in a book or open Notes to make your first flashcard.",
        );
      } else if (reviewedCount > 0) {
        doneTitle.textContent = t("readerSessionComplete", "Session complete.");
        doneDetail.textContent =
          nextDue !== undefined
            ? tn(
                "readerReviewedNextDue",
                reviewedCount,
                {
                  one: "Reviewed 1 card. Next card due in {interval}.",
                  other: "Reviewed {count} cards. Next card due in {interval}.",
                },
                { interval: formatInterval((nextDue - Date.now()) / 86_400_000) },
              )
            : tn("readerReviewedDone", reviewedCount, { one: "Reviewed 1 card.", other: "Reviewed {count} cards." });
      } else {
        doneTitle.textContent = t("readerAllCaughtUpTitle", "All caught up.");
        doneDetail.textContent =
          nextDue !== undefined
            ? t("readerNextCardDueIn", "Next card due in {interval}.", {
                interval: formatInterval((nextDue - Date.now()) / 86_400_000),
              })
            : t("readerAllScheduledLater", "Every card in this deck is scheduled for later.");
      }
      aheadButton.hidden = totalCards === 0;
      newButton.hidden = !currentBook;
      exportDoneButton.hidden = totalCards === 0;
      const summary = [prefixAnnouncement, doneTitle.textContent, doneDetail.textContent].filter(Boolean).join(" ");
      announce(reviewStatus, summary);
      if (focusTarget === "done") {
        (aheadButton.hidden ? closeDoneButton : aheadButton).focus({ preventScroll: true });
      }
      return;
    }

    doneBox.hidden = true;
    cardBox.hidden = false;
    const remaining = queue.length;
    const cardNumber = reviewedCount + 1;
    const totalInSession = reviewedCount + remaining;
    progressText.textContent = practicedAhead
      ? t("readerPracticeProgress", "Practice · Card {current} of {total}", {
          current: cardNumber,
          total: totalInSession,
        })
      : t("readerReviewProgress", "Card {current} of {total} · {due} due", {
          current: cardNumber,
          total: totalInSession,
          due: remaining,
        });
    metaText.textContent = formatContext(current.book, current.chapter);
    metaText.hidden = !metaText.textContent;
    frontText.textContent = current.front;
    backText.textContent = current.back;
    showButton.hidden = isRevealed;
    answerBox.hidden = !isRevealed;

    const previews = previewCard(current.fsrs);
    for (const { rating, due } of rateButtons) {
      due.textContent = formatInterval(previews[rating].intervalDays);
    }

    if (!isRevealed) {
      const announcement = [
        prefixAnnouncement,
        t("readerReviewAnnounceFront", "Card {current} of {total}. Front: {front}", {
          current: cardNumber,
          total: totalInSession,
          front: current.front,
        }),
      ]
        .filter(Boolean)
        .join(" ");
      announce(reviewStatus, announcement);
      if (focusTarget === "show") showButton.focus({ preventScroll: true });
    }
  };

  const reveal = (): void => {
    const current = queue[0];
    if (!current || isRevealed) return;
    isRevealed = true;
    showButton.hidden = true;
    answerBox.hidden = false;
    const previews = previewCard(current.fsrs);
    for (const { rating, due } of rateButtons) {
      due.textContent = formatInterval(previews[rating].intervalDays);
    }
    announce(
      reviewStatus,
      t(
        "readerReviewAnnounceAnswer",
        "Answer: {back}. Press 1 for Again, 2 for Hard, 3 for Good, or 4 for Easy.",
        { back: current.back },
      ),
    );
    const good = rateButtons.find(({ rating }) => rating === RATING.Good)?.button ?? rateButtons[0]?.button;
    good?.focus({ preventScroll: true });
  };

  const rate = (rating: Rating): void => {
    const current = queue[0];
    if (!current || !isRevealed) return;
    const now = Date.now();
    const preview = previewCard(current.fsrs, now)[rating];
    deck.review(current.book, current.id, rating, now);
    reviewedCount += 1;
    queue = queue.slice(1);
    isRevealed = false;
    const message = t("readerReviewRated", "Rated {rating}. Next review in {interval}.", {
      rating: ratingName(rating),
      interval: formatInterval(preview.intervalDays),
    });
    renderReview(message, queue.length > 0 ? "show" : "done");
  };

  const exportAnki = (book?: string): number => {
    const cards = deck.all(book || undefined);
    if (!cards.length) return 0;
    const filename = book ? `${deck.titleOf(book)}-flashcards.txt` : "reader-flashcards.txt";
    download(new Blob([exportAnkiText(cards)], { type: "text/plain;charset=utf-8" }), filename);
    const message = tn("readerCardsExportedCount", cards.length, {
      one: "Exported 1 flashcard for Anki.",
      other: "Exported {count} flashcards for Anki.",
    });
    if (reviewDialog.open) announce(reviewStatus, message);
    else if (status) announce(status, message);
    return cards.length;
  };

  const openReviewSession = (book = "", opener?: HTMLElement, resetCount = true, ahead = false): void => {
    activeBook = book;
    if (opener !== undefined) reviewOpener = opener;
    if (resetCount) reviewedCount = 0;
    loadQueue(ahead);
    openDialog(reviewDialog, reviewOpener);
    renderReview("", queue.length > 0 ? "show" : "done");
  };

  bookSelect.addEventListener("change", () => {
    activeBook = bookSelect.value;
    reviewedCount = 0;
    loadQueue(false);
    renderReview("", "none");
  });
  showButton.addEventListener("click", reveal);
  for (const { rating, button } of rateButtons) {
    button.addEventListener("click", () => rate(rating));
  }
  editButton.addEventListener("click", () => {
    const current = queue[0];
    if (!current) return;
    returnToReview = { book: activeBook, opener: reviewOpener, ahead: practicedAhead };
    reviewDialog.close();
    openEditor({ kind: "edit", card: current }, reviewOpener);
  });
  exportButton.addEventListener("click", () => void exportAnki(activeBook || undefined));
  exportDoneButton.addEventListener("click", () => void exportAnki(activeBook || undefined));
  aheadButton.addEventListener("click", () => {
    reviewedCount = 0;
    loadQueue(true);
    renderReview(t("readerPracticingAhead", "Practicing ahead."), "show");
  });
  newButton.addEventListener("click", () => {
    if (!currentBook) return;
    returnToReview = { book: activeBook, opener: reviewOpener, ahead: practicedAhead };
    reviewDialog.close();
    openEditor({ kind: "create", draft: { book: currentBook } }, reviewOpener);
  });

  reviewDialog.addEventListener("keydown", (event) => {
    if (!reviewDialog.open || event.ctrlKey || event.metaKey || event.altKey) return;
    const { target } = event;
    if (takesLetters(target)) return;
    if (!queue.length) return;
    if (event.key === "e" || event.key === "E") {
      event.preventDefault();
      editButton.click();
      return;
    }
    if (!isRevealed) {
      if ((event.key === " " || event.key === "Enter") && !(target instanceof Element && target.localName === "button")) {
        event.preventDefault();
        reveal();
      }
      return;
    }
    if (event.key === "1" || event.key === "2" || event.key === "3" || event.key === "4") {
      event.preventDefault();
      rate(Number(event.key) as Rating);
    }
  });

  return {
    openCreate(draft, opener) {
      returnToReview = undefined;
      openEditor({ kind: "create", draft }, opener);
    },
    openEdit(card, opener) {
      returnToReview = undefined;
      openEditor({ kind: "edit", card }, opener);
    },
    openReview(book = "", opener) {
      openReviewSession(book, opener, true);
    },
    exportAnki,
  };
}
