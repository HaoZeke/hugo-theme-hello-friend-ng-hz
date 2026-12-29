// The panel with everything that the reader has marked in a book, in the order of its text. He writes
// his notes there.

import { copyFor } from "../clipboard.ts";
import { append, revealIn } from "../dom.ts";
import { download } from "../download.ts";
import { t, tn } from "../i18n.ts";
import { canForget } from "../keeping.ts";
import { once } from "../once.ts";
import { announce } from "../status.ts";
import { clip } from "../text.ts";
import { groupByChapter } from "./by-chapter.ts";
import type { Cards, Flashcard } from "./cards.ts";
import { type Colors, displayColor, HIGHLIGHT_COLORS, type HighlightColor } from "./colors.ts";
import { asObsidianMarkdown, asReadwiseCsv, asWebAnnotationsJsonLd, type ExportBookMeta } from "./exports.ts";
import { CARD_STATE, formatInterval } from "./fsrs.ts";
import { asMarkdown, type NotedChapter } from "./markdown.ts";
import type { Mark, Marks, PlacedMark } from "./marks.ts";
import { partOf } from "./parts.ts";

/** A longer quote is cut in the list. */
const QUOTE = 200;

export interface NotedBook {
  title: string;
  /** Book slug used for deterministic annotation IDs in structured exports. */
  name?: string | undefined;
  authors?: readonly string[] | undefined;
  date?: string | undefined;
  identifier?: string | undefined;
  /** Canonical web URL of the book in the reader. */
  source?: string | undefined;
  /** Full plain text of each chapter (used for W3C TextQuoteSelector context). */
  texts?: readonly string[] | undefined;
  /** The chapters, and an entry without an address for the marks whose chapter is gone. */
  chapters: readonly NotedChapter[];
  marks: Marks;
  colors: Colors;
  cards: Cards;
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
  makeCardFromMark(mark: PlacedMark, opener: HTMLElement): void;
  newCard(opener: HTMLElement): void;
  reviewCards(opener: HTMLElement): void;
  editCard(card: Flashcard, opener: HTMLElement): void;
  exportAnki(): void;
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
  { title, name, authors, date, identifier, source, texts, chapters, marks, colors, cards }: NotedBook,
  {
    goTo,
    remove,
    placeOf,
    shareLink,
    addShared,
    addAllShared,
    dismissShared,
    makeCardFromMark,
    newCard,
    reviewCards,
    editCard,
    exportAnki,
  }: NotesActions,
): Notes {
  const list = partOf(panel, "marks");
  const copy = partOf(panel, "copy");
  const downloadMd = partOf<HTMLButtonElement>(panel, "download-md");
  const share = partOf(panel, "share");
  const exportsBox = panel.querySelector<HTMLElement>("[data-reader-exports]");
  const exportObsidian = panel.querySelector<HTMLButtonElement>("[data-reader-export-obsidian]");
  const exportReadwise = panel.querySelector<HTMLButtonElement>("[data-reader-export-readwise]");
  const exportW3c = panel.querySelector<HTMLButtonElement>("[data-reader-export-w3c]");
  const sharedBox = partOf(panel, "shared");
  const sharedTitle = partOf(panel, "shared-title");
  const sharedList = partOf(panel, "shared-list");
  const unkept = partOf(panel, "unkept");
  const passing = partOf(panel, "passing");
  const filterBar = partOf(panel, "filter-bar");
  const filter = partOf<HTMLSelectElement>(panel, "filter");
  const search = partOf<HTMLInputElement>(panel, "notes-search");
  const filterEmpty = partOf(panel, "filter-empty");
  const cardsCount = partOf(panel, "cards-count");
  const cardsNew = partOf<HTMLButtonElement>(panel, "cards-new");
  const cardsReview = partOf<HTMLButtonElement>(panel, "cards-review");
  const cardsExport = partOf<HTMLButtonElement>(panel, "cards-export");
  const cardsFold = partOf<HTMLDetailsElement>(panel, "cards-fold");
  const cardsList = partOf(panel, "cards-list");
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
  let cardsSignature = "";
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
    const kept = marks.areKept() && cards.areKept();
    const filed = marks.areFiled() && cards.areFiled();
    unkept.hidden = kept;
    passing.hidden = !arePassing || !kept || filed;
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
  const isFiltered = (): boolean => filter.value !== "all" || search.value.trim() !== "";
  const matchesFilter = (placed: PlacedMark): boolean => {
    const { mark, chapter, quote } = placed;
    const shown = filter.value;
    if (shown === "page" && mark.kind !== "page") return false;
    if (shown !== "all" && shown !== "page" && (mark.kind !== "words" || displayColor(mark.color) !== shown)) {
      return false;
    }
    const query = search.value.trim().toLocaleLowerCase();
    if (!query) return true;
    const haystack = [
      quote,
      mark.note,
      chapters[chapter]?.title ?? "",
      mark.kind === "words" ? colors.nameOf(mark.color) : "",
    ]
      .join("\n")
      .toLocaleLowerCase();
    return query.split(/\s+/).every((term) => haystack.includes(term));
  };
  const keyOf = (mark: Mark): string =>
    mark.kind === "page" ? "page" : `${displayColor(mark.color)}:${colors.nameOf(mark.color)}`;

  const writeEntry = (item: HTMLElement, placed: PlacedMark): Entry => {
    const { mark, chapter, isThere } = placed;
    const quote = clip(placed.quote, QUOTE);
    const kind = mark.kind === "page" ? t("readerBookmark", "Bookmark") : t("readerHighlight", "Highlight");
    const where = isThere ? placeOf(placed) : t("readerNoLongerInText", "no longer in the text");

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

    const makeCard = append(item, "button", "reader__mark-card", t("readerCard", "Card"));
    makeCard.type = "button";
    makeCard.setAttribute("aria-label", t("readerCardLabel", "Card: {quote}", { quote }));

    const cross = append(item, "button", "reader__close", "×");
    cross.type = "button";
    cross.setAttribute(
      "aria-label",
      mark.kind === "page"
        ? t("readerRemoveBookmarkLabel", "Remove the bookmark: {quote}", { quote })
        : t("readerRemoveHighlightLabel", "Remove the highlight: {quote}", { quote }),
    );
    cross.addEventListener("click", () => remove(mark));

    const field = append(item, "textarea", "reader__note");
    field.rows = 1;
    field.placeholder = t("readerAddNotePlaceholder", "Add a note");
    field.setAttribute("aria-label", t("readerNoteLabel", "Note: {quote}", { quote }));
    field.addEventListener("input", () => marks.write(mark, field.value));
    makeCard.addEventListener("click", () => {
      const current = marks.list().find((each) => each.mark.at === mark.at) ?? placed;
      makeCardFromMark({ ...current, mark: { ...current.mark, note: field.value } }, makeCard);
    });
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
    sharedTitle.textContent = t("readerSharedNotesTitle", "Shared notes ({count})", { count: sharedMarks.length });
    const groupFor = groupByChapter(sharedList, (chapter) => chapters[chapter]?.title ?? "");
    for (const placed of sharedMarks) {
      const { mark, chapter, isThere } = placed;
      const item = append(groupFor(chapter), "li", "reader__mark reader__shared-mark");
      const quote = clip(placed.quote, QUOTE);
      const kind = mark.kind === "page" ? t("readerBookmark", "Bookmark") : t("readerHighlight", "Highlight");
      const where = isThere ? placeOf(placed) : t("readerNoLongerInText", "no longer in the text");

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

      const addOne = append(item, "button", "reader__shared-one", t("readerAdd", "Add"));
      addOne.type = "button";
      addOne.setAttribute(
        "aria-label",
        mark.kind === "page"
          ? t("readerAddBookmarkLabel", "Add the bookmark: {quote}", { quote })
          : t("readerAddHighlightLabel", "Add the highlight: {quote}", { quote }),
      );
      addOne.addEventListener("click", () => addShared(placed));

      if (mark.note.trim()) append(item, "p", "reader__shared-note", mark.note.trim());
    }
  };

  const syncCards = (): void => {
    const allCards = cards.list();
    const now = Date.now();
    const dueCards = cards.due(now);
    if (!allCards.length) {
      cardsCount.textContent = t("readerNoCardsInBook", "No flashcards in this book yet.");
    } else {
      const countText = tn("readerCardCount", allCards.length, { one: "1 card", other: "{count} cards" });
      const stateText = dueCards.length
        ? t("readerCardsDue", "{count} due", { count: dueCards.length })
        : t("readerCardsAllCaughtUp", "all caught up");
      cardsCount.textContent = `${countText} · ${stateText}`;
    }
    cardsReview.hidden = !allCards.length;
    cardsExport.hidden = !allCards.length;
    cardsFold.hidden = !allCards.length;
    const signature = allCards
      .map((card) => `${card.id}\0${card.front}\0${card.back}\0${card.fsrs.dueAt}\0${card.fsrs.reps}`)
      .join("\n");
    if (signature === cardsSignature) return;
    cardsSignature = signature;
    cardsList.replaceChildren();
    for (const card of allCards) {
      const row = append(cardsList, "li", "reader__card-row");
      const btn = append(row, "button", "reader__match reader__card-item");
      btn.type = "button";
      const when =
        card.fsrs.dueAt <= now
          ? card.fsrs.state === CARD_STATE.New
            ? t("readerCardNewDueNow", "New · due now")
            : t("readerCardDueNow", "Due now")
          : t("readerCardDueIn", "Due in {interval}", { interval: formatInterval((card.fsrs.dueAt - now) / 86_400_000) });
      append(btn, "span", "reader__mark-place", when);
      btn.append(" ", clip(card.front, 120));
      btn.addEventListener("click", () => editCard(card, btn));
    }
  };

  const update = (): void => {
    const placed = marks.list();
    syncColors();
    syncCards();
    warn();
    if (placed.length || cards.list().length) void askToKeep();
    filterBar.hidden = !placed.length;
    if (!placed.length) {
      filter.value = "all";
      search.value = "";
    }
    const visible = placed.filter(matchesFilter);
    const filtered = isFiltered();
    filterEmpty.hidden = !placed.length || visible.length > 0;
    copy.hidden = !visible.length;
    downloadMd.hidden = !visible.length;
    if (exportsBox) exportsBox.hidden = !visible.length;
    share.hidden = !placed.length;
    prepareShare(placed.length > 0);
    if (!copy.dataset.copied) {
      copy.textContent = filtered
        ? (copy.dataset.labelShown ?? t("readerCopyShownNotes", "Copy shown as Markdown"))
        : (copy.dataset.labelAll ?? t("readerCopyNotes", "Copy all as Markdown"));
    }
    downloadMd.textContent = filtered
      ? (downloadMd.dataset.labelShown ?? t("readerDownloadShownNotes", "Download shown .md"))
      : (downloadMd.dataset.labelAll ?? t("readerDownloadNotes", "Download .md"));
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
  search.addEventListener("input", update);
  cardsNew.addEventListener("click", () => newCard(cardsNew));
  cardsReview.addEventListener("click", () => reviewCards(cardsReview));
  cardsExport.addEventListener("click", () => exportAnki());
  partOf(panel, "shared-add").addEventListener("click", addAllShared);
  partOf(panel, "shared-dismiss").addEventListener("click", dismissShared);
  copy.addEventListener("click", () => {
    const visible = marks.list().filter(matchesFilter);
    void copyFor(copy, {
      text: asMarkdown(title, chapters, visible, (color) => colors.nameOf(color)),
      status,
      copied: t("readerNotesCopied", "The notes are copied"),
      refused: () => ({
        label: t("readerNotCopied", "Not copied"),
        message: t("readerNotesNotCopied", "The browser did not copy the notes"),
      }),
    });
  });
  const safeFileBase = (): string => title.replace(/[\\/:*?"<>|]+/g, "-").trim() || "book";
  const exportMeta = (): ExportBookMeta => ({
    title,
    name: name || safeFileBase(),
    authors,
    date,
    identifier,
    source,
    texts,
  });

  downloadMd.addEventListener("click", () => {
    const visible = marks.list().filter(matchesFilter);
    if (!visible.length) return;
    const markdown = asMarkdown(title, chapters, visible, (color) => colors.nameOf(color));
    download(new Blob([markdown], { type: "text/markdown;charset=utf-8" }), `${safeFileBase()}-notes.md`);
    announce(status, t("readerNotesDownloaded", "Notes downloaded as Markdown"));
  });
  exportObsidian?.addEventListener("click", () => {
    const visible = marks.list().filter(matchesFilter);
    if (!visible.length) return;
    const content = asObsidianMarkdown(exportMeta(), chapters, visible, (color) => colors.nameOf(color));
    download(new Blob([content], { type: "text/markdown;charset=utf-8" }), `${safeFileBase()}-obsidian.md`);
    announce(status, t("readerExportedObsidian", "Notes downloaded for Obsidian"));
  });
  exportReadwise?.addEventListener("click", () => {
    const visible = marks.list().filter(matchesFilter);
    if (!visible.length) return;
    const content = asReadwiseCsv(exportMeta(), chapters, visible);
    download(new Blob([content], { type: "text/csv;charset=utf-8" }), `${safeFileBase()}-readwise.csv`);
    announce(status, t("readerExportedReadwise", "Notes downloaded as Readwise CSV"));
  });
  exportW3c?.addEventListener("click", () => {
    const visible = marks.list().filter(matchesFilter);
    if (!visible.length) return;
    const content = asWebAnnotationsJsonLd(exportMeta(), chapters, visible, (color) => colors.nameOf(color));
    download(
      new Blob([content], { type: "application/ld+json;charset=utf-8" }),
      `${safeFileBase()}-annotations.jsonld`,
    );
    announce(status, t("readerExportedW3c", "Notes downloaded as Web Annotations"));
  });
  share.addEventListener("click", () => {
    const runCopy = (url: string): void => {
      void copyFor(share, {
        text: url,
        status,
        copied: t("readerNotesLinkCopied", "Link to notes copied"),
        refused: () => ({
          label: t("readerNotCopied", "Not copied"),
          message: t("readerLinkNotCopied", "The browser did not copy the link"),
        }),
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
      if (!entry && isFiltered()) {
        filter.value = "all";
        search.value = "";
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
