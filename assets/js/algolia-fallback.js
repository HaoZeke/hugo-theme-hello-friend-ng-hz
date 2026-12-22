// Zero-dependency search fallback for archive-search.js.
// Tries Algolia REST API when configured; falls back to the local /index.json index.
(() => {
  if (typeof window.searchFallback === "function") return;

  const ALGOLIA_TIMEOUT_MS = 8000;
  const indexCache = new Map();

  function safeLocalUrl(value) {
    const raw = typeof value === "string" ? value.trim() : "";
    if (!raw) return null;
    try {
      const url = new URL(raw, location.origin);
      if (url.origin === location.origin && /^https?:$/.test(url.protocol) && !url.username && !url.password) {
        return url;
      }
    } catch (_) {
      return null;
    }
    return null;
  }

  function normalizeRows(rows) {
    return (Array.isArray(rows) ? rows : []).map(row => ({
      ...row,
      titleKey: (row.title || "").toLowerCase(),
      textKey: (row.contents || row.snippet || "").toLowerCase(),
      tagsKey: (Array.isArray(row.tags) ? row.tags : []).join(" ").toLowerCase(),
      categoriesKey: (Array.isArray(row.categories) ? row.categories : []).join(" ").toLowerCase()
    }));
  }

  function abortError() {
    try {
      return new DOMException("The operation was aborted.", "AbortError");
    } catch (_) {
      const err = new Error("The operation was aborted.");
      err.name = "AbortError";
      return err;
    }
  }

  function fetchLocalIndex(indexPath, signal) {
    if (signal && signal.aborted) return Promise.reject(abortError());
    const parsed = safeLocalUrl(indexPath || "/index.json");
    if (!parsed) return Promise.reject(new Error("Invalid search index URL"));
    const target = parsed.href;
    if (!indexCache.has(target)) {
      const promise = fetch(target, signal ? { signal } : undefined)
        .then(response => {
          if (!response.ok) throw new Error(String(response.status));
          return response.json();
        })
        .then(normalizeRows)
        .catch(error => {
          indexCache.delete(target);
          throw error;
        });
      indexCache.set(target, promise);
    }
    const cached = indexCache.get(target);
    if (!signal || typeof signal.addEventListener !== "function") return cached;
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(abortError());
        return;
      }
      const onAbort = () => reject(abortError());
      signal.addEventListener("abort", onAbort, { once: true });
      cached.then(
        value => {
          signal.removeEventListener("abort", onAbort);
          resolve(value);
        },
        err => {
          signal.removeEventListener("abort", onAbort);
          reject(err);
        }
      );
    });
  }

  async function searchAlgoliaRest(options, query, sections) {
    const app = (options && options.app ? String(options.app) : "").trim();
    const key = (options && options.key ? String(options.key) : "").trim();
    const name = (options && options.name ? String(options.name) : "").trim();
    if (!app || !key || !name || !/^[A-Za-z0-9_-]+$/.test(app)) {
      throw new Error("Algolia is not configured");
    }
    const outerSignal = options && options.signal;
    if (outerSignal && outerSignal.aborted) throw abortError();
    const endpoint =
      "https://" +
      encodeURIComponent(app.toLowerCase()) +
      "-dsn.algolia.net/1/indexes/" +
      encodeURIComponent(name) +
      "/query";
    const controller = new AbortController();
    const onOuterAbort = () => controller.abort();
    if (outerSignal && typeof outerSignal.addEventListener === "function") {
      outerSignal.addEventListener("abort", onOuterAbort, { once: true });
    }
    const timer = setTimeout(() => controller.abort(), ALGOLIA_TIMEOUT_MS);
    let payload;
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "X-Algolia-Application-Id": app,
          "X-Algolia-API-Key": key
        },
        body: JSON.stringify({
          query,
          hitsPerPage: 50,
          attributesToRetrieve: ["url", "url_without_anchor", "hierarchy", "content"]
        })
      });
      if (!response.ok) throw new Error(String(response.status));
      payload = await response.json();
    } finally {
      clearTimeout(timer);
      if (outerSignal && typeof outerSignal.removeEventListener === "function") {
        outerSignal.removeEventListener("abort", onOuterAbort);
      }
    }
    const hits = Array.isArray(payload && payload.hits) ? payload.hits : [];
    const sectionSet = new Set(Array.isArray(sections) ? sections : []);
    const pages = new Map();
    for (const hit of hits) {
      const url = safeLocalUrl(hit.url_without_anchor || hit.url || "");
      if (!url) continue;
      const parts = url.pathname.split("/").filter(Boolean);
      const section = parts.find(seg => sectionSet.has(seg)) || parts[0] || "";
      if ((sectionSet.size && !sectionSet.has(section)) || pages.has(url.pathname)) continue;
      const headings = hit.hierarchy || {};
      pages.set(url.pathname, {
        row: {
          link: url.href,
          section,
          title: headings.lvl1 || headings.lvl0 || url.pathname
        },
        snippet: String(hit.content || "").slice(0, 205)
      });
    }
    return Array.from(pages.values());
  }

  function matchLocal(rows, query, sections, options) {
    const queryLower = query.trim().toLowerCase();
    const words = queryLower.split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const sectionSet = new Set(Array.isArray(sections) ? sections : []);
    const includeTags = !options || options.includeTags !== false;
    const includeCategories = !options || options.includeCategories !== false;
    const found = [];
    for (const row of rows) {
      if (sectionSet.size && !sectionSet.has(row.section)) continue;
      const topicParts = [];
      if (includeTags && row.tagsKey) topicParts.push(row.tagsKey);
      if (includeCategories && row.categoriesKey) topicParts.push(row.categoriesKey);
      const topics = topicParts.join(" ");
      let score = 0;
      let offset = -1;
      for (const word of words) {
        const pos = row.textKey.indexOf(word);
        const weight = row.titleKey.includes(word) ? 4 : topics.includes(word) ? 2 : pos >= 0 ? 1 : 0;
        if (!weight) {
          score = 0;
          break;
        }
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
      const body = row.contents || row.snippet || "";
      const from = Math.max(0, offset - 68);
      const end = from + 205;
      const snippet =
        offset < 0
          ? row.snippet || ""
          : (from ? "…" : "") + body.slice(from, end) + (end < body.length ? "…" : "");
      found.push({ row, score, snippet });
    }
    return found.sort((a, b) => b.score - a.score);
  }

  async function searchLocalFallback(options, query, sections) {
    const candidates = options && options.index ? [options.index] : ["/index.json"];
    const signal = options && options.signal;
    let lastError;
    for (const candidate of candidates) {
      try {
        const rows = await fetchLocalIndex(candidate, signal);
        return matchLocal(rows, query, sections, options);
      } catch (err) {
        if (signal && signal.aborted) throw err;
        lastError = err;
      }
    }
    throw lastError || new Error("Search index unavailable");
  }

  window.searchFallback = async (options, query, sections) => {
    const cleaned = String(query || "").trim();
    if (!cleaned) return [];
    const signal = options && options.signal;
    if (signal && signal.aborted) throw abortError();
    if (options && options.app && options.key && options.name) {
      try {
        return await searchAlgoliaRest(options, cleaned, sections);
      } catch (err) {
        if (signal && signal.aborted) throw err;
        // Fall through to local JSON index search.
      }
    }
    return searchLocalFallback(options || {}, cleaned, sections || []);
  };
})();
