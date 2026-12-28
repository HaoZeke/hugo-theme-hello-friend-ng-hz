// The search page: its form, its results, and which backend answers.

import { choiceInAddress, setAddressParams } from "./address.ts";
import { append, byId, highlight, isPlainKey, onReturn } from "./dom.ts";
import { t, tn } from "./i18n.ts";
import { TimeoutError, withTimeout } from "./once.ts";
import {
  type BackendFactory,
  FIRST_BATCH,
  type SearchBackend,
  type SearchRequest,
  type SearchResult,
  type SearchResults,
  metaLine,
} from "./search-results.ts";
import { sameOriginUrl } from "./urls.ts";

/** The backends, in the order in which they are tried. */
export interface Backends {
  babbler: BackendFactory;
  pagefind: BackendFactory;
  /** The site's own index. */
  local: BackendFactory;
  algolia: BackendFactory;
}

/** What the page shows for one query. Every query gets a new one. */
interface Shown {
  query: string;
  note: string;
  results: SearchResult[];
  total: number;
  visible: number;
  more?: SearchResults["more"];
  loading: boolean;
  /** Whether a backend has answered. */
  answered: boolean;
}

const MIN_QUERY_LENGTH = 2;
const TYPING_PAUSE = 150;
const NEXT_BATCH = 20;
/** How long the page waits for a backend before it asks the next one as well, in milliseconds. */
const PATIENCE = 10_000;
const BABBLER_COOLDOWN = 30_000;
const RESULT_LINKS = "a.search-link, a.search-subresult-link";
/** Says where results come from, so it needs some. The other notes say why, and are always shown. */
const offlineLabel = (): string => t("searchOfflineLabel", "(offline index)");

export function mountArchiveSearch(backends: Backends): void {
  const form = document.querySelector<HTMLFormElement>("form.search-container");
  const input = byId<HTMLInputElement>("search-query");
  const status = byId("search-status");
  const list = byId("search-results");
  if (!form || !input || !status || !list) return;

  const topicFilter = byId("search-taxonomies");
  const commentFilter = byId("search-babbler-options");
  const commentsBox = byId<HTMLInputElement>("search-comments");
  const sortSelect = byId<HTMLSelectElement>("search-sort");
  const suggestions = document.querySelector<HTMLElement>("[data-search-suggestions]");
  const emptyActions = byId("search-empty-actions");
  const moreActions = byId("search-actions");
  const moreButton = byId("search-load-more");
  const boxes = (name: string) => [...form.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)];
  const sectionBoxes = boxes("search-section");
  const topicBoxes = boxes("search-include");

  const settings = form.dataset;
  const usesBabbler = settings.backend === "babbler";
  const usesPagefind = settings.backend === "pagefind" || settings.fallback === "pagefind";
  const babbler = backends.babbler(settings);
  const pagefind = backends.pagefind(settings);
  const local = backends.local(settings);
  const algolia = backends.algolia(settings);

  let shown = nothing("");
  let run = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let babblerRetryAt = 0;
  /** The backends that took too long. They are asked again, but the next one no longer waits for them. */
  const late = new Set<SearchBackend>();

  const order = (): string => sortSelect?.value || "relevance";

  const paint = (): void => {
    const { query, note, results, total, visible, more, loading } = shown;
    const items = document.createDocumentFragment();
    for (const result of inOrder(results, order()).slice(0, visible)) appendResult(items, result, query);
    list.replaceChildren(items);
    list.removeAttribute("aria-busy");

    const count = list.childElementCount;
    const left = total - count;
    const hasMore = more !== undefined || visible < results.length;
    const found =
      count === 0
        ? t("searchNoMatches", "No matches for “{query}”.", { query })
        : hasMore && left > 0
          ? t("searchShowingOf", "Showing {shown} of {total} results", { shown: count, total })
          : tn("resultCount", count, { one: "1 result", other: "{count} results" });
    const remark = count === 0 && note === offlineLabel() ? "" : note;
    status.textContent = remark ? `${found} ${remark}` : found;
    if (suggestions) suggestions.hidden = count > 0;
    if (emptyActions) emptyActions.hidden = count > 0;
    if (moreActions) moreActions.hidden = !hasMore;
    if (moreButton) {
      moreButton.textContent =
        left > 0
          ? t("searchShowMoreRemaining", "Show more results ({count} remaining)", { count: left })
          : t("searchShowMore", "Show more results");
      moreButton.setAttribute("aria-busy", String(loading));
    }
  };

  const showMore = async (): Promise<void> => {
    const current = shown;
    if (current.loading) return;
    if (current.more && current.visible >= current.results.length) {
      current.loading = true;
      moreButton?.setAttribute("aria-busy", "true");
      const next = await withTimeout(current.more(NEXT_BATCH), PATIENCE).catch(() => null);
      current.loading = false;
      if (current !== shown) return;
      if (!next) {
        moreButton?.setAttribute("aria-busy", "false");
        status.textContent = t("searchLoadMoreFailed", "Couldn’t load more results. Try again.");
        return;
      }
      current.results.push(...next.results);
      current.total = next.total;
      current.more = next.more;
    }
    current.visible += NEXT_BATCH;
    const firstNew = list.childElementCount;
    const hadFocus = document.activeElement === moreButton;
    paint();
    // The button goes away with the last results. Without this, the focus would go with it.
    if (hadFocus && moreActions?.hidden) {
      list.children[firstNew]?.querySelector<HTMLAnchorElement>(RESULT_LINKS)?.focus();
    }
  };

  /**
   * True when the query is settled: results are shown, or a newer query has replaced it. An answer that
   * comes too late to be waited for is still shown when no other backend has answered.
   */
  const settledBy = async (
    backend: SearchBackend,
    request: SearchRequest,
    note = "",
    filter: HTMLElement | null = null,
  ): Promise<boolean> => {
    const isSettled = (): boolean => request.signal.aborted || shown.answered;
    const answer = backend(request).then(({ results, total, more }) => {
      late.delete(backend);
      if (isSettled()) return;
      if (topicFilter) topicFilter.hidden = topicFilter !== filter;
      if (commentFilter) commentFilter.hidden = commentFilter !== filter;
      const { query } = request;
      shown = { query, note, results, total, more, visible: FIRST_BATCH, loading: false, answered: true };
      paint();
    });
    await withTimeout(answer, late.has(backend) ? 0 : PATIENCE).catch((error: unknown) => {
      if (error instanceof TimeoutError) late.add(backend);
    });
    return isSettled();
  };

  const search = async (request: SearchRequest): Promise<void> => {
    status.textContent = t("searching", "Searching…");
    list.setAttribute("aria-busy", "true");

    if (usesBabbler && Date.now() >= babblerRetryAt) {
      if (await settledBy(babbler, request, "", commentFilter)) return;
      babblerRetryAt = Date.now() + BABBLER_COOLDOWN;
    }
    const withoutBabbler = (index: string): string =>
      request.comments
        ? t(
            "searchHostedFallbackNoComments",
            "(Hosted search is unavailable, so this used the {index} index; comments aren’t included.)",
            { index },
          )
        : t("searchHostedFallback", "(Hosted search is unavailable, so this used the {index} index.)", { index });

    if (usesPagefind) {
      const isPrimary = settings.backend === "pagefind";
      const note = usesBabbler
        ? withoutBabbler(t("searchIndexOffline", "offline"))
        : isPrimary
          ? ""
          : offlineLabel();
      if (await settledBy(pagefind, request, note)) return;
    }

    const note = usesBabbler
      ? withoutBabbler(t("searchIndexLocal", "local"))
      : usesPagefind
        ? t("searchPagefindFallback", "(Pagefind index is unavailable, so this used the local index.)")
        : "";
    if (await settledBy(local, request, note, topicFilter)) return;
    const quickNote = t(
      "searchQuickFallback",
      "(The site’s own index is unavailable, so this used quick search: titles and text only.)",
    );
    if (await settledBy(algolia, request, quickNote)) return;

    shown = nothing(""); // A page that comes back asks again.
    list.removeAttribute("aria-busy");
    status.textContent = t(
      "searchIndexFailed",
      "Couldn’t load the search index. Try again or browse the archives above.",
    );
  };

  const writeAddress = (query: string, sections: string[]): void => {
    setAddressParams({
      q: query,
      "search-query": "", // The name that older links use.
      section: sections.length < sectionBoxes.length ? sections.join(",") : "",
      sort: order() === "relevance" ? "" : order(),
    });
  };

  /** Starts over with what the form says now. */
  const queue = (delay = 0, { keepAddress = false } = {}): void => {
    clearTimeout(timer);
    run.abort();
    run = new AbortController();

    const query = input.value.trim();
    const sections = checked(sectionBoxes);
    const isLongEnough = query.length >= MIN_QUERY_LENGTH;
    shown = nothing(query);
    list.replaceChildren();
    list.removeAttribute("aria-busy");
    if (moreActions) moreActions.hidden = true;
    if (emptyActions) emptyActions.hidden = !isLongEnough || sections.length > 0;
    if (suggestions) suggestions.hidden = isLongEnough;
    if (!keepAddress) writeAddress(query, sections);
    if (!isLongEnough) {
      status.textContent = t("searchMinChars", "Type at least two characters.");
      return;
    }
    if (!sections.length) {
      status.textContent = t("searchChooseSection", "Choose a section to search.");
      return;
    }

    const request: SearchRequest = {
      query,
      sections,
      allSections: sectionBoxes.map((box) => box.value),
      topicKinds: checked(topicBoxes),
      comments: settings.babblerComments === "true" && (commentsBox?.checked ?? true),
      signal: run.signal,
    };
    timer = setTimeout(() => void search(request), delay);
  };

  const readAddress = (): void => {
    const params = new URLSearchParams(location.search);
    input.value = params.get("q") || params.get("search-query") || input.value;
    const sort = choiceInAddress("sort");
    if (sortSelect && ["newest", "oldest"].includes(sort)) sortSelect.value = sort;
    const sections = params.getAll("section").flatMap((value) => value.split(","));
    const wanted = sections.map((name) => name.trim());
    if (sectionBoxes.some((box) => wanted.includes(box.value))) {
      for (const box of sectionBoxes) box.checked = wanted.includes(box.value);
    }
  };

  input.addEventListener("input", () => queue(TYPING_PAUSE));
  input.addEventListener("keydown", (event) => {
    if (!isPlainKey(event)) return;
    if (event.key === "ArrowDown") {
      const first = list.querySelector<HTMLAnchorElement>(RESULT_LINKS);
      if (!first) return;
      event.preventDefault();
      first.focus();
    } else if (event.key === "Escape" && input.value) {
      event.preventDefault();
      input.value = "";
      queue();
    }
  });

  list.addEventListener("keydown", (event) => {
    if (!isPlainKey(event)) return;
    if (event.key === "Escape") {
      event.preventDefault();
      input.focus({ preventScroll: true });
      input.select();
      return;
    }
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    const links = [...list.querySelectorAll<HTMLAnchorElement>(RESULT_LINKS)];
    const at = links.findIndex((link) => link === document.activeElement);
    if (!step || at < 0) return;
    event.preventDefault();
    if (at + step < 0) input.focus();
    else links[at + step]?.focus();
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    queue();
  });
  form.addEventListener("change", (event) => {
    if (event.target === input) return; // Its "input" event has started the search.
    if (event.target === sortSelect && shown.results.length && shown.query === input.value.trim()) {
      writeAddress(shown.query, checked(sectionBoxes));
      paint();
      return;
    }
    queue();
  });

  suggestions?.addEventListener("click", (event) => {
    const pill = event.target instanceof Element && event.target.closest<HTMLElement>("[data-search-suggest]");
    if (!pill) return;
    input.value = pill.dataset.searchSuggest ?? "";
    queue();
    input.focus();
  });
  byId("search-reset")?.addEventListener("click", () => {
    input.value = "";
    for (const box of [...sectionBoxes, ...topicBoxes]) box.checked = true;
    if (commentsBox) commentsBox.checked = true;
    if (sortSelect) sortSelect.value = "relevance";
    queue();
    input.focus();
  });
  moreButton?.addEventListener("click", () => void showMore());

  onReturn(() => {
    // A browser may have emptied the field, because of its autocomplete="off".
    readAddress();
    const isShown = shown.query === input.value.trim() && !list.hasAttribute("aria-busy");
    if (!isShown) queue(0, { keepAddress: true });
  });
  window.addEventListener("online", () => {
    if (!babblerRetryAt) return;
    babblerRetryAt = 0;
    if (input.value.trim().length >= MIN_QUERY_LENGTH) queue(0, { keepAddress: true });
  });

  form.hidden = false;
  readAddress();
  queue(0, { keepAddress: true });
}

function nothing(query: string): Shown {
  return { query, note: "", results: [], total: 0, visible: 0, loading: false, answered: false };
}

function checked(boxes: HTMLInputElement[]): string[] {
  return boxes.filter((box) => box.checked).map((box) => box.value);
}

/** Sorts by date when asked to. Results without a date go last. */
function inOrder(results: SearchResult[], order: string): SearchResult[] {
  if (order === "relevance") return results;
  const rank = ({ isoDate, date }: SearchResult): number => {
    const time = Date.parse(isoDate || date || "");
    return Number.isNaN(time) ? Number.MAX_VALUE : order === "newest" ? -time : time;
  };
  return [...results].sort((a, b) => rank(a) - rank(b));
}

function appendResult(list: ParentNode, result: SearchResult, query: string): void {
  const href = sameOriginUrl(result.link);
  if (!href) return;
  const item = append(list, "li", result.commentBy ? "search-item search-item--comment" : "search-item");
  const title = append(item, "a", "search-link");
  title.href = href;
  highlight(title, result.title, query);

  const meta = append(item, "div", "search-meta");
  if (result.commentBy) {
    append(meta, "span", "search-badge", t("searchCommentBy", "Comment by {author}", { author: result.commentBy }));
    if (result.date) meta.append(` · ${result.date}`);
  } else {
    meta.textContent = metaLine(result);
  }
  if (result.snippet) highlight(append(item, "p", "search-result-blurb"), result.snippet, query);

  const parts = (result.subResults ?? []).filter((part) => part.title && sameOriginUrl(part.link));
  if (parts.length) {
    const partList = append(item, "ul", "search-subresults");
    partList.setAttribute("role", "list");
    for (const part of parts) {
      const partItem = append(partList, "li", "search-subresult");
      const link = append(partItem, "a", "search-subresult-link");
      link.href = sameOriginUrl(part.link);
      highlight(link, part.title, query);
      if (part.snippet) highlight(append(partItem, "span", "search-subresult-blurb"), part.snippet, query);
    }
  }

  if (result.topics?.length) {
    const topics = append(item, "div", "search-topics");
    for (const topic of result.topics) {
      const path = sameOriginUrl(topic.path);
      if (path) append(topics, "a", "", topic.title).href = path;
      else append(topics, "span", "", topic.title);
    }
  }
}
