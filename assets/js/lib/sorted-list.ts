// A list that the reader can filter and sort. It is complete without this script, so its
// controls stay hidden until they work.

import { choiceInAddress, setAddressParams, textInAddress } from "./address.ts";
import { isPlainKey, onReturn } from "./dom.ts";
import { mountFilterField } from "./filter-field.ts";
import { t } from "./i18n.ts";
import { listStatus } from "./status.ts";
import { wordsOf } from "./text.ts";

export interface SortedList {
  /** What its data attributes start with, as in "collections" for data-collections-list. */
  name: string;
  /** What its items are called, in the plural. */
  noun: string;
  /** Whether the address says what is shown. Only one list on a page can have that. */
  usesAddress: boolean;
  /** Compares two items. It is not asked about the usual order, which is the one the page was written in. */
  compare(a: HTMLElement, b: HTMLElement, order: string): number;
  /** Says how much is shown. */
  describe?(view: ListView): string;
}

export interface ListView {
  shown: number;
  total: number;
  noun: string;
  isFiltered: boolean;
  /** Whether it was filtered before, so that readers want to know when all of it is back. */
  wasFiltered: boolean;
  /** The label of the order that the reader chose, or "" for the usual one. */
  order: string;
}

export function mountSortedList(root: HTMLElement, options: SortedList): void {
  const { name, noun, usesAddress, compare, describe = describeList } = options;
  const part = <Kind extends HTMLElement>(suffix: string) => root.querySelector<Kind>(`[data-${name}-${suffix}]`);
  const controls = part("controls");
  const input = part<HTMLInputElement>("filter");
  const sortSelect = part<HTMLSelectElement>("sort");
  const count = part("count");
  const empty = part("empty");
  const emptyMessage = part("empty-msg");
  const clearButton = part("clear");
  const list = part("list");
  if (!input || !sortSelect || !count || !empty || !emptyMessage || !clearButton || !list) return;
  if (!controls?.hidden) return; // Mounted already: a page can load a script twice.

  const items = [...list.querySelectorAll<HTMLElement>(`[data-${name}-item]`)];
  const categoryButtons = [...root.querySelectorAll<HTMLElement>(`[data-${name}-cat]`)];
  const categoryOf = (button: HTMLElement): string => button.getAttribute(`data-${name}-cat`) ?? "";
  const orders = [...sortSelect.options];
  const usualOrder = (orders.find((option) => option.hasAttribute("selected")) ?? orders[0])?.value;
  const say = listStatus(count);
  let category = "";
  let wasFiltered = false;

  const setCategory = (wanted: string): void => {
    category = categoryButtons.some((button) => categoryOf(button) === wanted) ? wanted : "";
    for (const button of categoryButtons) {
      button.setAttribute("aria-pressed", String(categoryOf(button) === category));
    }
  };

  const paint = (isImmediate: boolean): void => {
    const query = input.value.trim();
    const words = wordsOf(query);
    let shown = 0;
    for (const item of items) {
      const { search = "" } = item.dataset;
      const isInCategory = !category || item.dataset.category === category;
      item.hidden = !isInCategory || !words.every((word) => search.includes(word));
      if (!item.hidden) shown += 1;
    }

    const order = sortSelect.value === usualOrder ? "" : (sortSelect.selectedOptions[0]?.text ?? "");
    const isFiltered = query !== "" || category !== "";
    say(describe({ shown, total: items.length, noun, isFiltered, wasFiltered, order }), isImmediate);
    wasFiltered ||= isFiltered;
    const pressed = categoryButtons.find((button) => categoryOf(button) === category);
    const categoryLabel = pressed?.getAttribute(`data-${name}-cat-label`) ?? "";
    emptyMessage.textContent =
      category && query
        ? t("listEmptyCategoryQuery", "No {noun} in “{category}” match “{query}”.", {
            noun,
            category: categoryLabel,
            query,
          })
        : category
          ? t("listEmptyCategory", "No {noun} in “{category}”.", { noun, category: categoryLabel })
          : query
            ? t("listEmptyQuery", "No {noun} match “{query}”.", { noun, query })
            : t("listEmptyAll", "No {noun}.", { noun });
    empty.hidden = shown > 0;
  };

  const sortItems = (): void => {
    const order = sortSelect.value;
    list.append(...(order === usualOrder ? items : [...items].sort((a, b) => compare(a, b, order))));
  };

  const update = (): void => {
    paint(false);
    if (!usesAddress) return;
    const order = sortSelect.value;
    setAddressParams({
      q: input.value.trim(),
      // A list without categories leaves this name to others.
      ...(categoryButtons.length > 0 && { cat: category }),
      sort: order === usualOrder ? "" : order,
    });
  };

  const readAddress = (): void => {
    input.value ||= textInAddress("q");
    setCategory(choiceInAddress("cat"));
    const order = choiceInAddress("sort");
    if (orders.some((option) => option.value === order)) sortSelect.value = order;
  };

  // The field's own listener for the button follows, and updates the list for both.
  clearButton.addEventListener("click", () => setCategory(""));
  mountFilterField({
    input,
    clearButton,
    update,
    firstResult: () => list.querySelector<HTMLElement>(`[data-${name}-item]:not([hidden]) a`),
  });
  input.addEventListener("keydown", (event) => {
    // Escape clears the text first. This key is no longer a plain one when it has done that.
    if (event.key !== "Escape" || !category || !isPlainKey(event)) return;
    event.preventDefault();
    setCategory("");
    update();
  });
  sortSelect.addEventListener("change", () => {
    sortItems();
    update();
  });
  for (const button of categoryButtons) {
    button.addEventListener("click", () => {
      const wanted = categoryOf(button);
      setCategory(wanted === category ? "" : wanted);
      update();
    });
  }
  onReturn(() => {
    // A browser may have emptied the field, because of its autocomplete="off".
    if (usesAddress) readAddress();
    paint(true);
  });

  if (usesAddress) readAddress();
  if (sortSelect.value !== usualOrder) sortItems();
  paint(true);
  controls.hidden = false;
}

/**
 * What a list says about itself, unless it has words of its own. The templates write the text for
 * the whole list, so that the controls have their final height before this script comes.
 */
export function describeList({ shown, total, noun, isFiltered, order }: Omit<ListView, "wasFiltered">): string {
  if (isFiltered) {
    return shown
      ? t("listShowingOf", "{shown} of {total} {noun}", { shown, total, noun })
      : t("listNoMatching", "No matching {noun}", { noun });
  }
  return order
    ? t("listTotalOrdered", "{total} {noun} · {order}", { total, noun, order })
    : t("listTotal", "{total} {noun}", { total, noun });
}
