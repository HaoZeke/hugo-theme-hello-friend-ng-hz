// The light and the dark theme. The page has one of the two as soon as theme-init.ts has run.

import { byId } from "./dom.ts";
import { readPreference } from "./preference.ts";

export type ColorTheme = "light" | "dark";

/** The reader's choice. Without one it is the site's default, unless the reader's system asks for the other theme. */
export function themeForReader(): ColorTheme {
  const chosen = readPreference("theme");
  if (chosen === "light" || chosen === "dark") return chosen;
  const usual = (document.documentElement.dataset.defaultTheme || "dark") === "dark" ? "dark" : "light";
  const other = usual === "dark" ? "light" : "dark";
  return matchMedia(`(prefers-color-scheme: ${other})`).matches ? other : usual;
}

export function currentTheme(): ColorTheme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

export function applyTheme(theme: ColorTheme): void {
  document.documentElement.dataset.theme = theme;
  document.body.classList.toggle("dark-theme", theme === "dark");
  byId("toggleTheme")?.setAttribute("aria-pressed", String(theme === "dark"));
}

/** Runs now, and again whenever the page changes to the other theme. */
export function followTheme(run: (theme: ColorTheme) => void): void {
  let theme = currentTheme();
  run(theme);
  new MutationObserver(() => {
    if (theme === currentTheme()) return;
    theme = currentTheme();
    run(theme);
  }).observe(document.documentElement, { attributeFilter: ["data-theme"] });
}
