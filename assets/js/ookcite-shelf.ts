// Filters and sorts the works in every reading list on a page.

import { pageLanguage, t } from "./lib/i18n.ts";
import { mountSortedList } from "./lib/sorted-list.ts";

for (const shelf of document.querySelectorAll<HTMLElement>("[data-ook-shelf]")) {
  mountSortedList(shelf, { name: "ook-shelf", noun: t("pluralWorks", "works"), usesAddress: false, compare });
}

/** By title, or by year. Works without a year go last, whichever way the years run. */
function compare(a: HTMLElement, b: HTMLElement, order: string): number {
  const year = (work: HTMLElement): number => Number(work.dataset.year);
  const byTitle = (a.dataset.title ?? "").localeCompare(b.dataset.title ?? "", pageLanguage());
  if (order === "title-asc" || year(a) === year(b)) return byTitle;
  if (!year(a) || !year(b)) return year(a) ? -1 : 1;
  return order === "year-asc" ? year(a) - year(b) : year(b) - year(a);
}
