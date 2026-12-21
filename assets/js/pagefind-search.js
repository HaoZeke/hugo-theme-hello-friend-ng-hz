// Optional Pagefind search backend adapter (same-origin bundle, falls back to index.json).
(() => {
  let loader = null;

  function resolveSameOrigin(raw) {
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (!trimmed) return "";
    try {
      const url = new URL(trimmed, location.origin);
      if (url.origin === location.origin && /^https?:$/.test(url.protocol) && !url.username && !url.password) {
        return url.href;
      }
    } catch (_) {
      return "";
    }
    return "";
  }

  function loadPagefind(bundlePath) {
    if (loader) return loader;
    const url = resolveSameOrigin(bundlePath || "/pagefind/pagefind.js");
    if (!url) return Promise.reject(new Error("Invalid Pagefind bundle URL"));
    loader = import(url).then(async mod => {
      if (typeof mod.init === "function") await mod.init();
      return mod;
    }).catch(err => {
      loader = null;
      throw err;
    });
    return loader;
  }

  function stripHtml(html) {
    const div = document.createElement("div");
    div.innerHTML = String(html || "");
    return (div.textContent || "").replace(/\s+/g, " ").trim();
  }

  window.pagefindSearch = async function pagefindSearch(dataset, query, sections) {
    const pagefind = await loadPagefind(dataset.pagefindBundle);
    const search = await pagefind.search(query);
    const slice = (search.results || []).slice(0, 30);
    const rows = await Promise.all(slice.map(item => item.data()));
    const sectionSet = new Set(sections || []);
    const out = [];
    for (const item of rows) {
      const url = resolveSameOrigin(item.url);
      if (!url) continue;
      const meta = item.meta || {};
      const itemSection = (item.filters && Array.isArray(item.filters.section) && item.filters.section[0]) ||
        meta.section || "";
      if (sectionSet.size && itemSection && !sectionSet.has(itemSection)) continue;
      out.push({
        row: {
          link: url,
          title: meta.title || item.url,
          section: itemSection,
          date: meta.date || "",
          readingTime: meta.readingTime || "",
          terms: [],
        },
        snippet: stripHtml(item.excerpt || ""),
      });
    }
    return out;
  };
})();
