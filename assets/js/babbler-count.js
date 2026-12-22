(() => {
  const SITE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/;
  const TIMEOUT_MS = 8000;
  const CONCURRENCY = 4;
  const currentScript = document.currentScript;
  const defaultHost = currentScript && currentScript.dataset ? currentScript.dataset.babblerHost || "" : "";
  const defaultSite = currentScript && currentScript.dataset ? currentScript.dataset.babblerSite || "" : "";

  function normalizePageUrl(raw) {
    if (!raw) return "";
    return String(raw).trim().split("#")[0].split("?")[0].replace(/\/+$/, "");
  }

  function resolveHttpsBase(raw) {
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (!trimmed) return null;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) return null;
      return (parsed.origin + parsed.pathname).replace(/\/+$/, "");
    } catch {
      return null;
    }
  }

  const inFlight = new Set();

  function fetchOne({ key, base, site, pageUrl, elements }) {
    const endpoint =
      `${base}/api/comments/count?site=${encodeURIComponent(site)}&url=${encodeURIComponent(pageUrl)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    return fetch(endpoint, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: controller.signal
    })
      .then(response => {
        if (response.ok) return response.json();
        // 400 and 404 are final answers for this page. Other failures stay open for a retry.
        return response.status === 400 || response.status === 404 ? { count: 0 } : null;
      })
      .then(data => {
        if (!data || typeof data !== "object") return;
        const count = typeof data.count === "number" && Number.isFinite(data.count)
          ? Math.max(0, Math.floor(data.count))
          : 0;
        for (const el of elements) {
          el.dataset.babblerCountLoaded = "1";
          if (count > 0) {
            const label = count === 1 ? "1 comment" : `${count} comments`;
            el.textContent = label;
            el.setAttribute("aria-label", label);
            el.hidden = false;
          }
        }
      })
      .catch(() => {
        /* Keep badge hidden when the count endpoint cannot be reached. */
      })
      .finally(() => {
        clearTimeout(timer);
        inFlight.delete(key);
      });
  }

  function hydrateCounts() {
    if (navigator.onLine === false) return;
    const nodes = document.querySelectorAll("[data-babbler-count]");
    if (!nodes.length) return;

    const pinnedBase = resolveHttpsBase(defaultHost);
    const pinnedOrigin = pinnedBase ? new URL(pinnedBase).origin : null;

    const groups = new Map();
    for (const el of nodes) {
      if (el.dataset.babblerCountLoaded === "1") continue;
      let base;
      if (pinnedBase) {
        const rawElHost = (el.dataset.host || "").trim();
        if (rawElHost) {
          const elBase = resolveHttpsBase(rawElHost);
          if (!elBase || new URL(elBase).origin !== pinnedOrigin) continue;
          base = elBase;
        } else {
          base = pinnedBase;
        }
      } else {
        base = resolveHttpsBase(el.dataset.host);
      }
      const site = (el.dataset.site || defaultSite || "").trim();
      const pageUrl = normalizePageUrl(el.dataset.url);
      if (!base || !SITE_ID_RE.test(site) || !pageUrl) continue;

      const key = `${base}\u0000${site}\u0000${pageUrl}`;
      let entry = groups.get(key);
      if (!entry) {
        if (inFlight.has(key)) continue;
        inFlight.add(key);
        entry = { key, base, site, pageUrl, elements: [] };
        groups.set(key, entry);
      }
      entry.elements.push(el);
    }

    const queue = Array.from(groups.values());
    let nextIndex = 0;

    function runWorker() {
      if (nextIndex >= queue.length) return Promise.resolve();
      const item = queue[nextIndex++];
      return fetchOne(item).then(runWorker);
    }

    const workerCount = Math.min(CONCURRENCY, queue.length);
    for (let i = 0; i < workerCount; i += 1) {
      runWorker();
    }
  }

  window.babblerHydrateCounts = hydrateCounts;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", hydrateCounts, { once: true });
  } else {
    hydrateCounts();
  }

  window.addEventListener("online", hydrateCounts);
  window.addEventListener("pageshow", event => {
    if (event.persisted) hydrateCounts();
  });
})();
