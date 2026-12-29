// Runs before the page is drawn. An address that names a book shows the book, and not the shelf. Its pages have the
// colors that the reader has chosen from the start.

import { readRecord } from "./lib/preference.ts";
import { LOOK } from "./lib/reader/options.ts";

if (new URLSearchParams(location.search).get("book")) {
  const { dataset } = document.documentElement;
  const { paper } = readRecord(LOOK);
  dataset.reading = "";
  if (typeof paper === "string") dataset.paper = paper;
}

// A pairing link carries the code only in the fragment. Remove it before the other scripts can inspect the address.
if (document.currentScript?.hasAttribute("data-reader-sync") && /^#device=[\w.-]{16,512}$/.test(location.hash)) {
  const code = location.hash.slice(8);
  history.replaceState(history.state, "", location.pathname + location.search);
  document.addEventListener("DOMContentLoaded", () => {
    const input = document.querySelector<HTMLInputElement>("[data-pair-input]");
    if (input && !input.disabled) {
      input.value = code;
      input.dataset.invitation = "1";
      input.dispatchEvent(new Event("invitation"));
    }
  }, { once: true });
}
