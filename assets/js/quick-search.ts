// Opens Algolia DocSearch. Its files are downloaded when it is first asked for, and the
// site's own search page takes over whenever DocSearch does not work.

import { algoliaServer } from "./lib/algolia.ts";
import { isDialogOpen, isDocSearchOpen } from "./lib/dialog.ts";
import { describeDocSearch } from "./lib/docsearch-window.ts";
import { byId, isCommandK, isEditable, isPlainClick, isSlash } from "./lib/dom.ts";
import { t } from "./lib/i18n.ts";
import { fileLoader } from "./lib/load-file.ts";
import { once, withTimeout } from "./lib/once.ts";
import { singleKeyShortcutsEnabled } from "./lib/shortcuts.ts";
import { sameOriginUrl, searchPageUrl } from "./lib/urls.ts";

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

  /** Describes the window when it opens, and gives the focus back when it closes. */
  const watchWindow = (): void => {
    let wasOpen = false;
    const observer = new MutationObserver(() => {
      const isOpen = isDocSearchOpen();
      if (isOpen && !wasOpen) describeDocSearch();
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
    connectTo(algoliaServer(appId));
    await withTimeout(Promise.all([loadStyles(), loadScript()]), LOAD_TIMEOUT);
    if (!window.docsearch) throw new Error("DocSearch did not start");
    window.docsearch({
      container: "#docsearch-footer",
      appId,
      indexName,
      apiKey,
      placeholder: t("docsearchPlaceholder", "Search posts and snippets"),
      getMissingResultsUrl: ({ query }) => searchPageUrl(searchPage, query),
      transformSearchClient: withFallback,
      translations: {
        modal: {
          noResultsScreen: {
            reportMissingResultsText: t("docsearchMissingText", "Not in Algolia yet?"),
            reportMissingResultsLinkText: t("docsearchMissingLink", "Search the local offline archive"),
          },
          errorScreen: {
            titleText: t("docsearchErrorTitle", "Unable to reach Algolia"),
            helpText: t("docsearchErrorHelp", "You may be offline or blocked. Use the local archive at /search/."),
          },
        },
      },
    });
    const button = widgetButton();
    if (!button) throw new Error("DocSearch did not add its button");
    button.setAttribute("aria-label", t("search", "Search"));
    button.setAttribute("aria-keyshortcuts", "Control+k Meta+k /");
    watchWindow();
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
      // An open book has a search of its own, which listens for this key as well.
      if (isSlash(event) && document.documentElement.dataset.reading !== undefined) return;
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

/** Lets the browser connect to a server that the page is about to ask. */
function connectTo(server: string): void {
  if (!server) return;
  const link = document.createElement("link");
  link.rel = "preconnect";
  link.href = server;
  link.crossOrigin = "anonymous";
  document.head.append(link);
}

/** DocSearch would open below a popover. */
function isPopoverOpen(): boolean {
  try {
    return document.querySelector(":popover-open") !== null;
  } catch {
    return false; // An older browser that does not know the selector.
  }
}
