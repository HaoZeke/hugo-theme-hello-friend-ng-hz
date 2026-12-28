// Takes the notes on a book to another device or program. The file works without a connection.

import { revealIn } from "../dom.ts";
import { download } from "../download.ts";
import { t, tn } from "../i18n.ts";
import { once } from "../once.ts";
import { announce } from "../status.ts";
import { textInZip, zipWith } from "../zip.ts";
import { type NotedText, type Point, readAnnotations, writeAnnotations } from "./annotations.ts";
import { type Book, openOriginals } from "./book.ts";
import type { Cards, MergedCards } from "./cards.ts";
import type { Colors } from "./colors.ts";
import type { Marks, Merged } from "./marks.ts";
import { partOf } from "./parts.ts";
import { openSelectors } from "./selectors.ts";

/** The file is an archive, which has the notes in this file. */
const NOTES = "annotations.json";
/** The notes on a book do not need more bytes than this. */
const LIMIT = 10_000_000;

export interface FiledBook {
  book: Book;
  /** What the page calls the book. */
  name: string;
  /** The texts of its chapters. */
  texts: readonly string[];
  marks: Marks;
  colors: Colors;
  cards?: Cards | undefined;
}

export interface FileActions {
  /** Where the reader is. */
  place(): Point;
  /** Says where a place is in the book, such as "42 %". */
  placeOf(place: Point): string;
  goTo(place: Point): void;
}

export function mountNotesFile(
  panel: HTMLElement,
  { book, name, texts, marks, colors, cards }: FiledBook,
  { place, placeOf, goTo }: FileActions,
): void {
  const field = partOf<HTMLInputElement>(panel, "file");
  const result = partOf(panel, "filed");
  const link = partOf<HTMLButtonElement>(panel, "there");
  let left: Point | undefined;
  const openText = once(async (): Promise<NotedText> => {
    const selectors = openSelectors(await openOriginals(book), texts);
    return { book, name, texts, selectors };
  });

  const save = async (): Promise<string> => {
    const notes = writeAnnotations(
      await openText(),
      marks.list(),
      place(),
      colors.customNames(),
      cards?.list() ?? [],
      marks.tombstones(),
    );
    download(zipWith(NOTES, JSON.stringify(notes, null, 2)), `${book.title}.annotations`);
    marks.setFiled();
    cards?.setFiled();
    return t("readerFileToDownloads", "The file goes to your downloads.");
  };
  const open = async (file: Blob): Promise<string> => {
    const notes = readAnnotations(await openText(), await contentOf(file));
    const isWanted =
      notes.isSameBook ||
      window.confirm(
        notes.title
          ? t(
              "readerConfirmOtherBookNamed",
              "The notes in this file are for another book, “{title}”. Add them to this one?",
              { title: notes.title },
            )
          : t("readerConfirmOtherBook", "The notes in this file are for another book. Add them to this one?"),
      );
    if (!isWanted) return t("readerNothingAdded", "Nothing was added.");
    const merged = marks.merge(notes.marks, notes.deleted);
    const namedColors = colors.merge(notes.colors);
    const mergedCards = cards ? cards.merge(notes.cards) : { added: 0, changed: 0 };
    left = notes.place;
    link.hidden = !left || placeOf(left) === placeOf(place());
    if (left) link.textContent = t("readerGoToFilePlace", "Go to {place}, the place in the file", { place: placeOf(left) });
    return summaryOf(merged, namedColors, mergedCards);
  };
  const show = (work: Promise<string>, failure: string): void => {
    void work.catch(() => failure).then((message) => {
      announce(result, message);
      // In a low window, what the panel says now can be below its end.
      requestAnimationFrame(() => revealIn(panel, link.hidden ? result : link));
    });
  };

  partOf(panel, "save").addEventListener("click", () =>
    show(save(), t("readerCouldNotWriteFile", "This browser could not write the file.")),
  );
  partOf(panel, "open").addEventListener("click", () => field.click());
  field.addEventListener("change", () => {
    const file = field.files?.[0];
    field.value = ""; // The same file can be opened once more.
    if (file) show(open(file), t("readerNotNotesFile", "This is not a file with notes."));
  });
  link.addEventListener("click", () => left && goTo(left));
}

/** What a file says. Older ones are not in an archive. */
async function contentOf(file: Blob): Promise<unknown> {
  if (file.size > LIMIT) throw new Error("The file is too large.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const isArchive = bytes[0] === 0x50 && bytes[1] === 0x4b; // "PK"
  const content = isArchive ? await textInZip(bytes, NOTES, LIMIT) : new TextDecoder().decode(bytes);
  return JSON.parse(content ?? "");
}

function summaryOf(
  { added, gone, changed, removed = 0 }: Merged,
  namedColors: boolean,
  { added: cardsAdded, changed: cardsChanged }: MergedCards,
): string {
  if (!added && !changed && !removed && !cardsAdded && !cardsChanged) {
    return namedColors
      ? t("readerColorNamesUpdated", "Color names updated.")
      : t("readerFileAlreadyHere", "Everything in this file is already here.");
  }
  const counts = [
    added && tn("readerMarksAddedCount", added, { one: "1 mark added", other: "{count} marks added" }),
    changed && tn("readerNotesUpdatedCount", changed, { one: "1 note updated", other: "{count} notes updated" }),
    removed && tn("readerMarksRemovedCount", removed, { one: "1 mark removed", other: "{count} marks removed" }),
    cardsAdded &&
      tn("readerCardsAddedCount", cardsAdded, { one: "1 flashcard added", other: "{count} flashcards added" }),
    cardsChanged &&
      tn("readerCardsUpdatedCount", cardsChanged, { one: "1 flashcard updated", other: "{count} flashcards updated" }),
  ];
  const lost =
    gone &&
    ` ${tn("readerLostMarksCount", gone, {
      one: "1 mark is for words that this book no longer has.",
      other: "{count} marks are for words that this book no longer has.",
    })}`;
  return `${counts.filter(Boolean).join(", ")}.${lost || ""}`;
}
