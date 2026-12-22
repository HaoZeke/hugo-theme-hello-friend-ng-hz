// Synchronous pre-paint theme initialization (externalized for strict CSP; zero FOUC).
(() => {
  let pref = null;
  try {
    const stored = localStorage.getItem("theme");
    if (stored === "dark" || stored === "light") pref = stored;
  } catch (_) {}
  try {
    const dt = document.documentElement.dataset.defaultTheme || "dark";
    const dark = pref
      ? pref === "dark"
      : dt === "dark"
        ? !matchMedia("(prefers-color-scheme: light)").matches
        : matchMedia("(prefers-color-scheme: dark)").matches;
    if (document.body) document.body.classList.toggle("dark-theme", dark);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    const syncToggle = () => {
      const btn = document.getElementById("toggleTheme");
      if (btn) {
        btn.setAttribute(
          "aria-pressed",
          String(document.body ? document.body.classList.contains("dark-theme") : dark),
        );
      }
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", syncToggle, { once: true });
    } else {
      syncToggle();
    }
  } catch (_) {}
})();
