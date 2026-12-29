// A figure can have a separate drawing for a dark page. Its link opens the
// same drawing at full size, even when the browser prefers the other theme.

import type { ColorTheme } from "../color-theme.ts";
import { sameOriginUrl } from "../urls.ts";

/** Both versions come from the site that serves the book. */
export function plotsIn(root: ParentNode) {
  const plots = [];
  for (const link of root.querySelectorAll("figure[data-plot-pair] a[data-light][data-dark]")) {
    const image = link.querySelector("img");
    if (!image && !link.closest("figcaption .figure-links")) continue;
    const light = sameOriginUrl(link.getAttribute("data-light"));
    const dark = sameOriginUrl(link.getAttribute("data-dark"));
    if (light && dark) plots.push({ link, image, light, dark });
  }
  return plots;
}

/** Selects the drawing before the chapter enters the page and when its colours change. */
export function showPlots(root: ParentNode, theme: ColorTheme): void {
  for (const plot of plotsIn(root)) {
    if (plot.image) plot.image.setAttribute("src", plot[theme]);
    else plot.link.setAttribute("download", "");
    plot.link.setAttribute("href", plot[theme]);
  }
}
