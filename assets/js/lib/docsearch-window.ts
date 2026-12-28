// The window of DocSearch 3. It calls itself a button, and says neither that it covers the page
// nor what it has found. DocSearch sets these attributes only once, so they can be put right.

import { t, tn } from "./i18n.ts";
import { addStatus, listStatus } from "./status.ts";

const OF_THE_BUTTON = ["role", "tabindex", "aria-expanded", "aria-haspopup", "aria-labelledby"];

/** Puts a window that has just opened right for screen readers. DocSearch makes a new one every time. */
export function describeDocSearch(): void {
  const dialog = document.querySelector<HTMLElement>(".DocSearch-Modal");
  const input = dialog?.querySelector<HTMLInputElement>(".DocSearch-Input");
  const results = dialog?.querySelector<HTMLElement>(".DocSearch-Dropdown");
  if (!dialog || !input || !results) return;

  for (const name of OF_THE_BUTTON) dialog.parentElement?.removeAttribute(name);
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("aria-label", t("search", "Search"));

  const say = listStatus(addStatus(dialog));
  const observer = new MutationObserver(() => say(describeResults(results, input.value), false));
  observer.observe(results, { characterData: true, childList: true, subtree: true });
}

function describeResults(results: HTMLElement, query: string): string {
  if (!query) return ""; // The list has what the reader has opened from here before.
  const hits = results.querySelectorAll(".DocSearch-Hit").length;
  if (hits) return tn("resultCount", hits, { one: "1 result", other: "{count} results" });
  return results.querySelector(".DocSearch-Title")?.textContent ?? "";
}
