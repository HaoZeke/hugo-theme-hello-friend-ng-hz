// The panel with everything that the reader has marked in a book, in the order of its text. He writes
// his notes there.

import { copyFor } from "../clipboard.ts";
import { append, revealIn } from "../dom.ts";
import { canForget } from "../keeping.ts";
import { once } from "../once.ts";
import { clip } from "../text.ts";
import { groupByChapter } from "./by-chapter.ts";
import { type Colors, displayColor, HIGHLIGHT_COLORS, type HighlightColor } from "./colors.ts";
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
  colors: Colors;
}

export interface NotesActions {
  goTo(mark: PlacedMark): void;
  remove(mark: Mark): void;
  /** Says where a mark is in the book, such as "42 %". */
  placeOf(mark: PlacedMark): string;
  /** Builds a link carrying all highlights and notes in the fragment after "#". */
  shareLink(): Promise<string>;
  addShared(mark: PlacedMark): void;
  addAllShared(): void;
  dismissShared(): void;
}

export interface Notes {
  /** The marks or color names have changed. */
  update(): void;
  /** Shows highlights and notes opened from a shared link, apart from the reader's own. */
  showShared(marks: readonly PlacedMark[], colors: Partial<Record<HighlightColor, string>>): void;
  /** Puts the cursor into the note of a mark. */
  edit(mark: Mark): void;
}

interface Entry {
  at: number;
  key: string;
  item: HTMLElement;
  field: HTMLTextAreaElement;
}

/** The status is where the page says that the notes were copied. */
export function mountNotes(
  panel: HTMLElement,
  status: HTMLElement,
  { title, chapters, marks, colors }: NotedBook,
  { goTo, remove, placeOf, shareLink, addShared, addAllShared, dismissShared }: NotesActions,
): Notes {
  const list = partOf(panel, "marks");
  const copy = partOf(panel, "copy");
  const share = partOf(panel, "share");
  const sharedBox = partOf(panel, "shared");
  const sharedTitle = partOf(panel, "shared-title");
  const sharedList = partOf(panel, "shared-list");
  const unkept = partOf(panel, "unkept");
  const passing = partOf(panel, "passing");
  const filterBar = partOf(panel, "filter-bar");
  const filter = partOf<HTMLSelectElement>(panel, "filter");
  const filterEmpty = partOf(panel, "filter-empty");
  const nameFields = HIGHLIGHT_COLORS.map((color) => {
    const field = panel.querySelector<HTMLInputElement>(`[data-reader-color-name="${color}"]`);
    if (!field) throw new Error(`The page has no data-reader-color-name="${color}".`);
    field.addEventListener("input", () => colors.rename(color, field.value));
    field.addEventListener("blur", () => {
      field.value = colors.customName(color);
    });
    return { color, field };
  });
  let entries: Entry[] = [];
  let shareGeneration = 0;
  let preparedShare = "";
  let pendingShare: Promise<string> | undefined;

  const prepareShare = (hasMarks: boolean): void => {
    shareGeneration += 1;
    const generation = shareGeneration;
    preparedShare = "";
    if (!hasMarks) {
      pendingShare = undefined;
      return;
    }
    pendingShare = shareLink().then((url) => {
      if (generation === shareGeneration) preparedShare = url;
      return url;
    });
  };

  let arePassing = false;
  const warn = (): void => {
    unkept.hidden = marks.areKept();
    passing.hidden = !arePassing || !marks.areKept() || marks.areFiled();
  };
  const askToKeep = once(async () => {
    arePassing = await canForget();
    warn();
  });

  const syncColors = (): void => {
    for (const { color, field } of nameFields) {
      const custom = colors.customName(color);
      if (document.activeElement !== field && field.value !== custom) field.value = custom;
      const option = filter.querySelector<HTMLOptionElement>(`option[value="${color}"]`);
      if (option) option.textContent = colors.nameOf(color);
    }
  };
  const matchesFilter = ({ mark }: PlacedMark): boolean => {
    const shown = filter.value;
    if (shown === "all") return true;
    if (shown === "page") return mark.kind === "page";
    return mark.kind === "words" && displayColor(mark.color) === shown;
  };
  const keyOf = (mark: Mark): string =>
    mark.kind === "page" ? "page" : `${displayColor(mark.color)}:${colors.nameOf(mark.color)}`;

  const writeEntry = (item: HTMLElement, placed: PlacedMark): Entry => {
    const { mark, chapter, isThere } = placed;
    const quote = clip(placed.quote, QUOTE);
    const kind = mark.kind === "page" ? "Bookmark" : "Highlight";
    const where = isThere ? placeOf(placed) : "no longer in the text";

    const button = append(item, "button", "reader__match");
    button.type = "button";
    button.disabled = !chapters[chapter]?.address;
    if (mark.kind === "page") {
      append(button, "span", "reader__mark-place", `${kind} · ${where}`);
    } else {
      const place = append(button, "span", "reader__mark-place");
      const swatch = append(place, "span", "reader__swatch");
      swatch.dataset.color = displayColor(mark.color);
      swatch.setAttribute("aria-hidden", "true");
      place.append(`${kind} · ${colors.nameOf(mark.color)} · ${where}`);
    }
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
    return { at: mark.at, key: keyOf(mark), item, field };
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

  const showShared = (
    sharedMarks: readonly PlacedMark[],
    sharedColors: Partial<Record<HighlightColor, string>>,
  ): void => {
    sharedList.replaceChildren();
    sharedBox.hidden = !sharedMarks.length;
    if (!sharedMarks.length) return;
    sharedTitle.textContent = `Shared notes (${sharedMarks.length})`;
    const groupFor = groupByChapter(sharedList, (chapter) => chapters[chapter]?.title ?? "");
    for (const placed of sharedMarks) {
      const { mark, chapter, isThere } = placed;
      const item = append(groupFor(chapter), "li", "reader__mark reader__shared-mark");
      const quote = clip(placed.quote, QUOTE);
      const kind = mark.kind === "page" ? "Bookmark" : "Highlight";
      const where = isThere ? placeOf(placed) : "no longer in the text";

      const button = append(item, "button", "reader__match");
      button.type = "button";
      button.disabled = !chapters[chapter]?.address;
      if (mark.kind === "page") {
        append(button, "span", "reader__mark-place", `${kind} · ${where}`);
      } else {
        const place = append(button, "span", "reader__mark-place");
        const shade = displayColor(mark.color);
        const swatch = append(place, "span", "reader__swatch");
        swatch.dataset.color = shade;
        swatch.setAttribute("aria-hidden", "true");
        place.append(`${kind} · ${sharedColors[shade] ?? colors.nameOf(mark.color)} · ${where}`);
      }
      button.append(" ", quote);
      button.addEventListener("click", () => goTo(placed));

      const addOne = append(item, "button", "reader__shared-one", "Add");
      addOne.type = "button";
      addOne.setAttribute("aria-label", `Add the ${kind.toLowerCase()}: ${quote}`);
      addOne.addEventListener("click", () => addShared(placed));

      if (mark.note.trim()) append(item, "p", "reader__shared-note", mark.note.trim());
    }
  };

  const update = (): void => {
    const placed = marks.list();
    syncColors();
    warn();
    if (placed.length) void askToKeep();
    filterBar.hidden = !placed.length;
    if (!placed.length) filter.value = "all";
    const visible = placed.filter(matchesFilter);
    filterEmpty.hidden = !placed.length || visible.length > 0;
    copy.hidden = !visible.length;
    share.hidden = !placed.length;
    prepareShare(placed.length > 0);
    if (!copy.dataset.copied) {
      copy.textContent =
        filter.value === "all"
          ? (copy.dataset.labelAll ?? "Copy all as Markdown")
          : (copy.dataset.labelShown ?? "Copy shown as Markdown");
    }
    const isSame =
      visible.length === entries.length &&
      visible.every(({ mark }, index) => mark.at === entries[index]?.at && keyOf(mark) === entries[index]?.key);
    if (!isSame) writeList(visible);
    for (const [index, { mark }] of visible.entries()) {
      const field = entries[index]?.field;
      if (field && field.value !== mark.note) field.value = mark.note; // The cursor stays while he writes.
    }
  };

  filter.addEventListener("change", update);
  partOf(panel, "shared-add").addEventListener("click", addAllShared);
  partOf(panel, "shared-dismiss").addEventListener("click", dismissShared);
  copy.addEventListener("click", () => {
    const visible = marks.list().filter(matchesFilter);
    void copyFor(copy, {
      text: asMarkdown(title, chapters, visible, (color) => colors.nameOf(color)),
      status,
      copied: "The notes are copied",
      refused: () => ({ label: "Not copied", message: "The browser did not copy the notes" }),
    });
  });
  share.addEventListener("click", () => {
    const runCopy = (url: string): void => {
      void copyFor(share, {
        text: url,
        status,
        copied: "Link to notes copied",
        refused: () => ({ label: "Not copied", message: "The browser did not copy the link" }),
      });
    };
    if (preparedShare) return runCopy(preparedShare);
    void (pendingShare ?? shareLink()).then(runCopy);
  });

  return {
    update,
    showShared,
    edit({ at }) {
      let entry = entries.find((each) => each.at === at);
      if (!entry && filter.value !== "all") {
        filter.value = "all";
        update();
        entry = entries.find((each) => each.at === at);
      }
      if (!entry) return;
      const { item, field } = entry;
      revealIn(panel, item);
      field.focus({ preventScroll: true });
      field.setSelectionRange(field.value.length, field.value.length);
    },
  };
}
