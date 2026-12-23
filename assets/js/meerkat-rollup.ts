// Filters and sorts the lists of projects and repositories.

import { type ListView, mountSortedList } from "./lib/sorted-list.ts";

const rollups = [...document.querySelectorAll<HTMLElement>("[data-meerkat-rollup]")];
// Only one list can keep its state in the address, and an embedded one is never it.
const candidates = rollups.filter((rollup) => rollup.dataset.meerkatEmbedded !== "1");
for (const rollup of rollups) {
  mountSortedList(rollup, {
    name: "meerkat",
    noun: rollup.dataset.itemNoun || "projects",
    usesAddress: candidates.length === 1 && rollup === candidates[0],
    compare,
    describe,
  });
}

/** By name, or by a number with the largest first. Items without that number go last. */
function compare(a: HTMLElement, b: HTMLElement, order: string): number {
  const size = (item: HTMLElement): number => (order === "name" ? 0 : Number(item.dataset[order] ?? -1));
  return size(b) - size(a) || (a.dataset.name ?? "").localeCompare(b.dataset.name ?? "");
}

/** The category buttons already say how many there are, so this only says what the reader changed. */
function describe({ shown, total, noun, isFiltered, wasFiltered, order }: ListView): string {
  if (isFiltered) return `${shown} of ${total} ${noun}`;
  if (order) return `${total} ${noun} · sorted by ${order}`;
  return wasFiltered ? `${total} ${noun}` : "";
}
