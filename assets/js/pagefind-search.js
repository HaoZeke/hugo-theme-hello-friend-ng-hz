// Optional Pagefind search backend adapter (same-origin bundle, falls back to index.json).
(() => {
  const UNSAFE_URL_RE = /[\x00-\x1f\x7f\\]/;
  const retryCounts = new Map();
  let loader = null;
  let loaderKey = "";

  function resolveSameOrigin(raw) {
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (!trimmed || trimmed.startsWith("//") || UNSAFE_URL_RE.test(trimmed)) return "";
    try {
      const url = new URL(trimmed, location.origin);
      if (
        url.origin === location.origin &&
        /^https?:$/.test(url.protocol) &&
        !url.username &&
        !url.password
      ) {
        return url.href;
      }
    } catch (_) {
      return "";
    }
    return "";
  }

  function resolveBaseUrl(raw) {
    const safe = resolveSameOrigin(raw);
    if (!safe) return "";
    try {
      return new URL(safe).pathname;
    } catch (_) {
      return "";
    }
  }

  function loadPagefind(bundlePath, basePath) {
    const candidate = typeof bundlePath === "string" && bundlePath.trim()
      ? bundlePath
      : "/pagefind/pagefind.js";
    const baseUrl = resolveSameOrigin(candidate);
    if (!baseUrl) return Promise.reject(new Error("Invalid Pagefind bundle URL"));
    const base = basePath ? resolveBaseUrl(basePath) : "";
    const key = baseUrl + "\0" + base;
    if (loader && loaderKey === key) return loader;
    const retries = retryCounts.get(baseUrl) || 0;
    let url = baseUrl;
    if (retries > 0) {
      const parsed = new URL(baseUrl);
      parsed.searchParams.set("r", String(retries));
      url = parsed.href;
    }
    loaderKey = key;
    loader = import(url).then(async mod => {
      if (base && typeof mod.options === "function") {
        await mod.options({ baseUrl: base });
      }
      if (typeof mod.init === "function") await mod.init();
      return mod;
    }).catch(err => {
      retryCounts.set(baseUrl, retries + 1);
      if (loaderKey === key) {
        loader = null;
        loaderKey = "";
      }
      throw err;
    });
    return loader;
  }

  function stripHtml(html) {
    const text = String(html || "");
    if (!text) return "";
    if (!/[<&]/.test(text)) return text.replace(/\s+/g, " ").trim();
    const doc = new DOMParser().parseFromString(text, "text/html");
    return ((doc.body && doc.body.textContent) || "").replace(/\s+/g, " ").trim();
  }

  function normalizeList(values) {
    if (!Array.isArray(values)) return [];
    const seen = new Set();
    const out = [];
    for (const value of values) {
      const cleaned = String(value || "").trim();
      if (cleaned && !seen.has(cleaned)) {
        seen.add(cleaned);
        out.push(cleaned);
      }
    }
    return out;
  }

  const INITIAL_BATCH = 30;
  const MORE_BATCH = 20;
  const MAX_SUBRESULTS = 3;

  function extractSubResults(item, parentUrl) {
    if (!Array.isArray(item.sub_results) || item.sub_results.length === 0) return [];
    const parentNoHash = parentUrl.split("#")[0];
    const seen = new Set([parentUrl, parentNoHash]);
    const subs = [];
    for (const sub of item.sub_results) {
      if (!sub || typeof sub !== "object") continue;
      const subUrl = resolveSameOrigin(sub.url);
      if (!subUrl || seen.has(subUrl)) continue;
      const rawSubTitle =
        sub.title != null
          ? sub.title
          : sub.anchor && sub.anchor.text != null
            ? sub.anchor.text
            : "";
      const subTitle = stripHtml(rawSubTitle).replace(/\s*[#¶§]+$/, "").trim();
      if (!subTitle) continue;
      seen.add(subUrl);
      subs.push({
        link: subUrl,
        title: subTitle,
        snippet: stripHtml(sub.excerpt || "")
      });
      if (subs.length >= MAX_SUBRESULTS) break;
    }
    return subs;
  }

  function mapPagefindItem(item, filterSections, sectionSet) {
    if (!item || typeof item !== "object") return null;
    const url = resolveSameOrigin(item.url);
    if (!url) return null;
    const meta = item.meta && typeof item.meta === "object" ? item.meta : {};
    const rawSection =
      (item.filters && Array.isArray(item.filters.section) && item.filters.section[0]) ||
      meta.section ||
      "";
    const itemSection = String(rawSection).trim();
    if (filterSections && itemSection && !sectionSet.has(itemSection)) return null;
    const rawTitle = meta.title != null ? String(meta.title).trim() : "";
    const date = meta.date != null ? String(meta.date).trim() : "";
    const rawReadingTime = meta.readingTime != null ? String(meta.readingTime).trim() : "";
    const readingTime = rawReadingTime && rawReadingTime !== "0" ? rawReadingTime : "";
    const entry = {
      row: {
        link: url,
        title: rawTitle || String(item.url || "").trim(),
        section: itemSection,
        date,
        readingTime,
        terms: []
      },
      snippet: stripHtml(item.excerpt || "")
    };
    const subResults = extractSubResults(item, url);
    if (subResults.length > 0) entry.subResults = subResults;
    return entry;
  }

  window.pagefindSearch = async function pagefindSearch(dataset, query, sections, allSections) {
    const selected = normalizeList(sections);
    const all = normalizeList(allSections);
    if (all.length > 0 && selected.length === 0) return [];

    const sectionSet = new Set(selected);
    const filterSections = selected.length > 0;

    const bundle = dataset && dataset.pagefindBundle ? dataset.pagefindBundle : "";
    const pagefindBase = dataset && dataset.pagefindBase ? dataset.pagefindBase : "";
    const pagefind = await loadPagefind(bundle, pagefindBase);
    const opts = filterSections
      ? {
          filters: {
            section: selected.length === 1 ? selected[0] : { any: selected }
          }
        }
      : undefined;
    const search = opts ? await pagefind.search(query, opts) : await pagefind.search(query);
    const list = search && Array.isArray(search.results) ? search.results : [];
    let cursor = 0;

    async function loadBatch(limit) {
      if (cursor >= list.length) return [];
      const slice = list.slice(cursor, cursor + limit);
      cursor += slice.length;
      const settled = await Promise.allSettled(slice.map(item => item.data()));
      const batch = [];
      let fulfilled = 0;
      let firstError = null;
      for (const res of settled) {
        if (res.status === "fulfilled") {
          fulfilled += 1;
          const mapped = mapPagefindItem(res.value, filterSections, sectionSet);
          if (mapped) batch.push(mapped);
        } else if (!firstError) {
          firstError = res.reason;
        }
      }
      if (slice.length > 0 && fulfilled === 0 && firstError) throw firstError;
      return batch;
    }

    const out = await loadBatch(INITIAL_BATCH);
    let loadedCount = out.length;
    out.hasMore = cursor < list.length;
    out.totalCount = out.hasMore ? list.length : loadedCount;
    out.loadMore = async function loadMore(step) {
      const limit = Number.isInteger(step) && step > 0 ? step : MORE_BATCH;
      const batch = await loadBatch(limit);
      loadedCount += batch.length;
      out.hasMore = cursor < list.length;
      out.totalCount = out.hasMore ? list.length : loadedCount;
      return batch;
    };
    return out;
  };
})();
