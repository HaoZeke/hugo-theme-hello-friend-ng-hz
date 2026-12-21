// Synchronous pre-paint theme initialization (externalized for strict CSP; zero FOUC).
(() => {
  let pref = null;
  try {
    pref = localStorage.getItem("theme");
  } catch (_) {}
  try {
    const dt = document.documentElement.dataset.defaultTheme;
    const dark = pref
      ? pref === "dark"
      : dt === "dark"
        ? !matchMedia("(prefers-color-scheme: light)").matches
        : matchMedia("(prefers-color-scheme: dark)").matches;
    if (document.body) document.body.classList.toggle("dark-theme", dark);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  } catch (_) {}
})();
