// The search of a book: the places where the words stand, as a list and as colors in the text.

import { append, isPlainKey, revealIn } from "../dom.ts";
import { t, tn } from "../i18n.ts";
import { listStatus } from "../status.ts";
import type { Book } from "./book.ts";
import { groupByChapter } from "./by-chapter.ts";
import { colorParts } from "./highlight.ts";
import { partOf } from "./parts.ts";
import { findInBook, inContext, type Match } from "./search.ts";
import type { OpenChapter } from "./stage.ts";

const TYPING_PAUSE = 150;
/** So many matches are in the list. The keys lead to the others as well. */
const LIST_LIMIT = 500;

export interface Search {
  /** Another chapter is on the page now. */
  open(chapter: OpenChapter): void;
  /** Colors the matches in the text, or takes the color away. */
  showMatches(areShown: boolean): void;
}

export interface Reader {
  /** Only the first match of a search leaves a step for the Back button. */
  goTo(match: Match, isFirst: boolean): void;
  /** Where the reader is. The keys lead to the first match after it, or to the last one before it. */
  place(): { chapter: number; offset: number };
}

/** Searches the texts of the chapters. Enter leads to the next match, and Shift and Enter to the last one. */
export function mountSearch(panel: HTMLElement, { chapters }: Book, texts: readonly string[], reader: Reader): Search {
  const field = partOf<HTMLInputElement>(panel, "query");
  const list = partOf(panel, "matches");
  const report = listStatus(partOf(panel, "count"));

  let query = "";
  let matches: Match[] = [];
  let buttons: HTMLButtonElement[] = [];
  /** The match that the reader has gone to last. */
  let current = -1;
  let page: OpenChapter | undefined;
  let hasColors = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const color = (): void => {
    const here = hasColors ? matches.filter(({ chapter }) => chapter === page?.index) : [];
    colorParts("reader-match", page?.text, here, 3);
    colorParts("reader-match-current", page?.text, here.filter((match) => match === matches[current]), 4);
  };

  const find = (): void => {
    clearTimeout(timer);
    query = field.value;
    matches = findInBook(texts, query);
    current = -1;
    writeList();
    color();
    count();
  };
  /** Says how many matches there are, or at which one the reader is. */
  const count = (): void => {
    const { length } = matches;
    let message = length
      ? tn("matchCount", length, { one: "1 match", other: "{count} matches" })
      : t("readerSearchNoMatches", "No matches");
    if (current >= 0) {
      message = t("readerSearchMatchOf", "Match {current} of {total}", { current: current + 1, total: length });
    }
    if (length > LIST_LIMIT) {
      message = t("readerSearchFirstListed", "{message}, the first {limit} are listed", {
        message,
        limit: LIST_LIMIT,
      });
    }
    if (!length && query.trim().length < 2) message = "";
    report(message, !message);
  };
  const writeList = (): void => {
    list.replaceChildren();
    const groupFor = groupByChapter(list, (chapter) => chapters[chapter]?.title ?? "");
    buttons = matches.slice(0, LIST_LIMIT).map((match, at) => {
      const { before, found, after } = inContext(texts[match.chapter] ?? "", match);
      const button = append(append(groupFor(match.chapter), "li"), "button", "reader__match", before);
      button.type = "button";
      append(button, "mark", "", found);
      button.append(after);
      button.addEventListener("click", () => choose(at));
      return button;
    });
  };

  const choose = (at: number): void => {
    const match = matches[at];
    if (!match) return;
    const isFirst = current < 0;
    buttons[current]?.removeAttribute("aria-current");
    current = at;
    const button = buttons[at];
    button?.setAttribute("aria-current", "true");
    if (button) revealIn(panel, button);
    reader.goTo(match, isFirst);
    color();
    count();
  };
  /** Goes from match to match. The ends of the book are joined. */
  const step = (by: 1 | -1): void => {
    if (field.value !== query) find();
    const { length } = matches;
    let next = current + by;
    if (current < 0) {
      const place = reader.place();
      const ahead = matches.findIndex(
        ({ chapter, from }) => chapter > place.chapter || (chapter === place.chapter && from >= place.offset),
      );
      next = (ahead < 0 ? length : ahead) - (by > 0 ? 0 : 1);
    }
    choose((next + length) % length);
  };

  field.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(find, TYPING_PAUSE);
  });
  field.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || !isPlainKey(event)) return;
    event.preventDefault();
    step(event.shiftKey ? -1 : 1);
  });
  // A keyboard on the screen can send this without the key.
  field.form?.addEventListener("submit", (event) => {
    event.preventDefault();
    step(1);
  });

  return {
    open(chapter) {
      page = chapter;
      color();
    },
    showMatches(areShown) {
      hasColors = areShown;
      color();
    },
  };
}
