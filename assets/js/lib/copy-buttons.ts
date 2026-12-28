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
  lastObservedWidth?: number | undefined;
}

export interface CopyButtonsOptions {
  /** Defers the initial wrap-button overflow measurement to the next animation frame. */
  deferWrapSync?: boolean;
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
  const targetsByPre = new Map<Element, WrapTarget>();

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
        const target: WrapTarget = { wrapper, header, pre };
        wrapTargets.push(target);
        targetsByPre.set(pre, target);
      }
    }
  }

  if (wrapTargets.length) {
    const pendingTargets = new Set<WrapTarget>();
    let frameId: number | undefined;
    const flushWrapSync = (): void => {
      if (signal?.aborted || !pendingTargets.size) return;
      const batch = [...pendingTargets];
      pendingTargets.clear();
      syncWrapTargets(batch, getStatus);
    };
    const scheduleWrapSync = (): void => {
      if (signal?.aborted || !pendingTargets.size) return;
      if (typeof requestAnimationFrame !== "function") {
        flushWrapSync();
        return;
      }
      if (frameId !== undefined) return;
      frameId = requestAnimationFrame(() => {
        frameId = undefined;
        flushWrapSync();
      });
    };
    const resizeObserver =
      "ResizeObserver" in globalThis
        ? new ResizeObserver((entries) => {
            for (const entry of entries) {
              const target = targetsByPre.get(entry.target);
              if (!target) continue;
              const rawWidth = (entry.contentRect as DOMRectReadOnly | undefined)?.width;
              if (typeof rawWidth === "number") {
                const width = Math.round(rawWidth);
                if (target.lastObservedWidth === width) continue;
                target.lastObservedWidth = width;
              }
              pendingTargets.add(target);
            }
            if (pendingTargets.size) scheduleWrapSync();
          })
        : undefined;
    signal?.addEventListener(
      "abort",
      () => {
        if (frameId !== undefined && typeof cancelAnimationFrame === "function") {
          cancelAnimationFrame(frameId);
        }
        frameId = undefined;
        pendingTargets.clear();
        resizeObserver?.disconnect();
      },
      { once: true },
    );

    if (options?.deferWrapSync && typeof requestAnimationFrame === "function") {
      for (const target of wrapTargets) pendingTargets.add(target);
      scheduleWrapSync();
    } else {
      syncWrapTargets(wrapTargets, getStatus);
    }

    for (const { pre } of wrapTargets) resizeObserver?.observe(pre);

    if (document.fonts?.ready && document.fonts.status !== "loaded") {
      void document.fonts.ready.then(() => {
        if (signal?.aborted) return;
        for (const target of wrapTargets) pendingTargets.add(target);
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
