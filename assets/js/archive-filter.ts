// The filter above an archive. All entries are on the page without it, so it stays hidden
// until this script runs.

import { onReturn } from "./lib/dom.ts";
import { mountFilterField } from "./lib/filter-field.ts";
import { listStatus } from "./lib/status.ts";
import { wordsOf } from "./lib/text.ts";

const bar = document.querySelector<HTMLElement>("[data-archive-filter]");
// With links to more pages, the filter would seem to say that those have no match either.
if (bar && !document.querySelector(".navPagi, .pagination")) mountArchiveFilter(bar);

function mountArchiveFilter(bar: HTMLElement): void {
  const archive = bar.closest("main") ?? document.body;
  const input = bar.querySelector<HTMLInputElement>("[data-archive-filter-input]");
  const status = bar.querySelector<HTMLElement>("[data-archive-filter-status]");
  const empty = archive.querySelector<HTMLElement>("[data-archive-filter-empty]");
  const years = [...archive.querySelectorAll<HTMLElement>(".archive-year")].map((section) => ({
    section,
    count: section.querySelector(".archive-year__count"),
    entries: [...section.querySelectorAll<HTMLElement>(".archive-entry")],
  }));
  const allEntries = years.flatMap(({ entries }) => entries);
  if (!input || !status || !empty || allEntries.length < 2) return;

  const { msgNoMatches = "", msgShowing = "", msgAll = "" } = status.dataset;
  const say = listStatus(status);
  let kind = "all";
  let wasFiltered = false;

  const paint = (isImmediate: boolean): void => {
    const words = wordsOf(input.value);
    const isFiltered = kind !== "all" || words.length > 0;
    let visible = 0;
    for (const { section, count, entries } of years) {
      let shown = 0;
      for (const entry of entries) {
        const { filterText = "" } = entry.dataset;
        entry.hidden = !isOfKind(entry, kind) || !words.every((word) => filterText.includes(word));
        if (!entry.hidden) shown += 1;
      }
      section.hidden = !shown;
      if (count) count.textContent = isFiltered ? `(${shown}/${entries.length})` : `(${entries.length})`;
      visible += shown;
    }
    empty.hidden = visible > 0;

    wasFiltered ||= isFiltered;
    let message = "";
    if (!visible) message = msgNoMatches;
    else if (isFiltered) message = msgShowing;
    else if (wasFiltered) message = msgAll;
    say(message.replace("{visible}", `${visible}`).replace("{total}", `${allEntries.length}`), isImmediate);
  };

  const buttons = [...bar.querySelectorAll<HTMLElement>("[data-filter-kind]")];
  for (const button of buttons) {
    const { filterKind = "all" } = button.dataset;
    button.addEventListener("click", () => {
      kind = filterKind;
      for (const other of buttons) other.setAttribute("aria-pressed", String(other === button));
      paint(false);
    });
  }
  mountFilterField({
    input,
    update: () => paint(false),
    firstResult: () => archive.querySelector<HTMLElement>(".archive-entry:not([hidden]) a"),
  });
  onReturn(() => paint(true)); // The browser may have emptied the field.
  paint(true);
  bar.hidden = false;
}

/** Whether an entry is of the kind that a button names. */
function isOfKind({ dataset }: HTMLElement, kind: string): boolean {
  if (kind === "code") return dataset.hasCode === "true";
  if (kind === "series") return dataset.inSeries === "true";
  return true;
}
