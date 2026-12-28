// A service worker without a browser. What it stores is in memory, and the test sends it the events.

import type { TestContext } from "node:test";
import type { Visit } from "../../assets/js/lib/offline-store.ts";

const ORIGIN = "https://example.com";
export const WORKER = `${ORIGIN}/sw.js`;

/** Replaces a global name for one test. */
export function setGlobal(t: TestContext, name: string, value: unknown): void {
  const last = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  t.after(() => {
    if (last) Object.defineProperty(globalThis, name, last);
    else Reflect.deleteProperty(globalThis, name);
  });
}

/** Says that an answer comes from another address than the one that was asked for. */
export function asRedirected(answer: Response): Response {
  return Object.defineProperty(answer, "redirected", { value: true });
}

/** What a page and the browser have done with a service worker. */
export interface Browser {
  /** The addresses of the workers that the page has registered. */
  registered: string[];
  /** What the page has told the worker. */
  visits: Visit[];
  /** The page has loaded these files as well. */
  load(...addresses: string[]): void;
}

const entriesFor = (addresses: string[]): PerformanceEntryList =>
  addresses.map((name) => ({ name }) as PerformanceEntry);

/** Lets the page that is open have a service worker, or refuses it. The page has loaded these files already. */
export function addWorker(t: TestContext, files: string[] = [], isAllowed = true): Browser {
  const watchers: ((list: { getEntries(): PerformanceEntryList }) => void)[] = [];
  const browser: Browser = {
    registered: [],
    visits: [],
    load: (...addresses) => {
      for (const tell of watchers) tell({ getEntries: () => entriesFor(addresses) });
    },
  };
  t.mock.method(performance, "getEntriesByType", () => entriesFor(files));
  setGlobal(
    t,
    "PerformanceObserver",
    class {
      constructor(tell: (typeof watchers)[number]) {
        watchers.push(tell);
      }
      observe(): void {}
    },
  );
  const active = { postMessage: (visit: Visit) => browser.visits.push(visit) };
  Object.defineProperty(navigator, "serviceWorker", {
    value: {
      register: async (address: string) => {
        if (!isAllowed) throw new DOMException("Not in a private window", "SecurityError");
        browser.registered.push(address);
      },
      ready: isAllowed ? Promise.resolve({ active }) : new Promise(() => {}),
    },
  });
  return browser;
}

class MemoryCache {
  #answers = new Map<string, Response>();
  #hasRoom: () => boolean;

  constructor(hasRoom: () => boolean) {
    this.#hasRoom = hasRoom;
  }

  async match(address: string): Promise<Response | undefined> {
    const answer = this.#answers.get(address);
    return answer?.redirected ? asRedirected(answer.clone()) : answer?.clone();
  }
  async put(address: string, answer: Response): Promise<void> {
    if (!this.#hasRoom()) throw new DOMException("No room is left", "QuotaExceededError");
    this.#answers.set(address, answer);
  }
  async keys(): Promise<{ url: string }[]> {
    return [...this.#answers.keys()].map((url) => ({ url }));
  }
  async delete({ url }: { url: string }): Promise<boolean> {
    return this.#answers.delete(url);
  }
}

export interface Stores {
  /** Whether the browser refuses to store anything more. */
  isFull: boolean;
  names(): string[];
  /** The addresses in a store, without the origin when it is that of the site. */
  addressesIn(name: string): Promise<string[]>;
}

/** Gives scripts a place to store what they have loaded. */
export function openStores(t: TestContext, ...names: string[]): Stores {
  const newStore = (): MemoryCache => new MemoryCache(() => !result.isFull);
  const stores = new Map(names.map((name) => [name, newStore()]));
  setGlobal(t, "caches", {
    open: async (name: string) => {
      const store = stores.get(name) ?? newStore();
      stores.set(name, store);
      return store;
    },
    match: async (address: string, { cacheName }: { cacheName: string }) => stores.get(cacheName)?.match(address),
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  });
  const result: Stores = {
    isFull: false,
    names: () => [...stores.keys()],
    addressesIn: async (name) => {
      const entries = (await stores.get(name)?.keys()) ?? [];
      return entries.map(({ url }) => url.replace(ORIGIN, "")).sort();
    },
  };
  return result;
}

/** What the browser says about a request. */
interface Asked {
  method?: string;
  mode?: RequestMode;
  destination?: RequestDestination;
  /** The answer to a request that the browser has sent while the worker was starting. */
  early?: Promise<Response>;
}

export interface TestWorker {
  /** What the worker has asked the browser for, such as "skipWaiting". */
  calls: string[];
  install(): Promise<void>;
  activate(): Promise<void>;
  /** Tells the worker about a page that somebody has opened, and waits until it is stored. */
  tell(visit: Partial<Visit>, ports?: readonly MessagePort[]): Promise<void>;
  /** Asks for a page. Undefined when the worker leaves the request to the browser. */
  open(path: string, asked?: Asked): Promise<string> | undefined;
  /** Asks for a file that a page needs. */
  load(path: string, destination: RequestDestination, asked?: Asked): Promise<string> | undefined;
}

let runs = 0;

/** Starts a worker from assets/js at https://example.com/sw.js. */
export async function startWorker(t: TestContext, script = "service-worker.ts"): Promise<TestWorker> {
  const calls: string[] = [];
  const listeners = new Map<string, (event: object) => void>();
  const call = (name: string) => async (): Promise<void> => void calls.push(name);
  setGlobal(t, "location", new URL(WORKER));
  setGlobal(t, "self", {
    addEventListener: (kind: string, run: (event: object) => void) => listeners.set(kind, run),
    skipWaiting: call("skipWaiting"),
    registration: { navigationPreload: { enable: call("enable") }, unregister: call("unregister") },
  });
  await import(new URL(`../../assets/js/${script}?run=${(runs += 1)}`, import.meta.url).href);

  const send = async (kind: string, fields: object = {}): Promise<void> => {
    const work: Promise<unknown>[] = [];
    listeners.get(kind)?.({ ...fields, waitUntil: (promise: Promise<unknown>) => work.push(promise) });
    await Promise.all(work);
  };

  const ask = (path: string, { early, ...asked }: Asked): Promise<string> | undefined => {
    const url = new URL(path, ORIGIN).href;
    const request = { method: "GET", ...asked, url, toString: () => url };
    let answer: Promise<Response> | undefined;
    listeners.get("fetch")?.({
      request,
      preloadResponse: early ?? Promise.resolve(undefined),
      waitUntil: () => {},
      respondWith: (response: Promise<Response>) => {
        answer = response;
      },
    });
    return answer?.then((response) => {
      if (response.type === "error") throw new TypeError("The worker has answered with an error");
      if (request.mode === "navigate" && response.redirected) {
        throw new TypeError("Browsers refuse to open a page with an answer that says it was redirected");
      }
      return response.text();
    });
  };

  return {
    calls,
    install: () => send("install"),
    activate: () => send("activate"),
    tell: ({ address = "/", ...visit }, ports) => {
      const data: Visit = { language: "en", files: [], isNew: true, maxPages: 60, ...visit, address: ORIGIN + address };
      data.files = data.files.map((file) => new URL(file, ORIGIN).href);
      if (data.listPage) data.listPage = new URL(data.listPage, ORIGIN).href;
      return send("message", ports ? { data, ports } : { data });
    },
    open: (path, asked = {}) => ask(path, { mode: "navigate", destination: "document", ...asked }),
    load: (path, destination, asked = {}) => ask(path, { mode: "no-cors", destination, ...asked }),
  };
}
