(() => {
  const dialog = document.getElementById("command-palette");
  const input = document.getElementById("command-palette-input");
  const status = document.getElementById("command-palette-status");
  const list = document.getElementById("command-palette-results");
  if (!dialog || !input || !status || !list || typeof dialog.showModal !== "function") return;
  const fullSearchLink = typeof dialog.querySelector === "function"
    ? dialog.querySelector(".command-palette__full-search")
    : null;

  const MAX_RESULTS = 12;
  const HOSTED_TIMEOUT_MS = 4500;
  const UNSAFE_URL_RE = /[\x00-\x1f\x7f\\]/;
  let indexPromise = null;
  let items = [];
  let activeIndex = -1;
  let revision = 0;
  let timer = null;
  let hostedAbort = null;
  let lastTrigger = null;
  let backdropDown = false;

  function singleKeyShortcutsEnabled() {
    try {
      return typeof localStorage === "undefined" || localStorage.getItem("hf-shortcuts") !== "off";
    } catch {
      return true;
    }
  }

  function isDocSearchPresent() {
    return Boolean(document.querySelector(".DocSearch-Button, #docsearch-footer, #docsearch"));
  }

  function isEditableTarget(el) {
    if (!el) return false;
    if (el.isContentEditable) return true;
    return Boolean(
      el.closest &&
      el.closest("input, textarea, select, [contenteditable], [role=textbox], [role=searchbox], [role=combobox]")
    );
  }

  function safeLocalUrl(raw) {
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (!trimmed || trimmed.startsWith("//") || UNSAFE_URL_RE.test(trimmed)) return "";
    try {
      const parsed = new URL(trimmed, location.origin);
      if (parsed.origin !== location.origin || !/^https?:$/.test(parsed.protocol) || parsed.username || parsed.password) {
        return "";
      }
      const rebuilt = new URL(location.origin);
      rebuilt.pathname = parsed.pathname;
      rebuilt.search = parsed.search;
      rebuilt.hash = parsed.hash;
      return rebuilt.href;
    } catch {
      return "";
    }
  }

  function safeHostedUrl(query) {
    const rawHost = (dialog.dataset.babblerHost || "").trim();
    const siteID = (dialog.dataset.babblerSite || "").trim();
    if (!rawHost || !/^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/.test(siteID)) return null;
    try {
      const base = new URL(rawHost);
      if (base.protocol !== "https:" || !base.hostname || base.username || base.password) return null;
      const path = base.pathname.replace(/\/+$/, "") + "/api/sites/" + encodeURIComponent(siteID) + "/search";
      const url = new URL(path, base.origin);
      url.searchParams.set("q", query);
      url.searchParams.set("per_page", String(MAX_RESULTS));
      url.searchParams.set("include_comments", dialog.dataset.babblerComments === "true" ? "true" : "false");
      return url.href;
    } catch {
      return null;
    }
  }

  function trustedOrigins() {
    const set = new Set([location.origin]);
    const raw = (dialog.dataset.babblerOrigin || "").trim();
    if (raw) {
      try {
        const u = new URL(raw);
        if (/^https?:$/.test(u.protocol) && u.hostname && !u.username && !u.password) set.add(u.origin);
      } catch {
        // Ignore invalid origin.
      }
    }
    return set;
  }

  function normalizeHostedLink(raw, origins) {
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (!trimmed || trimmed.startsWith("//") || UNSAFE_URL_RE.test(trimmed)) return "";
    try {
      const u = new URL(trimmed, location.href);
      if (!/^https?:$/.test(u.protocol) || !u.hostname || u.username || u.password) return "";
      if (!origins.has(u.origin)) return "";
      const local = new URL(location.origin);
      local.pathname = u.pathname;
      local.search = u.search;
      local.hash = u.hash;
      return local.href;
    } catch {
      return "";
    }
  }

  function loadIndex() {
    if (!indexPromise) {
      const url = safeLocalUrl(dialog.dataset.index);
      if (!url) return Promise.reject(new Error("Missing index"));
      indexPromise = fetch(url, { credentials: "same-origin" })
        .then(res => {
          if (!res.ok) throw new Error(String(res.status));
          return res.json();
        })
        .then(rows => (Array.isArray(rows) ? rows : []).map(row => ({
          ...row,
          titleKey: String(row.title || "").toLowerCase(),
          tagsKey: Array.isArray(row.tags) ? row.tags.join(" ").toLowerCase() : "",
          catsKey: Array.isArray(row.categories) ? row.categories.join(" ").toLowerCase() : "",
          textKey: String(row.contents || "").toLowerCase()
        })))
        .catch(err => {
          indexPromise = null;
          throw err;
        });
    }
    return indexPromise;
  }

  function fullSearchHref(query) {
    const base = safeLocalUrl(dialog.dataset.searchUrl);
    if (!base) return "";
    if (!query) return base;
    try {
      const url = new URL(base);
      url.searchParams.set("q", query);
      return url.href;
    } catch {
      return base;
    }
  }

  function syncFullSearchLink(query) {
    if (!fullSearchLink) return;
    const href = fullSearchHref(query);
    if (href) fullSearchLink.setAttribute("href", href);
  }

  function highlight(node, value, query) {
    const text = String(value || "");
    if (!query) {
      node.textContent = text;
      return;
    }
    const terms = Array.from(new Set(query.trim().split(/\s+/).filter(Boolean)))
      .slice(0, 16)
      .sort((a, b) => b.length - a.length)
      .map(term => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    if (!terms.length) {
      node.textContent = text;
      return;
    }
    const pattern = new RegExp(terms.join("|"), "gi");
    let cursor = 0;
    let match;
    while ((match = pattern.exec(text)) !== null) {
      if (match.index > cursor) node.append(text.slice(cursor, match.index));
      const mark = document.createElement("mark");
      mark.textContent = match[0];
      node.appendChild(mark);
      cursor = match.index + match[0].length;
    }
    if (cursor === 0) {
      node.textContent = text;
      return;
    }
    if (cursor < text.length) node.append(text.slice(cursor));
  }

  function jumpToElement(target, { openDetails = false, focusSelector = "" } = {}) {
    lastTrigger = null;
    if (dialog.open) dialog.close();
    if (openDetails && "open" in target) target.open = true;
    const reduce =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (typeof target.scrollIntoView === "function") {
      target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    }
    const focusTarget =
      (focusSelector && typeof target.querySelector === "function" && target.querySelector(focusSelector)) || target;
    if (focusTarget && typeof focusTarget.focus === "function") {
      try {
        focusTarget.focus({ preventScroll: true });
      } catch {
        focusTarget.focus();
      }
    }
  }

  function cleanHeadingText(raw) {
    return String(raw || "")
      .replace(/[\s\u00a0]+/g, " ")
      .replace(/\s*[#¶§]\s*$/, "")
      .trim();
  }

  function jumpToHeading(id) {
    if (!id) return;
    const target = document.getElementById(id);
    if (!target) return;
    if (typeof target.hasAttribute === "function" && !target.hasAttribute("tabindex") && typeof target.setAttribute === "function") {
      target.setAttribute("tabindex", "-1");
    }
    try {
      if (typeof history !== "undefined" && typeof history.replaceState === "function") {
        history.replaceState(null, "", "#" + encodeURIComponent(id));
      }
    } catch {
      // Ignore restricted history contexts.
    }
    jumpToElement(target);
  }

  function collectPageHeadings() {
    const out = [];
    const seen = new Set();
    const addHeading = (id, rawLabel) => {
      if (!id || seen.has(id) || out.length >= 40) return;
      const target = document.getElementById(id);
      if (!target) return;
      const label = cleanHeadingText(rawLabel || target.textContent);
      if (!label) return;
      seen.add(id);
      out.push({
        kind: "heading",
        id,
        title: label,
        meta: "On this page",
        keywords: label.toLowerCase() + " " + id.toLowerCase().replace(/[-_]+/g, " "),
        run: () => jumpToHeading(id)
      });
    };

    const tocLinks = document.querySelectorAll('#toc a[href^="#"]');
    if (tocLinks && tocLinks.length) {
      for (const link of tocLinks) {
        const rawHref = typeof link.getAttribute === "function" ? String(link.getAttribute("href") || "") : "";
        if (!rawHref.startsWith("#") || rawHref.length < 2) continue;
        let id = rawHref.slice(1);
        try {
          id = decodeURIComponent(id);
        } catch {
          // Keep raw fragment id.
        }
        addHeading(id, link.textContent);
      }
    }

    if (!out.length) {
      for (const heading of document.querySelectorAll(".post-content h2[id], .post-content h3[id], .post-content h4[id]")) {
        const id = heading.id || (typeof heading.getAttribute === "function" ? heading.getAttribute("id") : "");
        addHeading(id, heading.textContent);
      }
    }
    return out;
  }

  function filterHeadings(headings, query, limit) {
    if (!query) return headings.slice(0, limit);
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return headings.slice(0, limit);
    return headings.filter(item => words.every(w => item.keywords.includes(w))).slice(0, limit);
  }

  function buildCommands() {
    const cmds = [];
    const themeBtn = document.getElementById("toggleTheme");
    if (themeBtn) {
      cmds.push({
        kind: "command",
        title: "Toggle color theme",
        meta: "Shortcut: t",
        keywords: "theme dark light mode appearance toggle",
        run: () => themeBtn.click()
      });
    }
    const sembrBtn = document.querySelector(".sembr-toggle, [data-sembr-toggle]");
    if (sembrBtn) {
      cmds.push({
        kind: "command",
        title: "Toggle one sentence per line",
        meta: "Shortcut: s",
        keywords: "sembr snapper semantic line breaks reading mode toggle",
        run: () => sembrBtn.click()
      });
    }
    const toc = document.getElementById("toc");
    if (toc) {
      cmds.push({
        kind: "command",
        title: "Jump to table of contents",
        meta: "Navigate",
        keywords: "toc table of contents outline headings sections jump",
        run: () => jumpToElement(toc, { openDetails: true, focusSelector: "summary" })
      });
    }
    const codePanel = document.getElementById("article-code");
    if (codePanel) {
      cmds.push({
        kind: "command",
        title: "Jump to source code",
        meta: "Navigate",
        keywords: "code source repository git checkout commit article-code jump",
        run: () => jumpToElement(codePanel)
      });
    }
    const citeBox = document.querySelector(".cite-this-page");
    if (citeBox) {
      cmds.push({
        kind: "command",
        title: "Cite this page (BibTeX)",
        meta: "Action",
        keywords: "cite citation bibtex reference quote academic",
        run: () => jumpToElement(citeBox, { openDetails: true, focusSelector: "summary" })
      });
    }
    const commentsBox = document.getElementById("ttech-comments") || document.getElementById("comments");
    if (commentsBox) {
      cmds.push({
        kind: "command",
        title: "Jump to discussion",
        meta: "Navigate",
        keywords: "comments discussion replies babbler feedback jump",
        run: () => {
          if (typeof commentsBox.hasAttribute === "function" && !commentsBox.hasAttribute("tabindex") && typeof commentsBox.setAttribute === "function") {
            commentsBox.setAttribute("tabindex", "-1");
          }
          jumpToElement(commentsBox);
        }
      });
    }
    const nextSeries = document.querySelector('.series-position a[rel="next"]');
    if (nextSeries && typeof nextSeries.getAttribute === "function") {
      const nextHref = safeLocalUrl(nextSeries.getAttribute("href"));
      if (nextHref) {
        const nextLabel = cleanHeadingText(nextSeries.getAttribute("title") || nextSeries.textContent) || "Next part";
        cmds.push({
          kind: "nav",
          title: "Next in series: " + nextLabel,
          meta: "Series",
          href: nextHref,
          keywords: "next series part continue " + nextLabel.toLowerCase()
        });
      }
    }
    const prevSeries = document.querySelector('.series-position a[rel="prev"]');
    if (prevSeries && typeof prevSeries.getAttribute === "function") {
      const prevHref = safeLocalUrl(prevSeries.getAttribute("href"));
      if (prevHref) {
        const prevLabel = cleanHeadingText(prevSeries.getAttribute("title") || prevSeries.textContent) || "Previous part";
        cmds.push({
          kind: "nav",
          title: "Previous in series: " + prevLabel,
          meta: "Series",
          href: prevHref,
          keywords: "previous prev series part back " + prevLabel.toLowerCase()
        });
      }
    }
    if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      cmds.push({
        kind: "command",
        title: "Copy page URL",
        meta: "Action",
        keywords: "copy url link share clipboard permalink",
        run: () => {
          status.textContent = "Copying page URL…";
          Promise.resolve(navigator.clipboard.writeText(location.href)).then(
            () => { status.textContent = "Copied page URL to clipboard."; },
            () => { status.textContent = "Could not copy page URL."; }
          );
          return true;
        }
      });
    }
    if (typeof window !== "undefined" && typeof window.print === "function") {
      cmds.push({
        kind: "command",
        title: "Print or save as PDF",
        meta: "Action",
        keywords: "print pdf save export paper",
        run: () => {
          if (dialog.open) dialog.close();
          window.print();
        }
      });
    }
    if (document.getElementById("keyboard-shortcuts-dialog")) {
      cmds.push({
        kind: "command",
        title: "Keyboard shortcuts",
        meta: "Shortcut: ?",
        keywords: "help keys shortcuts hotkeys",
        run: () => {
          lastTrigger = null;
          dialog.close();
          document.dispatchEvent(new CustomEvent("shortcuts:open"));
        }
      });
    }
    const seenUrls = new Set();
    const homeHref = safeLocalUrl(dialog.dataset.homeUrl);
    if (homeHref) {
      seenUrls.add(homeHref);
      cmds.push({ kind: "nav", title: "Home", meta: "Navigate", href: homeHref, keywords: "home index start" });
    }
    for (const a of document.querySelectorAll("header .menu a[href]")) {
      const href = safeLocalUrl(a.getAttribute("href"));
      const text = (a.textContent || "").trim();
      if (!href || !text || seenUrls.has(href)) continue;
      seenUrls.add(href);
      cmds.push({ kind: "nav", title: text, meta: "Navigate", href, keywords: text.toLowerCase() + " navigate page" });
    }
    const searchHref = safeLocalUrl(dialog.dataset.searchUrl);
    if (searchHref && !seenUrls.has(searchHref)) {
      cmds.push({ kind: "nav", title: "Full search page", meta: "Search", href: searchHref, keywords: "full search filter" });
    }
    return cmds;
  }

  function filterCommands(commands, query) {
    if (!query) return commands.slice(0, 5);
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return commands.filter(cmd => {
      const hay = (cmd.title + " " + (cmd.keywords || "")).toLowerCase();
      return words.every(w => hay.includes(w));
    }).slice(0, 4);
  }

  function searchLocal(rows, query) {
    if (!query) {
      return rows.slice(0, 6).map(row => ({
        kind: "post",
        title: row.title || row.link,
        meta: [row.section, row.date, row.readingTime ? row.readingTime + " min" : ""].filter(Boolean).join(" · "),
        snippet: row.snippet || "",
        href: safeLocalUrl(row.link)
      })).filter(x => x.href);
    }

    const qLower = query.toLowerCase();
    const words = qLower.split(/\s+/).filter(Boolean);
    const scored = [];
    for (const row of rows) {
      const topics = row.tagsKey + " " + row.catsKey;
      let score = 0;
      for (const w of words) {
        const weight = row.titleKey.includes(w) ? 5 : topics.includes(w) ? 3 : row.textKey.includes(w) ? 1 : 0;
        if (!weight) { score = 0; break; }
        score += weight;
      }
      if (!score) continue;
      if (row.titleKey.includes(qLower)) score += 6;
      const href = safeLocalUrl(row.link);
      if (!href) continue;
      scored.push({
        score,
        item: {
          kind: "post",
          title: row.title || row.link,
          meta: [row.section, row.date, row.readingTime ? row.readingTime + " min" : ""].filter(Boolean).join(" · "),
          snippet: row.snippet || "",
          href
        }
      });
    }
    return scored.sort((a, b) => b.score - a.score).slice(0, MAX_RESULTS).map(s => s.item);
  }

  async function searchHosted(query, signal) {
    const url = safeHostedUrl(query);
    if (!url) throw new Error("unconfigured");
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), HOSTED_TIMEOUT_MS);
    const onAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener("abort", onAbort, { once: true });
    }
    try {
      const res = await fetch(url, {
        method: "GET",
        headers: { Accept: "application/json" },
        credentials: "omit",
        mode: "cors",
        signal: controller.signal
      });
      if (!res.ok) throw new Error("http-" + res.status);
      const data = await res.json();
      if (!data || !Array.isArray(data.hits)) throw new Error("bad-response");
      const origins = trustedOrigins();
      const out = [];
      for (const hit of data.hits.slice(0, MAX_RESULTS)) {
        if (!hit || typeof hit !== "object") continue;
        const href = normalizeHostedLink(hit.url, origins);
        if (!href) continue;
        out.push({
          kind: "post",
          title: String(hit.title || href),
          meta: typeof hit.section === "string" ? hit.section : "",
          snippet: typeof hit.snippet === "string" ? hit.snippet : "",
          href
        });
      }
      return out;
    } finally {
      clearTimeout(tid);
      if (signal) signal.removeEventListener("abort", onAbort);
    }
  }

  function setActive(index) {
    if (!items.length) {
      activeIndex = -1;
      input.removeAttribute("aria-activedescendant");
      return;
    }
    activeIndex = ((index % items.length) + items.length) % items.length;
    const nodes = list.children;
    for (let i = 0; i < nodes.length; i++) {
      const selected = i === activeIndex;
      nodes[i].setAttribute("aria-selected", selected ? "true" : "false");
      nodes[i].classList.toggle("is-active", selected);
    }
    const activeEl = nodes[activeIndex];
    if (activeEl) {
      input.setAttribute("aria-activedescendant", activeEl.id);
      activeEl.scrollIntoView({ block: "nearest" });
    }
  }

  function activate(item) {
    if (!item) return;
    if (typeof item.run === "function") {
      const keepOpen = item.run() === true;
      if (!keepOpen && dialog.open) dialog.close();
      return;
    }
    if (item.href) {
      dialog.close();
      location.assign(item.href);
    }
  }

  function appendFullSearchAction(listItems, query) {
    if (query.length < 2) return listItems;
    const href = fullSearchHref(query);
    if (!href) return listItems;
    return [
      ...listItems,
      {
        kind: "search",
        title: "Search full archive for “" + query + "”",
        meta: "Full search",
        href,
        noHighlight: true
      }
    ];
  }

  function render(nextItems, statusText, query = "") {
    items = nextItems;
    const frag = document.createDocumentFragment();
    nextItems.forEach((item, idx) => {
      const li = document.createElement("li");
      li.id = "command-palette-opt-" + idx;
      li.className = "command-palette__item command-palette__item--" + item.kind;
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", "false");

      const row = document.createElement("div");
      row.className = "command-palette__row";

      const title = document.createElement("span");
      title.className = "command-palette__title";
      if (item.noHighlight) title.textContent = item.title;
      else highlight(title, item.title, query);
      row.appendChild(title);

      if (item.meta) {
        const meta = document.createElement("span");
        meta.className = "command-palette__meta";
        meta.textContent = item.meta;
        row.appendChild(meta);
      }
      li.appendChild(row);

      if (item.snippet) {
        const snip = document.createElement("p");
        snip.className = "command-palette__snippet";
        if (item.noHighlight) snip.textContent = item.snippet;
        else highlight(snip, item.snippet, query);
        li.appendChild(snip);
      }

      li.addEventListener("pointermove", () => {
        if (activeIndex !== idx) setActive(idx);
      });
      li.addEventListener("click", event => {
        event.preventDefault();
        activate(item);
      });
      frag.appendChild(li);
    });

    list.replaceChildren(frag);
    status.textContent = statusText;
    input.setAttribute("aria-expanded", nextItems.length ? "true" : "false");
    setActive(nextItems.length ? 0 : -1);
  }

  function mergeResults(posts, commands, query, pageHeadings = []) {
    if (!query) return [...commands, ...posts];
    const qLower = query.toLowerCase();
    const words = qLower.split(/\s+/).filter(Boolean);
    const titlePosts = [];
    const bodyPosts = [];
    for (const post of posts) {
      const t = String(post.title || "").toLowerCase();
      if (t.includes(qLower) || words.every(w => t.includes(w))) titlePosts.push(post);
      else bodyPosts.push(post);
    }
    const strongCmds = [];
    const otherCmds = [];
    for (const cmd of commands) {
      const t = String(cmd.title || "").toLowerCase();
      if (cmd.kind === "command" && (t.includes(qLower) || words.every(w => t.includes(w)))) {
        strongCmds.push(cmd);
      } else {
        otherCmds.push(cmd);
      }
    }
    return [...titlePosts, ...strongCmds, ...pageHeadings, ...bodyPosts, ...otherCmds];
  }

  async function updateResults() {
    const id = ++revision;
    if (hostedAbort) {
      hostedAbort.abort();
      hostedAbort = null;
    }
    const query = input.value.trim();

    if (query.startsWith("#")) {
      const headingQuery = query.slice(1).trim();
      syncFullSearchLink(headingQuery);
      const headings = collectPageHeadings();
      const matched = filterHeadings(headings, headingQuery, MAX_RESULTS);
      const msg = !headings.length
        ? "No sections on this page."
        : !headingQuery
          ? headings.length + (headings.length === 1 ? " section on this page" : " sections on this page")
          : matched.length
            ? matched.length + (matched.length === 1 ? " section" : " sections") + " on this page"
            : "No sections match “" + headingQuery + "”.";
      render(matched, msg, headingQuery);
      return;
    }

    syncFullSearchLink(query);
    const commands = filterCommands(buildCommands(), query);
    const pageHeadings = query.length >= 2 ? filterHeadings(collectPageHeadings(), query, 3) : [];

    if (query.length >= 2 && dialog.dataset.backend === "babbler") {
      status.textContent = "Searching…";
      const controller = new AbortController();
      hostedAbort = controller;
      try {
        const hosted = await searchHosted(query, controller.signal);
        if (id !== revision) return;
        const baseMerged = mergeResults(hosted, commands, query, pageHeadings);
        const withFull = appendFullSearchAction(baseMerged, query);
        const msg = baseMerged.length
          ? baseMerged.length + (baseMerged.length === 1 ? " result" : " results")
          : withFull.length
            ? "No direct matches for “" + query + "” — press Enter for full search"
            : "No matches for “" + query + "”.";
        render(withFull, msg, query);
        return;
      } catch {
        if (id !== revision) return;
      } finally {
        if (hostedAbort === controller) hostedAbort = null;
      }
    }

    try {
      const rows = await loadIndex();
      if (id !== revision) return;
      const posts = searchLocal(rows, query);
      const baseMerged = mergeResults(posts, commands, query, pageHeadings);
      const withFull = query ? appendFullSearchAction(baseMerged, query) : baseMerged;
      const msg = !query
        ? "Quick commands and recent posts"
        : baseMerged.length
          ? baseMerged.length + (baseMerged.length === 1 ? " match" : " matches")
          : withFull.length
            ? "No direct matches for “" + query + "” — press Enter for full search"
            : "No matches for “" + query + "”.";
      render(withFull, msg, query);
    } catch {
      if (id !== revision) return;
      const fallbackItems = [...pageHeadings, ...commands];
      const withFull = query ? appendFullSearchAction(fallbackItems, query) : fallbackItems;
      render(withFull, withFull.length ? "Quick commands (search index unavailable)" : "Search index unavailable.", query);
    }
  }

  function isPlainClick(event) {
    return (
      !event.defaultPrevented &&
      (event.button === undefined || event.button === 0) &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey &&
      !event.altKey
    );
  }

  function findVisiblePageSearch() {
    const pageSearch = document.getElementById("search-query");
    if (!pageSearch) return null;
    if (typeof pageSearch.closest === "function" && pageSearch.closest("[hidden]")) return null;
    return pageSearch;
  }

  function openPalette() {
    if (dialog.open) return;
    const active = document.activeElement;
    lastTrigger = active && typeof active.focus === "function" ? active : null;
    dialog.showModal();
    input.focus();
    if (typeof input.select === "function") input.select();
    updateResults();
  }

  function closePalette() {
    if (dialog.open) dialog.close();
  }

  for (const btn of document.querySelectorAll("[data-command-palette-open], [data-command-palette-trigger]")) {
    btn.hidden = false;
    btn.addEventListener("click", event => {
      if (!isPlainClick(event)) return;
      event.preventDefault();
      const pageSearch = findVisiblePageSearch();
      if (pageSearch && btn.tagName && btn.tagName.toLowerCase() === "a") {
        pageSearch.focus();
        return;
      }
      openPalette();
    });
  }

  for (const btn of dialog.querySelectorAll("[data-dialog-close]")) {
    btn.addEventListener("click", closePalette);
  }

  dialog.addEventListener("pointerdown", event => {
    backdropDown = event.target === dialog;
  });

  dialog.addEventListener("click", event => {
    if (event.target === dialog && backdropDown) closePalette();
    backdropDown = false;
  });

  // Prevent Ctrl/Cmd+K and bare "/" from reaching external window keydown listeners (e.g. DocSearch) while open.
  dialog.addEventListener("keydown", event => {
    const key = String(event.key || "");
    const isCtrlCmdK = (event.ctrlKey || event.metaKey) && key.toLowerCase() === "k";
    const isSlash = key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey;
    if (isCtrlCmdK) {
      event.preventDefault();
      event.stopPropagation();
    } else if (isSlash) {
      if (!isEditableTarget(event.target)) event.preventDefault();
      event.stopPropagation();
    }
  });

  window.addEventListener("keydown", event => {
    if (!dialog.open) return;
    const key = String(event.key || "");
    const isCtrlCmdK = (event.ctrlKey || event.metaKey) && key.toLowerCase() === "k";
    const isSlash = key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey;
    if (isCtrlCmdK || (isSlash && !isEditableTarget(event.target))) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);

  dialog.addEventListener("close", () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (hostedAbort) {
      hostedAbort.abort();
      hostedAbort = null;
    }
    input.setAttribute("aria-expanded", "false");
    if (lastTrigger && lastTrigger.isConnected) {
      lastTrigger.focus({ preventScroll: true });
    }
    lastTrigger = null;
  });

  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      updateResults();
    }, 100);
  });

  input.addEventListener("keydown", event => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive(activeIndex + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive(activeIndex - 1);
    } else if (event.key === "PageDown" && items.length) {
      event.preventDefault();
      setActive(Math.min(items.length - 1, Math.max(0, activeIndex) + 5));
    } else if (event.key === "PageUp" && items.length) {
      event.preventDefault();
      setActive(Math.max(0, activeIndex - 5));
    } else if (event.key === "Home" && items.length) {
      event.preventDefault();
      setActive(0);
    } else if (event.key === "End" && items.length) {
      event.preventDefault();
      setActive(items.length - 1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (timer) {
        clearTimeout(timer);
        timer = null;
        updateResults().then(() => {
          if (dialog.open && activeIndex >= 0 && items[activeIndex]) {
            activate(items[activeIndex]);
          }
        });
      } else if (activeIndex >= 0 && items[activeIndex]) {
        activate(items[activeIndex]);
      }
    }
  });

  document.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey) return;
    if (isDocSearchPresent()) return;
    if (document.querySelector("dialog[open], .DocSearch-Modal")) return;
    if (isEditableTarget(event.target)) return;
    const key = String(event.key || "");
    const shortcut = (event.ctrlKey || event.metaKey) && key.toLowerCase() === "k";
    const slash =
      key === "/" &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      singleKeyShortcutsEnabled();
    if (!shortcut && !slash) return;
    event.preventDefault();
    const pageSearch = findVisiblePageSearch();
    if (pageSearch) {
      pageSearch.focus();
      return;
    }
    openPalette();
  });
})();
