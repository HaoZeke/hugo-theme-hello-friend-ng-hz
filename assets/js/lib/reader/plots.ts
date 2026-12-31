// A figure can have a separate drawing for a dark page. Its link opens the
// same drawing at full size, even when the browser prefers the other theme.

import type { ColorTheme } from "../color-theme.ts";
import { isPlainClick } from "../dom.ts";
import { download } from "../download.ts";
import { sameOriginUrl } from "../urls.ts";

/** Both versions come from the site that serves the book. */
export function plotsIn(root: ParentNode) {
  const plots = [];
  for (const link of root.querySelectorAll("figure[data-plot-pair] a[data-light][data-dark]")) {
    const image = link.querySelector("img");
    if (!image && !link.closest("figcaption.figure-links, figcaption .figure-links")) continue;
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

/** A browser can send a download straight to the network. Ask the worker for the PNG first. */
export function mountPlotDownloads(article: HTMLElement, signal: AbortSignal): void {
  article.addEventListener(
    "click",
    (event) => {
      if (!isPlainClick(event) || !(event.target instanceof Element) || !navigator.serviceWorker?.controller) return;
      const link = event.target.closest<HTMLAnchorElement>("figure[data-plot-pair] .figure-links a[download]");
      const address = link && sameOriginUrl(link.href);
      if (!address) return;
      const name = new URL(address).pathname.split("/").at(-1);
      if (!name?.endsWith(".png")) return;
      event.preventDefault();
      void saveDrawing(address, name);
    },
    { signal },
  );
}

async function saveDrawing(address: string, name: string): Promise<void> {
  const reply = await fetch(address, { mode: "same-origin" }).catch(() => undefined);
  const file = reply?.ok && (await reply.blob().catch(() => undefined));
  if (file && file.type === "image/png" && file.size) {
    download(file, name);
    return;
  }
  // Leave other responses to the browser, as with a link on the article itself.
  const link = document.createElement("a");
  link.href = address;
  link.download = name;
  link.click();
}

/** A printed chapter uses light paper whatever the reader chooses for the screen. */
export function preparePlotPrinting(article: Element): void {
  const doc = article.ownerDocument;
  for (const { image, light } of plotsIn(article)) {
    if (!image) continue;
    let picture = image.closest("picture");
    if (!picture) {
      // A book that carries only the fallback image can still name both drawings on the site.
      picture = doc.createElement("picture");
      image.replaceWith(picture);
      picture.append(image);
    }
    if (picture.querySelector('source[media="print"]')) continue;
    const paper = doc.createElement("source");
    paper.media = "print";
    paper.srcset = light;
    picture.prepend(paper);
  }
}
