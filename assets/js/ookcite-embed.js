// Load the OokCite collection web component on demand, sync iframes, and wire inline BibTeX copies.
(() => {
  const DEFAULT_API_HOST = "https://ookcite-api.turtletech.us";
  const TOKEN_RE = /^[A-Za-z0-9_-]{6,64}$/;
  const SRI_RE = /^sha(?:256|384|512)-[A-Za-z0-9+/]+=*(?:\s+sha(?:256|384|512)-[A-Za-z0-9+/]+=*)*$/;
  const POS_INT_RE = /^[1-9]\d*$/;
  const MIN_IFRAME_HEIGHT = 160;
  const MAX_IFRAME_HEIGHT = 4000;
  const loaders = new Map();

  function currentTheme() {
    if (document.body.classList.contains("dark-theme") || document.documentElement.dataset.theme === "dark") {
      return "dark";
    }
    return "light";
  }

  function normalizeHost(raw) {
    const candidate = (typeof raw === "string" && raw.trim() ? raw.trim() : DEFAULT_API_HOST).replace(/\/+$/, "");
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) {
      throw new Error("OokCite API host must use https://");
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, "");
  }

  function resolveIframeOrigin(frame) {
    if (!frame) return null;
    try {
      const parsed = new URL(frame.dataset.apiHost || DEFAULT_API_HOST);
      if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) {
        return null;
      }
      return parsed.origin;
    } catch {
      return null;
    }
  }

  function postIframeTheme(frame, mode) {
    if (!frame || !frame.contentWindow) return;
    const origin = resolveIframeOrigin(frame);
    if (!origin) return;
    try {
      frame.contentWindow.postMessage({ type: "ookcite:theme", theme: mode }, origin);
    } catch {
      // Ignore transient frame states before initial navigation completes.
    }
  }

  function syncAllThemes(theme) {
    const mode = theme === "dark" ? "dark" : "light";
    for (const el of document.querySelectorAll("ookcite-collection")) {
      el.setAttribute("theme", mode);
    }
    for (const frame of document.querySelectorAll("iframe[data-ookcite-token]")) {
      postIframeTheme(frame, mode);
    }
  }

  window.__ookciteSyncTheme = syncAllThemes;

  function loadOokCite(apiHost, integrity) {
    if (customElements.get("ookcite-collection")) return Promise.resolve();
    const host = normalizeHost(apiHost);
    const trimmedIntegrity = (integrity || "").trim();
    if (trimmedIntegrity && !SRI_RE.test(trimmedIntegrity)) {
      return Promise.reject(new Error("Invalid OokCite SRI integrity value"));
    }
    const key = host + "|" + trimmedIntegrity;
    if (loaders.has(key)) return loaders.get(key);
    const pending = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = host + "/api/v1/embed/collection.js";
      if (trimmedIntegrity) script.integrity = trimmedIntegrity;
      script.crossOrigin = "anonymous";
      script.referrerPolicy = "no-referrer";
      script.onload = () => {
        if (customElements.get("ookcite-collection")) {
          resolve();
        } else {
          script.remove();
          loaders.delete(key);
          reject(new Error("OokCite custom element was not registered"));
        }
      };
      script.onerror = () => {
        script.remove();
        loaders.delete(key);
        reject(new Error("Failed to load OokCite embed"));
      };
      document.head.append(script);
    });
    loaders.set(key, pending);
    return pending;
  }

  function announce(el, message) {
    if (!el) return;
    el.textContent = "";
    requestAnimationFrame(() => { el.textContent = message; });
  }

  function applyCollectionAttributes(list, reader, theme) {
    const ds = reader.dataset;
    list.setAttribute("theme", theme);

    const groupBy = ds.ookGroupBy === "year" || ds.ookGroupBy === "none" ? ds.ookGroupBy : "none";
    list.setAttribute("group-by", groupBy);

    const compact = ds.ookCompact === "true" || ds.ookCompact === "false" ? ds.ookCompact : "true";
    list.setAttribute("compact", compact);

    const hideHeader = ds.ookHideHeader === "true" || ds.ookHideHeader === "false" ? ds.ookHideHeader : "true";
    list.setAttribute("hide-header", hideHeader);

    const optionalBooleans = [
      ["ookSearchable", "searchable"],
      ["ookShowBibtex", "show-bibtex"],
      ["ookShowAbstract", "show-abstract"],
      ["ookShowPdf", "show-pdf"],
      ["ookShowExport", "show-export"],
    ];
    for (const [dataKey, attrName] of optionalBooleans) {
      const value = ds[dataKey];
      if (value === "true" || value === "false") {
        list.setAttribute(attrName, value);
      }
    }

    if (ds.ookLimit && POS_INT_RE.test(ds.ookLimit)) {
      list.setAttribute("limit", ds.ookLimit);
    }

    const optionalHosts = [
      ["ookSiteBase", "site-base"],
      ["ookApiBase", "api-base"],
    ];
    for (const [dataKey, attrName] of optionalHosts) {
      if (!ds[dataKey]) continue;
      try {
        list.setAttribute(attrName, normalizeHost(ds[dataKey]));
      } catch {
        // Ignore invalid non-HTTPS host overrides.
      }
    }
  }

  // Keep a single action handler, live region, and persistent link cues on the shadow root.
  function bindReadingList(list) {
    const root = list.shadowRoot;
    if (!root || list.dataset.ookBound === "1") return;
    list.dataset.ookBound = "1";
    if ("adoptedStyleSheets" in root && typeof CSSStyleSheet === "function") {
      const styles = new CSSStyleSheet();
      styles.replaceSync(`
        .cite a, .foot a { text-decoration: underline; text-underline-offset: .15em; }
        .chip { min-block-size: var(--touch-target, 44px); box-sizing: border-box; overflow-wrap: anywhere; }
        .search { min-inline-size: 0; }
        .drawer pre { white-space: pre-wrap; overflow-wrap: anywhere; }
        .ook-sr-live { position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
      `);
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, styles];
    }
    const live = document.createElement("span");
    live.className = "ook-sr-live";
    live.setAttribute("role", "status");
    live.setAttribute("aria-live", "polite");
    root.append(live);

    root.addEventListener("click", async event => {
      const button = event.target && event.target.closest
        ? event.target.closest("button[data-toggle], button[data-copy-bib]")
        : null;
      if (!button) return;
      const id = button.dataset.toggle || button.dataset.copyBib;
      const drawer = root.getElementById(id);
      if (!drawer) return;
      event.stopPropagation();
      if (button.dataset.toggle) {
        button.setAttribute("aria-expanded", String(drawer.classList.toggle("open")));
        return;
      }
      try {
        await navigator.clipboard.writeText(drawer.textContent);
        button.textContent = "Copied";
        announce(live, "BibTeX copied");
        setTimeout(() => { button.textContent = "Copy BibTeX"; }, 1800);
      } catch {
        drawer.classList.add("open");
        const toggles = button.parentElement
          ? button.parentElement.querySelectorAll("button[data-toggle]")
          : [];
        for (const toggle of toggles) {
          if (toggle.dataset.toggle === id) toggle.setAttribute("aria-expanded", "true");
        }
        const sel = window.getSelection();
        if (sel) sel.selectAllChildren(drawer);
        announce(live, "Selected BibTeX for manual copying");
      }
    }, true);
  }

  async function mountCollection(reader) {
    const token = reader.dataset.token || "";
    if (!TOKEN_RE.test(token)) return;
    const theme = currentTheme();
    const existing = reader.querySelector("ookcite-collection");
    if (existing) {
      existing.setAttribute("theme", theme);
      return;
    }
    if (reader.dataset.ookMounting === "1") return;
    reader.dataset.ookMounting = "1";
    const statusEl = reader.querySelector('[role="status"]');
    try {
      await loadOokCite(reader.dataset.apiHost, reader.dataset.integrity);
      const list = document.createElement("ookcite-collection");
      applyCollectionAttributes(list, reader, currentTheme());
      reader.replaceChildren(list);
      bindReadingList(list);
      list.setAttribute("token", token);
    } catch {
      const msg = "The embedded list is unavailable. Use the link above to open it in OokCite.";
      if (statusEl) {
        announce(statusEl, msg);
      } else {
        const fallback = document.createElement("p");
        fallback.setAttribute("role", "status");
        reader.replaceChildren(fallback);
        announce(fallback, msg);
      }
    } finally {
      delete reader.dataset.ookMounting;
    }
  }

  const iframes = [...document.querySelectorAll("iframe[data-ookcite-token]")];
  if (iframes.length) {
    const initialMode = currentTheme();
    for (const frame of iframes) {
      const origin = resolveIframeOrigin(frame);
      if (origin && frame.src) {
        try {
          const url = new URL(frame.src);
          const current = url.searchParams.get("theme");
          if (
            url.protocol === "https:" &&
            url.hostname &&
            !url.username &&
            !url.password &&
            url.origin === origin &&
            current !== null &&
            current !== initialMode
          ) {
            url.searchParams.set("theme", initialMode);
            frame.src = url.toString();
          }
        } catch {
          // Keep original src if URL parsing fails.
        }
      }
      frame.addEventListener("load", () => {
        postIframeTheme(frame, currentTheme());
      });
    }

    window.addEventListener("message", event => {
      if (!event.data || typeof event.data !== "object") return;
      if (event.data.type !== "ookcite:resize") return;
      const msgToken = typeof event.data.token === "string" ? event.data.token : "";
      if (!TOKEN_RE.test(msgToken)) return;

      let matchedFrame = null;
      for (const frame of document.querySelectorAll("iframe[data-ookcite-token]")) {
        if (frame.contentWindow !== event.source) continue;
        const frameToken = frame.dataset.ookciteToken || "";
        if (!TOKEN_RE.test(frameToken) || frameToken !== msgToken) continue;
        const origin = resolveIframeOrigin(frame);
        if (!origin || event.origin !== origin) continue;
        matchedFrame = frame;
        break;
      }
      if (!matchedFrame) return;

      const rawVal = event.data.height;
      if (typeof rawVal !== "number" && (typeof rawVal !== "string" || !rawVal.trim())) return;
      const rawHeight = Number(rawVal);
      if (!Number.isFinite(rawHeight)) return;
      const clamped = Math.min(MAX_IFRAME_HEIGHT, Math.max(MIN_IFRAME_HEIGHT, Math.round(rawHeight)));
      matchedFrame.height = String(clamped);
      matchedFrame.style.blockSize = clamped + "px";
    });
  }

  for (const tools of document.querySelectorAll(".ook-tools")) {
    if (tools.dataset.mode === "iframe") continue;

    if (tools.dataset.mode === "inline") {
      const reader = tools.querySelector(".ook-reader");
      if (!reader) continue;
      reader.hidden = false;
      if ("IntersectionObserver" in window) {
        const io = new IntersectionObserver(entries => {
          if (entries.some(entry => entry.isIntersecting)) {
            io.disconnect();
            mountCollection(reader);
          }
        }, { rootMargin: "200px" });
        io.observe(reader);
      } else {
        mountCollection(reader);
      }
      continue;
    }

    const dialog = tools.querySelector("dialog");
    if (!dialog || typeof dialog.showModal !== "function") continue;
    const open = tools.querySelector("button");
    const reader = dialog.querySelector(".ook-reader");
    if (!open || !reader) continue;
    open.hidden = false;
    dialog.addEventListener("close", () => {
      if (!open.hidden && typeof open.focus === "function") open.focus();
    });
    open.addEventListener("click", () => {
      dialog.showModal();
      mountCollection(reader);
    });
  }

  for (const row of document.querySelectorAll(".ook-copy")) {
    const button = row.querySelector("button");
    const field = row.querySelector("textarea");
    const status = row.querySelector('[role="status"]');
    if (!button || !field || !status) continue;
    button.hidden = false;
    let timer;
    button.addEventListener("click", async () => {
      clearTimeout(timer);
      try {
        await navigator.clipboard.writeText(field.value);
        announce(status, "Copied");
      } catch {
        const details = row.querySelector("details");
        if (details) details.open = true;
        field.focus();
        field.select();
        announce(status, "Selected for manual copying");
      }
      timer = setTimeout(() => { status.textContent = ""; }, 3000);
    });
  }
})();
