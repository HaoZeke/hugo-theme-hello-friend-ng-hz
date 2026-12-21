(() => {
  function readPreference() {
    try {
      const value = localStorage.getItem("theme");
      return value === "dark" || value === "light" ? value : null;
    } catch {
      return null;
    }
  }
  const themeToggle = document.getElementById("toggleTheme");
  const metaThemeColors = document.querySelectorAll('meta[name="theme-color"]');
  const darkQuery = matchMedia("(prefers-color-scheme: dark)");
  const lightQuery = matchMedia("(prefers-color-scheme: light)");
  const defaultTheme = document.documentElement.dataset.defaultTheme || "dark";

  function currentTheme() {
    return document.body.classList.contains("dark-theme") ? "dark" : "light";
  }

  function syncThemeColor() {
    if (!metaThemeColors.length) return;
    const color = getComputedStyle(document.body).getPropertyValue("--bg-header").trim();
    if (!color) return;
    for (const tag of metaThemeColors) tag.setAttribute("content", color);
  }

  const BABBLER_FRAME_SELECTOR = "#ttech-comments iframe, iframe[data-babbler-frame]";

  function resolveHttpsOrigin(raw) {
    if (!raw) return null;
    try {
      const parsed = new URL(raw);
      if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) {
        return null;
      }
      return parsed.origin;
    } catch {
      return null;
    }
  }

  function getBabblerOrigin(frame) {
    const hostEl = frame.closest("#ttech-comments");
    return (
      resolveHttpsOrigin(frame.dataset.babblerOrigin) ||
      resolveHttpsOrigin(hostEl && hostEl.dataset.babblerOrigin) ||
      resolveHttpsOrigin(hostEl && hostEl.dataset.babblerHost) ||
      resolveHttpsOrigin(frame.src)
    );
  }

  function getBabblerThemeFor(frame, mode) {
    const hostEl = frame.closest("#ttech-comments");
    const declared = hostEl && hostEl.dataset.babblerTheme ? hostEl.dataset.babblerTheme : "auto";
    return declared === "light" || declared === "dark" ? declared : mode;
  }

  function postBabblerTheme(frame, mode, force) {
    if (!frame || !frame.contentWindow) return;
    const hostEl = frame.closest("#ttech-comments");
    const declared = hostEl && hostEl.dataset.babblerTheme ? hostEl.dataset.babblerTheme : "auto";
    if (!force && declared !== "auto") return;
    const origin = getBabblerOrigin(frame);
    if (!origin) return;
    const theme = getBabblerThemeFor(frame, mode);
    try {
      frame.contentWindow.postMessage({ type: "ttech-comments-theme", theme }, origin);
    } catch {
      /* ignore transient iframe state */
    }
  }

  function syncBabblerFrames(mode) {
    for (const frame of document.querySelectorAll(BABBLER_FRAME_SELECTOR)) {
      postBabblerTheme(frame, mode, false);
    }
  }

  function syncAnticsWidgets(mode) {
    for (const frame of document.querySelectorAll('iframe.antics-widget__frame[data-antics-widget-theme="auto"]')) {
      if (!frame.src) continue;
      try {
        const u = new URL(frame.src);
        if (u.protocol !== "https:" || !u.hostname || u.username || u.password) continue;
        if (u.searchParams.get("theme") !== mode) {
          u.searchParams.set("theme", mode);
          frame.src = u.toString();
        }
      } catch {
        /* ignore invalid iframe src */
      }
    }
  }

  function syncEmbedThemes(mode) {
    for (const el of document.querySelectorAll("ookcite-collection")) {
      el.setAttribute("theme", mode);
    }
    if (typeof window.__ookciteSyncTheme === "function") {
      window.__ookciteSyncTheme(mode);
    }
    syncBabblerFrames(mode);
    syncAnticsWidgets(mode);
  }

  for (const frame of document.querySelectorAll(BABBLER_FRAME_SELECTOR)) {
    frame.addEventListener("load", () => {
      postBabblerTheme(frame, currentTheme(), true);
    });
  }

  window.addEventListener("message", event => {
    if (!event.data || typeof event.data !== "object") return;
    const type = event.data.type;
    if (type !== "ttech-comments-theme-request" && type !== "ttech-comments-resize") return;

    let matchedFrame = null;
    let matchedOrigin = null;
    for (const frame of document.querySelectorAll(BABBLER_FRAME_SELECTOR)) {
      if (frame.contentWindow === event.source) {
        matchedFrame = frame;
        matchedOrigin = getBabblerOrigin(frame);
        break;
      }
    }
    if (!matchedFrame || !matchedOrigin || event.origin !== matchedOrigin) return;

    if (type === "ttech-comments-theme-request") {
      postBabblerTheme(matchedFrame, currentTheme(), true);
    } else if (type === "ttech-comments-resize") {
      const raw = event.data.height;
      if (typeof raw !== "number" && (typeof raw !== "string" || !raw.trim())) return;
      const rawHeight = Number(raw);
      if (Number.isFinite(rawHeight)) {
        const clamped = Math.min(12000, Math.max(120, Math.round(rawHeight)));
        matchedFrame.height = String(clamped);
        matchedFrame.style.height = clamped + "px";
      }
    }
  });

  function applyTheme(dark) {
    const mode = dark ? "dark" : "light";
    document.body.classList.toggle("dark-theme", dark);
    document.documentElement.dataset.theme = mode;
    if (themeToggle) themeToggle.setAttribute("aria-pressed", String(dark));
    if (metaThemeColors.length) requestAnimationFrame(syncThemeColor);
    syncEmbedThemes(mode);
  }

  function resolveDefaultDark() {
    return defaultTheme === "dark" ? !lightQuery.matches : darkQuery.matches;
  }

  function syncFromPreference() {
    const preference = readPreference();
    applyTheme(preference ? preference === "dark" : resolveDefaultDark());
  }

  syncFromPreference();

  const onSystemThemeChange = () => {
    if (!readPreference()) applyTheme(resolveDefaultDark());
  };
  darkQuery.addEventListener("change", onSystemThemeChange);
  lightQuery.addEventListener("change", onSystemThemeChange);
  window.addEventListener("storage", event => {
    if (event.key === "theme" || event.key === null) syncFromPreference();
  });

  if (themeToggle) {
    themeToggle.hidden = false;
    themeToggle.addEventListener("click", () => {
      const dark = !document.body.classList.contains("dark-theme");
      applyTheme(dark);
      try { localStorage.setItem("theme", dark ? "dark" : "light"); }
      catch { /* The page still honours the choice with storage disabled. */ }
    });
  }
})();
