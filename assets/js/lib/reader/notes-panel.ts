// The panel with everything that the reader has marked in a book, in the order of its text. He writes
// his notes there.

import { copyFor } from "../clipboard.ts";
import { append, revealIn } from "../dom.ts";
import { canForget } from "../keeping.ts";
import { once } from "../once.ts";
import { clip } from "../text.ts";
import { groupByChapter } from "./by-chapter.ts";
import { asMarkdown, type NotedChapter } from "./markdown.ts";
import type { Mark, Marks, PlacedMark } from "./marks.ts";
import { partOf } from "./parts.ts";

/** A longer quote is cut in the list. */
const QUOTE = 200;

export interface NotedBook {
  title: string;
  /** The chapters, and an entry without an address for the marks whose chapter is gone. */
  chapters: readonly NotedChapter[];
  marks: Marks;
}

export interface NotesActions {
  goTo(mark: PlacedMark): void;
  remove(mark: Mark): void;
  /** Says where a mark is in the book, such as "42 %". */
  placeOf(mark: PlacedMark): string;
}

export interface Notes {
  /** The marks have changed. */
  update(): void;
  /** Puts the cursor into the note of a mark. */
  edit(mark: Mark): void;
}

interface Entry {
  at: number;
  item: HTMLElement;
  field: HTMLTextAreaElement;
}

/** The status is where the page says that the notes were copied. */
export function mountNotes(
  panel: HTMLElement,
  status: HTMLElement,
  { title, chapters, marks }: NotedBook,
  { goTo, remove, placeOf }: NotesActions,
): Notes {
  const list = partOf(panel, "marks");
  const copy = partOf(panel, "copy");
  const unkept = partOf(panel, "unkept");
  const passing = partOf(panel, "passing");
  let entries: Entry[] = [];

  let arePassing = false;
  const warn = (): void => {
    unkept.hidden = marks.areKept();
    passing.hidden = !arePassing || !marks.areKept() || marks.areFiled();
  };
  const askToKeep = once(async () => {
    arePassing = await canForget();
    warn();
  });

  const writeEntry = (item: HTMLElement, placed: PlacedMark): Entry => {
    const { mark, chapter, isThere } = placed;
    const quote = clip(placed.quote, QUOTE);
    const kind = mark.kind === "page" ? "Bookmark" : "Highlight";

    const button = append(item, "button", "reader__match");
    button.type = "button";
    button.disabled = !chapters[chapter]?.address;
    append(button, "span", "reader__mark-place", `${kind} · ${isThere ? placeOf(placed) : "no longer in the text"}`);
    button.append(" ", quote);
    button.addEventListener("click", () => goTo(placed));

    const cross = append(item, "button", "reader__close", "×");
    cross.type = "button";
    cross.setAttribute("aria-label", `Remove the ${kind.toLowerCase()}: ${quote}`);
    cross.addEventListener("click", () => remove(mark));

    const field = append(item, "textarea", "reader__note");
    field.rows = 1;
    field.placeholder = "Add a note";
    field.setAttribute("aria-label", `Note: ${quote}`);
    field.addEventListener("input", () => marks.write(mark, field.value));
    return { at: mark.at, item, field };
  };
  const writeList = (placed: readonly PlacedMark[]): void => {
    const focused = entries.findIndex(({ item }) => item.contains(document.activeElement));
    const at = entries[focused]?.at;
    list.replaceChildren();
    const groupFor = groupByChapter(list, (chapter) => chapters[chapter]?.title ?? "");
    entries = placed.map((mark) => writeEntry(append(groupFor(mark.chapter), "li", "reader__mark"), mark));
    if (focused < 0) return;
    // When the entry that had the focus is gone, it goes to the one that has taken its place. That is
    // not the field, which would open the keyboard of a phone.
    const next = entries[focused] ?? entries.at(-1);
    const target = entries.find((entry) => entry.at === at)?.field ?? next?.item.querySelector("button:not(:disabled)");
    ((target as HTMLElement | undefined) ?? panel).focus({ preventScroll: true });
  };

  copy.addEventListener("click", () => {
    void copyFor(copy, {
      text: asMarkdown(title, chapters, marks.list()),
      status,
      copied: "The notes are copied",
      refused: () => ({ label: "Not copied", message: "The browser did not copy the notes" }),
    });
  });

  return {
    update() {
      const placed = marks.list();
      warn();
      if (placed.length) void askToKeep();
      copy.hidden = !placed.length;
      const isSame = placed.length === entries.length && placed.every(({ mark }, index) => mark.at === entries[index]?.at);
      if (!isSame) writeList(placed);
      for (const [index, { mark }] of placed.entries()) {
        const field = entries[index]?.field;
        if (field && field.value !== mark.note) field.value = mark.note; // The cursor stays while he writes.
      }
    },
    edit({ at }) {
      const entry = entries.find((each) => each.at === at);
      if (!entry) return;
      const { item, field } = entry;
      revealIn(panel, list); // In a low window, the panel scrolls too.
      revealIn(list, item);
      field.focus({ preventScroll: true });
      field.setSelectionRange(field.value.length, field.value.length);
    },
  };
}
