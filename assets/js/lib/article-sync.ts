// Background ReaderSyncAdapter v1/v2 journal sync for standalone blog articles.
// Sends zero network traffic unless the browser already holds a paired reader code.

import {
  builtinSyncAdapter,
  loadSyncAdapter,
  type ReaderSyncAdapter,
} from "./reader/sync-adapter.ts";
import { devices, type Local, PAIRED } from "./reader/sync-client.ts";
import { resolveSyncEndpoint } from "./reader/sync-wire.ts";

export interface ArticleSyncOptions {
  adapter?: ReaderSyncAdapter;
  request?: typeof fetch;
  store?: Local;
}

export interface ArticleSyncHandle {
  syncNow(): Promise<void>;
}

/** Mounts passive cross-device sync for blog article marks once paired via the reader shelf. */
export function mountArticleSync(
  root: HTMLElement,
  scope: string,
  options: ArticleSyncOptions = {},
): ArticleSyncHandle | undefined {
  const endpoint = resolveSyncEndpoint(root.dataset.articleSync ?? "", location.href);
  if (!endpoint) return undefined;
  if (!window.isSecureContext || !window.crypto?.subtle) return undefined;

  const store: Local = options.store ?? localStorage;
  const request = options.request ?? fetch;
  const adapterUrl = options.adapter ? "" : (root.dataset.articleSyncAdapter?.trim() ?? "");

  let client: ReturnType<typeof devices> | undefined;
  let initPromise: Promise<ReturnType<typeof devices> | undefined> | undefined;
  let running = false;
  let dirty = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const hasPairing = (): boolean => {
    try {
      return Boolean(store.getItem(PAIRED));
    } catch {
      return false;
    }
  };

  const ensureClient = async (): Promise<ReturnType<typeof devices> | undefined> => {
    if (client) return client;
    if (!hasPairing()) return undefined;
    if (!initPromise) {
      initPromise = (async () => {
        let adapter: ReaderSyncAdapter = options.adapter ?? builtinSyncAdapter;
        if (adapterUrl) {
          try {
            adapter = await loadSyncAdapter(adapterUrl);
          } catch {
            return undefined;
          }
        }
        client = devices(
          endpoint,
          [scope],
          store,
          (names) => {
            for (const key of names) {
              const event =
                typeof StorageEvent === "function"
                  ? new StorageEvent("storage", { key })
                  : Object.assign(new Event("storage"), { key });
              window.dispatchEvent(event);
            }
          },
          request,
          adapter,
        );
        return client;
      })();
    }
    return initPromise;
  };

  const syncNow = async (): Promise<void> => {
    if (!hasPairing()) return;
    if (running) {
      dirty = true;
      return;
    }
    running = true;
    clearTimeout(timer);
    try {
      const paired = await ensureClient();
      if (!paired || !paired.code()) return;
      await paired.exchange();
    } catch {
      // Transient offline / conflict errors retry on the next edit, visibility return, or reconnect.
    } finally {
      running = false;
      if (dirty) {
        dirty = false;
        schedule();
      }
    }
  };

  const schedule = (): void => {
    if (!hasPairing()) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      void syncNow();
    }, 1200);
  };

  window.addEventListener("hf-reading-change", schedule);
  window.addEventListener("online", () => {
    void syncNow();
  });
  window.addEventListener("storage", (event) => {
    if (event.key === PAIRED || event.key === null) {
      if (hasPairing()) void syncNow();
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void syncNow();
  });

  if (hasPairing()) void syncNow();

  return { syncNow };
}
