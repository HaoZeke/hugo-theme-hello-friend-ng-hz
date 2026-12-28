// The page where the books of the series can be read: a shelf with all of them, or an open book.

import { t } from "./lib/i18n.ts";
import { mountPopovers } from "./lib/popover.ts";
import { readAddress } from "./lib/reader/address.ts";
import { loadBook } from "./lib/reader/book.ts";
import type { DeckBook } from "./lib/reader/cards.ts";
import { keepBook } from "./lib/reader/keep.ts";
import { partOf } from "./lib/reader/parts.ts";
import { readBook } from "./lib/reader/reading.ts";
import { mountShelf } from "./lib/reader/shelf.ts";
import { requireSameOriginUrl, trustedOrigins } from "./lib/urls.ts";
import { canUnzip } from "./lib/zip.ts";

const shelf = document.querySelector<HTMLElement>("[data-reader-shelf]");
const frame = document.querySelector<HTMLElement>("[data-reader]");
if (shelf && frame) {
  const name = readAddress(location.href)?.book;
  const books = [...shelf.querySelectorAll<HTMLElement>("[data-reader-book]")];
  const deckBooks: DeckBook[] = books
    .map(({ dataset }) => ({ name: dataset.readerBook ?? "", title: dataset.title ?? "" }))
    .filter(({ name: bookName }) => bookName !== "");
  const book = books.find(({ dataset }) => dataset.readerBook === name);
  if (book) void openBook(frame, book, deckBooks);
  else {
    delete document.documentElement.dataset.reading;
    partOf(shelf, "unknown").hidden = !name;
    mountShelf(shelf, trustedOrigins(frame.dataset.siteOrigin));
    if (name) keepBook(name);
  }
}

/** Opens a book of the shelf in the frame, or says why that does not work. */
async function openBook(frame: HTMLElement, bookElement: HTMLElement, deckBooks: readonly DeckBook[]): Promise<void> {
  const { readerBook: name = "", title = "", epub = "", posts = "" } = bookElement.dataset;
  const cover = bookElement.querySelector<HTMLImageElement>(".reader-book__cover img")?.getAttribute("src") ?? undefined;
  partOf(frame, "title").textContent = title;
  for (const link of frame.querySelectorAll<HTMLAnchorElement>("a[data-reader-epub]")) {
    Object.assign(link, { href: epub, type: "application/epub+zip", download: "" });
  }
  for (const link of frame.querySelectorAll<HTMLAnchorElement>("a[data-reader-posts]")) link.href = posts;
  try {
    if (!canUnzip() || !("popover" in HTMLElement.prototype)) {
      throw new Error(t("readerNeedsNewerBrowser", "It needs a newer browser."));
    }
    const address = requireSameOriginUrl(epub);
    const waits: Promise<void>[] = [];
    window.dispatchEvent(new CustomEvent("hf-opening", { detail: waits }));
    const book = await loadBook(address, name, trustedOrigins(frame.dataset.siteOrigin));
    // Give a paired device a chance to supply the latest place. A slow server cannot hold up a cached book.
    if (waits.length) await Promise.race([Promise.all(waits), new Promise((resolve) => setTimeout(resolve, 2000))]);
    frame.dataset.state = "open"; // The text can only be measured when it is shown.
    mountPopovers();
    readBook(frame, book, name, deckBooks, cover);
    keepBook(name, title, { address, text: book.text });
  } catch (error) {
    frame.dataset.state = "failed";
    partOf(frame, "reason").textContent = error instanceof Error ? error.message : String(error);
    partOf(frame, "retry").addEventListener("click", () => location.reload());
  }
}
