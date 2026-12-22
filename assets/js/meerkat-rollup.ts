// Filters and sorts a list of projects or repositories. The list is complete without
// this script, so its controls stay hidden until they work.

import { choiceInAddress, setAddressParams } from "./lib/address.ts";
import { isPlainKey } from "./lib/dom.ts";
import { wordsOf } from "./lib/text.ts";

const rollups = [...document.querySelectorAll<HTMLElement>("[data-meerkat-rollup]")];
// Only one list can keep its state in the address, and an embedded one is never it.
const candidates = rollups.filter((rollup) => rollup.dataset.meerkatEmbedded !== "1");
for (const rollup of rollups) mountRollup(rollup, candidates.length === 1 && rollup === candidates[0]);

function mountRollup(root: HTMLElement, usesAddress: boolean): void {
  const part = <Kind extends HTMLElement>(name: string) => root.querySelector<Kind>(`[data-meerkat-${name}]`);
  const controls = part("controls");
  const input = part<HTMLInputElement>("filter");
  const sortSelect = part<HTMLSelectElement>("sort");
  const count = part("count");
  const empty = part("empty");
  const emptyMessage = part("empty-msg");
  const clearButton = part("clear");
  const list = part("list");
  if (!input || !sortSelect || !count || !empty || !emptyMessage || !clearButton || !list) return;
  if (!controls?.hidden) return; // Mounted already: a page can load this script twice.

  const items = [...list.querySelectorAll<HTMLElement>("[data-meerkat-item]")];
  const categoryButtons = [...root.querySelectorAll<HTMLElement>("[data-meerkat-cat]")];
  const sorts = [...sortSelect.options];
  const defaultSort = (sorts.find((option) => option.hasAttribute("selected")) ?? sorts[0])?.value;
  const noun = root.dataset.itemNoun || "projects";
  let category = "";

  const setCategory = (wanted: string): void => {
    category = categoryButtons.some((button) => button.dataset.meerkatCat === wanted) ? wanted : "";
    for (const button of categoryButtons) {
      button.setAttribute("aria-pressed", String(button.dataset.meerkatCat === category));
    }
  };

  const paint = (): void => {
    const query = input.value.trim();
    const words = wordsOf(query);
    let shown = 0;
    for (const item of items) {
      const { search = "" } = item.dataset;
      const isInCategory = !category || item.dataset.category === category;
      item.hidden = !isInCategory || !words.every((word) => search.includes(word));
      if (!item.hidden) shown += 1;
    }

    count.textContent = "";
    if (query || category) {
      count.textContent = `${shown} of ${items.length} ${noun}`;
    } else if (sortSelect.value !== defaultSort) {
      count.textContent = `${items.length} ${noun} · sorted by ${sortSelect.selectedOptions[0]?.text}`;
    }
    const pressed = categoryButtons.find((button) => button.dataset.meerkatCat === category);
    const inCategory = category ? ` in “${pressed?.dataset.meerkatCatLabel}”` : "";
    emptyMessage.textContent = `No ${noun}${inCategory}${query ? ` match “${query}”` : ""}.`;
    empty.hidden = shown > 0;
  };

  const sortItems = (): void => list.append(...inOrder(items, sortSelect.value));

  const update = (): void => {
    paint();
    if (!usesAddress) return;
    const sort = sortSelect.value;
    setAddressParams({ q: input.value.trim(), cat: category, sort: sort === defaultSort ? "" : sort });
  };

  const readAddress = (): void => {
    input.value = new URLSearchParams(location.search).get("q") ?? input.value;
    setCategory(choiceInAddress("cat"));
    const sort = choiceInAddress("sort");
    if (sorts.some((option) => option.value === sort)) sortSelect.value = sort;
  };

  input.addEventListener("input", update);
  input.addEventListener("keydown", (event) => {
    if (!isPlainKey(event)) return;
    if (event.key === "Escape" && (input.value || category)) {
      event.preventDefault();
      if (input.value) input.value = "";
      else setCategory("");
      update();
    } else if (event.key === "ArrowDown") {
      const link = list.querySelector<HTMLAnchorElement>("[data-meerkat-item]:not([hidden]) a");
      if (!link) return;
      event.preventDefault();
      link.focus();
    }
  });
  sortSelect.addEventListener("change", () => {
    sortItems();
    update();
  });
  for (const button of categoryButtons) {
    button.addEventListener("click", () => {
      const wanted = button.dataset.meerkatCat ?? "";
      setCategory(wanted === category ? "" : wanted);
      update();
    });
  }
  clearButton.addEventListener("click", () => {
    input.value = "";
    setCategory("");
    update();
    input.focus({ preventScroll: true });
  });

  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    // A browser may have emptied the field, because of its autocomplete="off".
    if (usesAddress) readAddress();
    paint();
  });

  if (usesAddress) readAddress();
  if (sortSelect.value !== defaultSort) sortItems();
  paint();
  controls.hidden = false;
}

/** Sorts by name, or by a number with the largest first. Items without that number go last. */
function inOrder(items: HTMLElement[], sort: string): HTMLElement[] {
  const name = (item: HTMLElement): string => item.dataset.name ?? "";
  const size = (item: HTMLElement): number => (sort === "name" ? 0 : Number(item.dataset[sort] ?? -1));
  return [...items].sort((a, b) => size(b) - size(a) || name(a).localeCompare(name(b)));
}
