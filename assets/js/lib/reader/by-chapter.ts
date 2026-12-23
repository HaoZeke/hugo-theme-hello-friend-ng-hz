// A list of places in a book, with the title of the chapter above those that stand in it.

import { append } from "../dom.ts";

/**
 * Returns a function that gives the part of an empty list for the places in a chapter. They have to
 * come in the order of the book.
 */
export function groupByChapter(
  list: HTMLElement,
  titleOf: (chapter: number) => string,
): (chapter: number) => HTMLElement {
  let last: number | undefined;
  let group = list;
  return (chapter) => {
    if (chapter === last) return group;
    last = chapter;
    const item = append(list, "li");
    append(item, "span", "reader__group", titleOf(chapter));
    group = append(item, "ol");
    return group;
  };
}
