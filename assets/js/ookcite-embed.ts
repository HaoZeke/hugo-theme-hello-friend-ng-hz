// What OokCite adds to a page: reading lists in a dialog, in the page itself or in a frame, and buttons
// that copy BibTeX. The buttons are hidden in the markup, since they need this script.

import { copyFor } from "./lib/clipboard.ts";
import { mountDialog, openDialog } from "./lib/dialog.ts";
import { mountOokciteFrames } from "./lib/ookcite-frames.ts";
import { readingList } from "./lib/ookcite-list.ts";

mountOokciteFrames();

for (const tools of document.querySelectorAll(".ook-tools")) {
  const reader = tools.querySelector<HTMLElement>(".ook-reader");
  if (!reader) continue;
  const dialog = reader.closest("dialog");
  if (!dialog) {
    showWhenNear(reader, readingList(reader));
    continue;
  }
  const button = tools.querySelector<HTMLElement>("button[data-ook-open], :scope > button");
  if (!button || !("HTMLDialogElement" in window)) continue;
  const show = readingList(reader);
  mountDialog(dialog);
  button.hidden = false;
  button.addEventListener("click", () => {
    openDialog(dialog, button);
    void show();
  });
}

for (const row of document.querySelectorAll(".ook-copy")) {
  const button = row.querySelector("button");
  const field = row.querySelector("textarea");
  if (!button || !field) continue;
  button.hidden = false;
  button.addEventListener("click", () => {
    void copyFor(button, {
      text: field.value,
      status: row.querySelector('[role="status"]'),
      label: null,
      copied: "Copied",
      refused: () => {
        const details = row.querySelector("details");
        if (details) details.open = true;
        field.focus();
        field.select();
        return { message: "Selected for manual copying" };
      },
    });
  });
}

/** Shows a list when the reader has almost come to its place in the page. */
function showWhenNear(reader: HTMLElement, show: () => Promise<void>): void {
  reader.hidden = false;
  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
      observer.disconnect();
      void show();
    },
    { rootMargin: "200px" },
  );
  observer.observe(reader);
}
