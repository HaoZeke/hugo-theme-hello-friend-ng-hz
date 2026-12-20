function readPreference() {
  try { return localStorage.getItem("theme"); }
  catch { return null; }
}
const themeToggle = document.getElementById("toggleTheme");
const metaThemeColor = document.querySelector("meta[name=theme-color]");

function applyTheme(dark) {
  document.body.classList.toggle("dark-theme", dark);
  if (themeToggle) themeToggle.setAttribute("aria-pressed", String(dark));
  if (metaThemeColor) {
    const color = getComputedStyle(document.body).getPropertyValue("--bg-header").trim();
    metaThemeColor.setAttribute("content", color);
  }
}

const preference = readPreference();
applyTheme(preference ? preference === "dark" :
  document.body.classList.contains("dark-theme") || matchMedia("(prefers-color-scheme: dark)").matches);

if (themeToggle) {
  themeToggle.hidden = false;
  themeToggle.addEventListener("click", () => {
    const dark = !document.body.classList.contains("dark-theme");
    applyTheme(dark);
    try { localStorage.setItem("theme", dark ? "dark" : "light"); }
    catch { /* The page still honours the choice with storage disabled. */ }
  });
}
