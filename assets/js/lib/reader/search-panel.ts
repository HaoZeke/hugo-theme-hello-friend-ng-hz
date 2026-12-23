// The search of a book: the places where the words stand, as a list and as marks in the text.

import { append, isPlainKey, revealIn } from "../dom.ts";
import { listStatus } from "../status.ts";
import type { Book } from "./book.ts";
import { partOf } from "./parts.ts";
import { findInBook, inContext, type Match } from "./search.ts";
import type { OpenChapter } from "./stage.ts";
import { rangeOf } from "./text.ts";

const TYPING_PAUSE = 150;
/** So many matches are in the list. The keys lead to the others as well. */
const LIST_LIMIT = 500;

export interface Search {
  /** Another chapter is on the page now. */
  open(chapter: OpenChapter): void;
  /** Marks the matches in the text, or takes the marks away. */
  showMarks(areShown: boolean): void;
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
  let hasMarks = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const mark = (): void => {
    if (!("Highlight" in window)) return; // The list alone works in every browser.
    const highlight = (name: string, found: readonly Match[]): void => {
      const here = hasMarks ? found.filter(({ chapter }) => chapter === page?.index) : [];
      const ranges = here.flatMap(({ from, to }) => (page ? [rangeOf(page.text, from, to)] : []));
      CSS.highlights.set(name, new Highlight(...ranges));
    };
    highlight("reader-match", matches);
    highlight("reader-match-current", matches.slice(current, current + 1));
  };

  const find = (): void => {
    clearTimeout(timer);
    query = field.value;
    matches = findInBook(texts, query);
    current = -1;
    writeList();
    mark();
    const { length } = matches;
    let message = length === 1 ? "1 match" : `${length || "No"} matches`;
    if (length > LIST_LIMIT) message += `, the first ${LIST_LIMIT} are listed`;
    if (!length && query.trim().length < 2) message = "";
    report(message, !message);
  };
  const writeList = (): void => {
    list.replaceChildren();
    buttons = [];
    let group: HTMLElement = list;
    for (const [at, match] of matches.slice(0, LIST_LIMIT).entries()) {
      if (match.chapter !== matches[at - 1]?.chapter) {
        const item = append(list, "li");
        append(item, "span", "reader__matches-chapter", chapters[match.chapter]?.title);
        group = append(item, "ol");
      }
      const { before, found, after } = inContext(texts[match.chapter] ?? "", match);
      const button = append(append(group, "li"), "button", "reader__match", before);
      button.type = "button";
      append(button, "mark", "", found);
      button.append(after);
      button.addEventListener("click", () => choose(at));
      buttons.push(button);
    }
  };

  const choose = (at: number): void => {
    const match = matches[at];
    if (!match) return;
    const isFirst = current < 0;
    buttons[current]?.removeAttribute("aria-current");
    current = at;
    const button = buttons[at];
    button?.setAttribute("aria-current", "true");
    if (button) revealIn(list, button);
    reader.goTo(match, isFirst);
    mark();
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
      mark();
    },
    showMarks(areShown) {
      hasMarks = areShown;
      mark();
    },
  };
}
