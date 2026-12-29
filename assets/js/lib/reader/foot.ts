// The line below a book: how far the reader is, and the ways to go on, to go back and to jump.

import { append, updateAttribute, updateText } from "../dom.ts";
import { t } from "../i18n.ts";
import type { FormattedTimeLeft } from "./pace.ts";
import { partOf } from "./parts.ts";
import { percent } from "./progress.ts";

export interface Position {
  /** The chapter on the page, counted from 0. */
  chapter: number;
  /** The page of the chapter in view, when it stands in pages. */
  page: { at: number; count: number } | null;
  /** How much of the book comes before the place in view, from 0 to 1. */
  share: number;
  /** Estimated reading time left in the chapter and in the book. */
  timeLeft?: FormattedTimeLeft;
}

export interface FootActions {
  turn(by: 1 | -1): void;
  /** Goes to a share of the book. Only the first move in a row leaves a step for the Back button. */
  goTo(share: number, isFirst: boolean): void;
  /** The title of the chapter at a share of the book. */
  titleAt(share: number): string;
  /** Estimated reading time left at a share of the book (while moving the slider). */
  timeAt?(share: number): FormattedTimeLeft;
}

/** Builds the line for a book whose chapters have these titles. Returns a function that shows another position. */
export function mountFoot(
  foot: HTMLElement,
  titles: readonly string[],
  { turn, goTo, titleAt, timeAt }: FootActions,
): (position: Position) => void {
  const [back, next] = [partOf(foot, "back"), partOf(foot, "next")];
  const slider = partOf<HTMLInputElement>(foot, "slider");
  const place = partOf(foot, "place");
  const ofChapters = append(place, "span", "reader__place-chapter");
  const pause = append(place, "span", "screen-reader-text");
  const ofPages = append(place, "span", "reader__place-page");
  const timePause = document.createElement("span");
  timePause.className = "screen-reader-text";
  timePause.textContent = ", ";
  const ofTime = document.createElement("span");
  ofTime.className = "reader__place-time";
  ofTime.dataset.readerTime = "";
  const bookPause = append(place, "span", "screen-reader-text", ", ");
  const ofBook = append(place, "span", "reader__place-share");

  /** Writes the line. Its commas are for a screen reader. */
  const write = (chapter: string, page: string, share: number, timeLeft?: FormattedTimeLeft): void => {
    updateText(ofChapters, chapter);
    updateText(pause, page && ", ");
    updateText(ofPages, page);
    const timeText = timeLeft?.chapter
      ? timeLeft.book
        ? `${timeLeft.chapter} · ${timeLeft.book}`
        : timeLeft.chapter
      : "";
    if (timeText) {
      updateText(ofTime, timeText);
      if (!ofTime.isConnected) bookPause.before(timePause, ofTime);
    } else if (ofTime.isConnected) {
      timePause.remove();
      ofTime.remove();
    }
    updateText(ofBook, percent(share));
    updateAttribute(slider, "aria-valuetext", `${percent(share)}, ${titleAt(share)}`);
  };
  /** Says where a button leads: to a page, or to the chapter with this title when there is none in its direction. */
  const name = (
    button: HTMLElement,
    direction: "previous" | "next",
    isPaged: boolean,
    hasPage: boolean,
    title?: string,
  ): void => {
    const label =
      hasPage || !title
        ? isPaged
          ? direction === "previous"
            ? t("previousPage", "Previous page")
            : t("nextPage", "Next page")
          : direction === "previous"
            ? t("readerPreviousChapter", "Previous chapter")
            : t("readerNextChapter", "Next chapter")
        : direction === "previous"
          ? t("readerPreviousChapterTitle", "Previous chapter: {title}", { title })
          : t("readerNextChapterTitle", "Next chapter: {title}", { title });
    updateAttribute(button, "aria-label", label);
    updateAttribute(button, "aria-disabled", String(!hasPage && title === undefined));
  };
  const chosen = (): number => Number(slider.value) / Number(slider.max);

  back.addEventListener("click", () => turn(-1));
  next.addEventListener("click", () => turn(1));

  let isFirst = true;
  slider.addEventListener("focus", () => {
    isFirst = true;
  });
  // While the reader holds the slider, the line says where it leads.
  slider.addEventListener("input", () => write(titleAt(chosen()), "", chosen(), timeAt?.(chosen())));
  slider.addEventListener("change", () => {
    goTo(chosen(), isFirst);
    isFirst = false;
  });

  return ({ chapter, page, share, timeLeft }) => {
    const min = Number(slider.min) || 0;
    const max = Number(slider.max) || 1000;
    const raw = Math.min(max, Math.max(min, share * max));
    const step = slider.step === "any" ? 0 : Number(slider.step) || 1;
    const snapped = step > 0 ? Math.min(max, Math.max(min, min + Math.round((raw - min) / step) * step)) : raw;
    const nextValue = String(snapped);
    if (slider.value !== nextValue) slider.value = nextValue;
    write(
      t("readerChapterOf", "Chapter {current} of {total}", { current: chapter + 1, total: titles.length }),
      page ? t("readerPageOf", "Page {current} of {total}", { current: page.at + 1, total: page.count }) : "",
      share,
      timeLeft,
    );
    const isPaged = page !== null;
    name(back, "previous", isPaged, isPaged && page.at > 0, titles[chapter - 1]);
    name(next, "next", isPaged, isPaged && page.at < page.count - 1, titles[chapter + 1]);
  };
}
