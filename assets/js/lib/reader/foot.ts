// The line below a book: how far the reader is, and the ways to go on, to go back and to jump.

import { append } from "../dom.ts";
import { partOf } from "./parts.ts";
import { percent } from "./progress.ts";

export interface Position {
  /** The chapter on the page, counted from 0, and how many there are. */
  chapter: number;
  chapters: number;
  /** The page of the chapter in view, when it stands in pages. */
  page: { at: number; count: number } | null;
  /** How much of the book comes before the place in view, from 0 to 1. */
  share: number;
}

export interface FootActions {
  turn(by: 1 | -1): void;
  /** Goes to a share of the book. Only the first move in a row leaves a step for the Back button. */
  goTo(share: number, isFirst: boolean): void;
  /** The title of the chapter at a share of the book. */
  titleAt(share: number): string;
}

/** Returns a function that shows another position. */
export function mountFoot(foot: HTMLElement, { turn, goTo, titleAt }: FootActions): (position: Position) => void {
  const [back, next] = [partOf(foot, "back"), partOf(foot, "next")];
  const slider = partOf<HTMLInputElement>(foot, "slider");
  const place = partOf(foot, "place");
  const ofChapters = append(place, "span", "reader__place-chapter");
  const ofPages = append(place, "span", "reader__place-page");
  const ofBook = append(place, "span", "reader__place-share");

  const chosen = (): number => Number(slider.value) / Number(slider.max);
  const showShare = (share: number): void => {
    ofBook.textContent = percent(share);
    slider.setAttribute("aria-valuetext", `${percent(share)}, ${titleAt(share)}`);
  };

  back.addEventListener("click", () => turn(-1));
  next.addEventListener("click", () => turn(1));

  let isFirst = true;
  slider.addEventListener("focus", () => {
    isFirst = true;
  });
  // While the reader holds the slider, the line says where it leads.
  slider.addEventListener("input", () => {
    ofChapters.textContent = titleAt(chosen());
    ofPages.textContent = "";
    showShare(chosen());
  });
  slider.addEventListener("change", () => {
    goTo(chosen(), isFirst);
    isFirst = false;
  });

  return ({ chapter, chapters, page, share }) => {
    ofChapters.textContent = `Chapter ${chapter + 1} of ${chapters}`;
    ofPages.textContent = page ? `Page ${page.at + 1} of ${page.count}` : "";
    slider.value = String(share * Number(slider.max));
    showShare(share);
    const unit = page ? "page" : "chapter";
    const isAtStart = chapter === 0 && !page?.at;
    const isAtEnd = chapter === chapters - 1 && (!page || page.at === page.count - 1);
    back.setAttribute("aria-label", `Previous ${unit}`);
    back.setAttribute("aria-disabled", String(isAtStart));
    next.setAttribute("aria-label", `Next ${unit}`);
    next.setAttribute("aria-disabled", String(isAtEnd));
  };
}
