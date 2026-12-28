// The filter above a catalog of packages. The whole catalog can be read without it.

import { setAddressParams, textInAddress } from "./address.ts";
import { fragmentTarget, onReturn } from "./dom.ts";
import { mountFilterField } from "./filter-field.ts";
import { t, tn } from "./i18n.ts";
import { listStatus } from "./status.ts";
import { wordsOf } from "./text.ts";

/** Only one catalog on a page can keep its query in the address. */
export function mountPackageFilter(catalog: HTMLElement, usesAddress: boolean): void {
  const input = catalog.querySelector<HTMLInputElement>("[data-pkg-filter]");
  const status = catalog.querySelector<HTMLElement>("[data-pkg-filter-status]");
  if (!input || !status) return;
  // An empty catalog has neither of these.
  const empty = catalog.querySelector<HTMLElement>("[data-pkg-filter-empty]");
  const emptyMessage = catalog.querySelector<HTMLElement>("[data-pkg-filter-empty-msg]");

  const rows = [...catalog.querySelectorAll<HTMLElement>(".pkg-row")].map((row) => ({ row, text: searchText(row) }));
  // Repositories with write access are not packages, and have a filter of their own.
  const sections = [...catalog.querySelectorAll<HTMLElement>(".packages-eco:not([data-ecosystem=upstream])")];
  const links = [...catalog.querySelectorAll<HTMLAnchorElement>(".packages-dist__row, .packages-toc__link")];
  const groups = [...catalog.querySelectorAll<HTMLDetailsElement>(".retired-wa, .retired-reg")];
  /** The groups that were open when the reader began to filter. */
  let openBefore: Set<HTMLElement> | undefined;
  const say = listStatus(status);
  let wasFiltered = false;

  const paint = (isImmediate: boolean): void => {
    const query = input.value.trim();
    const words = wordsOf(query);
    let matches = 0;
    for (const { row, text } of rows) {
      row.hidden = !words.every((word) => text.includes(word));
      if (!row.hidden) matches += 1;
    }

    const isShown = (part: HTMLElement): boolean => !query || part.querySelector(".pkg-row:not([hidden])") !== null;
    for (const section of sections) section.hidden = !isShown(section);
    for (const link of links) link.hidden = fragmentTarget(link.hash)?.hidden ?? false;

    // A group with a match is opened, and all are put back when the filter is cleared.
    openBefore ??= new Set(groups.filter((group) => group.open));
    for (const group of groups) {
      const box = group.closest<HTMLElement>(".retired-reg-wrap") ?? group;
      box.hidden = !isShown(group);
      group.open = query ? !box.hidden : openBefore.has(group);
    }
    if (!query) openBefore = undefined;

    const ecosystems = sections.filter((section) => !section.hidden).length;
    wasFiltered ||= query !== "";
    let message = "";
    if (query) message = describe(matches, ecosystems);
    else if (wasFiltered) message = t("packagesShowingAll", "Showing all packages");
    say(message, isImmediate);
    if (emptyMessage) emptyMessage.textContent = t("packagesNoMatch", "No packages match “{query}”.", { query });
    if (empty) empty.hidden = !query || matches > 0;
  };

  const start = (): void => {
    if (usesAddress) input.value ||= textInAddress("q");
    paint(true);
  };

  mountFilterField({
    input,
    clearButton: catalog.querySelector<HTMLElement>("[data-pkg-filter-clear]"),
    update: () => {
      paint(false);
      if (usesAddress) setAddressParams({ q: input.value.trim() });
    },
    firstResult: () => catalog.querySelector<HTMLElement>(".pkg-row:not([hidden]) a"),
  });
  onReturn(start);
  start();
}

function searchText({ dataset }: HTMLElement): string {
  const { name, summary, ecosystem, role, notes } = dataset;
  return [name, summary, ecosystem, role, notes].join(" ").toLowerCase();
}

function describe(matches: number, ecosystems: number): string {
  if (!matches) return t("packagesNoMatching", "No matching packages");
  const found = tn("matchCount", matches, { one: "1 match", other: "{count} matches" });
  return ecosystems > 1
    ? t("packagesAcrossEcosystems", "{matches} across {ecosystems} ecosystems", { matches: found, ecosystems })
    : found;
}
