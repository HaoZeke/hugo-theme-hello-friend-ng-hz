// What a browser keeps of a site, so that its articles open without a connection. The service worker
// fills the store and answers from it. The page that lists the articles reads it.
// Every address here is a full one. Two sites can share an origin, and the address of the worker
// tells them apart.

/** An article that somebody has opened. */
export interface KeptPage {
  address: string;
  title: string;
  language: string;
  /** The styles, scripts, fonts and pictures that it needs. */
  files: string[];
}

export interface Kept {
  /** The article that was opened last comes first. */
  pages: KeptPage[];
  /** The page that lists them, which opens in place of one that cannot be loaded. */
  list?: { address: string; files: string[]; fetchedAt: number };
}

/** What a page tells the worker. */
export interface Visit {
  address: string;
  /** The title of an article. Without one, the page is not kept. */
  title?: string;
  language: string;
  /** The files that the page has loaded since it last told the worker. */
  files: string[];
  /** Whether the page has just been opened. */
  isNew: boolean;
  /** The page that lists the articles, in the language of this page. */
  listPage?: string;
  /** How many articles are kept. */
  maxPages: number;
}

const PREFIX = "offline-";

/** The number changes when a new version of the worker cannot read what the last one has stored. */
export const storeName = (worker: string): string => `${PREFIX}1 ${worker}`;

/** Under which addresses the store has the list of articles, and the page that shows it. */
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
