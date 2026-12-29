// What the reader marks in an open book: words with a color, pages with a bookmark, and notes on both.

import { copyFor } from "../clipboard.ts";
import { updateAttribute } from "../dom.ts";
import { t, tn } from "../i18n.ts";
import { announce } from "../status.ts";
import { writeAddress } from "./address.ts";
import type { Point } from "./annotations.ts";
import type { Book } from "./book.ts";
import { keepCards } from "./cards.ts";
import type { CardsDialogs } from "./cards-ui.ts";
import { displayColor, HIGHLIGHT_COLORS, type HighlightColor, highlightName, keepColors } from "./colors.ts";
import { colorParts } from "./highlight.ts";
import { highlightAround, mountMarker } from "./marker.ts";
import { keepMarks, type Mark, type PlacedMark } from "./marks.ts";
import { mountNotesFile } from "./notes-file.ts";
import { mountNotes } from "./notes-panel.ts";
import { partOf } from "./parts.ts";
import { percent } from "./progress.ts";
import type { Place } from "./selectors.ts";
import {
  encodeQuoteHash,
  encodeSharedNotesHash,
  formatQuoteWithSource,
  placeSharedMarks,
  type SharedNotes,
} from "./share.ts";
import type { Stage } from "./stage.ts";
import { blockAt, blockHere, standAt } from "./standing.ts";
import { inOneLine, type Part } from "./text.ts";

export interface OpenBook {
  book: Book;
  /** What the page calls the book. */
  name: string;
  /** The texts of its chapters. */
  texts: readonly string[];
  shareAt(chapter: number, offset: number): number;
  stage: Pick<Stage, "chapter" | "flow">;
  cardsDialogs: CardsDialogs;
}

export interface MarkingActions {
  /** Opens the panel with the notes, to write one for these words or for the page in view. */
  openNotes(words?: Point): void;
  goTo(place: Point): void;
  /** Removes a "#notes=..." fragment once shared notes have been added or dismissed. */
  clearSharedHash(): void;
  /** Pauses read-aloud before opening a flashcard dialog. */
  pauseSpeaking?(): void;
}

export interface Marking {
  /** Another chapter is on the page now. */
  open(): void;
  /** The reader has moved in it. */
  follow(): void;
  /** Sets a bookmark for the page in view, or removes the ones that it has. */
  bookmark(): void;
  /** Highlights the selected words in this color (or toggles the highlight they lie in when no color is given). */
  highlight(color?: HighlightColor): void;
  /** Writes a note for the selected words, or else for the page in view. */
  write(): void;
  /** Opens the flashcard editor, prefilled from the selected words or current highlight when present. */
  makeCard(): void;
  /** Opens the FSRS-6 flashcard review dialog for this book. */
  openReview(): void;
  /** Highlights a passage opened from a "#quote=..." link, or clears it when undefined. */
  showLinked(place: Place | undefined): void;
  /** Shows highlights and notes opened from a "#notes=..." link, separate from the reader's own. */
  showShared(shared: SharedNotes): number;
  /** Clears shared highlights and notes without touching the address. */
  clearShared(): void;
  /** All saved word highlights currently anchored in the book. */
  highlights(): readonly PlacedMark[];
  /** The selected words. They are no longer selected after this. */
  take(): Part | undefined;
}

export function mountMarking(
  frame: HTMLElement,
  { book, name, texts, shareAt, stage, cardsDialogs }: OpenBook,
  { openNotes, goTo, clearSharedHash, pauseSpeaking }: MarkingActions,
): Marking {
  const button = partOf(frame, "bookmark");
  const status = partOf(frame, "status");
  const panel = partOf(frame, "notes");
  const menu = frame.querySelector<HTMLElement>('[popovertarget="reader-menu"]') ?? undefined;
  const names = book.chapters.map((chapter) => chapter.name);
  const chapters = book.chapters.map((chapter) => ({
    title: chapter.title,
    address: new URL(writeAddress({ book: name, chapter: chapter.name, id: "" }), location.href).href,
  }));
  chapters.push({ title: t("readerNoLongerInBook", "No longer in this book"), address: "" });

  let linked: Place | undefined;
  let sharedMarks: PlacedMark[] = [];
  let sharedColors: Partial<Record<HighlightColor, string>> = {};

  const colors = keepColors(() => {
    notes.update();
    marker.follow();
  });
  const marks = keepMarks(name, names, texts, () => {
    notes.update();
    color();
    follow();
  });
  const cards = keepCards(name, () => {
    notes.update();
  });
  const placeOf = ({ chapter, from }: Point): string => percent(shareAt(chapter, from));
  const shareLink = async (): Promise<string> => {
    const hash = await encodeSharedNotesHash(names, texts, marks.list(), colors.customNames());
    return new URL(writeAddress({ book: name, chapter: "", id: hash }), location.href).href;
  };
  const syncShared = (): void => {
    notes.showShared(sharedMarks, sharedColors);
    color();
    if (!sharedMarks.length) clearSharedHash();
  };
  const addShared = (placed: PlacedMark): void => {
    const merged = marks.merge([placed.mark]);
    if (placed.mark.kind === "words") {
      const shade = displayColor(placed.mark.color);
      const custom = sharedColors[shade];
      if (custom) colors.merge({ [shade]: custom });
    }
    sharedMarks = sharedMarks.filter((each) => each !== placed);
    if (!sharedMarks.length) sharedColors = {};
    syncShared();
    announce(
      status,
      merged.added || merged.changed
        ? t("readerMarkAdded", "Mark added to your notes")
        : t("readerMarkAlreadyThere", "Already in your notes"),
    );
  };
  const addAllShared = (): void => {
    if (!sharedMarks.length) return;
    const merged = marks.merge(sharedMarks.map(({ mark }) => mark));
    const namedColors = colors.merge(sharedColors);
    sharedMarks = [];
    sharedColors = {};
    syncShared();
    const parts = [
      merged.added && tn("readerMarksAddedCount", merged.added, { one: "1 mark added", other: "{count} marks added" }),
      merged.changed &&
        tn("readerNotesUpdatedCount", merged.changed, { one: "1 note updated", other: "{count} notes updated" }),
    ].filter(Boolean);
    announce(
      status,
      parts.length
        ? `${parts.join(", ")}.`
        : namedColors
          ? t("readerColorNamesUpdated", "Color names updated.")
          : t("readerSharedAllAlreadyHere", "All shared marks were already here."),
    );
  };
  const dismissShared = (): void => {
    if (!sharedMarks.length) return;
    sharedMarks = [];
    sharedColors = {};
    syncShared();
    announce(status, t("readerSharedDismissed", "Shared notes dismissed"));
  };

  const notes = mountNotes(
    panel,
    status,
    {
      title: book.title,
      name,
      authors: book.authors,
      date: book.date,
      identifier: book.identifier,
      source: new URL(writeAddress({ book: name, chapter: "", id: "" }), location.href).href,
      texts,
      chapters,
      marks,
      colors,
      cards,
    },
    {
      goTo,
      remove: (mark) => void remove([mark]),
      placeOf,
      shareLink,
      addShared,
      addAllShared,
      dismissShared,
      makeCardFromMark(placed, opener) {
        pauseSpeaking?.();
        cardsDialogs.openCreate(
          {
            book: name,
            chapter: placed.mark.chapter,
            chapterTitle: chapters[placed.chapter]?.title,
            quote: placed.quote,
            front: placed.mark.note.trim(),
            back: placed.quote,
          },
          opener,
        );
      },
      newCard(opener) {
        pauseSpeaking?.();
        const { index } = stage.chapter();
        cardsDialogs.openCreate({ book: name, chapter: names[index], chapterTitle: chapters[index]?.title }, opener);
      },
      reviewCards(opener) {
        pauseSpeaking?.();
        cardsDialogs.openReview(name, opener);
      },
      editCard(card, opener) {
        pauseSpeaking?.();
        cardsDialogs.openEdit(card, opener);
      },
      exportAnki() {
        cardsDialogs.exportAnki(name);
      },
    },
  );
  mountNotesFile(
    panel,
    { book, name, texts, marks, colors, cards },
    { place: () => ({ chapter: stage.chapter().index, from: stage.flow().place() }), placeOf, goTo },
  );
  const marker = mountMarker(
    frame,
    {
      text: () => stage.chapter().text,
      highlights: () => marksHere("words"),
      colors,
      language: () => stage.chapter().article.getAttribute("lang") || book.language || document.documentElement.lang || "en",
    },
    { highlight, remove: removeSelected, write, makeCard: () => makeCard(), copyLink, copySource, leave },
  );
  notes.update();
  button.addEventListener("click", bookmark);
  partOf(frame, "menu-review").addEventListener("click", () => {
    pauseSpeaking?.();
    cardsDialogs.openReview("", menu);
  });

  /** The marks of one kind in the chapter on the page. */
  function marksHere(kind: Mark["kind"]): PlacedMark[] {
    const { index } = stage.chapter();
    return marks.list().filter(({ mark, chapter, isThere }) => isThere && mark.kind === kind && chapter === index);
  }
  function bookmarksInView(): Mark[] {
    const flow = stage.flow();
    return marksHere("page").filter(({ from }) => flow.shows(from)).map(({ mark }) => mark);
  }

  function color(): void {
    const { index, text } = stage.chapter();
    const highlights = marksHere("words");
    const hasNote = ({ mark }: PlacedMark): boolean => mark.note.trim() !== "";
    for (const shade of HIGHLIGHT_COLORS) {
      const ofShade = highlights.filter(({ mark }) => displayColor(mark.color) === shade);
      colorParts(highlightName(shade, false), text, ofShade.filter((each) => !hasNote(each)));
      colorParts(highlightName(shade, true), text, ofShade.filter(hasNote));
    }
    const sharedHere = sharedMarks.filter(
      ({ mark, chapter, isThere }) => isThere && mark.kind === "words" && chapter === index,
    );
    colorParts("reader-shared", text, sharedHere, 1);
    colorParts("reader-linked", text, linked && linked.chapter === index ? [linked] : [], 3);
  }
  function quoteLinkFor(part: Part): string {
    const { index } = stage.chapter();
    const chapterName = names[index] ?? "";
    const hash = encodeQuoteHash(texts[index] ?? "", part);
    return hash ? new URL(writeAddress({ book: name, chapter: chapterName, id: hash }), location.href).href : "";
  }
  function copyLink(target: HTMLElement): void {
    const part = marker.part();
    const link = part && quoteLinkFor(part);
    if (!link) return;
    void copyFor(target, {
      text: link,
      status,
      copied: t("readerQuoteLinkCopied", "Link to selected words copied"),
      refused: () => ({
        label: t("readerNotCopied", "Not copied"),
        message: t("readerLinkNotCopied", "The browser did not copy the link"),
      }),
    });
  }
  function copySource(target: HTMLElement): void {
    const part = marker.part();
    const link = part && quoteLinkFor(part);
    if (!part || !link) return;
    const { index } = stage.chapter();
    const chapter = book.chapters[index];
    const words = (texts[index] ?? "").slice(part.from, part.to);
    const formatted = formatQuoteWithSource({
      words,
      author: chapter?.author ?? book.authors.join(", "),
      chapter: chapter?.title ?? "",
      book: book.title,
      date: chapter?.date ?? book.date ?? "",
      link,
    });
    void copyFor(target, {
      text: formatted,
      status,
      copied: t("readerQuoteSourceCopied", "Quotation with source copied"),
      refused: () => ({
        label: t("readerNotCopied", "Not copied"),
        message: t("readerQuoteNotCopied", "The browser did not copy the quotation"),
      }),
    });
  }
  function follow(): void {
    updateAttribute(button, "aria-pressed", String(bookmarksInView().length > 0));
    marker.follow();
  }
  /** The focus goes back to the words, or to the page that has come into view. */
  function leave({ from }: Part): void {
    const chapter = stage.chapter();
    const flow = stage.flow();
    const block = flow.shows(from) ? blockAt(chapter.text, from) : blockHere(chapter, flow);
    standAt(block ?? partOf(frame, "text"));
  }
  /** Takes the selection and the buttons for it away. The words have their color now. */
  function finish(): void {
    getSelection()?.removeAllRanges();
    marker.hide();
  }

  /** False when the reader has changed his mind, since a note would be lost. */
  function remove(gone: readonly Mark[]): boolean {
    const hasNote = gone.some(({ note }) => note.trim());
    if (hasNote && !window.confirm(t("readerConfirmRemoveWithNote", "The note is removed as well."))) return false;
    marks.remove(gone);
    announce(
      status,
      gone[0]?.kind === "page"
        ? t("readerBookmarkRemoved", "Bookmark removed")
        : t("readerHighlightRemoved", "Highlight removed"),
    );
    return true;
  }
  function removeSelected(): void {
    const part = marker.part();
    const old = part && highlightAround(marksHere("words"), part);
    if (!old || !remove([old.mark])) return;
    finish();
  }
  function bookmark(): void {
    const inView = bookmarksInView();
    if (inView.length) return void remove(inView);
    marks.bookmark(stage.chapter().index, stage.flow().place());
    announce(status, t("readerBookmarkSet", "Bookmark set"));
  }
  function highlight(shade?: HighlightColor): void {
    if (shade) colors.choose(shade);
    const part = marker.part();
    if (!part) {
      if (shade) {
        announce(status, t("readerHighlightColorSet", "Highlight color set to {color}", { color: colors.nameOf(shade) }));
      } else {
        announce(status, t("readerSelectWordsFirst", "Select words in the text first"));
      }
      return;
    }
    const old = highlightAround(marksHere("words"), part);
    if (old) {
      if (shade) {
        if (old.mark.color !== shade) {
          marks.recolor(old.mark, shade);
          announce(
            status,
            t("readerHighlightColorSet", "Highlight color set to {color}", { color: colors.nameOf(shade) }),
          );
        }
        finish();
        return;
      }
      if (!remove([old.mark])) return;
    } else {
      const chosen = shade ?? colors.chosen();
      marks.highlight(stage.chapter().index, part, chosen);
      announce(status, t("readerHighlightedIn", "Highlighted in {color}", { color: colors.nameOf(chosen) }));
    }
    finish();
  }
  function write(): void {
    const { index } = stage.chapter();
    const flow = stage.flow();
    const part = marker.part();
    const mark = part
      ? (highlightAround(marksHere("words"), part)?.mark ?? marks.highlight(index, part, colors.chosen()))
      : (bookmarksInView()[0] ?? marks.bookmark(index, flow.place()));
    // The panel can take room from the text.
    if (part && flow.shows(part.from)) flow.hold(part.from);
    finish();
    openNotes(part && { chapter: index, from: part.from });
    notes.edit(mark);
  }
  function makeCard(): void {
    pauseSpeaking?.();
    const { index } = stage.chapter();
    const part = marker.part();
    const existing = part && highlightAround(marksHere("words"), part);
    const words = part ? inOneLine((texts[index] ?? "").slice(part.from, part.to)).trim() : "";
    if (part) {
      finish();
      leave(part);
    }
    cardsDialogs.openCreate({
      book: name,
      chapter: names[index],
      chapterTitle: chapters[index]?.title,
      ...(words && { quote: words, back: words }),
      front: existing?.mark.note.trim() ?? "",
    });
  }
  function openReview(): void {
    pauseSpeaking?.();
    cardsDialogs.openReview(name);
  }

  return {
    open() {
      color();
      marker.hide();
    },
    follow,
    bookmark,
    highlight,
    write,
    makeCard,
    openReview,
    showLinked(place) {
      if (linked === place) return;
      linked = place;
      color();
    },
    showShared(shared) {
      sharedMarks = placeSharedMarks(shared, names, texts);
      sharedColors = shared.colors;
      notes.showShared(sharedMarks, sharedColors);
      color();
      return sharedMarks.length;
    },
    clearShared() {
      if (!sharedMarks.length) return;
      sharedMarks = [];
      sharedColors = {};
      notes.showShared([], {});
      color();
    },
    highlights() {
      return marks.list().filter(({ mark, isThere }) => isThere && mark.kind === "words");
    },
    take() {
      const part = marker.part();
      if (part) finish();
      return part;
    },
  };
}
