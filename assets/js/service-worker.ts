// Keeps the articles and books that somebody has opened, with the files that they need, and answers with
// them when there is no connection. The pages say what to keep, see lib/offline-visit.ts.

import {
  type Kept,
  type KeptPage,
  type Visit,
  listKey,
  listPageKey,
  pageAt,
  readKept,
  removeStores,
  storeName,
} from "./lib/offline-store.ts";
import { withTimeout } from "./lib/once.ts";
import type { FetchEvent, WorkerScope } from "./lib/worker-events.ts";

declare const self: WorkerScope;

const worker = location.href;
const cacheName = storeName(worker);

/** How long the network has to begin with its answer, in milliseconds. After that comes the copy. */
const PATIENCE = 4000;
/** How long the download of one file can take. */
const DOWNLOAD_LIMIT = 30_000;
/** After this time, the page that lists what is kept is fetched again. */
const WEEK = 7 * 24 * 60 * 60 * 1000;
/** What a page needs to look right. */
const KINDS_OF_FILES = new Set<RequestDestination>(["font", "image", "script", "style"]);

self.addEventListener("install", () => void self.skipWaiting());

self.addEventListener("activate", (event) => {
  // The browser can then ask for a page while the worker is still starting.
  event.waitUntil(Promise.all([removeStores(worker, cacheName), self.registration.navigationPreload?.enable()]));
});

let work: Promise<unknown> = Promise.resolve();

self.addEventListener("message", (event) => {
  const reply = event.ports?.[0];
  // One visit after the other, because each one reads the list of what is kept and writes it again.
  work = work
    .then(async () => {
      const ok = await keep(event.data);
      reply?.postMessage({ ok });
    })
    .catch(() => {
      reply?.postMessage({ ok: false });
    });
  event.waitUntil(work);
});

self.addEventListener("fetch", (event) => {
  const { method, mode, destination, url } = event.request;
  const { origin, pathname } = new URL(url);
  if (method !== "GET" || origin !== location.origin) return;
  // A script of the reader asks for a book. A download is left to the browser, because the store has only
  // the part of the file with the text.
  const isBook = mode === "cors" && pathname.endsWith(".epub");
  // A PNG is kept whole. A request for the file has no image destination.
  const isDrawing = destination === "" && /\.png$/i.test(pathname);
  if (mode === "navigate") event.respondWith(answerPage(event, origin + pathname));
  else if (isBook || isDrawing || KINDS_OF_FILES.has(destination)) event.respondWith(answerFile(event.request));
});

/** The page from the network. The browser can have asked for it already, while the worker was starting. */
async function requestPage({ preloadResponse, request }: FetchEvent): Promise<Response> {
  const answer = (await preloadResponse) ?? (await fetch(request));
  // Firefox gives an answer of this type when its own request has failed. Other browsers throw an error.
  if (answer.type === "error") throw new TypeError("The page cannot be loaded");
  return answer;
}

/** The page from the network, or its copy. Without either, the page that lists what is kept opens. */
async function answerPage(event: FetchEvent, address: string): Promise<Response> {
  const network = requestPage(event);
  // This can outlast the answer. The browser complains about a request that the worker has not waited for.
  event.waitUntil(network.catch(() => {}));
  // A list is no answer for a frame, or for a file such as a PDF.
  const isPage = event.request.destination === "document" && !/\.(?!html?$)[^/.]+$/.test(address);
  if (!isPage) return network;
  return first(network, address).catch(async () => (await copyOf(listPageKey(worker))) ?? network);
}

/** A file from the store when its address changes with its content. The others come from the network first. */
async function answerFile(request: Request): Promise<Response> {
  const copy = isUnchanging(request.url) ? await copyOf(request.url) : undefined;
  return copy ?? first(fetch(request), request.url);
}

/** What the network answers. The copy takes its place when it is silent for too long, or the server has a fault. */
async function first(network: Promise<Response>, address: string): Promise<Response> {
  const answer = await withTimeout(network, PATIENCE).catch(() => undefined);
  if (answer && answer.status < 500) return answer;
  return (await copyOf(address)) ?? answer ?? network;
}

const copyOf = (address: string): Promise<Response | undefined> => caches.match(address, { cacheName });

/** Whether the address has a checksum of the content in it. */
const isUnchanging = (address: string): boolean => /[\da-f]{16}/.test(new URL(address).pathname);

/** Whether the address is that of a script or a style. */
const isCode = (address: string): boolean => /\.(?:css|m?js)$/.test(new URL(address).pathname);

/** Brings the store up to date after somebody has opened a page. */
async function keep(visit: Visit): Promise<boolean> {
  const store = await caches.open(cacheName);
  const kept = await readKept(worker);
  const known = kept.pages.find(({ address }) => address === visit.address);
  if (visit.isNew) {
    // A page that is no article any more leaves the list.
    const others = kept.pages.filter((page) => page !== known);
    if (visit.title) {
      const page = await storeVisit(store, visit, visit.title, known?.files ?? []);
      if (!page) return false;
      others.unshift(page);
    }
    kept.pages = others.slice(0, visit.maxPages);
    await renewListPage(store, kept, visit.listPage);
  } else {
    // The reader has scrolled down to a picture, for example.
    if (!known) return false;
    await storeFiles(store, visit.files);
    known.files = [...new Set([...known.files, ...visit.files])];
  }
  await store.put(listKey(worker), new Response(JSON.stringify(kept)));
  if (visit.isNew) await tidy(store, kept);
  return true;
}

/**
 * Stores an article or a book. Undefined when it cannot be loaded. The earlier files are those that it has
 * needed on the last visit.
 */
async function storeVisit(
  store: Cache,
  { address, language, files, book }: Visit,
  title: string,
  earlier: string[],
): Promise<KeptPage | undefined> {
  const page = pageAt(address);
  if (!book) {
    const stored = await storePage(store, page, page, (markup) => [
      ...files,
      // Pictures further down that the reader has seen then.
      ...earlier.filter((file) => markup.includes(file.slice(file.lastIndexOf("/") + 1))),
    ]);
    return stored && { address, title, language, files: stored };
  }
  // The page of the reader does not name what the chapters need. So pictures and fonts stay as they are, and
  // scripts, such as those for formulas, are loaded again to fit the ones of the page. With a checksum in its
  // name, a script that the page has not loaded is an old one.
  const scripts = earlier.filter((file) => isCode(file) && !isUnchanging(file));
  const stored = await storePage(store, page, page, () => [...files, ...scripts]);
  if (!stored) return undefined;
  await store.put(book.address, new Response(book.text));
  const others = earlier.filter((file) => !isCode(file) && !stored.includes(file));
  return { address, title, language, files: [...stored, ...others], book: book.address };
}

/** Stores the page that lists what is kept, if it is not there in this language, or is an old one. */
async function renewListPage(store: Cache, kept: Kept, address: string | undefined): Promise<void> {
  if (!address || (kept.list?.address === address && Date.now() - kept.list.fetchedAt < WEEK)) return;
  const files = await storePage(store, address, listPageKey(worker));
  if (files) kept.list = { address, files, fetchedAt: Date.now() };
}

/**
 * Stores a page under a key, after the files that it needs. Returns these files, or undefined when the page
 * cannot be loaded. Those that its markup names are always among them.
 */
async function storePage(
  store: Cache,
  address: string,
  key: string,
  otherFiles: (markup: string) => string[] = () => [],
): Promise<string[] | undefined> {
  const page = await download(address);
  if (!page) return undefined;
  const markup = await page.clone().text();
  const files = [...new Set([...filesIn(markup, address), ...otherFiles(markup)])];
  await storeFiles(store, files);
  await store.put(key, page);
  return files;
}

/** The styles and scripts of this site that a page names, and the fonts that it asks for first. */
function filesIn(markup: string, page: string): string[] {
  const names = markup.matchAll(
    /<(?:link|script)\s(?:[^>]*?\s)?(?:href|src)=["']?([^"'\s>&?]+\.(?:css|js|woff2)(?:\?[^"'\s>&]*)?)(?=["'\s>])/g,
  );
  return [...names]
    .map(([, name = ""]) => new URL(name, page))
    .filter(({ origin }) => origin === location.origin)
    .map(({ href }) => href);
}

/** Stores files. One that cannot be loaded is left out, and the next visit tries it again. */
async function storeFiles(store: Cache, files: string[]): Promise<void> {
  await Promise.all(
    files.map(async (address) => {
      if (isUnchanging(address) && (await store.match(address))) return;
      const file = await download(address);
      if (file) await store.put(address, file).catch(() => {});
    }),
  );
}

/** Loads a page or a file. Undefined when there is none, or no connection. */
async function download(address: string): Promise<Response | undefined> {
  const answer = await fetch(address, { signal: AbortSignal.timeout(DOWNLOAD_LIMIT) }).catch(() => undefined);
  if (!answer?.ok) return undefined;
  // Browsers refuse to open a page with an answer that says it was redirected.
  return answer.redirected ? new Response(answer.body, answer) : answer;
}

/** Removes what no article and no book in the list needs. */
async function tidy(store: Cache, { pages, list }: Kept): Promise<void> {
  const needed = new Set([
    listKey(worker),
    listPageKey(worker),
    ...(list?.files ?? []),
    ...pages.flatMap(({ address, book = "", files }) => [pageAt(address), book, ...files]),
  ]);
  const entries = await store.keys();
  // Fonts stay. Firefox does not tell a page about those that it still has in memory, so a page cannot
  // name all of its own.
  const unneeded = entries.filter(({ url }) => !needed.has(url) && !/\.woff2?$/.test(new URL(url).pathname));
  await Promise.all(unneeded.map((entry) => store.delete(entry)));
}
