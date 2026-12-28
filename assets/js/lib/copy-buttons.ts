// Copy and wrap controls for code blocks, citation boxes, and heading permalink anchors.

import { copyFor } from "./clipboard.ts";
import { isPlainClick } from "./dom.ts";
import { t } from "./i18n.ts";
import { codeIn, textOf } from "./listing.ts";
import { addStatus, announce } from "./status.ts";

const mountedButtons = new WeakSet<Element>();
const mountedWrapBlocks = new WeakSet<Element>();
const mountedAnchors = new WeakSet<Element>();

interface WrapTarget {
  wrapper: HTMLElement;
  header: HTMLElement;
  pre: HTMLElement;
  button?: HTMLButtonElement | undefined;
  lastWrapped?: boolean | undefined;
}

export interface CopyButtonsOptions {
  /** Defers the initial wrap-button overflow measurement to the next animation frame. */
  deferWrapSync?: boolean;
  /** Container element watched by ResizeObserver for width changes (defaults to text or document.body). */
  observe?: Element | null;
}

/** Adds copy, wrap, and permalink-copy controls to a container. Announcements go into box. */
export function mountCopyButtons(
  text: ParentNode,
  box: ParentNode,
  signal?: AbortSignal,
  options?: CopyButtonsOptions,
): void {
  let status: HTMLElement | undefined;
  const getStatus = (): HTMLElement => (status ??= addStatus(box));

  const mount = (button: HTMLElement, target: Element, trim = false): void => {
    if (mountedButtons.has(button)) return;
    mountedButtons.add(button);
    const region = getStatus();
    button.addEventListener("click", () => copyCode(button, target, region, trim));
  };

  const wrapTargets: WrapTarget[] = [];

  for (const block of text.querySelectorAll(".highlight")) {
    // A block with a header bar keeps its button there; any other block holds it itself.
    const header = block.parentElement?.querySelector<HTMLElement>(":scope > .code-block__header");
    const code = codeIn(block);
    if (!code) continue;
    if (!(header ?? block).querySelector(":scope > .copy-code-button")) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "copy-code-button";
      button.textContent = t("copy", "Copy");
      button.setAttribute("aria-label", t("copyCodeLabel", "Copy code to clipboard"));
      if (header) header.append(button);
      else block.prepend(button);
      mount(button, code);
    }

    const wrapper = block.parentElement?.classList.contains("code-block") ? block.parentElement : null;
    if (
      wrapper &&
      header &&
      !wrapper.classList.contains("code-block--oneline") &&
      !mountedWrapBlocks.has(wrapper)
    ) {
      const pre =
        block.querySelector<HTMLElement>(".lntd:last-child pre") ??
        block.querySelector<HTMLElement>(":scope > pre");
      if (pre) {
        mountedWrapBlocks.add(wrapper);
        wrapTargets.push({ wrapper, header, pre });
      }
    }
  }

  if (wrapTargets.length) {
    // Observe one stable container instead of every <pre>, keeping ResizeObserver work O(1) per frame.
    const observed =
      options?.observe ??
      (text instanceof Element
        ? text
        : "body" in text && text.body instanceof Element
          ? text.body
          : document.body);
    let lastObservedWidth: number | undefined;
    let frameId: number | undefined;
    let syncQueued = false;
    const flushWrapSync = (): void => {
      syncQueued = false;
      if (signal?.aborted) return;
      syncWrapTargets(wrapTargets, getStatus);
    };
    const scheduleWrapSync = (): void => {
      if (signal?.aborted) return;
      if (typeof requestAnimationFrame !== "function") {
        flushWrapSync();
        return;
      }
      if (syncQueued) return;
      syncQueued = true;
      frameId = requestAnimationFrame(() => {
        frameId = undefined;
        flushWrapSync();
      });
    };
    const resizeObserver =
      observed && typeof ResizeObserver === "function"
        ? new ResizeObserver((entries) => {
            const entry = entries.at(-1);
            const rawWidth = (entry?.contentRect as DOMRectReadOnly | undefined)?.width;
            if (typeof rawWidth === "number") {
              const width = Math.round(rawWidth);
              if (lastObservedWidth === undefined) {
                // Initial mount already ran or queued wrap sync; store baseline width without duplicating work.
                lastObservedWidth = width;
                return;
              }
              if (lastObservedWidth === width) return;
              lastObservedWidth = width;
            }
            scheduleWrapSync();
          })
        : undefined;
    const hasDetailsWrap = Boolean(observed && wrapTargets.some(({ wrapper }) => wrapper.closest("details")));
    const onToggle = (event: Event): void => {
      const target = event.target;
      if (target instanceof Element && target.tagName === "DETAILS" && target.hasAttribute("open")) {
        scheduleWrapSync();
      }
    };
    if (observed && hasDetailsWrap) observed.addEventListener("toggle", onToggle, { capture: true });
    signal?.addEventListener(
      "abort",
      () => {
        if (frameId !== undefined && typeof cancelAnimationFrame === "function") {
          cancelAnimationFrame(frameId);
        }
        frameId = undefined;
        syncQueued = false;
        resizeObserver?.disconnect();
        if (observed && hasDetailsWrap) observed.removeEventListener("toggle", onToggle, { capture: true });
      },
      { once: true },
    );

    if (options?.deferWrapSync && typeof requestAnimationFrame === "function") {
      scheduleWrapSync();
    } else {
      syncWrapTargets(wrapTargets, getStatus);
    }

    if (observed) resizeObserver?.observe(observed);

    if (document.fonts?.ready && document.fonts.status !== "loaded") {
      void document.fonts.ready.then(() => {
        if (signal?.aborted) return;
        scheduleWrapSync();
      });
    }
  }

  for (const element of text.querySelectorAll(".post-code, .cite-this-page")) {
    const buttons = element.querySelectorAll<HTMLElement>(".post-code__copy, .cite-this-page__copy");
    for (const button of buttons) {
      const selector = button.dataset.copyTarget;
      const target = selector
        ? element.querySelector(selector)
        : element.querySelector("[data-code-checkout], .cite-this-page__bibtex");
      if (!target) continue;
      button.hidden = false;
      mount(button, target, Boolean(selector));
    }
  }

  for (const anchor of text.querySelectorAll<HTMLAnchorElement>('a.heading-anchor[href^="#"]')) {
    if (mountedAnchors.has(anchor)) continue;
    mountedAnchors.add(anchor);
    anchor.addEventListener("click", (event) => {
      if (!isPlainClick(event)) return;
      const raw = anchor.getAttribute("href");
      if (!raw) return;
      const url = new URL(raw, location.href).href;
      void copyFor(anchor, {
        text: url,
        status: getStatus(),
        label: null,
        copied: t("linkCopiedToClipboard", "Link copied to clipboard"),
        refused: () => ({ message: t("couldNotCopyLink", "Could not copy link") }),
      });
    });
  }
}

/** Measures all code-block overflow widths in one read pass before applying DOM updates. */
function syncWrapTargets(targets: readonly WrapTarget[], getStatus: () => HTMLElement): void {
  const measured = targets.map((target) => ({
    target,
    wrapped: target.wrapper.dataset.wrapped === "true",
    overflows: target.pre.scrollWidth > target.pre.clientWidth + 1,
  }));
  for (const { target, wrapped, overflows } of measured) {
    applyWrapButton(target, wrapped, overflows, getStatus);
  }
}

function applyWrapButton(
  target: WrapTarget,
  wrapped: boolean,
  overflows: boolean,
  getStatus: () => HTMLElement,
): void {
  let button = target.button;
  if (!button || !button.isConnected) {
    button = target.header.querySelector<HTMLButtonElement>(":scope > .wrap-code-button") ?? undefined;
    target.button = button;
  }
  if (!overflows && !wrapped) {
    if (button) {
      button.remove();
      target.button = undefined;
      target.lastWrapped = undefined;
    }
    return;
  }
  if (!button) {
    button = document.createElement("button");
    button.type = "button";
    button.className = "code-block__button wrap-code-button";
    const copyButton = target.header.querySelector(":scope > .copy-code-button");
    if (copyButton) target.header.insertBefore(button, copyButton);
    else target.header.append(button);
    const wrapButton = button;
    target.button = wrapButton;
    target.lastWrapped = undefined;
    wrapButton.addEventListener("click", () => {
      const next = target.wrapper.dataset.wrapped !== "true";
      if (next) target.wrapper.dataset.wrapped = "true";
      else delete target.wrapper.dataset.wrapped;
      updateWrapButton(wrapButton, next);
      target.lastWrapped = next;
      announce(
        getStatus(),
        next ? t("codeLinesWrapped", "Code lines wrapped") : t("codeLinesUnwrapped", "Code lines unwrapped"),
      );
    });
  }
  if (target.lastWrapped !== wrapped) {
    updateWrapButton(button, wrapped);
    target.lastWrapped = wrapped;
  }
}

function updateWrapButton(button: HTMLButtonElement, wrapped: boolean): void {
  button.setAttribute("aria-pressed", String(wrapped));
  button.textContent = wrapped ? t("unwrapCode", "Unwrap") : t("wrapCode", "Wrap");
  button.setAttribute(
    "aria-label",
    wrapped ? t("unwrapCodeLabel", "Unwrap long lines") : t("wrapCodeLabel", "Wrap long lines"),
  );
}

function copyCode(button: HTMLElement, code: Element, status: HTMLElement, trim: boolean): Promise<void> {
  const raw = textOf(code);
  return copyFor(button, {
    text: trim ? raw.replace(/\s+/g, " ").trim() : raw,
    status,
    copied: t("copiedToClipboard", "Copied to clipboard"),
    refused: () => {
      // The reader cannot copy lines that are folded away. They come into view as for the browser's search.
      const folded = code.querySelector(".code-below")?.shadowRoot?.firstElementChild;
      folded?.dispatchEvent(new Event("beforematch"));
      getSelection()?.selectAllChildren(code);
      return {
        label: t("copyManually", "Copy manually"),
        message: t("textSelectedCopyManually", "Text selected; copy manually"),
      };
    },
  });
}
