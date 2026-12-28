// Copy and wrap controls for code blocks, citation boxes, and heading permalink anchors.

import { copyFor } from "./clipboard.ts";
import { isPlainClick } from "./dom.ts";
import { t } from "./i18n.ts";
import { codeIn, textOf } from "./listing.ts";
import { addStatus, announce } from "./status.ts";

const mountedButtons = new WeakSet<Element>();
const mountedWrapBlocks = new WeakSet<Element>();
const mountedAnchors = new WeakSet<Element>();

/** Adds copy, wrap, and permalink-copy controls to a container. Announcements go into box. */
export function mountCopyButtons(text: ParentNode, box: ParentNode, signal?: AbortSignal): void {
  let status: HTMLElement | undefined;
  const getStatus = (): HTMLElement => (status ??= addStatus(box));

  const mount = (button: HTMLElement, target: Element, trim = false): void => {
    if (mountedButtons.has(button)) return;
    mountedButtons.add(button);
    const region = getStatus();
    button.addEventListener("click", () => copyCode(button, target, region, trim));
  };

  const wrapUpdaters: (() => void)[] = [];
  let frameId: number | undefined;
  const runWrapUpdaters = (): void => {
    if (signal?.aborted) return;
    for (const sync of wrapUpdaters) sync();
  };
  const scheduleWrapSync = (): void => {
    if (signal?.aborted) return;
    if (typeof requestAnimationFrame !== "function") {
      runWrapUpdaters();
      return;
    }
    if (frameId !== undefined) return;
    frameId = requestAnimationFrame(() => {
      frameId = undefined;
      runWrapUpdaters();
    });
  };
  const resizeObserver =
    "ResizeObserver" in globalThis ? new ResizeObserver(scheduleWrapSync) : undefined;
  signal?.addEventListener(
    "abort",
    () => {
      if (frameId !== undefined && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(frameId);
      }
      frameId = undefined;
      resizeObserver?.disconnect();
    },
    { once: true },
  );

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
        const sync = (): void => syncWrapButton(wrapper, header, pre, getStatus);
        wrapUpdaters.push(sync);
        sync();
        resizeObserver?.observe(pre);
      }
    }
  }

  if (wrapUpdaters.length) {
    void document.fonts?.ready?.then(scheduleWrapSync);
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

function syncWrapButton(
  wrapper: HTMLElement,
  header: HTMLElement,
  pre: HTMLElement,
  getStatus: () => HTMLElement,
): void {
  const wrapped = wrapper.dataset.wrapped === "true";
  const overflows = pre.scrollWidth > pre.clientWidth + 1;
  let button = header.querySelector<HTMLButtonElement>(":scope > .wrap-code-button");
  if (!overflows && !wrapped) {
    button?.remove();
    return;
  }
  if (!button) {
    button = document.createElement("button");
    button.type = "button";
    button.className = "code-block__button wrap-code-button";
    const copyButton = header.querySelector(":scope > .copy-code-button");
    if (copyButton) header.insertBefore(button, copyButton);
    else header.append(button);
    const wrapButton = button;
    wrapButton.addEventListener("click", () => {
      const next = wrapper.dataset.wrapped !== "true";
      if (next) wrapper.dataset.wrapped = "true";
      else delete wrapper.dataset.wrapped;
      updateWrapButton(wrapButton, next);
      announce(
        getStatus(),
        next ? t("codeLinesWrapped", "Code lines wrapped") : t("codeLinesUnwrapped", "Code lines unwrapped"),
      );
    });
  }
  updateWrapButton(button, wrapped);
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
