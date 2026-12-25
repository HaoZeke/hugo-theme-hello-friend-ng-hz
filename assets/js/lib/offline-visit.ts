// Tells the service worker what somebody has opened, and which files that needs. The worker keeps them for
// reading without a connection, see service-worker.ts.

import type { Visit } from "./offline-store.ts";

/** Styles, scripts, fonts and pictures. */
const FILES = /\.(?:avif|css|gif|ico|jpe?g|m?js|otf|png|svg|ttf|webp|woff2?)$/i;

/**
 * Tells the worker about an article, a book, or a page that is not kept, and later about each file that comes
 * with it. The settings are those of the script in layouts/partials/offline.html, which starts the worker.
 */
export async function tellWorker(
  { listPage, maxPages }: DOMStringMap,
  { address, title, book }: Pick<Visit, "address" | "title" | "book">,
): Promise<void> {
  const registration = await navigator.serviceWorker.ready;
  const told = new Set<string>();

  /** The files of this site that the page has loaded, without those that the worker has been told about. */
  const newFiles = (entries: PerformanceEntryList): string[] => {
    // Firefox does not list a picture that it still has in memory.
    const pictures = [...document.querySelectorAll("img")].filter(({ complete }) => complete);
    const files: string[] = [];
    for (const name of [...entries.map(({ name }) => name), ...pictures.map(({ currentSrc }) => currentSrc)]) {
      const file = name.replace(/#.*$/, "");
      if (told.has(file) || !file.startsWith(`${location.origin}/`) || !FILES.test(new URL(file).pathname)) continue;
      told.add(file);
      files.push(file);
    }
    return files;
  };

  const tell = (entries: PerformanceEntryList, isNew: boolean): void => {
    const files = newFiles(entries);
    if (!isNew && !files.length) return;
    const visit: Visit = {
      address,
      title,
      language: document.documentElement.lang,
      files,
      isNew,
      listPage: listPage && new URL(listPage, location.href).href,
      maxPages: Number(maxPages),
    };
    if (isNew && book) visit.book = book;
    registration.active?.postMessage(visit);
  };

  // Pictures come when the reader gets near them, and other files when a script needs them.
  if (title) new PerformanceObserver((list) => tell(list.getEntries(), false)).observe({ type: "resource" });
  tell(performance.getEntriesByType("resource"), true);
}
