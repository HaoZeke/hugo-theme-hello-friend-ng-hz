// One-click whole-book offline caching on the reader shelf. Loads the EPUB text, gathers all
// same-origin chapter images (plus cover and MathJax scripts when needed), and stores or removes
// them through the site's service worker with explicit acknowledgement and progress reporting.

import { t, tn } from "../i18n.ts";
import { type Visit, readKept } from "../offline-store.ts";
import { announce } from "../status.ts";
import { requireSameOriginUrl, sameOriginUrl } from "../urls.ts";
import { canUnzip } from "../zip.ts";
import { writeAddress } from "./address.ts";
import { type Book, loadBook } from "./book.ts";
import { plotsIn } from "./plots.ts";

/** Number of local images sent per acknowledgement batch for larger books. */
const IMAGE_BATCH_SIZE = 4;
/** Safety ceiling waiting on a single service-worker message reply, in milliseconds. */
const REPLY_TIMEOUT = 60_000;

export interface ShelfOffline {
  isKept(name: string): boolean;
  refresh(): Promise<void>;
}

export interface BookAssets {
  images: string[];
  scripts: string[];
}

/** Collects every same-origin image and MathJax script a book needs to render cleanly offline. */
export function collectBookAssets(book: Book, bookElement: HTMLElement): BookAssets {
  const images = new Set<string>();
  const scripts = new Set<string>();
  const add = (target: Set<string>, raw: string | null | undefined): void => {
    const address = sameOriginUrl(raw)?.replace(/#.*$/, "");
    if (address) target.add(address);
  };

  add(images, bookElement.ownerDocument.querySelector(".header .logo img")?.getAttribute("src"));
  add(images, bookElement.querySelector<HTMLImageElement>(".reader-book__cover img")?.getAttribute("src"));

  let hasFormulas = false;
  for (const chapter of book.chapters) {
    for (const plot of plotsIn(chapter.content)) {
      add(images, plot.light);
      add(images, plot.dark);
    }
    if (!hasFormulas && chapter.content.querySelector(".reader-tex") !== null) hasFormulas = true;
    for (const media of chapter.content.querySelectorAll("img, source")) {
      add(images, media.getAttribute("src"));
      const srcset = media.getAttribute("srcset");
      if (!srcset) continue;
      for (const candidate of srcset.split(",")) {
        const url = candidate.trim().split(/\s+/)[0];
        add(images, url);
      }
    }
  }

  if (hasFormulas) {
    const math = document.querySelector<HTMLTemplateElement>("template[data-reader-math]");
    for (const script of math?.content.querySelectorAll<HTMLScriptElement>("script[src]") ?? []) {
      add(scripts, script.getAttribute("src"));
    }
  }

  return { images: [...images], scripts: [...scripts] };
}

/** Mounts per-book offline keep/remove controls when the site has offline book storage enabled. */
export function mountShelfOffline(
  shelf: HTMLElement,
  origins: ReadonlySet<string>,
  { status, onChange }: { status: HTMLElement; onChange: () => void },
): ShelfOffline {
  const script = document.querySelector<HTMLElement>("script[data-keeps-books]");
  const workerPath = script?.dataset.worker;
  if (!script || !workerPath || !canUnzip() || !("serviceWorker" in navigator) || typeof caches === "undefined") {
    for (const button of shelf.querySelectorAll("[data-reader-offline-book]")) button.remove();
    return {
      isKept: () => false,
      refresh: async () => {},
    };
  }

  const workerUrl = new URL(workerPath, location.href).href;
  const listPage = script.dataset.listPage ? new URL(script.dataset.listPage, location.href).href : undefined;
  const maxPages = Number(script.dataset.maxPages) || 60;
  const books = [...shelf.querySelectorAll<HTMLElement>("[data-reader-book]")];
  const kept = new Set<string>();
  const busy = new Set<string>();

  const addressOf = (name: string): string =>
    new URL(writeAddress({ book: name, chapter: "", id: "" }), location.href).href;

  const setButtonLabel = (button: HTMLButtonElement, label: string, title: string): void => {
    button.textContent = label;
    button.setAttribute("aria-label", `${label}: ${title}`);
  };

  const syncButton = (book: HTMLElement): void => {
    const button = book.querySelector<HTMLButtonElement>("[data-reader-offline-book]");
    if (!button) return;
    const name = book.dataset.readerBook ?? "";
    const title = book.dataset.title ?? name;
    button.hidden = false;
    if (busy.has(name)) return;
    button.disabled = false;
    button.removeAttribute("aria-busy");
    if (kept.has(name)) {
      button.dataset.offlineState = "kept";
      setButtonLabel(button, t("readerOfflineRemove", "Remove offline"), title);
    } else {
      delete button.dataset.offlineState;
      setButtonLabel(button, t("readerOfflineKeep", "Keep offline"), title);
    }
  };

  const refresh = async (): Promise<void> => {
    const stored = await readKept(workerUrl).catch(() => ({ pages: [] }));
    const addresses = new Set(stored.pages.map(({ address }) => address));
    kept.clear();
    for (const book of books) {
      const name = book.dataset.readerBook ?? "";
      if (name && addresses.has(addressOf(name))) kept.add(name);
      syncButton(book);
    }
    onChange();
  };

  const toggle = async (book: HTMLElement, button: HTMLButtonElement): Promise<void> => {
    const name = book.dataset.readerBook ?? "";
    const title = book.dataset.title ?? name;
    if (!name || busy.has(name)) return;
    busy.add(name);
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    button.dataset.offlineState = "working";
    const address = addressOf(name);
    const language = document.documentElement.lang;

    if (kept.has(name)) {
      setButtonLabel(button, t("readerOfflineRemoving", "Removing…"), title);
      const ok = await postVisit({ address, language, files: [], isNew: true, listPage, maxPages });
      busy.delete(name);
      if (ok) {
        kept.delete(name);
        syncButton(book);
        onChange();
        announce(status, t("readerOfflineRemoved", "{title} removed from offline storage.", { title }));
      } else {
        syncButton(book);
        announce(status, t("readerOfflineRemoveFailed", "Could not remove {title} from offline storage.", { title }));
      }
      return;
    }

    setButtonLabel(button, t("readerOfflineLoading", "Loading book…"), title);
    announce(status, t("readerOfflineSaving", "Saving {title} for offline reading…", { title }));
    try {
      const epubAddress = requireSameOriginUrl(book.dataset.epub);
      const loaded = await loadBook(epubAddress, name, origins);
      const { images, scripts } = collectBookAssets(loaded, book);
      const payload = { address: epubAddress, text: loaded.text };

      if (images.length <= IMAGE_BATCH_SIZE) {
        setButtonLabel(button, t("readerOfflineSavingShort", "Saving…"), title);
        const ok = await postVisit({
          address,
          title,
          language,
          files: [...scripts, ...images],
          book: payload,
          isNew: true,
          listPage,
          maxPages,
        });
        if (!ok) throw new Error("Worker refused to store book");
      } else {
        setButtonLabel(
          button,
          t("readerOfflineCachingProgress", "Caching {done}/{total}…", {
            done: 0,
            total: images.length,
          }),
          title,
        );
        const firstOk = await postVisit({
          address,
          title,
          language,
          files: scripts,
          book: payload,
          isNew: true,
          listPage,
          maxPages,
        });
        if (!firstOk) throw new Error("Worker refused to store book");
        for (let done = 0; done < images.length; done += IMAGE_BATCH_SIZE) {
          const batch = images.slice(done, done + IMAGE_BATCH_SIZE);
          const batchOk = await postVisit({
            address,
            title,
            language,
            files: batch,
            isNew: false,
            listPage,
            maxPages,
          });
          if (!batchOk) throw new Error("Worker refused to store images");
          setButtonLabel(
            button,
            t("readerOfflineCachingProgress", "Caching {done}/{total}…", {
              done: Math.min(done + batch.length, images.length),
              total: images.length,
            }),
            title,
          );
        }
      }

      busy.delete(name);
      kept.add(name);
      syncButton(book);
      onChange();
      announce(
        status,
        images.length > 0
          ? tn(
              "readerOfflineSavedWithImages",
              images.length,
              { one: "{title} saved offline (1 image).", other: "{title} saved offline ({count} images)." },
              { title },
            )
          : t("readerOfflineSaved", "{title} saved offline.", { title }),
      );
    } catch {
      busy.delete(name);
      syncButton(book);
      announce(status, t("readerOfflineFailed", "Could not save {title} offline.", { title }));
    }
  };

  for (const book of books) {
    const button = book.querySelector<HTMLButtonElement>("[data-reader-offline-book]");
    if (!button) continue;
    syncButton(book);
    button.addEventListener("click", () => void toggle(book, button));
  }
  void refresh();

  return {
    isKept: (name) => kept.has(name),
    refresh,
  };
}

async function postVisit(visit: Visit): Promise<boolean> {
  try {
    const registration = await navigator.serviceWorker.ready;
    const worker = registration.active;
    if (!worker) return false;
    return await new Promise<boolean>((resolve) => {
      const channel = new MessageChannel();
      const finish = (ok: boolean): void => {
        clearTimeout(timer);
        channel.port1.onmessage = null;
        channel.port1.close();
        resolve(ok);
      };
      const timer = setTimeout(() => finish(false), REPLY_TIMEOUT);
      channel.port1.onmessage = (event: MessageEvent<{ ok?: boolean }>) => {
        finish(Boolean(event.data?.ok));
      };
      worker.postMessage(visit, [channel.port2]);
    });
  } catch {
    return false;
  }
}
