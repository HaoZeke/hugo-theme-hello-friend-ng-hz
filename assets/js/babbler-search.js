(() => {
  "use strict";

  const TIMEOUT_MS = 6000;
  const PER_PAGE = 20;
  const SNIPPET_MAX = 240;
  const COMMENT_FRAGMENT = "#ttech-comments";
  const SITE_ID = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/;
  const OFFLINE_ENGINES = new Set(["unavailable", "unconfigured"]);

  function fail(code) {
    const error = new Error(code);
    error.code = code;
    return error;
  }

  function endpoint(dataset, query, sections, includeComments) {
    const rawHost = typeof dataset.babblerHost === "string" ? dataset.babblerHost.trim() : "";
    if (!rawHost) throw fail("invalid-host");
    let base;
    try {
      base = new URL(rawHost);
    } catch (_) {
      throw fail("invalid-host");
    }
    if (base.protocol !== "https:" || !base.hostname || base.username || base.password) {
      throw fail("invalid-host");
    }
    const siteID = typeof dataset.babblerSite === "string" ? dataset.babblerSite.trim() : "";
    if (!SITE_ID.test(siteID)) throw fail("invalid-site");

    const path = base.pathname.replace(/\/+$/, "") +
      "/api/sites/" + encodeURIComponent(siteID) + "/search";
    const url = new URL(path, base.origin);
    const qs = new URLSearchParams();
    qs.set("q", query);
    qs.set("per_page", String(PER_PAGE));
    qs.set("include_comments", includeComments ? "true" : "false");
    if (sections.length === 1) qs.set("section", sections[0]);
    url.search = qs.toString();
    return url;
  }

  function trustedOrigins(dataset) {
    const origins = new Set([location.origin]);
    const rawOrigin = typeof dataset.babblerOrigin === "string" ? dataset.babblerOrigin.trim() : "";
    if (rawOrigin) {
      try {
        const site = new URL(rawOrigin);
        if (/^https?:$/.test(site.protocol) && site.hostname && !site.username && !site.password) {
          origins.add(site.origin);
        }
      } catch (_) {
        // No canonical origin supplied; same-origin links only.
      }
    }
    return origins;
  }

  // Remote URLs are only accepted when they belong to this site, then rebuilt
  // against the current origin so previews and mirrors keep working.
  function safeLink(value, origins, hash) {
    const raw = typeof value === "string" ? value.trim() : "";
    if (!raw) return null;
    let url;
    try {
      url = new URL(raw, location.href);
    } catch (_) {
      return null;
    }
    if (!/^https?:$/.test(url.protocol) || !url.hostname || url.username || url.password) return null;
    if (!origins.has(url.origin)) return null;
    const local = new URL(location.origin);
    local.pathname = url.pathname;
    local.search = url.search;
    local.hash = hash || url.hash;
    return local;
  }

  // Remote markup is never inserted as HTML. An inert document yields its text.
  function plain(value) {
    if (value === null || value === undefined) return "";
    const text = String(value);
    if (!/[<&]/.test(text)) return text.replace(/\s+/g, " ").trim();
    const doc = new DOMParser().parseFromString(text, "text/html");
    return (doc.body.textContent || "").replace(/\s+/g, " ").trim();
  }

  function cleanTitle(value) {
    return plain(value).replace(/\s*[#¶§]+$/, "").trim();
  }

  function clip(text, max) {
    if (text.length <= max) return text;
    const cut = text.slice(0, max);
    const space = cut.lastIndexOf(" ");
    return (space > max * 0.6 ? cut.slice(0, space) : cut) + "…";
  }

  function isoDay(value) {
    if (value === null || value === undefined || value === "") return "";
    if (typeof value === "string") {
      const trimmed = value.trim();
      const iso = trimmed.match(/^(\d{4}-\d{2}-\d{2})(?:$|[T\s])/);
      if (iso) return iso[1];
      if (!/^\d+(?:\.\d+)?$/.test(trimmed)) {
        const parsed = Date.parse(trimmed);
        return Number.isFinite(parsed) ? new Date(parsed).toISOString().slice(0, 10) : "";
      }
    }
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return "";
    const date = new Date(n > 1e12 ? n : n * 1000);
    return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
  }

  function extractDay(hit) {
    const candidates = [hit.date, hit.published_at, hit.created_at, hit.updated_at, hit.lastmod];
    for (const candidate of candidates) {
      const day = isoDay(candidate);
      if (day) return day;
    }
    return "";
  }

  function extractTerms(hit) {
    const raw = Array.isArray(hit.tags) ? hit.tags : Array.isArray(hit.terms) ? hit.terms : [];
    const seen = new Set();
    const terms = [];
    for (const item of raw) {
      const clean = plain(item);
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      terms.push(clean);
      if (terms.length >= 8) break;
    }
    return terms;
  }

  function canonicalPath(pathname) {
    return String(pathname || "/").replace(/\/+$/, "").toLowerCase() || "/";
  }

  function knownSections() {
    return Array.from(document.querySelectorAll('input[name="search-section"]'), el => el.value);
  }

  function normalize(data, query, sections, includeComments, dataset) {
    const origins = trustedOrigins(dataset);
    const known = knownSections();
    const narrowed = sections.length > 0 && (known.length === 0 || sections.length < known.length);
    const allowed = new Set(sections);
    const found = [];
    const titles = new Map();
    const seenDocs = new Set();

    const docs = Array.isArray(data.hits) ? data.hits : [];
    docs.forEach((hit, position) => {
      if (!hit || typeof hit !== "object") return;
      const link = safeLink(hit.url, origins);
      if (!link) return;
      const section = typeof hit.section === "string" ? hit.section : "";
      if (narrowed && !allowed.has(section)) return;
      const pathKey = canonicalPath(link.pathname);
      if (seenDocs.has(pathKey)) return;
      seenDocs.add(pathKey);
      const highlights = hit.highlights && typeof hit.highlights === "object" ? hit.highlights : {};
      const title = cleanTitle(hit.title) || cleanTitle(highlights.title) || link.pathname;
      const snippet = clip(plain(highlights.content) || plain(hit.snippet), SNIPPET_MAX);
      titles.set(pathKey, title);
      found.push({
        row: {
          title,
          link: link.href,
          section,
          date: extractDay(hit),
          terms: extractTerms(hit),
          isComment: false
        },
        score: docs.length - position,
        snippet
      });
    });

    const comments = data.comments && Array.isArray(data.comments.hits) ? data.comments.hits : [];
    if (includeComments) {
      for (const hit of comments) {
        if (!hit || typeof hit !== "object") continue;
        const link = safeLink(hit.page_url, origins, COMMENT_FRAGMENT);
        if (!link) continue;
        const author = plain(hit.user_name) || "Anonymous";
        const page = titles.get(canonicalPath(link.pathname)) || link.pathname;
        found.push({
          row: {
            title: "Comment on " + page,
            link: link.href,
            page_url: link.href,
            section: "",
            date: isoDay(hit.created_at),
            terms: [],
            isComment: true,
            author
          },
          score: 0,
          snippet: clip(plain(hit.text_orig), SNIPPET_MAX)
        });
      }
    }
    return found;
  }

  async function babblerSearch(dataset, query, sections, includeComments, signal) {
    const wantComments = (includeComments === undefined ? true : Boolean(includeComments)) &&
      dataset.babblerComments === "true";
    const url = endpoint(dataset, query, sections, wantComments);
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      throw fail("offline");
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    const relay = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener("abort", relay, { once: true });
    }

    try {
      const response = await fetch(url, {
        method: "GET",
        headers: { Accept: "application/json" },
        credentials: "omit",
        mode: "cors",
        signal: controller.signal
      });
      if (!response.ok) throw fail("http-" + response.status);
      const data = await response.json();
      if (!data || typeof data !== "object") throw fail("bad-response");
      if (OFFLINE_ENGINES.has(data.engine)) throw fail(String(data.engine));
      if (!Array.isArray(data.hits)) throw fail("bad-response");
      return normalize(data, query, sections, wantComments, dataset);
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", relay);
    }
  }

  window.babblerSearch = babblerSearch;
})();
