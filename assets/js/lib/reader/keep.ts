// Lets the browser keep a book that somebody has opened, so that it opens again without a connection
// ([params.offline]).

import type { Visit } from "../offline-store.ts";
import { tellWorker } from "../offline-visit.ts";
import { writeAddress } from "./address.ts";

/**
 * Tells the service worker that a book is open. Without a title, there is no book with this name any more,
 * and the browser stops keeping it. Nothing happens on a site that does not want its books to be kept.
 */
export function keepBook(name: string, title?: string, book?: Visit["book"]): void {
  const script = document.querySelector<HTMLElement>("script[data-keeps-books]");
  if (!script) return;
  const { href } = new URL(writeAddress({ book: name, chapter: "", id: "" }), location.href);
  tellWorker(script.dataset, { address: href, title, book }).catch(() => {}); // The book is open without it.
}
