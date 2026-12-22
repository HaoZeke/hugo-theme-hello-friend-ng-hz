// The images of an article open in a viewer. An image gets a button for that, unless it links to
// a larger version already.

import { isPlainClick } from "./lib/dom.ts";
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

    const trigger: HTMLElement = link ?? wrapInButton(img, img.alt.trim() || caption);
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

function wrapInButton(img: HTMLImageElement, name: string): HTMLButtonElement {
  const picture = img.closest("picture") ?? img;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "lightbox__trigger";
  button.setAttribute("aria-label", name ? `Enlarge image: ${name}` : "Enlarge image");
  picture.replaceWith(button);
  button.append(picture);
  return button;
}
