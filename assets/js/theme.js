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

if (themeToggle) themeToggle.addEventListener("click", () => {
  const dark = !document.body.classList.contains("dark-theme");
  applyTheme(dark);
  try { localStorage.setItem("theme", dark ? "dark" : "light"); }
  catch { /* The page still honours the choice with storage disabled. */ }
});

// TOC Inline style

const tocToggle = document.getElementById("tocTog");

if (tocToggle) {
  const sideTOC = document.querySelector(".sideTOC");
  tocToggle.addEventListener("click", function () {
    sideTOC.classList.toggle("m-fadeOut");
    const expanded = !sideTOC.classList.contains("m-fadeOut");
    tocToggle.setAttribute("aria-expanded", expanded ? "true" : "false");
    const current = getComputedStyle(document.documentElement).getPropertyValue("--sidebar-width");
    document.documentElement.style.setProperty(
      "--sidebar-width",
      current == "20fr" ? "1fr" : "20fr",
    );
  });
}
