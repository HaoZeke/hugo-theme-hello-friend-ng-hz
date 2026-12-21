(() => {
  const form = document.querySelector("form.search-container");
  const input = document.getElementById("search-query");
  const status = document.getElementById("search-status");
  const results = document.getElementById("search-results");
  if (!form || !input || !status || !results) return;
  const fields = document.getElementById("search-taxonomies");
  const babblerFields = document.getElementById("search-babbler-options");
  const commentsBox = document.getElementById("search-comments");
  const params = new URLSearchParams(location.search);
  const hint = "Type at least two characters.";
  const hostedCooldown = 30000;
  let index;
  let revision = 0;
  let timer;
  let pending = null;
  let hostedRetryAt = 0;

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
        textKey: (row.contents || "").toLowerCase(),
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
      const from = Math.max(0, offset - 68);
      const end = from + 205;
      const snippet = offset < 0 ? row.snippet :
        (from ? "…" : "") + row.contents.slice(from, end) + (end < row.contents.length ? "…" : "");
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

  function render(found, query) {
    const list = document.createDocumentFragment();
    for (const { row, snippet } of found) {
      const href = localPath(row.link);
      if (!href) continue;
      const item = add(list, "li", row.isComment ? "search-item search-item--comment" : "search-item");
      const title = add(item, "a", "search-link");
      title.href = href;
      highlight(title, row.title, query);
      if (row.isComment) {
        const meta = add(item, "div", "search-meta");
        add(meta, "span", "search-badge", "Comment by " + (row.author || "Anonymous"));
        if (row.date) meta.append(" · " + row.date);
      } else {
        const meta = [row.section, row.date, row.readingTime && row.readingTime + " min"];
        add(item, "div", "search-meta", meta.filter(Boolean).join(" · "));
      }
      if (snippet) highlight(add(item, "p", "search-result-blurb"), snippet, query);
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
    const n = results.childElementCount;
    status.textContent = n ? n + (n === 1 ? " result" : " results") : "No matches for “" + query + "”.";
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

  async function local(id, query, sections, include, note) {
    try {
      const rows = await archive();
      if (id !== revision) return;
      if (fields) fields.hidden = false;
      if (babblerFields) babblerFields.hidden = true;
      render(matches(rows, query, sections, include), query);
      if (note) status.textContent += " " + note;
    } catch (_) {
      if (id !== revision) return;
      try {
        if (!window.searchFallback) throw new Error();
        const found = await window.searchFallback(form.dataset, query, sections);
        if (id !== revision) return;
        if (fields) fields.hidden = true;
        if (babblerFields) babblerFields.hidden = true;
        render(found, query);
        if (note) status.textContent += " " + note;
        status.textContent += " (Quick search, titles and text only.)";
      } catch (_) {
        if (id === revision) status.textContent = "Couldn’t load the search index. Try again or browse the archives above.";
      }
    }
  }

  async function tryPagefind(id, query, sections, allSections, extraNote) {
    const found = await window.pagefindSearch(form.dataset, query, sections, allSections);
    if (id !== revision) return;
    if (fields) fields.hidden = true;
    if (babblerFields) babblerFields.hidden = true;
    render(found, query);
    if (extraNote) {
      status.textContent += " " + extraNote;
    } else if (
      form.dataset.fallback === "pagefind" &&
      form.dataset.backend !== "pagefind" &&
      results.childElementCount > 0
    ) {
      status.textContent += " (offline index)";
    }
  }

  async function search(id, query, sections, allSections, include, comments) {
    status.textContent = "Searching…";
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
          render(found, query);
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

  function queue(delay) {
    clearTimeout(timer);
    if (pending) { pending.abort(); pending = null; }
    const id = ++revision;
    const query = input.value.trim();
    const data = new FormData(form);
    const sections = data.getAll("search-section");
    const allSections = allSectionValues();
    const comments = form.dataset.babblerComments === "true" && (!commentsBox || data.has("search-comments"));
    results.replaceChildren();
    if (query.length < 2) { status.textContent = hint; return; }
    if (!sections.length) { status.textContent = "Choose a section to search."; return; }
    timer = setTimeout(() => search(id, query, sections, allSections, data.getAll("search-include"), comments), delay);
  }

  form.hidden = false;
  input.addEventListener("input", () => queue(150));
  form.addEventListener("change", event => { if (event.target !== input) queue(0); });
  form.addEventListener("submit", event => {
    event.preventDefault();
    const url = new URL(location.href);
    url.searchParams.delete("search-query");
    url.searchParams.set("q", input.value.trim());
    history.replaceState(null, "", url);
    queue(0);
  });
  input.value = params.get("q") || params.get("search-query") || input.value;
  queue(0);
})();
