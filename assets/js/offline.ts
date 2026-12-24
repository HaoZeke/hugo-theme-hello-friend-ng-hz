// Lets the browser keep the articles that somebody opens, so that they open again without a connection.
// This script starts the service worker, and tells it about the page. The worker does the rest, see
// service-worker.ts.

import type { Visit } from "./lib/offline-store.ts";

const { worker = "", listPage, maxPages, title } = document.currentScript?.dataset ?? {};

/** Styles, scripts, fonts and pictures. */
const FILES = /\.(?:avif|css|gif|ico|jpe?g|m?js|otf|png|svg|ttf|webp|woff2?)$/i;
const told = new Set<string>();

/** The files of this site that the page has loaded, without those that the worker has been told about. */
function newFiles(entries: PerformanceEntryList): string[] {
  // Firefox does not list a picture that it still has in memory.
  const pictures = [...document.querySelectorAll("img")].filter(({ complete }) => complete);
  const files: string[] = [];
  for (const address of [...entries.map(({ name }) => name), ...pictures.map(({ currentSrc }) => currentSrc)]) {
    const file = address.replace(/#.*$/, "");
    if (told.has(file) || !file.startsWith(`${location.origin}/`) || !FILES.test(new URL(file).pathname)) continue;
    told.add(file);
    files.push(file);
  }
  return files;
}

async function start(): Promise<void> {
  await navigator.serviceWorker.register(worker);
  const registration = await navigator.serviceWorker.ready;

  const tell = (entries: PerformanceEntryList, isNew: boolean): void => {
    const files = newFiles(entries);
    if (!isNew && !files.length) return;
    const visit: Visit = {
      address: location.origin + location.pathname,
      title,
      language: document.documentElement.lang,
      files,
      isNew,
      listPage: listPage && new URL(listPage, location.href).href,
      maxPages: Number(maxPages),
    };
    registration.active?.postMessage(visit);
  };

  // Pictures come when the reader gets near them, and other files when a script needs them.
  if (title) new PerformanceObserver((list) => tell(list.getEntries(), false)).observe({ type: "resource" });
  tell(performance.getEntriesByType("resource"), true);
}

// The page comes first. It works the same in a browser that does not allow this, or has no room.
window.addEventListener("load", () => void start().catch(() => {}), { once: true });
