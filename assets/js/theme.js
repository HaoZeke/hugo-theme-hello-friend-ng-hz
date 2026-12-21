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

  function applyTheme(dark) {
    document.body.classList.toggle("dark-theme", dark);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    if (themeToggle) themeToggle.setAttribute("aria-pressed", String(dark));
    if (metaThemeColor) requestAnimationFrame(syncThemeColor);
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
