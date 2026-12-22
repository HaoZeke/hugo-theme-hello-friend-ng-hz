// Opens Algolia DocSearch. Its files are downloaded when it is first asked for, and the
// site's own search page takes over whenever DocSearch does not work.

import { isDialogOpen } from "./lib/dialog.ts";
import {
  byId,
  isCommandK,
  isEditable,
  isPlainClick,
  isSlash,
  singleKeyShortcutsEnabled,
} from "./lib/dom.ts";
import { once } from "./lib/once.ts";
import { assetUrl, sameOriginUrl, searchPageUrl } from "./lib/urls.ts";

interface SearchClient {
  search(...requests: unknown[]): Promise<unknown>;
}

/** The options of DocSearch 3 that are used here. */
interface DocSearchOptions {
  container: string;
  appId: string;
  indexName: string;
  apiKey: string;
  placeholder: string;
  getMissingResultsUrl(missing: { query: string }): string;
  transformSearchClient(client: SearchClient): SearchClient;
  translations: { modal: Record<string, Record<string, string>> };
}

declare global {
  interface Window {
    docsearch?: (options: DocSearchOptions) => void;
  }
}

const LOAD_TIMEOUT = 8000;
const INTEGRITY = /^sha(?:256|384|512)-[A-Za-z0-9+/]+=*(?:\s+sha(?:256|384|512)-[A-Za-z0-9+/]+=*)*$/;

const container = byId("docsearch-footer");
const pageSearch = byId<HTMLInputElement>("search-query");
if (container || pageSearch) mountQuickSearch(container, pageSearch);

function mountQuickSearch(container: HTMLElement | null, pageSearch: HTMLInputElement | null): void {
  const settings: DOMStringMap = container?.dataset ?? {};
  const footerLink = container?.querySelector("a") ?? null;
  // A site's own copy of footer.html can be older than the data attribute.
  const searchPage =
    sameOriginUrl(settings.searchUrl) || sameOriginUrl(footerLink?.href) || sameOriginUrl("/search/");
  const loadStyles = fileLoader("link", settings.docsearchCss, settings.docsearchCssIntegrity);
  const loadScript = fileLoader("script", settings.docsearchJs, settings.docsearchJsIntegrity);

  let algoliaIsDown = false;
  /** The request to open DocSearch that waits for its files. */
  let waiting: object | null = null;
  let returnTo: HTMLElement | null = null;

  const isUnreachable = (): boolean => algoliaIsDown || !navigator.onLine;
  const widgetButton = () => container?.querySelector<HTMLElement>(".DocSearch-Button") ?? null;
  const goToSearchPage = (query = ""): void => location.assign(searchPageUrl(searchPage, query));
  const focusPageSearch = (): void => {
    pageSearch?.focus();
    pageSearch?.select();
  };

  /** A client that sends the reader to the search page when Algolia does not answer. */
  const withFallback = (client: SearchClient): SearchClient => {
    const search: SearchClient["search"] = async (...requests) => {
      try {
        if (algoliaIsDown) throw new Error("Algolia is not reachable");
        return await client.search(...requests);
      } catch (error) {
        algoliaIsDown = true;
        goToSearchPage(document.querySelector<HTMLInputElement>(".DocSearch-Input")?.value.trim());
        throw error;
      }
    };
    return Object.assign(Object.create(client), { search });
  };

  const returnFocusOnClose = (): void => {
    let wasOpen = false;
    const observer = new MutationObserver(() => {
      const isOpen = isDocSearchOpen();
      if (wasOpen && !isOpen && returnTo) {
        // The footer link is gone once the button of the widget has taken its place.
        (returnTo.isConnected ? returnTo : widgetButton())?.focus({ preventScroll: true });
        returnTo = null;
      }
      wasOpen = isOpen;
    });
    observer.observe(document.body, { attributes: true, attributeFilter: ["class"] });
  };

  const mountWidget = once(async (): Promise<HTMLElement> => {
    const { application: appId, index: indexName, key: apiKey } = settings;
    if (!appId || !indexName || !apiKey || !loadStyles || !loadScript) {
      throw new Error("DocSearch is not configured");
    }
    await withTimeout(Promise.all([loadStyles(), loadScript()]), LOAD_TIMEOUT);
    if (!window.docsearch) throw new Error("DocSearch did not start");
    window.docsearch({
      container: "#docsearch-footer",
      appId,
      indexName,
      apiKey,
      placeholder: "Search posts and snippets",
      getMissingResultsUrl: ({ query }) => searchPageUrl(searchPage, query),
      transformSearchClient: withFallback,
      translations: {
        modal: {
          noResultsScreen: {
            reportMissingResultsText: "Not in Algolia yet?",
            reportMissingResultsLinkText: "Search the local offline archive",
          },
          errorScreen: {
            titleText: "Unable to reach Algolia",
            helpText: "You may be offline or blocked. Use the local archive at /search/.",
          },
        },
      },
    });
    const button = widgetButton();
    if (!button) throw new Error("DocSearch did not add its button");
    button.setAttribute("aria-label", "Search");
    button.setAttribute("aria-keyshortcuts", "Control+k Meta+k /");
    returnFocusOnClose();
    return button;
  });

  const stopWaiting = (): void => {
    waiting = null;
    container?.removeAttribute("aria-busy");
  };

  const openDocSearch = async (trigger: HTMLElement | null): Promise<void> => {
    if (isUnreachable()) {
      goToSearchPage();
      return;
    }
    if (waiting) return;
    returnTo = trigger ?? (document.activeElement as HTMLElement | null);
    let button = widgetButton();
    if (!button) {
      const request = {};
      waiting = request;
      container?.setAttribute("aria-busy", "true");
      button = await mountWidget().catch(() => null);
      if (waiting !== request) return; // The reader has left the page since.
      stopWaiting();
      if (!button) {
        returnTo = null;
        goToSearchPage();
        return;
      }
    }
    button.click();
  };

  footerLink?.addEventListener("click", (event) => {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    if (pageSearch && isUnreachable()) focusPageSearch();
    else void openDocSearch(footerLink);
  });
  for (const trigger of document.querySelectorAll<HTMLElement>("[data-quick-search]")) {
    trigger.addEventListener("click", (event) => {
      if (!isPlainClick(event)) return;
      event.preventDefault();
      if (pageSearch) focusPageSearch();
      else void openDocSearch(trigger);
    });
  }
  // DocSearch opens its links to the search page in a new tab.
  document.addEventListener("click", (event) => {
    if (!isPlainClick(event) || !(event.target instanceof Element)) return;
    const address = sameOriginUrl(event.target.closest<HTMLAnchorElement>(".DocSearch-Help a")?.href);
    if (!address) return;
    event.preventDefault();
    location.assign(address);
  });

  // DocSearch listens for the same keys on the window, and does not know about the search
  // field, other dialogs or the setting. This listener comes first and keeps them from it.
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (!isCommandK(event) && !isSlash(event)) return;
      if (isEditable(event.target) || isDocSearchOpen()) return;
      event.stopImmediatePropagation();
      if (isSlash(event) && !singleKeyShortcutsEnabled()) return;
      // A browser has uses of its own for these keys, such as its address bar.
      event.preventDefault();
      if (event.repeat || isDialogOpen() || isPopoverOpen()) return;
      if (pageSearch) focusPageSearch();
      else void openDocSearch(null);
    },
    true,
  );
  window.addEventListener("online", () => {
    algoliaIsDown = false;
  });
  // A reader who comes back to this page does not expect DocSearch to open by itself.
  window.addEventListener("pagehide", stopWaiting);
}

/** Loads a stylesheet or a script once. Null when its address or its integrity value is not usable. */
function fileLoader(tag: "link" | "script", address: unknown, integrity = ""): (() => Promise<void>) | null {
  const url = assetUrl(address);
  if (!url || (integrity && !INTEGRITY.test(integrity))) return null;
  return once(
    () =>
      new Promise<void>((resolve, reject) => {
        const element =
          tag === "link"
            ? Object.assign(document.createElement("link"), { rel: "stylesheet", href: url.href })
            : Object.assign(document.createElement("script"), { src: url.href });
        if (integrity) element.integrity = integrity;
        if (url.origin !== location.origin) {
          element.crossOrigin = "anonymous";
          element.referrerPolicy = "no-referrer";
        }
        element.onload = () => resolve();
        element.onerror = () => {
          element.remove();
          reject(new Error(`Could not load ${url.href}`));
        };
        // The styles go first, so that the ones of the theme win.
        if (tag === "link") document.head.prepend(element);
        else document.head.append(element);
      }),
  );
}

function withTimeout<T>(work: Promise<T>, milliseconds: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`No answer in ${milliseconds} ms`)), milliseconds);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

function isDocSearchOpen(): boolean {
  return document.body.classList.contains("DocSearch--active");
}

/** DocSearch would open below a popover. */
function isPopoverOpen(): boolean {
  try {
    return document.querySelector(":popover-open") !== null;
  } catch {
    return false; // An older browser that does not know the selector.
  }
}
