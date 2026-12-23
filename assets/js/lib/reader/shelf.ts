// The books that can be read here. Those that the reader has opened come first, the latest one at the
// front, and show how much of them is read.

import { onReturn } from "../dom.ts";
import { percent, readProgress } from "./progress.ts";

export function mountShelf(shelf: HTMLElement): void {
  const books = [...shelf.querySelectorAll<HTMLElement>("[data-reader-book]")];

  const update = (): void => {
    const opened = books.flatMap((book) => {
      const progress = readProgress(book.dataset.readerBook ?? "");
      return progress ? [{ book, ...progress }] : [];
    });
    opened.sort((a, b) => a.at - b.at);

    const focused = document.activeElement;
    for (const { book, share } of opened) {
      showShare(book, share);
      book.parentElement?.prepend(book);
    }
    // A link that is moved loses the focus.
    if (focused instanceof HTMLElement && shelf.contains(focused)) focused.focus({ preventScroll: true });
  };
  update();
  onReturn(update);
}

function showShare(book: HTMLElement, share: number): void {
  const label = book.querySelector<HTMLElement>("[data-reader-progress]");
  if (!label) return;
  label.textContent = `${percent(share)} read`;
  label.style.setProperty("--share", String(share));
  label.hidden = false;
}
