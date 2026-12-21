(() => {
  const form = document.querySelector("form.search-container");
  const input = document.getElementById("search-query");
  const status = document.getElementById("search-status");
  const results = document.getElementById("search-results");
  if (!form || !input || !status || !results) return;
  const fields = document.getElementById("search-taxonomies");
  const babblerFields = document.getElementById("search-babbler-options");
  const commentsBox = document.getElementById("search-comments");
  const sortSelect = document.getElementById("search-sort");
  const suggestions = document.querySelector("[data-search-suggestions]");
  const emptyActions = document.getElementById("search-empty-actions");
  const resetButton = document.getElementById("search-reset");
  const actions = document.getElementById("search-actions");
  const loadMoreButton = document.getElementById("search-load-more");
  const params = new URLSearchParams(location.search);
  const hint = "Type at least two characters.";
  const hostedCooldown = 30000;
  const PAGE_SIZE = 30;
  const MORE_SIZE = 20;
  const VALID_SORTS = new Set(["relevance", "newest", "oldest"]);
  let index;
  let revision = 0;
  let timer;
  let pending = null;
  let hostedRetryAt = 0;
  let state = {
    id: 0,
    query: "",
    note: "",
    entries: [],
    visible: 0,
    totalCount: 0,
    backendList: null,
    loadingMore: false
  };

  // A query can overlap the first download. Share the promise across keystrokes.
  function archive() {
    if (!index) {
      const indexUrl = localPath(form.dataset.index);
      if (!indexUrl) return Promise.reject(new Error("Invalid search index URL"));
      index = fetch(indexUrl).then(response => {
        if (!response.ok) throw new Error(response.status);
        return response.json();
      }).then(rows => rows.map(row => ({
        ...row,
        titleKey: (row.title || "").toLowerCase(),
        textKey: (row.contents || row.snippet || "").toLowerCase(),
        tagsKey: (row.tags || []).join(" ").toLowerCase(),
        categoriesKey: (row.categories || []).join(" ").toLowerCase()
      }))).catch(error => {
        index = null;
        throw error;
      });
    }
    return index;
  }

  function localPath(value) {
    const raw = typeof value === "string" ? value.trim() : "";
    if (!raw) return "";
    try {
      const url = new URL(raw, location.origin);
      if (url.origin === location.origin && /^https?:$/.test(url.protocol) && !url.username && !url.password) {
        return url.href;
      }
    } catch (_) {
      return "";
    }
    return "";
  }

  function sliceSnippet(text, offset, maxLen = 205) {
    const body = String(text || "");
    if (!body || offset < 0) return "";
    let from = Math.max(0, offset - 68);
    if (from > 0) {
      const nextSpace = body.indexOf(" ", from);
      if (nextSpace > from && nextSpace < offset && nextSpace - from <= 24) {
        from = nextSpace + 1;
      }
    }
    let end = Math.min(body.length, from + maxLen);
    if (end < body.length) {
      const prevSpace = body.lastIndexOf(" ", end);
      if (prevSpace > from + Math.floor(maxLen * 0.6)) {
        end = prevSpace;
      }
    }
    const piece = body.slice(from, end).trim();
    if (!piece) return "";
    return (from > 0 ? "…" : "") + piece + (end < body.length ? "…" : "");
  }

  function matches(rows, query, sections, include) {
    const queryLower = query.toLowerCase();
    const words = queryLower.split(/\s+/);
    const sectionSet = new Set(sections);
    const includeTags = include.includes("tags");
    const includeCategories = include.includes("categories");
    const extraKeys = include.filter(k => k !== "tags" && k !== "categories");
    const found = [];
    for (const row of rows) {
      if (!sectionSet.has(row.section)) continue;
      let topics = "";
      if (includeTags && row.tagsKey) topics = row.tagsKey;
      if (includeCategories && row.categoriesKey) topics = topics ? topics + " " + row.categoriesKey : row.categoriesKey;
      if (extraKeys.length) {
        const extra = extraKeys.flatMap(key => row[key] || []).join(" ").toLowerCase();
        if (extra) topics = topics ? topics + " " + extra : extra;
      }
      let score = 0;
      let offset = -1;
      for (const word of words) {
        const pos = row.textKey.indexOf(word);
        const weight = row.titleKey.includes(word) ? 4 : topics.includes(word) ? 2 : pos >= 0 ? 1 : 0;
        if (!weight) { score = 0; break; }
        score += weight;
        if (pos >= 0 && (offset < 0 || pos < offset)) offset = pos;
      }
      if (!score) continue;
      if (row.titleKey.includes(queryLower)) score += 6;
      if (words.length > 1) {
        const phrasePos = row.textKey.indexOf(queryLower);
        if (phrasePos >= 0) {
          score += 3;
          offset = phrasePos;
        }
      }
      const snippet = sliceSnippet(row.contents || "", offset, 205) || row.snippet || "";
      found.push({ row, score, snippet });
    }
    return found.sort((a, b) => b.score - a.score);
  }

  function add(parent, name, cls, value) {
    const child = document.createElement(name);
    if (cls) child.className = cls;
    if (value) child.textContent = value;
    parent.append(child);
    return child;
  }

  function highlight(node, value, query) {
    const text = String(value || "");
    const terms = Array.from(new Set(query.trim().split(/\s+/).filter(Boolean)))
      .slice(0, 16)
      .sort((a, b) => b.length - a.length)
      .map(term => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    if (!terms.length) { node.textContent = text; return; }
    const pattern = new RegExp(terms.join("|"), "gi");
    let cursor = 0;
    let match;
    while ((match = pattern.exec(text)) !== null) {
      if (match.index > cursor) node.append(text.slice(cursor, match.index));
      add(node, "mark", "", match[0]);
      cursor = match.index + match[0].length;
    }
    if (cursor === 0) { node.textContent = text; return; }
    if (cursor < text.length) node.append(text.slice(cursor));
  }

  function currentSort() {
    if (!sortSelect) return "relevance";
    const val = String(sortSelect.value || "").trim().toLowerCase();
    return VALID_SORTS.has(val) ? val : "relevance";
  }

  function parseDateValue(raw) {
    if (typeof raw === "number" && Number.isFinite(raw)) {
      return raw > 1e11 ? raw : raw * 1000;
    }
    if (!raw) return NaN;
    const ms = Date.parse(String(raw).trim());
    return Number.isFinite(ms) ? ms : NaN;
  }

  function sortEntries(entries, mode) {
    if (mode !== "newest" && mode !== "oldest") return entries;
    return entries
      .map((entry, idx) => ({
        entry,
        idx,
        date: parseDateValue(entry && entry.row ? (entry.row.isoDate || entry.row.date) : "")
      }))
      .sort((a, b) => {
        const aOk = Number.isFinite(a.date);
        const bOk = Number.isFinite(b.date);
        if (aOk && bOk && a.date !== b.date) {
          return mode === "newest" ? b.date - a.date : a.date - b.date;
        }
        if (aOk !== bOk) return aOk ? -1 : 1;
        return a.idx - b.idx;
      })
      .map(item => item.entry);
  }

  function resetActions() {
    if (actions) actions.hidden = true;
    if (emptyActions) emptyActions.hidden = true;
    if (loadMoreButton) {
      loadMoreButton.disabled = false;
      loadMoreButton.removeAttribute("aria-busy");
    }
  }

  function paintResults() {
    const ordered = sortEntries(state.entries, currentSort());
    const slice = ordered.slice(0, state.visible);
    const list = document.createDocumentFragment();
    for (const entry of slice) {
      const { row, snippet, subResults } = entry;
      const href = localPath(row.link);
      if (!href) continue;
      const item = add(list, "li", row.isComment ? "search-item search-item--comment" : "search-item");
      const title = add(item, "a", "search-link");
      title.href = href;
      highlight(title, row.title, state.query);
      if (row.isComment) {
        const meta = add(item, "div", "search-meta");
        add(meta, "span", "search-badge", "Comment by " + (row.author || "Anonymous"));
        if (row.date) meta.append(" · " + row.date);
      } else {
        const meta = [row.section, row.date, row.readingTime && row.readingTime + " min"];
        add(item, "div", "search-meta", meta.filter(Boolean).join(" · "));
      }
      if (snippet) highlight(add(item, "p", "search-result-blurb"), snippet, state.query);
      if (Array.isArray(subResults) && subResults.length) {
        const subList = add(item, "ul", "search-subresults");
        subList.setAttribute("role", "list");
        for (const sub of subResults) {
          const subHref = localPath(sub.link);
          if (!subHref || !sub.title) continue;
          const subItem = add(subList, "li", "search-subresult");
          const subLink = add(subItem, "a", "search-subresult-link");
          subLink.href = subHref;
          highlight(subLink, sub.title, state.query);
          if (sub.snippet) {
            highlight(add(subItem, "span", "search-subresult-blurb"), sub.snippet, state.query);
          }
        }
        if (!subList.childElementCount) subList.remove();
      }
      if (row.terms && row.terms.length) {
        const topics = add(item, "div", "search-topics");
        for (const term of row.terms) {
          const url = localPath(term.path);
          if (!url) continue;
          add(topics, "a", "", term.title).href = url;
        }
      }
    }
    results.replaceChildren(list);
    results.removeAttribute("aria-busy");
    const shown = results.childElementCount;
    if (suggestions) suggestions.hidden = shown > 0;
    if (emptyActions) emptyActions.hidden = shown > 0 || state.query.length < 2;
    const backendMore = Boolean(
      state.backendList && state.backendList.hasMore && typeof state.backendList.loadMore === "function"
    );
    const localMore = state.visible < state.entries.length;
    const hasMore = backendMore || localMore;
    const total = Math.max(shown, state.totalCount || shown);

    let msg;
    if (!shown) {
      msg = "No matches for “" + state.query + "”.";
    } else if (hasMore && total > shown) {
      msg = "Showing " + shown + " of " + total + " results";
    } else {
      msg = shown + (shown === 1 ? " result" : " results");
    }
    status.textContent = state.note ? msg + " " + state.note : msg;

    if (actions && loadMoreButton) {
      actions.hidden = !hasMore;
      if (hasMore) {
        const remaining = total - shown;
        loadMoreButton.textContent = remaining > 0
          ? "Show more results (" + remaining + " remaining)"
          : "Show more results";
        loadMoreButton.disabled = state.loadingMore;
        if (state.loadingMore) loadMoreButton.setAttribute("aria-busy", "true");
        else loadMoreButton.removeAttribute("aria-busy");
      }
    }
  }

  function render(id, found, query, note = "") {
    const entries = Array.isArray(found) ? Array.from(found) : [];
    const hasBackendPager = Boolean(found && typeof found.loadMore === "function");
    state = {
      id,
      query,
      note: note ? String(note).trim() : "",
      entries,
      visible: hasBackendPager ? entries.length : Math.min(PAGE_SIZE, entries.length),
      totalCount:
        hasBackendPager && Number.isFinite(found.totalCount)
          ? found.totalCount
          : entries.length,
      backendList: hasBackendPager ? found : null,
      loadingMore: false
    };
    paintResults();
  }

  function hostedEnabled() {
    return form.dataset.backend === "babbler" && typeof window.babblerSearch === "function";
  }

  function pagefindEnabled() {
    return (
      (form.dataset.backend === "pagefind" || form.dataset.fallback === "pagefind") &&
      typeof window.pagefindSearch === "function"
    );
  }

  function allSectionValues() {
    return Array.from(form.querySelectorAll('input[name="search-section"]'), el => el.value);
  }

  function syncUrl(query, sections, allSections) {
    try {
      const url = new URL(location.href);
      url.searchParams.delete("search-query");
      if (query) url.searchParams.set("q", query);
      else url.searchParams.delete("q");
      if (sections.length > 0 && sections.length < allSections.length) {
        url.searchParams.set("section", sections.join(","));
      } else {
        url.searchParams.delete("section");
      }
      const sortMode = currentSort();
      if (sortMode !== "relevance") url.searchParams.set("sort", sortMode);
      else url.searchParams.delete("sort");
      if (url.href !== location.href && typeof history !== "undefined" && typeof history.replaceState === "function") {
        history.replaceState(null, "", url);
      }
    } catch (_) {
      // Ignore restricted history contexts.
    }
  }

  function restoreUrlState() {
    input.value = params.get("q") || params.get("search-query") || input.value;
    if (sortSelect) {
      const rawSort = (params.get("sort") || "").trim().toLowerCase();
      if (VALID_SORTS.has(rawSort)) sortSelect.value = rawSort;
    }
    const rawSections = params
      .getAll("section")
      .flatMap(v => String(v || "").split(","))
      .map(v => v.trim())
      .filter(Boolean);
    if (rawSections.length) {
      const boxes = Array.from(form.querySelectorAll('input[name="search-section"]'));
      const valid = new Set(boxes.map(el => el.value));
      const wanted = new Set(rawSections.filter(s => valid.has(s)));
      if (wanted.size > 0) {
        for (const box of boxes) box.checked = wanted.has(box.value);
      }
    }
  }

  async function local(id, query, sections, include, note) {
    try {
      const rows = await archive();
      if (id !== revision) return;
      if (fields) fields.hidden = false;
      if (babblerFields) babblerFields.hidden = true;
      render(id, matches(rows, query, sections, include), query, note);
    } catch (_) {
      if (id !== revision) return;
      try {
        if (!window.searchFallback) throw new Error();
        const found = await window.searchFallback(form.dataset, query, sections);
        if (id !== revision) return;
        if (fields) fields.hidden = true;
        if (babblerFields) babblerFields.hidden = true;
        const quickNote = (note ? note + " " : "") + "(Quick search, titles and text only.)";
        render(id, found, query, quickNote);
      } catch (_) {
        if (id === revision) {
          results.removeAttribute("aria-busy");
          resetActions();
          status.textContent = "Couldn’t load the search index. Try again or browse the archives above.";
        }
      }
    }
  }

  async function tryPagefind(id, query, sections, allSections, extraNote) {
    const found = await window.pagefindSearch(form.dataset, query, sections, allSections);
    if (id !== revision) return;
    if (fields) fields.hidden = true;
    if (babblerFields) babblerFields.hidden = true;
    let note = extraNote || "";
    if (
      !note &&
      form.dataset.fallback === "pagefind" &&
      form.dataset.backend !== "pagefind" &&
      found.length > 0
    ) {
      note = "(offline index)";
    }
    render(id, found, query, note);
  }

  async function search(id, query, sections, allSections, include, comments) {
    status.textContent = "Searching…";
    results.setAttribute("aria-busy", "true");
    resetActions();
    let note = "";
    if (hostedEnabled()) {
      if (Date.now() >= hostedRetryAt) {
        const controller = new AbortController();
        pending = controller;
        try {
          const found = await window.babblerSearch(form.dataset, query, sections, comments, controller.signal);
          if (id !== revision) return;
          if (fields) fields.hidden = true;
          if (babblerFields) babblerFields.hidden = false;
          render(id, found, query);
          return;
        } catch (_) {
          if (id !== revision) return;
          hostedRetryAt = Date.now() + hostedCooldown;
        } finally {
          if (pending === controller) pending = null;
        }
      }
      if (pagefindEnabled()) {
        try {
          const fallbackNote = "(Hosted search is unavailable, so this used the offline index" +
            (comments ? "; comments aren’t included" : "") + ".)";
          await tryPagefind(id, query, sections, allSections, fallbackNote);
          return;
        } catch (_) {
          if (id !== revision) return;
        }
      }
      note = "(Hosted search is unavailable, so this used the local index" +
        (comments ? "; comments aren’t included" : "") + ".)";
    } else if (pagefindEnabled()) {
      try {
        await tryPagefind(id, query, sections, allSections, "");
        return;
      } catch (_) {
        if (id !== revision) return;
        note = "(Pagefind index is unavailable, so this used the local index.)";
      }
    }
    await local(id, query, sections, include, note);
  }

  function queue(delay, shouldSyncUrl = true) {
    clearTimeout(timer);
    if (pending) { pending.abort(); pending = null; }
    const id = ++revision;
    const query = input.value.trim();
    const data = new FormData(form);
    const sections = data.getAll("search-section");
    const allSections = allSectionValues();
    const comments = form.dataset.babblerComments === "true" && (!commentsBox || data.has("search-comments"));
    state = { id, query, note: "", entries: [], visible: 0, totalCount: 0, backendList: null, loadingMore: false };
    results.replaceChildren();
    results.removeAttribute("aria-busy");
    resetActions();
    if (suggestions) suggestions.hidden = query.length >= 2;
    if (shouldSyncUrl) syncUrl(query, sections, allSections);
    if (query.length < 2) { status.textContent = hint; return; }
    if (!sections.length) {
      status.textContent = "Choose a section to search.";
      if (emptyActions) emptyActions.hidden = false;
      return;
    }
    timer = setTimeout(() => search(id, query, sections, allSections, data.getAll("search-include"), comments), delay);
  }

  if (resetButton) {
    resetButton.addEventListener("click", () => {
      input.value = "";
      for (const box of form.querySelectorAll('input[name="search-section"], input[name="search-include"]')) {
        box.checked = true;
      }
      if (commentsBox) commentsBox.checked = true;
      if (sortSelect) sortSelect.value = "relevance";
      queue(0, true);
      input.focus();
    });
  }

  if (loadMoreButton) {
    loadMoreButton.addEventListener("click", async () => {
      if (state.loadingMore) return;
      const id = state.id;
      if (id !== revision) return;
      if (state.backendList && state.backendList.hasMore && typeof state.backendList.loadMore === "function") {
        state.loadingMore = true;
        paintResults();
        try {
          const next = await state.backendList.loadMore(MORE_SIZE);
          if (id !== revision) return;
          if (Array.isArray(next) && next.length) {
            state.entries.push(...next);
          }
          state.visible = state.entries.length;
          state.totalCount = Number.isFinite(state.backendList.totalCount)
            ? state.backendList.totalCount
            : state.entries.length;
        } catch (_) {
          if (id !== revision) return;
        } finally {
          if (id === revision) {
            state.loadingMore = false;
            paintResults();
          }
        }
      } else if (state.visible < state.entries.length) {
        state.visible = Math.min(state.entries.length, state.visible + MORE_SIZE);
        paintResults();
      }
    });
  }

  if (suggestions) {
    suggestions.addEventListener("click", event => {
      const target = event.target;
      const pill = target && typeof target.closest === "function"
        ? target.closest("[data-search-suggest]")
        : null;
      if (!pill) return;
      const topic = (pill.dataset.searchSuggest || pill.textContent || "").trim();
      if (!topic) return;
      input.value = topic;
      queue(0, true);
      input.focus();
    });
  }

  input.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "ArrowDown") {
      const first = results.querySelector("a.search-link, a.search-subresult-link");
      if (first) {
        event.preventDefault();
        first.focus();
      }
    } else if (event.key === "Escape" && input.value) {
      event.preventDefault();
      input.value = "";
      queue(0, true);
    }
  });

  results.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Escape") {
      event.preventDefault();
      try {
        input.focus({ preventScroll: true });
      } catch (_) {
        input.focus();
      }
      if (typeof input.select === "function") input.select();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const links = Array.from(results.querySelectorAll("a.search-link, a.search-subresult-link"));
    if (!links.length) return;
    const active = document.activeElement;
    const idx = links.indexOf(active);
    if (idx < 0) return;
    event.preventDefault();
    if (event.key === "ArrowDown") {
      const next = links[Math.min(links.length - 1, idx + 1)];
      if (next) next.focus();
    } else if (idx === 0) {
      input.focus();
    } else {
      links[idx - 1].focus();
    }
  });

  form.hidden = false;
  input.addEventListener("input", () => queue(150, true));
  form.addEventListener("change", event => {
    if (event.target === input) return;
    if (event.target === sortSelect && state.entries.length > 0 && state.query === input.value.trim()) {
      const data = new FormData(form);
      syncUrl(state.query, data.getAll("search-section"), allSectionValues());
      paintResults();
      return;
    }
    queue(0, true);
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    queue(0, true);
  });
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("pageshow", event => {
      if (event && event.persisted) queue(0, false);
    });
    window.addEventListener("online", () => {
      if (hostedRetryAt > 0) {
        hostedRetryAt = 0;
        if (input.value.trim().length >= 2) queue(0, false);
      }
    });
  }
  restoreUrlState();
  queue(0, false);
})();
