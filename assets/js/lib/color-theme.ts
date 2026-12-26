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

/** Gives the bars of the browser the color of the site's header. Not every browser colors them. */
export function colorBrowser(): void {
  const color = getComputedStyle(document.body).getPropertyValue("--bg-header");
  for (const tag of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    // The color can be a light-dark(), which browsers understand in a style, but not in this tag.
    // What is no color does not get into the style, and the tag keeps what the page came with.
    tag.style.backgroundColor = color;
    if (tag.style.backgroundColor) tag.content = getComputedStyle(tag).backgroundColor;
  }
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
