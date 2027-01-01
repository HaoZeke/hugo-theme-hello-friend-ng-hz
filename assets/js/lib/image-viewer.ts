// A dialog that shows the images of a page at their full size, one at a time.

import { currentTheme } from "./color-theme.ts";
import { mountDialog, openDialog } from "./dialog.ts";
import { append, isPlainKey, placeAfterKey } from "./dom.ts";
import { fullImage } from "./full-image.ts";
import { t } from "./i18n.ts";
import { singleKeyShortcutsEnabled } from "./shortcuts.ts";
import { addStatus, announce } from "./status.ts";

export interface ViewedImage {
  img: HTMLImageElement;
  /** The link that the image is in, when it leads to a larger version. */
  link: HTMLAnchorElement | null;
  caption: string;
}

/** Shows one of the images. The focus goes back to the opener afterwards. */
export type OpenViewer = (images: readonly ViewedImage[], at: number, opener: HTMLElement) => void;

/** A viewer for all images of a page. It is built when it is first opened. */
export function imageViewer(): OpenViewer {
  let open: OpenViewer | undefined;
  return (images, at, opener) => {
    open ??= buildImageViewer();
    open(images, at, opener);
  };
}

function buildImageViewer(): OpenViewer {
  const dialog = append(document.body, "dialog", "lightbox");
  dialog.id = "article-lightbox";
  dialog.setAttribute("aria-label", t("imageViewerLabel", "Image viewer"));
  const panel = append(dialog, "div", "lightbox__panel");

  const toolbar = append(panel, "div", "lightbox__toolbar");
  const counter = append(toolbar, "span", "lightbox__counter");
  counter.setAttribute("aria-hidden", "true"); // The status says it too.
  const status = addStatus(toolbar, "screen-reader-text lightbox__status");
  const actions = append(toolbar, "div", "lightbox__actions");
  const size = addButton(actions, "lightbox__btn lightbox__size", t("imageViewerActualSize", "Actual size"));
  size.hidden = true;
  const colors = addButton(
    actions,
    "lightbox__btn lightbox__toggle",
    t("imageViewerOriginalColors", "Original colors"),
  );
  const original = append(actions, "a", "lightbox__btn lightbox__open", t("imageViewerOpenOriginal", "Open original"));
  original.target = "_blank";
  original.rel = "noopener noreferrer";
  const close = addButton(actions, "lightbox__btn lightbox__close", "×", t("imageViewerClose", "Close image viewer"));
  close.dataset.dialogClose = "";
  close.autofocus = true;

  const stage = append(panel, "div", "lightbox__stage");
  const previous = addButton(
    stage,
    "lightbox__nav lightbox__nav--prev",
    "‹",
    t("imageViewerPrevious", "Previous image"),
  );
  const figure = append(stage, "figure", "lightbox__figure");
  const viewport = append(figure, "div", "lightbox__viewport");
  viewport.id = "lightbox-viewport";
  viewport.setAttribute("role", "group");
  viewport.setAttribute("aria-label", t("imageViewerActualSize", "Actual size"));
  size.setAttribute("aria-controls", viewport.id);
  const picture = append(viewport, "img", "lightbox__img");
  picture.decoding = "async";
  const caption = append(figure, "figcaption", "lightbox__caption");
  const next = addButton(stage, "lightbox__nav lightbox__nav--next", "›", t("imageViewerNext", "Next image"));
  mountDialog(dialog);

  let images: readonly ViewedImage[] = [];
  let shown = 0;

  // Only the picture scrolls. The caption, close button and navigation stay in place.
  const fit = (): void => {
    size.setAttribute("aria-pressed", "false");
    viewport.removeAttribute("tabindex");
    viewport.scrollLeft = 0;
    viewport.scrollTop = 0;
  };
  const checkSize = (): void => {
    if (!dialog.open || viewport.tabIndex === 0) return;
    const fits = picture.naturalWidth <= picture.clientWidth && picture.naturalHeight <= picture.clientHeight;
    if (fits && document.activeElement === size) close.focus();
    size.hidden = fits || !picture.clientWidth;
  };
  new ResizeObserver(checkSize).observe(picture);
  picture.addEventListener("load", checkSize);
  size.addEventListener("click", () => {
    if (viewport.tabIndex === 0) {
      fit();
      checkSize();
      return;
    }
    size.setAttribute("aria-pressed", "true");
    viewport.tabIndex = 0;
    viewport.scrollLeft = (viewport.scrollWidth - viewport.clientWidth) / 2;
    viewport.scrollTop = (viewport.scrollHeight - viewport.clientHeight) / 2;
    viewport.focus({ preventScroll: true });
  });

  const showOriginalColors = (isOriginal: boolean): void => {
    figure.dataset.rawColors = String(isOriginal);
    colors.setAttribute("aria-pressed", String(isOriginal));
  };

  /** Shows the image at this place. The ends are joined. */
  const show = (at: number): void => {
    shown = (at + images.length) % images.length;
    const image = images[shown];
    if (!image) return;
    const { img, link } = image;
    const address = fullImage(img, link);
    const name = image.caption || img.alt.trim();
    if (document.activeElement === viewport) close.focus();
    fit();
    picture.src = address;
    picture.alt = img.alt.trim() || name;
    caption.textContent = image.caption;
    caption.hidden = !image.caption;
    original.href = address;
    // Opened as a page, a drawing could run scripts of its own.
    original.toggleAttribute("download", /\.svgz?$/i.test(original.pathname));

    const kind = kindOf(img);
    figure.className = kind ? `lightbox__figure is-${kind}` : "lightbox__figure";
    const isInverted = (kind === "plot" || kind === "drawing") && isDark();
    if (!isInverted && document.activeElement === colors) close.focus();
    colors.hidden = !isInverted;
    showOriginalColors(false);
    checkSize();

    counter.textContent = images.length > 1 ? `${shown + 1} / ${images.length}` : "";
    announce(status, [counter.textContent, name].filter(Boolean).join(": ") || t("imageViewerImage", "Image"));
  };

  const toggleColors = (): void => showOriginalColors(figure.dataset.rawColors !== "true");
  colors.addEventListener("click", toggleColors);
  previous.addEventListener("click", () => show(shown - 1));
  next.addEventListener("click", () => show(shown + 1));
  dialog.addEventListener("keydown", (event) => {
    if (!isPlainKey(event)) return;
    // Arrow, Home and End keys scroll a focused image at its actual size.
    if (event.target === viewport && /^(Arrow(Left|Right)|Home|End)$/.test(event.key)) return;
    const at = placeAfterKey(event.key, shown, images.length, ["ArrowRight", "ArrowLeft"]);
    if (at !== undefined && images.length > 1) show(at);
    else if (event.key === "c" && !colors.hidden && singleKeyShortcutsEnabled()) toggleColors();
    else return;
    event.preventDefault();
  });

  return (others, at, opener) => {
    images = others;
    previous.hidden = next.hidden = images.length < 2;
    show(at);
    openDialog(dialog, opener);
    checkSize();
  };
}

function addButton(parent: ParentNode, className: string, text: string, label = ""): HTMLButtonElement {
  const button = append(parent, "button", className, text);
  button.type = "button";
  if (label) button.setAttribute("aria-label", label);
  return button;
}

/** The kind of a figure whose colors depend on the theme. The author gives it as a class. */
function kindOf(img: HTMLImageElement): string | undefined {
  const parts = [img, img.closest("picture"), img.closest("figure")];
  const has = (name: string): boolean => parts.some((part) => part?.classList.contains(name));
  return has("no-invert") ? undefined : ["plot", "drawing", "diagram"].find(has);
}

/** Whether plots and drawings are shown inverted. With forced colors, they never are. */
function isDark(): boolean {
  return currentTheme() === "dark" && !matchMedia("(forced-colors: active)").matches;
}
