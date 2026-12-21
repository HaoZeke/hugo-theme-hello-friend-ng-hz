(() => {
  function readPreference() {
    try { return localStorage.getItem("theme"); }
    catch { return null; }
  }
  const themeToggle = document.getElementById("toggleTheme");
  const metaThemeColor = document.querySelector("meta[name=theme-color]");
  const darkQuery = matchMedia("(prefers-color-scheme: dark)");
  const lightQuery = matchMedia("(prefers-color-scheme: light)");
  const defaultTheme = document.documentElement.dataset.defaultTheme || "dark";

  function syncThemeColor() {
    if (!metaThemeColor) return;
    const color = getComputedStyle(document.body).getPropertyValue("--bg-header").trim();
    if (color) metaThemeColor.setAttribute("content", color);
  }

  function syncBabblerFrame(mode) {
    const hostEl = document.querySelector("#ttech-comments[data-babbler-host]");
    if (!hostEl || (hostEl.dataset.babblerTheme || "auto") !== "auto") return;
    const frame = hostEl.querySelector("iframe[data-babbler-frame]");
    if (!frame || !frame.contentWindow) return;
    try {
      const origin = new URL(hostEl.dataset.babblerHost).origin;
      if (origin.startsWith("https://")) {
        frame.contentWindow.postMessage({ type: "ttech-theme", theme: mode }, origin);
      }
    } catch {
      /* Ignore malformed comment host values. */
    }
  }

  function syncEmbedThemes(mode) {
    for (const el of document.querySelectorAll("ookcite-collection")) {
      el.setAttribute("theme", mode);
    }
    syncBabblerFrame(mode);
  }

  const babblerFrame = document.querySelector("#ttech-comments iframe[data-babbler-frame]");
  if (babblerFrame) {
    babblerFrame.addEventListener("load", () => {
      syncBabblerFrame(document.body.classList.contains("dark-theme") ? "dark" : "light");
    });
  }

  function applyTheme(dark) {
    const mode = dark ? "dark" : "light";
    document.body.classList.toggle("dark-theme", dark);
    document.documentElement.dataset.theme = mode;
    if (themeToggle) themeToggle.setAttribute("aria-pressed", String(dark));
    if (metaThemeColor) requestAnimationFrame(syncThemeColor);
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
