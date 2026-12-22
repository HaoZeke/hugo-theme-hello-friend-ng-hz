// The images of an article open in a viewer. An image becomes a button for that, unless it links
// to a larger version already.

import { isPlainClick, isPlainKey } from "./lib/dom.ts";
import { fullImage } from "./lib/full-image.ts";
import { type OpenViewer, type ViewedImage, buildImageViewer } from "./lib/image-viewer.ts";
import { collapse } from "./lib/text.ts";
import { webUrl } from "./lib/urls.ts";

const IMAGE_FILE = /\.(?:avif|bmp|gif|jpe?g|png|svg|webp)$/i;
const DECORATION = '[aria-hidden="true"], [role="presentation" i], [role="none" i]';
/** Images that are part of a component, or that the author has left out. */
const EXCLUDED = [
  ".no-lightbox, [data-no-lightbox], .author__bio, .sharing-icons, .webmentions-container",
  ".ookcite-card, .packages-catalog, .footer, header, nav, button",
].join();

const article = document.querySelector(".post-content") ?? document.querySelector("main article");
// Without dialogs, everything stays as the page was written.
if (article && "HTMLDialogElement" in window) mountLightbox(article);

function mountLightbox(article: Element): void {
  const images: ViewedImage[] = [];
  let openViewer: OpenViewer | undefined;

  for (const img of article.querySelectorAll("img")) {
    const caption = captionOf(img);
    if (img.matches(DECORATION) || (img.getAttribute("alt")?.trim() === "" && !caption)) continue;
    if (img.closest(EXCLUDED)) continue;
    const link = img.closest<HTMLAnchorElement>("a[href]");
    if (link && (link.hasAttribute("aria-haspopup") || !leadsToImage(link, img))) continue;
    if (!fullImage(img, link)) continue;

    const trigger: HTMLElement = link ?? img;
    if (!link) makeButton(img, img.alt.trim() || caption);
    trigger.setAttribute("aria-haspopup", "dialog");
    img.dataset.lightboxReady = "true";
    const at = images.push({ img, link, caption }) - 1;
    trigger.addEventListener("click", (event) => {
      if (!isPlainClick(event)) return;
      event.preventDefault();
      openViewer ??= buildImageViewer(images);
      openViewer(at, trigger);
    });
  }
}

function captionOf(img: HTMLImageElement): string {
  const caption = img.closest("figure")?.querySelector("figcaption")?.textContent ?? "";
  return collapse(caption) || img.alt.trim() || img.title.trim();
}

/** Other links around an image lead to a page, and stay what they are. */
function leadsToImage(link: HTMLAnchorElement, img: HTMLImageElement): boolean {
  if (!webUrl(link.href)) return false;
  return IMAGE_FILE.test(link.pathname) || [fullImage(img), img.src, img.currentSrc].includes(link.href);
}

/**
 * Makes the image itself the button. One around it would be only as wide as what is in it, and the
 * image would lose the place and the size that the styles of the page give it.
 */
function makeButton(img: HTMLImageElement, name: string): void {
  img.tabIndex = 0;
  img.setAttribute("role", "button");
  img.setAttribute("aria-label", name ? `Enlarge image: ${name}` : "Enlarge image");

  // As on any button, Enter works when it goes down, and Space when it comes up.
  img.addEventListener("keydown", (event) => {
    if (!isButtonKey(event)) return;
    // Space would scroll the page, and Enter would go on to the viewer that it has just opened.
    event.preventDefault();
    if (event.key === "Enter" && !event.repeat) img.click();
  });
  img.addEventListener("keyup", (event) => {
    if (isButtonKey(event) && event.key === " ") img.click();
  });
}

function isButtonKey(event: KeyboardEvent): boolean {
  return isPlainKey(event) && !event.shiftKey && (event.key === "Enter" || event.key === " ");
}
