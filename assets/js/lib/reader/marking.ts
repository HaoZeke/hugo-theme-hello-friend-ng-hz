// What the reader marks in an open book: words with a color, pages with a bookmark, and notes on both.

import { updateAttribute } from "../dom.ts";
import { announce } from "../status.ts";
import { writeAddress } from "./address.ts";
import type { Point } from "./annotations.ts";
import type { Book } from "./book.ts";
import { colorParts } from "./highlight.ts";
import { highlightAround, mountMarker } from "./marker.ts";
import { keepMarks, type Mark, type PlacedMark } from "./marks.ts";
import { mountNotesFile } from "./notes-file.ts";
import { mountNotes } from "./notes-panel.ts";
import { partOf } from "./parts.ts";
import { percent } from "./progress.ts";
import type { Stage } from "./stage.ts";
import { blockAt, blockHere, standAt } from "./standing.ts";
import type { Part } from "./text.ts";

export interface OpenBook {
  book: Book;
  /** What the page calls the book. */
  name: string;
  /** The texts of its chapters. */
  texts: readonly string[];
  shareAt(chapter: number, offset: number): number;
  stage: Pick<Stage, "chapter" | "flow">;
}

export interface MarkingActions {
  /** Opens the panel with the notes, to write one for these words or for the page in view. */
  openNotes(words?: Point): void;
  goTo(place: Point): void;
}

export interface Marking {
  /** Another chapter is on the page now. */
  open(): void;
  /** The reader has moved in it. */
  follow(): void;
  /** Sets a bookmark for the page in view, or removes the ones that it has. */
  bookmark(): void;
  /** Highlights the selected words, or takes the highlight that they lie in away. */
  highlight(): void;
  /** Writes a note for the selected words, or else for the page in view. */
  write(): void;
  /** The selected words. They are no longer selected after this. */
  take(): Part | undefined;
}

export function mountMarking(
  frame: HTMLElement,
  { book, name, texts, shareAt, stage }: OpenBook,
  { openNotes, goTo }: MarkingActions,
): Marking {
  const button = partOf(frame, "bookmark");
  const status = partOf(frame, "status");
  const panel = partOf(frame, "notes");
  const names = book.chapters.map((chapter) => chapter.name);
  const chapters = book.chapters.map((chapter) => ({
    title: chapter.title,
    address: new URL(writeAddress({ book: name, chapter: chapter.name, id: "" }), location.href).href,
  }));
  chapters.push({ title: "No longer in this book", address: "" });

  const marks = keepMarks(name, names, texts, () => {
    notes.update();
    color();
    follow();
  });
  const placeOf = ({ chapter, from }: Point): string => percent(shareAt(chapter, from));
  const notes = mountNotes(
    panel,
    status,
    { title: book.title, chapters, marks },
    { goTo, remove: (mark) => void remove([mark]), placeOf },
  );
  mountNotesFile(
    panel,
    { book, name, texts, marks },
    { place: () => ({ chapter: stage.chapter().index, from: stage.flow().place() }), placeOf, goTo },
  );
  const marker = mountMarker(
    frame,
    { text: () => stage.chapter().text, highlights: () => marksHere("words") },
    { toggle: highlight, write, leave },
  );
  notes.update();
  button.addEventListener("click", bookmark);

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
    const { text } = stage.chapter();
    const highlights = marksHere("words");
    const hasNote = ({ mark }: PlacedMark): boolean => mark.note.trim() !== "";
    colorParts("reader-mark", text, highlights.filter((each) => !hasNote(each)));
    colorParts("reader-note", text, highlights.filter(hasNote));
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
    if (hasNote && !window.confirm("The note is removed as well.")) return false;
    marks.remove(gone);
    announce(status, gone[0]?.kind === "page" ? "Bookmark removed" : "Highlight removed");
    return true;
  }
  function bookmark(): void {
    const inView = bookmarksInView();
    if (inView.length) return void remove(inView);
    marks.bookmark(stage.chapter().index, stage.flow().place());
    announce(status, "Bookmark set");
  }
  function highlight(): void {
    const part = marker.part();
    if (!part) return announce(status, "Select words in the text first");
    const old = highlightAround(marksHere("words"), part);
    if (old && !remove([old.mark])) return;
    if (!old) {
      marks.highlight(stage.chapter().index, part);
      announce(status, "Highlighted");
    }
    finish();
  }
  function write(): void {
    const { index } = stage.chapter();
    const flow = stage.flow();
    const part = marker.part();
    const mark = part
      ? (highlightAround(marksHere("words"), part)?.mark ?? marks.highlight(index, part))
      : (bookmarksInView()[0] ?? marks.bookmark(index, flow.place()));
    // The panel can take room from the text.
    if (part && flow.shows(part.from)) flow.hold(part.from);
    finish();
    openNotes(part && { chapter: index, from: part.from });
    notes.edit(mark);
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
    take() {
      const part = marker.part();
      if (part) finish();
      return part;
    },
  };
}
