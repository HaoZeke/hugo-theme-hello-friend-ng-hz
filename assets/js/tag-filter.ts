// The filter and the order of the tags. The page lists all of them by their first letter
// without these, so they stay hidden until this script runs.

import { choiceInAddress, setAddressParams, textInAddress } from "./lib/address.ts";
import { byId, onReturn } from "./lib/dom.ts";
import { mountFilterField } from "./lib/filter-field.ts";
import { pageLanguage, t, tn } from "./lib/i18n.ts";
import { listStatus } from "./lib/status.ts";
import { wordsOf } from "./lib/text.ts";

const controls = document.querySelector<HTMLElement>(".topic-filter");
if (controls) mountTagFilter(controls);

function mountTagFilter(controls: HTMLElement): void {
  const input = byId<HTMLInputElement>("tag-query");
  const sortSelect = byId<HTMLSelectElement>("tag-sort");
  const status = byId("tag-count");
  const empty = byId("tag-empty");
  const emptyMessage = byId("tag-empty-msg");
  const byLetter = byId("tag-list");
  const byCount = byId("tag-ranked");
  if (!input || !sortSelect || !status || !empty || !emptyMessage || !byLetter || !byCount) return;

  const letters = [...byLetter.querySelectorAll("section")].map((section) => ({
    section,
    list: section.querySelector("ul"),
    items: [...section.querySelectorAll("li")],
  }));
  const tags = letters.flatMap(({ items }) => items).map((item) => ({ item, text: searchText(item) }));
  const largestFirst = tags.map(({ item }) => item).sort(compareCounts);
  /** Links to some of the tags, which are only of use while all of them are shown. */
  const shortcuts = document.querySelectorAll<HTMLElement>("[data-tag-browse]");
  const say = listStatus(status);
  let wasFiltered = false;

  /** Puts the tags into the list that is shown. The other one stays empty. */
  const place = (isByCount: boolean): void => {
    if (byCount.hasChildNodes() === isByCount) return;
    if (isByCount) byCount.append(...largestFirst);
    else for (const { list, items } of letters) list?.append(...items);
  };

  const paint = (isImmediate: boolean): void => {
    const query = input.value.trim();
    const words = wordsOf(query);
    const isByCount = sortSelect.value === "count";
    place(isByCount);

    let matches = 0;
    for (const { item, text } of tags) {
      item.hidden = !words.every((word) => text.includes(word));
      if (!item.hidden) matches += 1;
    }
    for (const { section } of letters) section.hidden = !section.querySelector("li:not([hidden])");
    byLetter.hidden = isByCount;
    byCount.hidden = !isByCount || !matches;
    for (const links of shortcuts) {
      const leadToLetters = links.classList.contains("topic-jump");
      links.hidden = query !== "" || (isByCount && leadToLetters);
    }
    emptyMessage.textContent = t("tagsNoMatch", "No tags match “{query}”.", { query });
    empty.hidden = matches > 0;

    wasFiltered ||= query !== "";
    let message = "";
    if (query) {
      message = matches
        ? tn("tagsMatchingCount", matches, { one: "1 matching tag", other: "{count} matching tags" })
        : t("tagsNoMatching", "No matching tags");
    } else if (isByCount) {
      message = t("tagsSortedByEntries", "Sorted by most entries");
    } else if (wasFiltered) {
      message = tn("tagsShowingCount", matches, { one: "Showing 1 tag", other: "Showing all {count} tags" });
    }
    say(message, isImmediate);
  };

  const update = (): void => {
    paint(false);
    const order = sortSelect.value;
    setAddressParams({ q: input.value.trim(), sort: order === "count" ? order : "" });
  };
  const start = (): void => {
    input.value ||= textInAddress("q"); // On return to the page, the browser may have emptied it.
    if (choiceInAddress("sort") === "count") sortSelect.value = "count";
    paint(true);
  };

  mountFilterField({
    input,
    clearButton: byId("tag-clear"),
    update,
    firstResult: () => (byCount.hidden ? byLetter : byCount).querySelector<HTMLElement>("li:not([hidden]) a"),
  });
  sortSelect.addEventListener("change", update);
  onReturn(start);
  start();
  controls.hidden = false;
}

/** The name of a tag, and the term behind it: a post on "C++" has the tag "cpp". */
function searchText(item: HTMLElement): string {
  return `${item.dataset.name} ${item.querySelector("a")?.dataset.tag}`.toLowerCase();
}

function compareCounts(a: HTMLElement, b: HTMLElement): number {
  const byName = (a.dataset.name ?? "").localeCompare(b.dataset.name ?? "", pageLanguage());
  return Number(b.dataset.count) - Number(a.dataset.count) || byName;
}
