// The contents of a book as links. The one that the reader is at is marked.

import { append, revealIn } from "../dom.ts";
import { writeAddress } from "./address.ts";
import type { Book, Entry } from "./book.ts";
import { partOf } from "./parts.ts";
import type { OpenChapter } from "./stage.ts";
import { elementIn, offsetOf } from "./text.ts";

export interface Contents {
  /** Another chapter is on the page now. */
  open(chapter: OpenChapter): void;
  /** The reader is at this place in it. */
  follow(place: number): void;
}

/** Writes the contents of a book into a panel. The page calls the book by this name. */
export function mountContents(panel: HTMLElement, name: string, { chapters, contents }: Book): Contents {
  const box = partOf(panel, "entries");
  const lines: { entry: Entry; link: HTMLAnchorElement }[] = [];
  const write = (parent: ParentNode, entries: readonly Entry[]): void => {
    if (!entries.length) return;
    const list = append(parent, "ol", "reader__contents");
    for (const entry of entries) {
      const item = append(list, "li");
      const link = append(item, "a", "", entry.title);
      link.href = writeAddress({ book: name, chapter: chapters[entry.chapter]?.name ?? "", id: entry.id });
      lines.push({ entry, link });
      write(item, entry.entries);
    }
  };
  write(box, contents);

  /** The lines of the chapter on the page, with the places where they begin. */
  let places: { link: HTMLAnchorElement; place: number }[] = [];
  let marked: HTMLAnchorElement | undefined;

  return {
    open({ index, article, text }) {
      places = lines
        .filter(({ entry }) => entry.chapter === index)
        .map(({ entry, link }) => {
          const heading = entry.id && elementIn(article, entry.id);
          return { link, place: heading ? offsetOf(text, heading) : 0 };
        });
    },
    follow(place) {
      const link = places.filter((line) => line.place <= place).at(-1)?.link;
      if (link === marked) return;
      marked?.removeAttribute("aria-current");
      link?.setAttribute("aria-current", "location");
      marked = link;
      if (link && !panel.hidden) revealIn(panel, link);
    },
  };
}
