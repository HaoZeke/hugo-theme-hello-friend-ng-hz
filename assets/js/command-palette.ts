// The command palette: a dialog that finds posts and runs commands.

import { askBabbler, hostedPages } from "./lib/babbler.ts";
import {
  append,
  byId,
  highlight,
  isCommandK,
  isEditable,
  isPlainClick,
  isSlash,
  singleKeyShortcutsEnabled,
} from "./lib/dom.ts";
import { type Weights, matchPages, prepare } from "./lib/local-search.ts";
import { once } from "./lib/once.ts";
import { type Palette, type PaletteItem, matchItems, pageCommands, pageHeadings } from "./lib/page-commands.ts";
import { openSearchIndex } from "./lib/search-index.ts";
import { type SearchResult, metaLine } from "./lib/search-results.ts";
import { wordsOf } from "./lib/text.ts";
import { sameOriginUrl, searchPageUrl } from "./lib/urls.ts";

const TYPING_PAUSE = 100;
const BABBLER_TIMEOUT = 4500;
const MAX_RESULTS = 12;
const RECENT_POSTS = 6;
const MIN_SEARCH_LENGTH = 2;
const WEIGHTS: Weights = { title: 5, topics: 3, text: 1, phrase: 0 };

const dialog = byId<HTMLDialogElement>("command-palette");
const input = byId<HTMLInputElement>("command-palette-input");
const status = byId("command-palette-status");
const list = byId("command-palette-results");
// Without a dialog that can open, the links to the search page keep working as links.
if (dialog && "showModal" in dialog && input && status && list) mountPalette(dialog, input, status, list);

function mountPalette(
  dialog: HTMLDialogElement,
  input: HTMLInputElement,
  status: HTMLElement,
  list: HTMLElement,
): void {
  const settings = dialog.dataset;
  const fullSearchLink = dialog.querySelector<HTMLAnchorElement>(".command-palette__full-search");
  const index = openSearchIndex(settings);
  const loadEntries = once(async () => prepare(await index.pagesWithText()));

  let items: PaletteItem[] = [];
  let active = -1;
  /** Whether the reader has moved to the active item since typing. */
  let isPicked = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let run = new AbortController();
  /** Settles when the list fits what was typed. Null when it does already. */
  let refreshing: Promise<void> | null = null;

  const palette: Palette = {
    close: () => dialog.close(),
    say: (message) => {
      status.textContent = message;
    },
  };

  const choose = (item: PaletteItem | undefined): void => {
    if (item?.run) {
      item.run(palette);
    } else if (item?.href) {
      dialog.close();
      location.assign(item.href);
    }
  };

  const setActive = (next: number): void => {
    active = items.length ? (next + items.length) % items.length : -1;
    for (const [at, option] of [...list.children].entries()) {
      option.setAttribute("aria-selected", String(at === active));
      option.classList.toggle("is-active", at === active);
    }
    const option = list.children[active];
    if (option) {
      input.setAttribute("aria-activedescendant", option.id);
      option.scrollIntoView({ block: "nearest" });
    } else {
      input.removeAttribute("aria-activedescendant");
    }
  };

  const show = (next: PaletteItem[], message: string, query: string): void => {
    items = next;
    const options = document.createDocumentFragment();
    for (const [at, item] of items.entries()) {
      const option = append(options, "li", `command-palette__item command-palette__item--${item.kind}`);
      option.id = `command-palette-opt-${at}`;
      option.setAttribute("role", "option");
      const row = append(option, "div", "command-palette__row");
      const isAboutQuery = item.kind === "search";
      highlight(append(row, "span", "command-palette__title"), item.title, isAboutQuery ? "" : query);
      if (item.meta) append(row, "span", "command-palette__meta", item.meta);
      if (item.snippet) highlight(append(option, "p", "command-palette__snippet"), item.snippet, query);
      option.addEventListener("click", () => choose(item));
      option.addEventListener("pointermove", () => {
        if (at !== active) setActive(at);
      });
    }
    list.replaceChildren(options);
    status.textContent = message;
    input.setAttribute("aria-expanded", String(items.length > 0));
    setActive(0);
    isPicked = false;
  };

  const showHeadings = (query: string): void => {
    const headings = pageHeadings();
    const found = matchItems(headings, query, MAX_RESULTS);
    const count = query ? found.length : headings.length;
    const message = !headings.length
      ? "No sections on this page."
      : count
        ? `${count} ${count === 1 ? "section" : "sections"} on this page`
        : `No sections match “${query}”.`;
    show(found, message, query);
  };

  const findPosts = async (query: string, signal: AbortSignal): Promise<SearchResult[]> => {
    if (!query) return (await index.pages()).slice(0, RECENT_POSTS);
    if (settings.backend === "babbler" && query.length >= MIN_SEARCH_LENGTH) {
      try {
        const { hits } = await askBabbler(settings, {
          query,
          perPage: MAX_RESULTS,
          timeout: BABBLER_TIMEOUT,
          comments: false,
          signal,
        });
        return hostedPages(settings, hits).slice(0, MAX_RESULTS);
      } catch (error) {
        if (signal.aborted) throw error;
      }
    }
    const matches = matchPages(await loadEntries(), query, WEIGHTS);
    return matches.slice(0, MAX_RESULTS).map(({ page }) => page);
  };

  const update = async (): Promise<void> => {
    run.abort();
    run = new AbortController();
    const { signal } = run;
    const typed = input.value.trim();
    const wantsHeadings = typed.startsWith("#");
    const query = wantsHeadings ? typed.slice(1).trim() : typed;
    const fullSearch = searchPageUrl(settings.searchUrl, query);
    if (fullSearchLink && fullSearch) fullSearchLink.href = fullSearch;
    if (wantsHeadings) {
      showHeadings(query);
      return;
    }

    const isSearch = query.length >= MIN_SEARCH_LENGTH;
    if (isSearch) status.textContent = "Searching…";
    const commands = matchItems(pageCommands(settings), query, query ? 4 : 5);
    const headings = isSearch ? matchItems(pageHeadings(), query, 3) : [];
    const pages = await findPosts(query, signal).catch(() => null);
    if (signal.aborted) return;

    const posts = (pages ?? []).flatMap(toItem);
    const found = query ? ranked(query, posts, headings, commands) : [...commands, ...posts];
    const next = [...found];
    if (isSearch && fullSearch) {
      next.push({
        kind: "search",
        title: `Search full archive for “${query}”`,
        meta: "Full search",
        href: fullSearch,
      });
    }
    let message = `${found.length} ${found.length === 1 ? "match" : "matches"}`;
    if (!pages) {
      message = next.length ? "Quick commands (search index unavailable)" : "Search index unavailable.";
    } else if (!query) {
      message = "Quick commands and recent posts";
    } else if (!found.length) {
      message = next.length
        ? `No direct matches for “${query}” — press Enter for full search`
        : `No matches for “${query}”.`;
    }
    show(next, message, query);
  };

  const refresh = (): void => {
    clearTimeout(timer);
    timer = undefined;
    const current = update().finally(() => {
      if (refreshing === current) refreshing = null;
    });
    refreshing = current;
  };

  /** Runs the active item. When the reader has not picked it, the list has to fit what was typed first. */
  const chooseActive = async (): Promise<void> => {
    if (!isPicked && timer !== undefined) refresh();
    if (!isPicked && refreshing) {
      const expected = run;
      await refreshing;
      if (run !== expected || !dialog.open) return;
    }
    choose(items[active]);
  };

  const open = (): void => {
    if (dialog.open) return;
    dialog.showModal();
    input.focus();
    input.select();
    refresh();
  };

  /** Uses the search page's own field when there is one. */
  const openOrFocusPageSearch = (): void => {
    const field = byId("search-query");
    if (field && !field.closest("[hidden]")) field.focus();
    else open();
  };

  input.addEventListener("input", () => {
    isPicked = false;
    clearTimeout(timer);
    timer = setTimeout(refresh, TYPING_PAUSE);
  });
  input.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      void chooseActive();
      return;
    }
    const last = items.length - 1;
    const moves = new Map([
      ["ArrowDown", active + 1],
      ["ArrowUp", active - 1],
      ["PageDown", Math.min(last, active + 5)],
      ["PageUp", Math.max(0, active - 5)],
      ["Home", 0],
      ["End", last],
    ]);
    const next = moves.get(event.key);
    if (next === undefined) return;
    event.preventDefault();
    setActive(next);
    isPicked = items.length > 0;
  });

  dialog.addEventListener("close", () => {
    // The event comes with the next frame, and the palette can be open again by then.
    if (dialog.open) return;
    clearTimeout(timer);
    timer = undefined;
    run.abort();
    input.setAttribute("aria-expanded", "false");
  });
  // A click on the backdrop has the dialog itself as its target. A press that started
  // inside, for example to select text, does not count.
  let pressedBackdrop = false;
  dialog.addEventListener("pointerdown", (event) => {
    pressedBackdrop = event.target === dialog;
  });
  dialog.addEventListener("click", (event) => {
    if (pressedBackdrop && event.target === dialog) dialog.close();
    pressedBackdrop = false;
  });
  for (const button of dialog.querySelectorAll("[data-dialog-close]")) {
    button.addEventListener("click", () => dialog.close());
  }

  const triggers = "[data-command-palette-open], [data-command-palette-trigger]";
  for (const trigger of document.querySelectorAll<HTMLElement>(triggers)) {
    trigger.hidden = false;
    trigger.addEventListener("click", (event) => {
      if (!isPlainClick(event)) return;
      event.preventDefault();
      if ("href" in trigger) openOrFocusPageSearch();
      else open();
    });
  }

  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey) return;
    if (!isCommandK(event) && !(isSlash(event) && singleKeyShortcutsEnabled())) return;
    if (isEditable(event.target)) return;
    // A site can add DocSearch by itself, which answers the same keys.
    if (document.querySelector("dialog[open], .DocSearch-Modal, .DocSearch-Button, #docsearch")) return;
    event.preventDefault();
    openOrFocusPageSearch();
  });
  // While the palette is open, its keys do not reach other scripts that listen for them.
  window.addEventListener(
    "keydown",
    (event) => {
      if (!dialog.open || !(isCommandK(event) || isSlash(event))) return;
      event.stopPropagation();
      if (isCommandK(event) || !isEditable(event.target)) event.preventDefault();
    },
    true,
  );
}

function toItem(page: SearchResult): PaletteItem[] {
  const href = sameOriginUrl(page.link);
  if (!href) return [];
  return [
    { kind: "post", title: page.title || page.link, meta: metaLine(page), snippet: page.snippet, href },
  ];
}

/** Puts first what has the whole query in its title. */
function ranked(
  query: string,
  posts: PaletteItem[],
  headings: PaletteItem[],
  commands: PaletteItem[],
): PaletteItem[] {
  const words = wordsOf(query);
  const isStrong = ({ kind, title }: PaletteItem): boolean =>
    kind !== "nav" && words.every((word) => title.toLowerCase().includes(word));
  const isWeak = (item: PaletteItem): boolean => !isStrong(item);
  return [
    ...posts.filter(isStrong),
    ...commands.filter(isStrong),
    ...headings,
    ...posts.filter(isWeak),
    ...commands.filter(isWeak),
  ];
}
