// Filters and sorts the list of all series, categories or authors.

import { pageLanguage, t } from "./lib/i18n.ts";
import { mountSortedList } from "./lib/sorted-list.ts";

const root = document.querySelector<HTMLElement>("[data-collections-root]");
const controls = root?.querySelector<HTMLElement>("[data-collections-controls]");
if (root && controls) {
  const noun = controls.dataset.plural || t("pluralCollections", "collections");
  mountSortedList(root, { name: "collections", noun, usesAddress: true, compare });
}

function compare(a: HTMLElement, b: HTMLElement, order: string): number {
  const largestFirst = (name: string): number => Number(b.dataset[name]) - Number(a.dataset[name]);
  const byTitle = (a.dataset.title ?? "").localeCompare(b.dataset.title ?? "", pageLanguage());
  switch (order) {
    case "entries":
      return largestFirst("count") || byTitle;
    case "reading":
      return largestFirst("minutes") || largestFirst("count") || byTitle;
    case "recent":
      return largestFirst("updated") || byTitle;
    default:
      return byTitle;
  }
}
