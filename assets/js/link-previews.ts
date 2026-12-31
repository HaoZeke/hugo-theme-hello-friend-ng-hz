// Shows what a link in the text leads to, in a box next to it: after the mouse has rested on the link
// for a moment, or once the keyboard has reached it. The reader can turn this off for the whole site.

import { isDialogOpen } from "./lib/dialog.ts";
import { append, byId, isPlainClick } from "./lib/dom.ts";
import { t } from "./lib/i18n.ts";
import { otherSites } from "./lib/other-sites.ts";
import { onPreferenceChange, readPreference, savePreference } from "./lib/preference.ts";
import { type Preview, type PreviewSource, previewSource } from "./lib/preview-source.ts";
import { singleKeyShortcutsEnabled } from "./lib/shortcuts.ts";
import { addStatus, announce } from "./lib/status.ts";

const PREFERENCE = "hf-link-previews";
const LINKS = ".post-content a[href]";
/** Links that are tools of the page. */
const TOOLS = ".footnote-ref, .footnote-backref, .citation-backref, .heading-anchor, [download]";
/** Parts of a page whose links have no previews, or a single link without one. */
const NO_PREVIEWS = "pre, [data-no-preview]";

/** A mouse that only passes over a link loads nothing. */
const LOAD_AFTER = 120;
const SHOW_AFTER = 400;
/** Longer, so that no box comes up for someone who goes on with the Tab key at once. */
const SHOW_AFTER_FOCUS = 800;
const HIDE_AFTER = 280;
const SAY_FOR = 5000;
/** What stays free between a preview and the edges of the window, and between it and its link. */
const EDGE = 12;
const GAP = 10;
/** How far a preview starts to the left of the mouse, which can then go straight to it. */
const REACH = 40;

interface Box {
  root: HTMLElement;
  head: HTMLElement;
  place: HTMLElement;
  text: HTMLElement;
}

interface JumpBackChip {
  root: HTMLElement;
  go: HTMLButtonElement;
}

interface JumpEntry {
  y: number;
  link: HTMLAnchorElement;
  label: string;
}

const MAX_JUMP_HISTORY = 10;

const localSource = previewSource();
const sources = [localSource, otherSites(document.currentScript?.dataset.otherSites)];
/** The switch in the list of keyboard shortcuts, on a site that has the list. */
const setting = byId<HTMLInputElement>("link-previews-enabled");

let isOn = true;
let box: Box | undefined;
let statusRegion: HTMLElement | undefined;
let statusSilence: ReturnType<typeof setTimeout> | undefined;
let jumpChip: JumpBackChip | undefined;
const jumpHistory: JumpEntry[] = [];
/** The link that the reader is on, also when its preview is not open yet, or not any more. */
let current: HTMLAnchorElement | null = null;
/** The link whose preview is open. */
let shown: HTMLAnchorElement | undefined;
/** Where the mouse is. Undefined when the reader has come to the link with the keyboard. */
let mouse: { x: number; y: number } | undefined;
/** Last pointer type seen on pointerdown so touch/pen taps on in-page references can open a popover. */
let lastPointerType = "";
/** Link whose tap preview was just dismissed by a second tap on the same link. */
let dismissedByTap: HTMLAnchorElement | undefined;
/** Goes up with everything that the reader does. A preview that was planned before then does not open. */
let turn = 0;
let closing: ReturnType<typeof setTimeout> | undefined;

// Without popovers, links stay as they are.
if ("showPopover" in HTMLElement.prototype) mount();

function mount(): void {
  if (setting) mountSetting(setting);
  showChoice();
  onPreferenceChange(PREFERENCE, showChoice);

  // A link that the page scrolls under the mouse sends no such event, and gets no preview.
  document.addEventListener("pointermove", ({ pointerType, buttons, target, clientX, clientY }) => {
    if (pointerType !== "mouse" || buttons) return; // With a button down, the reader selects text.
    if (isInBox(target)) {
      stay();
      return;
    }
    const link = linkAt(target);
    if (!link && !mouse) return; // What the keyboard has opened stays while the mouse is not on a link.
    mouse = { x: clientX, y: clientY };
    goTo(link, SHOW_AFTER);
  });
  document.documentElement.addEventListener("pointerleave", () => {
    if (mouse) goTo(null);
  });
  document.addEventListener("focusin", ({ target }) => {
    if (isInBox(target)) return;
    const link = linkAt(target);
    if (link !== shown) dismiss();
    if (!(target as Element).matches(":focus-visible")) return; // A click gives a link the focus too.
    mouse = undefined;
    goTo(link, SHOW_AFTER_FOCUS);
  });

  document.addEventListener("pointerdown", ({ pointerType, target }) => {
    lastPointerType = pointerType;
    dismissedByTap = pointerType === "touch" || pointerType === "pen" ? shown : undefined;
    if (!isInBox(target)) dismiss();
  });
  document.addEventListener("click", (event) => {
    if (event.defaultPrevented) return;
    if (isInBox(event.target)) return;
    const link = linkAt(event.target);
    if (!link) return;
    const rawHref = link.getAttribute("href") ?? "";
    if (!rawHref.startsWith("#") || rawHref.length <= 1) return;
    const isTouchOrPen = lastPointerType === "touch" || lastPointerType === "pen";
    if (isTouchOrPen && isOn) {
      if (dismissedByTap === link) {
        dismissedByTap = undefined;
        void maybeRecordDirectCrossrefJump(link);
        return;
      }
      const source = sourceFor(link);
      if (!source) return;
      event.preventDefault();
      mouse = undefined;
      void openTap(link, source);
      return;
    }
    if (isPlainClick(event)) void maybeRecordDirectCrossrefJump(link);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (shown) {
      event.preventDefault();
      dismiss();
      return;
    }
    if (jumpChip && !jumpChip.root.hidden && jumpChip.root.contains(document.activeElement)) {
      event.preventDefault();
      dismissJumpBack();
    }
  });

  // The browser scrolls to a link that gets the focus. So only the mouse can be on another one now.
  const onScroll = (): void => (mouse ? leave() : hide());
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll);
  window.addEventListener("pagehide", leave);
}

function linkAt(target: EventTarget | null): HTMLAnchorElement | null {
  return target instanceof Element ? target.closest<HTMLAnchorElement>(LINKS) : null;
}

function isInBox(target: EventTarget | null): boolean {
  return target instanceof Node && box?.root.contains(target) === true;
}

/** The reader has come to a link, or has left one. */
function goTo(link: HTMLAnchorElement | null, showAfter = 0): void {
  if (link && link === shown) stay();
  if (link === current) return;
  current = link;
  turn += 1;
  if (shown) {
    clearTimeout(closing);
    closing = setTimeout(hide, HIDE_AFTER);
  }
  const source = link && isOn && sourceFor(link);
  if (source) void plan(link, source, showAfter);
}

/** Who knows what a link leads to. Undefined when it can have no preview. */
function sourceFor(link: HTMLAnchorElement): PreviewSource | undefined {
  if (link.matches(TOOLS) || link.closest(NO_PREVIEWS) || !link.textContent?.trim()) return undefined;
  return sources.find((source) => source.has(link));
}

/** The mouse is on the preview, or is back on its link. */
function stay(): void {
  clearTimeout(closing);
  turn += 1; // A link that it has crossed on its way gets no preview.
  current = shown ?? null;
}

async function plan(link: HTMLAnchorElement, source: PreviewSource, showAfter: number): Promise<void> {
  const planned = turn;
  await pause(LOAD_AFTER);
  if (planned !== turn) return;
  const reading = source.read(link).catch(() => undefined); // The link itself still works.
  const [preview] = await Promise.all([reading, pause(showAfter - LOAD_AFTER)]);
  if (preview && planned === turn) show(link, preview);
}

async function openTap(link: HTMLAnchorElement, source: PreviewSource): Promise<void> {
  const planned = (turn += 1);
  const preview = await source.read(link).catch(() => undefined);
  if (preview && planned === turn) show(link, preview, true);
}

function pause(time: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, time));
}

function show(
  link: HTMLAnchorElement,
  { place, title, details, content, lang, crossref }: Preview,
  interactive = false,
): void {
  hide();
  box ??= buildBox();
  const { root, head, text } = box;
  box.place.textContent = place;
  if (crossref) root.dataset.crossrefKind = crossref;
  else delete root.dataset.crossrefKind;
  head.querySelector(".link-preview__actions")?.remove();
  if (interactive || crossref !== undefined) {
    const actions = append(head, "div", "link-preview__actions");
    const rawHref = link.getAttribute("href");
    if (rawHref) {
      const jump = append(actions, "a", "link-preview__jump", t("linkPreviewJump", "Jump to reference"));
      jump.href = rawHref;
      jump.addEventListener("click", () => {
        if (crossref !== undefined) pushJumpBack(link);
        dismiss();
      });
    }
    const close = append(actions, "button", "link-preview__close", "×");
    close.type = "button";
    close.setAttribute("aria-label", t("linkPreviewClose", "Close preview"));
    close.addEventListener("click", () => {
      dismiss();
      link.focus({ preventScroll: true });
    });
  }
  text.replaceChildren();
  text.lang = lang;
  if (title) append(text, "p", "link-preview__title", title);
  if (details) append(text, "p", "link-preview__details", details);
  // Figures, tables and formulas have their styles only in an element with the class of an article.
  if (content.length) append(text, "div", "link-preview__content post-content").append(...content);

  shown = link;
  link.setAttribute("aria-details", root.id);
  root.showPopover();
  root.scrollTop = 0;
  putBeside(link, root);
}

/** Closes the preview. Another one that is planned opens all the same. */
function hide(): void {
  clearTimeout(closing);
  if (!shown || !box) return;
  const link = shown;
  shown = undefined;
  link.removeAttribute("aria-details");
  if (box.root.contains(document.activeElement)) link.focus({ preventScroll: true });
  box.root.hidePopover();
}

/** Closes the preview, and opens none before the reader comes to a link again. */
function dismiss(): void {
  turn += 1;
  hide();
}

/** The same, when the reader can be on another link without having moved the mouse. */
function leave(): void {
  current = null;
  dismiss();
}

function buildBox(): Box {
  const root = append(document.body, "div", "link-preview");
  root.id = "link-preview";
  root.popover = "manual"; // One of the kind "auto" would close a footnote that is open.
  root.tabIndex = -1;
  root.setAttribute("role", "note");
  root.setAttribute("aria-label", t("linkPreviewLabel", "Link preview"));
  const head = append(root, "div", "link-preview__head");
  const place = append(head, "span", "link-preview__place");
  if (setting) {
    const button = append(head, "button", "link-preview__off", t("linkPreviewTurnOff", "Turn off"));
    button.type = "button";
    button.setAttribute("aria-label", t("linkPreviewTurnOffLabel", "Turn off link previews"));
    button.addEventListener("click", () => setting.click());
  }
  return { root, head, place, text: append(root, "div", "link-preview__text") };
}

/**
 * Puts a preview above its link, or below it when there is more space, and never on it. One side of
 * the box is fixed, so that it grows away from the link when an image in it has loaded.
 */
function putBeside(link: HTMLAnchorElement, root: HTMLElement): void {
  const set = (name: string, value: number | "auto"): void =>
    root.style.setProperty(`--link-preview-${name}`, value === "auto" ? value : `${Math.round(value)}px`);
  const { clientWidth, clientHeight } = document.documentElement;
  const { left, top, bottom } = link.getBoundingClientRect();
  const above = top - GAP - EDGE;
  const below = clientHeight - bottom - GAP - EDGE;

  root.style.removeProperty("--link-preview-space"); // For the height that it has with enough space.
  const { width, height } = root.getBoundingClientRect();
  const isAbove = height <= above || above >= below;
  set("space", isAbove ? above : below);
  set("top", isAbove ? "auto" : bottom + GAP);
  set("bottom", isAbove ? clientHeight - top + GAP : "auto");
  const start = mouse ? mouse.x - REACH : left;
  set("left", Math.max(EDGE, Math.min(start, clientWidth - EDGE - width)));
}

function mountSetting(field: HTMLInputElement): void {
  statusRegion ??= addStatus(document.body, "link-previews-status");
  field.addEventListener("change", () => {
    savePreference(PREFERENCE, field.checked ? "on" : "off");
    showChoice();
    if (isDialogOpen()) return; // The switch is in view there.
    say(
      isOn
        ? t("linkPreviewsOn", "Link previews are on.")
        : `${t("linkPreviewsOff", "Link previews are off.")} ${wayBack()}`,
    );
  });
}

function say(message: string): void {
  statusRegion ??= addStatus(document.body, "link-previews-status");
  announce(statusRegion, message);
  clearTimeout(statusSilence);
  statusSilence = setTimeout(() => statusRegion?.replaceChildren(), SAY_FOR);
}

/** Records a jump-back position when a plain click follows an out-of-view same-page scholarly cross-reference. */
async function maybeRecordDirectCrossrefJump(link: HTMLAnchorElement): Promise<void> {
  if (link.matches(TOOLS) || link.closest(NO_PREVIEWS) || !localSource.has(link)) return;
  const preview = await localSource.read(link).catch(() => undefined);
  if (preview?.crossref !== undefined) pushJumpBack(link);
}

function pushJumpBack(link: HTMLAnchorElement): void {
  const y = window.scrollY;
  const label = jumpOriginLabel(link);
  if (jumpHistory.length >= MAX_JUMP_HISTORY) jumpHistory.shift();
  jumpHistory.push({ y, link, label });
  showJumpBack(label);
}

function jumpOriginLabel(link: HTMLAnchorElement): string {
  const section = link.closest(".post-content");
  if (section) {
    let previous: Element | null = null;
    for (const heading of section.querySelectorAll("h2, h3, h4")) {
      if (heading.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING) previous = heading;
      else break;
    }
    const text = previous?.textContent?.replace(/#$/, "").trim();
    if (text) return text;
  }
  return link.textContent?.trim() || t("articleJumpBackFallback", "previous position");
}

function showJumpBack(label: string): void {
  jumpChip ??= buildJumpBackChip();
  jumpChip.go.textContent = t("articleJumpBackButton", "Back to {label}", { label });
  jumpChip.root.hidden = false;
}

function returnFromJump(): void {
  const entry = jumpHistory.pop();
  if (!entry) {
    if (jumpChip) jumpChip.root.hidden = true;
    return;
  }
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
  window.scrollTo?.({ top: entry.y, behavior: reduced ? "auto" : "smooth" });
  if (entry.link.isConnected) entry.link.focus({ preventScroll: true });
  const next = jumpHistory.at(-1);
  if (next) showJumpBack(next.label);
  else if (jumpChip) jumpChip.root.hidden = true;
  say(t("articleJumpBackReturned", "Returned to previous position."));
}

function dismissJumpBack(): void {
  jumpHistory.length = 0;
  if (jumpChip) jumpChip.root.hidden = true;
}

function buildJumpBackChip(): JumpBackChip {
  const root = append(document.body, "aside", "article-jump-back");
  root.setAttribute("role", "region");
  root.setAttribute("aria-label", t("articleJumpBackRegion", "Return to previous reading position"));
  root.hidden = true;
  const go = append(root, "button", "article-jump-back__go");
  go.type = "button";
  go.addEventListener("click", returnFromJump);
  const dismissBtn = append(root, "button", "article-jump-back__dismiss", "\u00d7");
  dismissBtn.type = "button";
  dismissBtn.setAttribute("aria-label", t("articleJumpBackDismiss", "Dismiss return button"));
  dismissBtn.addEventListener("click", dismissJumpBack);
  return { root, go };
}

function wayBack(): string {
  return singleKeyShortcutsEnabled()
    ? t("linkPreviewsWayBackKey", "Press L to turn them on again.")
    : t("linkPreviewsWayBackShortcuts", "The list of keyboard shortcuts has a switch for them.");
}

/** Follows the reader's choice, and shows it in the list of keyboard shortcuts. */
function showChoice(): void {
  isOn = readPreference(PREFERENCE) !== "off";
  if (setting) setting.checked = isOn;
  if (!isOn) dismiss();
}
