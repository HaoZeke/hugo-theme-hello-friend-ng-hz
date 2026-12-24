// What a browser keeps of a site, so that its articles and books open without a connection. The service worker
// fills the store and answers from it. The page that lists them reads it.
// Every address here is a full one. Two sites can share an origin, and the address of the worker
// tells them apart.

/** An article or a book that somebody has opened. */
export interface KeptPage {
  /** That of a book is the page of the reader, with the name of the book in the query. */
  address: string;
  title: string;
  language: string;
  /** The styles, scripts, fonts and pictures that it needs. */
  files: string[];
  /** For a book, the address of its EPUB. */
  book?: string;
}

export interface Kept {
  /** What was opened last comes first. */
  pages: KeptPage[];
  /** The page that lists them, which opens in place of one that cannot be loaded. */
  list?: { address: string; files: string[]; fetchedAt: number };
}

/** What a page tells the worker. */
export interface Visit {
  address: string;
  /** The title of an article or a book. Without one, the page is not kept. */
  title?: string;
  language: string;
  /** The files that the page has loaded since it last told the worker. */
  files: string[];
  /**
   * For a book, the address of its EPUB, and the part of this file that has the text. The reader does not
   * load the rest, which are images.
   */
  book?: { address: string; text: Blob };
  /** Whether the page has just been opened. */
  isNew: boolean;
  /** The page that lists what is kept, in the language of this page. */
  listPage?: string;
  /** How many articles and books are kept. */
  maxPages: number;
}

/** The page that opens at an address. A query and a fragment say what it shows. */
export const pageAt = (address: string): string => address.replace(/[?#].*$/s, "");

const PREFIX = "offline-";

/** The number changes when a new version of the worker cannot read what the last one has stored. */
export const storeName = (worker: string): string => `${PREFIX}1 ${worker}`;

/** Under which addresses the store has the list of what is kept, and the page that shows it. */
export const listKey = (worker: string): string => `${worker}?kept`;
export const listPageKey = (worker: string): string => `${worker}?page`;

export async function readKept(worker: string): Promise<Kept> {
  const list = await caches.match(listKey(worker), { cacheName: storeName(worker) });
  return (await list?.json()) ?? { pages: [] };
}

/** Removes what all versions of the worker have stored for this site, except for one store. */
export async function removeStores(worker: string, except = ""): Promise<void> {
  const names = await caches.keys();
  const ours = names.filter((name) => name.startsWith(PREFIX) && name.endsWith(` ${worker}`) && name !== except);
  await Promise.all(ours.map((name) => caches.delete(name)));
}
