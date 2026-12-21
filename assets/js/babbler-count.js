(() => {
  const SITE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/;
  const TIMEOUT_MS = 8000;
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

  function hydrateCounts() {
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    const nodes = document.querySelectorAll("[data-babbler-count]");
    if (!nodes.length) return;

    const groups = new Map();
    for (const el of nodes) {
      if (el.dataset.babblerCountLoaded === "1") continue;
      const base = resolveHttpsBase(el.dataset.host || defaultHost);
      const site = (el.dataset.site || defaultSite || "").trim();
      const pageUrl = normalizePageUrl(el.dataset.url);
      if (!base || !SITE_ID_RE.test(site) || !pageUrl) continue;

      const key = `${base}\u0000${site}\u0000${pageUrl}`;
      if (inFlight.has(key)) continue;
      let entry = groups.get(key);
      if (!entry) {
        entry = { key, base, site, pageUrl, elements: [] };
        groups.set(key, entry);
      }
      entry.elements.push(el);
    }

    for (const { key, base, site, pageUrl, elements } of groups.values()) {
      inFlight.add(key);
      const endpoint =
        `${base}/api/comments/count?site=${encodeURIComponent(site)}&url=${encodeURIComponent(pageUrl)}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      fetch(endpoint, {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: controller.signal
      })
        .then(response => {
          if (response.ok) return response.json().then(data => ({ permanent: true, data }));
          if (response.status === 400 || response.status === 404) {
            return { permanent: true, data: null };
          }
          return { permanent: false, data: null };
        })
        .then(({ permanent, data }) => {
          if (!permanent) return;
          const count = data && typeof data.count === "number" && Number.isFinite(data.count)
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
  }

  window.babblerHydrateCounts = hydrateCounts;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", hydrateCounts, { once: true });
  } else {
    hydrateCounts();
  }

  window.addEventListener("online", hydrateCounts);
  window.addEventListener("pageshow", event => {
    if (event && event.persisted) hydrateCounts();
  });
})();
