// Selection-anchored discussion bridge for Babbler: adds a Comment action to the
// selection toolbar, renders margin comment markers from W3C TextQuoteSelector anchors,
// and coordinates bidirectional jumps with the Babbler iframe.

import { articleText } from "./article-text.ts";
import { append, scrollBehavior } from "./dom.ts";
import { onFrameLoad, onFrameMessage, sendToFrame } from "./frames.ts";
import { t, tn } from "./i18n.ts";
import { isRecord, records, text } from "./json.ts";
import { colorParts } from "./reader/highlight.ts";
import { type Letters, lettersIn, onlyLetters } from "./reader/letters.ts";
import {
  blockOf,
  type ChapterText,
  inOneLine,
  indexAt,
  type Part,
  partIn,
  reveal,
} from "./reader/text.ts";
import {
  getSelectionQuoteHandle,
  SELECTION_QUOTE_EVENT,
  type SelectionQuoteHandle,
} from "./selection-quote.ts";
import { fetchJson, StatusError } from "./service.ts";
import { addStatus, announce } from "./status.ts";
import { httpsOrigin, serviceId, serviceUrl } from "./urls.ts";

export interface TextQuoteSelector {
  type: "TextQuoteSelector";
  exact: string;
  prefix?: string;
  suffix?: string;
}

export interface CommentAnchor {
  id: string;
  author: string;
  selector: TextQuoteSelector;
  replyCount: number;
}

export interface MatchedAnchor extends Part {
  anchor: CommentAnchor;
  block: HTMLElement;
}

const FRAMES = "#ttech-comments iframe, iframe[data-babbler-frame]";
const MAX_EXACT_BYTES = 1000;
const MAX_CONTEXT_BYTES = 256;
const CONTEXT_CHARS = 32;
const FETCH_TIMEOUT = 8000;
const JUMP_HIGHLIGHT = "babbler-quote-jump";
const JUMP_CLEAR_MS = 2400;
const MENU_EDGE = 12;
const MENU_GAP = 6;
const MAX_ID_CHARS = 128;
const MAX_PREVIEW_CHARS = 110;
const DISALLOWED_CHARS = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F\u200E\u200F\u202A-\u202E\u2066-\u2069]/;
const DISALLOWED_CHARS_GLOBAL = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F\u200E\u200F\u202A-\u202E\u2066-\u2069]+/g;

const encoder = new TextEncoder();

function utf8Bytes(value: string): number {
  return encoder.encode(value).length;
}

function cleanText(raw: string): string {
  return inOneLine(raw.replace(DISALLOWED_CHARS_GLOBAL, "")).trim();
}

/** Keeps the leading code points of `value` whose UTF-8 encoding fits in `maxBytes`. */
function trimUtf8End(value: string, maxBytes: number): string {
  if (utf8Bytes(value) <= maxBytes) return value;
  let out = "";
  let bytes = 0;
  for (const ch of value) {
    const size = utf8Bytes(ch);
    if (bytes + size > maxBytes) break;
    out += ch;
    bytes += size;
  }
  return out.trimEnd();
}

/** Keeps the trailing code points of `value` whose UTF-8 encoding fits in `maxBytes`. */
function trimUtf8Start(value: string, maxBytes: number): string {
  if (utf8Bytes(value) <= maxBytes) return value;
  const chars = [...value];
  const kept: string[] = [];
  let bytes = 0;
  for (let index = chars.length - 1; index >= 0; index -= 1) {
    const ch = chars[index] ?? "";
    const size = utf8Bytes(ch);
    if (bytes + size > maxBytes) break;
    kept.push(ch);
    bytes += size;
  }
  kept.reverse();
  return kept.join("").trimStart();
}

/** Validates an untrusted W3C TextQuoteSelector fail-closed. */
export function parseSelector(raw: unknown): TextQuoteSelector | undefined {
  if (!isRecord(raw) || raw.type !== "TextQuoteSelector") return undefined;
  if (typeof raw.exact !== "string") return undefined;
  if (DISALLOWED_CHARS.test(raw.exact)) return undefined;
  const exact = raw.exact.trim();
  if (!exact || utf8Bytes(exact) > MAX_EXACT_BYTES) return undefined;

  let prefix: string | undefined;
  if (raw.prefix !== undefined && raw.prefix !== null) {
    if (typeof raw.prefix !== "string" || DISALLOWED_CHARS.test(raw.prefix)) return undefined;
    if (utf8Bytes(raw.prefix) > MAX_CONTEXT_BYTES) return undefined;
    if (raw.prefix.trim()) prefix = raw.prefix;
  }

  let suffix: string | undefined;
  if (raw.suffix !== undefined && raw.suffix !== null) {
    if (typeof raw.suffix !== "string" || DISALLOWED_CHARS.test(raw.suffix)) return undefined;
    if (utf8Bytes(raw.suffix) > MAX_CONTEXT_BYTES) return undefined;
    if (raw.suffix.trim()) suffix = raw.suffix;
  }

  return {
    type: "TextQuoteSelector",
    exact,
    ...(prefix !== undefined ? { prefix } : {}),
    ...(suffix !== undefined ? { suffix } : {}),
  };
}

/** Builds a W3C TextQuoteSelector from an active DOM Range inside a parsed article. */
export function selectorFromRange(chapterText: ChapterText, range: Range): TextQuoteSelector | undefined {
  const part = partIn(chapterText, range);
  if (!part) return undefined;
  const exact = trimUtf8End(cleanText(chapterText.text.slice(part.from, part.to)), MAX_EXACT_BYTES);
  if (!exact) return undefined;

  const beforeWindow = cleanText(chapterText.text.slice(Math.max(0, part.from - CONTEXT_CHARS * 4), part.from));
  const beforeChars = [...beforeWindow];
  const prefix = trimUtf8Start(beforeChars.slice(-CONTEXT_CHARS).join(""), MAX_CONTEXT_BYTES);

  const afterWindow = cleanText(chapterText.text.slice(part.to, part.to + CONTEXT_CHARS * 4));
  const afterChars = [...afterWindow];
  const suffix = trimUtf8End(afterChars.slice(0, CONTEXT_CHARS).join(""), MAX_CONTEXT_BYTES);

  return {
    type: "TextQuoteSelector",
    exact,
    ...(prefix ? { prefix } : {}),
    ...(suffix ? { suffix } : {}),
  };
}

function validId(raw: unknown): string {
  const value = text(raw).trim();
  return value && value.length <= MAX_ID_CHARS ? value : "";
}

function countVisibleReplies(node: Record<string, unknown>): number {
  let total = 0;
  for (const reply of records(node.replies)) {
    if (reply.deleted !== true && reply.awaiting_approval !== true) total += 1;
    total += countVisibleReplies(reply);
  }
  return total;
}

/** Extracts visible anchored comments from a nested GET /api/comments CommentTree array. */
export function parseAnchorsFromTrees(raw: unknown): CommentAnchor[] {
  const out: CommentAnchor[] = [];
  const walk = (nodes: Record<string, unknown>[]): void => {
    for (const node of nodes) {
      const id = validId(node.id);
      const selector = parseSelector(node.selector);
      if (id && selector && node.deleted !== true && node.awaiting_approval !== true) {
        out.push({
          id,
          author: text(node.user_name).trim(),
          selector,
          replyCount: countVisibleReplies(node),
        });
      }
      walk(records(node.replies));
    }
  };
  walk(records(raw));
  return out;
}

/** Extracts anchored comments from a flat ttech-comments-anchors postMessage payload. */
export function parseAnchorsFromList(raw: unknown): CommentAnchor[] {
  const out: CommentAnchor[] = [];
  for (const item of records(raw)) {
    const id = validId(item.id);
    const selector = parseSelector(item.selector);
    if (!id || !selector) continue;
    const replyCount =
      typeof item.reply_count === "number" && Number.isSafeInteger(item.reply_count) && item.reply_count >= 0
        ? item.reply_count
        : 0;
    out.push({
      id,
      author: text(item.author || item.user_name).trim(),
      selector,
      replyCount,
    });
  }
  return out;
}

/** Resolves a W3C TextQuoteSelector back to its span and enclosing block inside `.post-content`. */
export function matchSelector(
  chapterText: ChapterText,
  letters: Letters,
  content: Element,
  selector: TextQuoteSelector,
): { from: number; to: number; block: HTMLElement } | undefined {
  const words = onlyLetters(selector.exact);
  if (!words) return undefined;
  const found = letters.find({
    words,
    before: onlyLetters(selector.prefix ?? ""),
    after: onlyLetters(selector.suffix ?? ""),
    near: 0,
  });
  if (!found) return undefined;
  const piece = chapterText.pieces[indexAt(chapterText.pieces, found.from)];
  if (!piece) return undefined;
  const candidate = blockOf(piece.node);
  const block =
    candidate instanceof HTMLElement && content.contains(candidate) && candidate !== content
      ? candidate
      : piece.node.parentElement instanceof HTMLElement && content.contains(piece.node.parentElement)
        ? piece.node.parentElement
        : undefined;
  if (!block) return undefined;
  return { from: found.from, to: found.to, block };
}

/** Unpacks Babbler's lazy <template data-when-near> sibling immediately so the iframe starts loading. */
export function hydrateBabbler(container: HTMLElement, doc: Document = document): boolean {
  if (container.querySelector("iframe")) return false;
  const sibling = container.nextElementSibling;
  const template =
    sibling?.matches("template[data-when-near]")
      ? (sibling as HTMLTemplateElement)
      : container.parentElement?.querySelector<HTMLTemplateElement>("template[data-when-near]") ?? null;
  if (!template) return false;
  template.replaceWith(doc.importNode(template.content, true));
  return true;
}

function originOf(frame: HTMLIFrameElement, container: HTMLElement): string {
  return (
    httpsOrigin(frame.dataset.babblerOrigin) ||
    httpsOrigin(container.dataset.babblerOrigin) ||
    httpsOrigin(container.dataset.babblerHost) ||
    httpsOrigin(container.dataset.host) ||
    httpsOrigin(frame.src)
  );
}

function commentsApiUrl(container: HTMLElement): URL | null {
  const host = container.dataset.babblerHost || container.dataset.host || "";
  const url = serviceUrl(host, "api/comments");
  const site = serviceId(container.dataset.site);
  const page = (container.dataset.page ?? "").trim().replace(/\/*(?:[?#].*)?$/s, "");
  if (!url || !site || !page) return null;
  url.searchParams.set("site", site);
  url.searchParams.set("url", page);
  return url;
}

function shortQuote(exact: string): string {
  const chars = [...exact];
  return chars.length <= MAX_PREVIEW_CHARS ? exact : `${chars.slice(0, MAX_PREVIEW_CHARS - 1).join("").trimEnd()}…`;
}

function positionMenu(menu: HTMLElement, button: HTMLElement): void {
  const rect = button.getBoundingClientRect();
  const { clientWidth, clientHeight } = document.documentElement;
  const { width, height } = menu.getBoundingClientRect();
  const menuW = width || 260;
  const menuH = height || 140;
  const fitsBelow = rect.bottom + MENU_GAP + menuH <= clientHeight - MENU_EDGE;
  const top = fitsBelow
    ? rect.bottom + MENU_GAP
    : Math.max(MENU_EDGE, rect.top - MENU_GAP - menuH);
  const left = Math.max(MENU_EDGE, Math.min(rect.right - menuW, clientWidth - MENU_EDGE - menuW));
  menu.style.setProperty("--babbler-anchor-menu-top", `${Math.round(top)}px`);
  menu.style.setProperty("--babbler-anchor-menu-left", `${Math.round(left)}px`);
}

type PendingAction =
  | { type: "ttech-comments-select-quote"; selector: TextQuoteSelector }
  | { type: "ttech-comments-focus-comment"; id: string };

/** Mounts selection-comment toolbar action, margin comment markers, and iframe jump bridge. */
export function mountBabblerAnchors(doc: Document = document): void {
  if (doc.querySelector(".reader")) return;
  const container = doc.getElementById("ttech-comments");
  const content = doc.querySelector<HTMLElement>(".post-content");
  if (!container || !content || container.dataset.babblerSelectionQuotes !== "true") return;

  const chapterText = articleText(content);
  let letters: Letters | undefined;
  /** Most articles have no comment on a quote, so the letters are counted for the first one. */
  const placeOf = (selector: TextQuoteSelector): ReturnType<typeof matchSelector> =>
    matchSelector(chapterText, (letters ??= lettersIn(chapterText.text)), content, selector);
  const attachedBars = new WeakSet<HTMLElement>();
  const readyFrames = new WeakSet<HTMLIFrameElement>();

  let pendingAction: PendingAction | undefined;
  let status: HTMLElement | undefined;
  let jumpTimer: ReturnType<typeof setTimeout> | undefined;
  let jumpedBlock: HTMLElement | undefined;
  let activeMenu: HTMLElement | undefined;
  let activeMenuButton: HTMLButtonElement | undefined;
  const mountedMarkers: HTMLButtonElement[] = [];
  const markedBlocks = new Set<HTMLElement>();

  const getStatus = (): HTMLElement => (status ??= addStatus(doc.body));
  const currentFrame = (): HTMLIFrameElement | null => container.querySelector<HTMLIFrameElement>("iframe");

  const closeMenu = (): void => {
    if (activeMenuButton) activeMenuButton.setAttribute("aria-expanded", "false");
    if (activeMenu) {
      if ("hidePopover" in activeMenu && activeMenu.matches(":popover-open")) {
        try {
          activeMenu.hidePopover();
        } catch {
          // Ignore if already closed.
        }
      }
      activeMenu.remove();
    }
    activeMenu = undefined;
    activeMenuButton = undefined;
  };

  const deliver = (frame: HTMLIFrameElement, action: PendingAction): void => {
    const origin = originOf(frame, container);
    if (!origin) return;
    sendToFrame(frame, origin, action);
  };

  const flushPending = (frame: HTMLIFrameElement): void => {
    if (!pendingAction) return;
    const action = pendingAction;
    if (readyFrames.has(frame)) pendingAction = undefined;
    deliver(frame, action);
  };

  const requestAction = (action: PendingAction): void => {
    closeMenu();
    hydrateBabbler(container, doc);
    container.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
    const frame = currentFrame();
    if (frame && readyFrames.has(frame)) {
      pendingAction = undefined;
      deliver(frame, action);
      return;
    }
    pendingAction = action;
    if (frame) deliver(frame, action);
  };

  const clearJumpHighlight = (): void => {
    clearTimeout(jumpTimer);
    jumpTimer = undefined;
    colorParts(JUMP_HIGHLIGHT, chapterText, [], 10);
    if (jumpedBlock) {
      jumpedBlock.classList.remove("babbler-anchor-block--jumped");
      jumpedBlock = undefined;
    }
  };

  const jumpToQuote = (selector: TextQuoteSelector): void => {
    const match = placeOf(selector);
    if (!match) return;
    clearJumpHighlight();
    reveal(chapterText, match.from);
    match.block.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
    colorParts(JUMP_HIGHLIGHT, chapterText, [{ from: match.from, to: match.to }], 10);
    match.block.classList.add("babbler-anchor-block--jumped");
    jumpedBlock = match.block;
    if (!match.block.hasAttribute("tabindex")) {
      match.block.tabIndex = -1;
      match.block.addEventListener("blur", () => match.block.removeAttribute("tabindex"), { once: true });
    }
    match.block.focus({ preventScroll: true });
    announce(getStatus(), t("babblerJumpedToQuote", "Jumped to quoted passage"));
    jumpTimer = setTimeout(clearJumpHighlight, JUMP_CLEAR_MS);
  };

  const openMenu = (button: HTMLButtonElement, items: readonly MatchedAnchor[]): void => {
    if (activeMenuButton === button && activeMenu) {
      closeMenu();
      return;
    }
    closeMenu();
    if (!("showPopover" in HTMLElement.prototype)) {
      const first = items[0];
      if (first) requestAction({ type: "ttech-comments-focus-comment", id: first.anchor.id });
      return;
    }

    const menu = append(doc.body, "div", "babbler-anchor-menu");
    menu.popover = "manual";
    menu.setAttribute("role", "dialog");
    menu.setAttribute(
      "aria-label",
      tn("babblerAnchorMarkerLabel", items.length, {
        one: "1 comment on this passage",
        other: "{count} comments on this passage",
      }),
    );
    menu.dataset.pagefindIgnore = "all";

    const list = append(menu, "ul", "babbler-anchor-menu__list");
    for (const { anchor } of items) {
      const row = append(list, "li", "babbler-anchor-menu__row");
      const itemBtn = append(row, "button", "babbler-anchor-menu__item");
      itemBtn.type = "button";
      itemBtn.dataset.babblerAnchorJump = anchor.id;
      if (anchor.author) append(itemBtn, "span", "babbler-anchor-menu__author", anchor.author);
      append(itemBtn, "span", "babbler-anchor-menu__quote", `“${shortQuote(anchor.selector.exact)}”`);
      itemBtn.addEventListener("click", () => {
        requestAction({ type: "ttech-comments-focus-comment", id: anchor.id });
      });
    }

    activeMenu = menu;
    activeMenuButton = button;
    button.setAttribute("aria-expanded", "true");
    menu.showPopover();
    positionMenu(menu, button);
    menu.querySelector<HTMLButtonElement>(".babbler-anchor-menu__item")?.focus();
  };

  const renderAnchors = (anchors: readonly CommentAnchor[]): void => {
    closeMenu();
    while (mountedMarkers.length) mountedMarkers.pop()?.remove();
    for (const block of markedBlocks) block.classList.remove("babbler-anchor-block");
    markedBlocks.clear();

    const groups = new Map<HTMLElement, MatchedAnchor[]>();
    for (const anchor of anchors) {
      const match = placeOf(anchor.selector);
      if (!match) continue;
      let list = groups.get(match.block);
      if (!list) {
        list = [];
        groups.set(match.block, list);
      }
      list.push({ ...match, anchor });
    }

    for (const [block, items] of groups) {
      block.classList.add("babbler-anchor-block");
      markedBlocks.add(block);

      const label = tn("babblerAnchorMarkerLabel", items.length, {
        one: "1 comment on this passage",
        other: "{count} comments on this passage",
      });
      const marker = append(block, "button", "babbler-anchor-marker");
      marker.type = "button";
      marker.dataset.babblerAnchorCount = String(items.length);
      marker.dataset.pagefindIgnore = "all";
      marker.setAttribute("aria-label", label);
      marker.title = label;
      if (items.length > 1) {
        marker.setAttribute("aria-haspopup", "dialog");
        marker.setAttribute("aria-expanded", "false");
      }
      append(marker, "span", "babbler-anchor-marker__count", String(items.length));
      marker.addEventListener("click", () => {
        if (items.length === 1) {
          const only = items[0];
          if (only) requestAction({ type: "ttech-comments-focus-comment", id: only.anchor.id });
        } else {
          openMenu(marker, items);
        }
      });
      mountedMarkers.push(marker);
    }
  };

  // Attach the Comment action to the selection toolbar.
  const attachSelectionBar = (handle: SelectionQuoteHandle): void => {
    if (attachedBars.has(handle.bar)) return;
    attachedBars.add(handle.bar);

    const sep = append(handle.bar, "span", "selection-quote__sep");
    sep.setAttribute("aria-hidden", "true");

    const commentBtn = append(
      handle.bar,
      "button",
      "selection-quote__btn",
      t("selectionComment", "Comment"),
    );
    commentBtn.type = "button";
    commentBtn.dataset.babblerQuoteComment = "";
    commentBtn.addEventListener("click", () => {
      const range = handle.range();
      if (!range) return;
      const selector = selectorFromRange(chapterText, range);
      if (!selector) return;
      handle.clear();
      requestAction({ type: "ttech-comments-select-quote", selector });
    });
  };

  const existingHandle = getSelectionQuoteHandle(doc);
  if (existingHandle) attachSelectionBar(existingHandle);
  doc.addEventListener(SELECTION_QUOTE_EVENT, (event) => {
    const detail = (event as CustomEvent<SelectionQuoteHandle>).detail;
    if (detail) attachSelectionBar(detail);
  });

  // Dismiss any open anchor chooser menu on outside click, Escape, scroll, or resize.
  doc.addEventListener("pointerdown", ({ target }) => {
    if (!activeMenu || !(target instanceof Node)) return;
    if (activeMenu.contains(target) || activeMenuButton?.contains(target)) return;
    closeMenu();
  });
  doc.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && activeMenu) {
      event.preventDefault();
      const trigger = activeMenuButton;
      closeMenu();
      trigger?.focus();
    }
  });
  window.addEventListener("scroll", closeMenu, { passive: true });
  window.addEventListener("resize", closeMenu);

  // Coordinate with Babbler iframe lifecycle and messages.
  onFrameLoad(FRAMES, (frame) => {
    if (!container.contains(frame)) return;
    if (pendingAction?.type === "ttech-comments-select-quote") {
      deliver(frame, pendingAction);
    }
  });

  onFrameMessage(
    FRAMES,
    (frame) => originOf(frame, container),
    (frame, message) => {
      if (!container.contains(frame)) return;
      if (message.type === "ttech-comments-anchors") {
        readyFrames.add(frame);
        renderAnchors(parseAnchorsFromList(message.anchors));
        flushPending(frame);
        return;
      }
      if (message.type === "ttech-comments-focused") {
        readyFrames.add(frame);
        if (pendingAction?.type === "ttech-comments-focus-comment") {
          pendingAction = undefined;
        }
        const offset = typeof message.top === "number" && Number.isFinite(message.top) ? message.top : 0;
        const targetTop = Math.max(0, Math.round(frame.getBoundingClientRect().top + window.scrollY + offset - 80));
        window.scrollTo({ top: targetTop, behavior: scrollBehavior() });
        return;
      }
      if (message.type === "ttech-comments-jump-quote") {
        const selector = parseSelector(message.selector);
        if (selector) jumpToQuote(selector);
      }
    },
  );

  // Fetch initial public anchors cookielessly so margin markers appear before lazy iframe hydration.
  const apiUrl = commentsApiUrl(container);
  if (apiUrl && navigator.onLine !== false) {
    void fetchJson(apiUrl, { timeout: FETCH_TIMEOUT, referrerPolicy: "no-referrer" })
      .then((payload) => {
        const frame = currentFrame();
        if (frame && readyFrames.has(frame)) return; // Iframe already delivered fresher state.
        const anchors = parseAnchorsFromTrees(payload);
        if (anchors.length) renderAnchors(anchors);
      })
      .catch((error: unknown) => {
        if (error instanceof StatusError && (error.status === 400 || error.status === 404)) return;
      });
  }
}
