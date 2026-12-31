// Puts the chapters of a book into the page, one at a time, in the flow that the reader has chosen.

import { mountImages } from "../article-images.ts";
import { currentTheme } from "../color-theme.ts";
import { mountCopyButtons } from "../copy-buttons.ts";
import { append } from "../dom.ts";
import { mountFootnotes } from "../footnotes.ts";
import { t } from "../i18n.ts";
import { imageViewer } from "../image-viewer.ts";
import { writeAddress } from "./address.ts";
import type { Book } from "./book.ts";
import { mountCrossRefs } from "./crossref.ts";
import { type Flow, type Frame, pagedFlow, scrollingFlow, type Target } from "./flow.ts";
import { type Typeset, typesetter } from "./math.ts";
import { mountPlotDownloads, preparePlotPrinting, showPlots } from "./plots.ts";
import { placeIn, type Progress } from "./progress.ts";
import { type ChapterText, elementIn, offsetOf, readText } from "./text.ts";
import { mountTurning } from "./turning.ts";

/** The chapter that is on the page. */
export interface OpenChapter {
  /** Its place in the book. */
  index: number;
  article: HTMLElement;
  text: ChapterText;
  /** The line below it, which leads on. */
  end: HTMLElement;
}

/** Where to go in a chapter: a place in its text, one of its ends, an element, a tagged asset, or where the reader has been. */
export type Goal = Target | { id: string } | { target: string } | Progress;

export interface Stage {
  show(chapter: number, goal: Goal): void;
  /** Turns a page. False when the chapter has no more in this direction. */
  turn(by: 1 | -1): boolean;
  /** Follows a change of the options. */
  refresh(): void;
  chapter(): OpenChapter;
  flow(): Pick<Flow, "place" | "page" | "isAtEnd" | "shows" | "hold" | "keepUp">;
}

export interface StageParts extends Frame {
  /** The part of the page around the view. A wheel and a finger turn the pages there. */
  stage: HTMLElement;
}

export interface StageEvents {
  /** Another chapter is on the page now. The place in it is shown after this. */
  onOpen(chapter: OpenChapter): void;
  onMove(): void;
  /** The reader turns a page with a key, the wheel or a finger, or goes to an end of the chapter with a key. */
  onTurn(by: 1 | -1): void;
  onGo(end: "start" | "end"): void;
  /** The reader tapped the center of a paged chapter with a finger. */
  onCenterTap?: () => void;
  /** The reader chose to jump from an inline cross-reference preview to its target in the book. */
  onJump?: (chapter: number, id: string) => void;
}

/** Takes the margin away below the last line of a chapter. It could be all that stands on a last page. */
function trimEnd(article: HTMLElement): void {
  for (let last = article.lastElementChild; last; last = last.lastElementChild) {
    if (last instanceof HTMLElement) last.style.marginBlockEnd = "0";
  }
}

/** Builds the stage for a book, which is empty until a chapter is shown. The frame holds the options. */
export function mountStage(
  frame: HTMLElement,
  parts: StageParts,
  { book, name }: { book: Book; name: string },
  { onOpen, onMove, onTurn, onGo, onCenterTap, onJump }: StageEvents,
  sharedTypeset?: Typeset,
): Stage {
  const { text: box } = parts;
  const openViewer = imageViewer();
  const typeset = sharedTypeset ?? typesetter(frame.querySelector("template[data-reader-math]"));
  const isPaged = (): boolean => frame.dataset.flow === "pages";

  let open: OpenChapter | undefined;
  /** These end what belongs to the chapter on the page, and to the flow. */
  let chapterEnds = new AbortController();
  let flowEnds = new AbortController();

  const startFlow = (): Flow => {
    if (!isPaged()) return scrollingFlow(parts, onMove);
    flowEnds = new AbortController();
    mountTurning(parts, { turn: onTurn, goTo: onGo, onCenterTap }, flowEnds.signal);
    return pagedFlow(parts, onMove);
  };
  let flow = startFlow();

  const build = (index: number): OpenChapter => {
    const chapter = book.chapters[index];
    if (!chapter) throw new Error(`The book has no chapter ${index + 1}.`);
    chapterEnds.abort();
    chapterEnds = new AbortController();
    const { signal } = chapterEnds;

    const article = document.importNode(chapter.content, true) as HTMLElement;
    showPlots(article, currentTheme());
    preparePlotPrinting(article);
    trimEnd(article);
    box.replaceChildren(article);
    mountFootnotes(article, box, signal);
    mountCrossRefs(
      article,
      box,
      {
        book,
        name,
        chapter: index,
        onJump: (targetChapter, id) => {
          if (onJump) onJump(targetChapter, id);
          else show(targetChapter, { id });
        },
      },
      signal,
    );
    mountCopyButtons(article, box, signal, { deferWrapSync: true, observe: parts.view });
    mountPlotDownloads(article, signal);
    mountImages(article, openViewer);
    const end = addNext(index + 1);
    void typeset(box, signal); // The footnotes beside their numbers can have formulas as well.
    return { index, article, text: readText(article), end };
  };
  /** Below a chapter, a link leads on. */
  const addNext = (index: number): HTMLElement => {
    const next = book.chapters[index];
    const line = next
      ? append(box, "p", "reader__next", `${t("readerNextChapterPrefix", "Next chapter:")} `)
      : append(box, "p", "reader__last", `${t("readerEndOfBookPrefix", "This is the end of the book.")} `);
    const link = append(line, "a", "", next?.title ?? t("readerBooks", "All books"));
    link.href = next ? writeAddress({ book: name, chapter: next.name, id: "" }) : location.pathname;
    return line;
  };

  const targetOf = ({ article, text }: OpenChapter, goal: Goal): Target => {
    if (typeof goal !== "object") return goal;
    if ("words" in goal) return placeIn(text.text, goal);
    if ("target" in goal) {
      const element = [...article.querySelectorAll<HTMLElement>("[data-reader-target]")].find(
        (each) => each.dataset.readerTarget === goal.target,
      );
      return element ? offsetOf(text, element) : "start";
    }
    const element = elementIn(article, goal.id);
    return element ? offsetOf(text, element) : "start";
  };
  /** What belongs to the place that the reader leaves, and would stay open over the next one. */
  const closeAll = (): void => {
    box.querySelector<HTMLElement>(":popover-open")?.hidePopover();
    document.querySelector<HTMLDialogElement>("#article-lightbox[open]")?.close();
  };

  const show = (index: number, goal: Goal): void => {
    closeAll();
    if (open?.index === index) return flow.goTo(targetOf(open, goal));
    open = build(index);
    onOpen(open);
    flow.open(open.text, targetOf(open, goal));
    open.article.dispatchEvent(new window.Event("reader:chapter", { bubbles: true }));
  };

  return {
    show,
    turn(by) {
      closeAll();
      return flow.turn(by);
    },
    refresh() {
      if (isPaged() === (flow.page() !== null)) return flow.refresh();
      const place = flow.place();
      flow.stop();
      flowEnds.abort();
      flow = startFlow();
      if (open) flow.open(open.text, place);
    },
    chapter() {
      if (!open) throw new Error("No chapter is open.");
      return open;
    },
    flow: () => flow,
  };
}
