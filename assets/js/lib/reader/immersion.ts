// Distraction-free reading mode (hiding the top and bottom chrome) and optional browser fullscreen.

import { leavePopover } from "../popover.ts";
import { t } from "../i18n.ts";
import { announce } from "../status.ts";
import { isEscape } from "./keys.ts";
import { CONTROLS } from "./turning.ts";

/** How close the pointer must come to the top or bottom edge to reveal the hidden bars, in pixels. */
const EDGE = 44;
/** Center-tap thresholds for scroll mode (matching turning.ts for paged mode). */
const TAP = 10;
const LONG = 400;
const SIDE = 0.22;
const OPEN = ":popover-open, [data-reader-marker]:not([hidden])";

export interface ImmersionParts {
  frame: HTMLElement;
  bar: HTMLElement;
  stage: HTMLElement;
  foot: HTMLElement;
  status: HTMLElement;
}

export interface Immersion {
  /** Enters or leaves distraction-free mode and announces the change. */
  toggle(): void;
  /** Re-evaluates whether the hidden chrome should peek into view (e.g. when a panel or voice bar opens). */
  syncPeek(): void;
  /** Whether distraction-free mode is currently active. */
  isActive(): boolean;
}

/** Mounts distraction-free mode toggles, edge peek, Escape exit, scroll-mode center tap, and fullscreen. */
export function mountImmersion(
  { frame, bar, stage, foot, status }: ImmersionParts,
  onLayoutChange: () => void,
): Immersion {
  const buttons = [...frame.querySelectorAll<HTMLButtonElement>("[data-reader-immerse]")];
  const fullscreenButton = frame.querySelector<HTMLButtonElement>("[data-reader-fullscreen]");
  let immersed = false;
  let edgePeek = false;
  let scrollTapStart: PointerEvent | undefined;
  let scrollTapClosing = false;

  const hasOpenPanel = (): boolean =>
    frame.querySelector(
      "aside[data-reader-contents]:not([hidden]), aside[data-reader-search]:not([hidden]), aside[data-reader-notes]:not([hidden])",
    ) !== null;
  const hasOpenOverlay = (): boolean =>
    hasOpenPanel() || frame.querySelector("[data-reader-marker]:not([hidden])") !== null;
  const hasOpenVoice = (): boolean => frame.querySelector("[data-reader-voice]:not([hidden])") !== null;
  const hasChromeFocus = (): boolean => {
    const active = document.activeElement;
    return active instanceof Node && (bar.contains(active) || foot.contains(active));
  };
  const hasOpenPopover = (): boolean => document.querySelector(":popover-open") !== null;

  const syncPeek = (): void => {
    if (!immersed) {
      if ("chromePeek" in frame.dataset) delete frame.dataset.chromePeek;
      return;
    }
    const shouldPeek = edgePeek || hasChromeFocus() || hasOpenPanel() || hasOpenPopover() || hasOpenVoice();
    if (shouldPeek) {
      if (frame.dataset.chromePeek !== "on") frame.dataset.chromePeek = "on";
    } else if ("chromePeek" in frame.dataset) {
      delete frame.dataset.chromePeek;
    }
  };

  const setImmersed = (next: boolean): void => {
    if (immersed === next) return;
    immersed = next;
    edgePeek = false;
    frame.dataset.immersed = immersed ? "on" : "off";
    for (const button of buttons) button.setAttribute("aria-pressed", String(immersed));
    if (immersed) leavePopover();
    syncPeek();
    onLayoutChange();
    announce(
      status,
      immersed ? t("readerImmerseOn", "Distraction-free mode on") : t("readerImmerseOff", "Distraction-free mode off"),
    );
  };

  for (const button of buttons) {
    button.addEventListener("click", () => setImmersed(!immersed));
  }

  // Capture phase ensures Escape closes a panel or marker first, and only exits immersion when none is open.
  document.addEventListener(
    "keydown",
    (event) => {
      if (!immersed || !isEscape(event) || hasOpenOverlay()) return;
      event.preventDefault();
      setImmersed(false);
    },
    { capture: true },
  );

  document.addEventListener("pointermove", (event) => {
    if (!immersed || event.pointerType === "touch") return;
    const height = window.innerHeight || 0;
    const nearEdge = event.clientY <= EDGE || (height > 0 && event.clientY >= height - EDGE);
    if (nearEdge === edgePeek) return;
    edgePeek = nearEdge;
    syncPeek();
  });

  document.addEventListener("focusin", syncPeek);
  document.addEventListener("toggle", syncPeek, { capture: true });

  // Scroll mode does not mount turning.ts, so handle center touch tap here when flowing vertically.
  stage.addEventListener("pointerdown", (event) => {
    if (frame.dataset.flow !== "scroll") return;
    scrollTapStart =
      event.pointerType === "touch" && event.isPrimary && getSelection()?.isCollapsed !== false ? event : undefined;
    scrollTapClosing = document.querySelector(OPEN) !== null;
  });
  stage.addEventListener("pointercancel", () => {
    scrollTapStart = undefined;
  });
  stage.addEventListener("pointerup", (event) => {
    const start = scrollTapStart;
    scrollTapStart = undefined;
    if (frame.dataset.flow !== "scroll" || !start || start.pointerId !== event.pointerId) return;
    if (scrollTapClosing || getSelection()?.isCollapsed === false) return;
    if ((start.target as Element).closest(CONTROLS)) return;
    const distance = Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY);
    if (distance >= TAP || event.timeStamp - start.timeStamp >= LONG) return;
    const { left, width } = stage.getBoundingClientRect();
    if (width <= 0) return;
    const share = (event.clientX - left) / width;
    if (share >= SIDE && share <= 1 - SIDE) setImmersed(!immersed);
  });

  // Fullscreen toggle, shown only where the browser exposes the Fullscreen API.
  const canFullscreen = Boolean(
    fullscreenButton &&
      document.fullscreenEnabled &&
      typeof document.documentElement.requestFullscreen === "function",
  );
  if (fullscreenButton && canFullscreen) {
    fullscreenButton.hidden = false;
    const syncFullscreen = (): void => {
      const isFull = Boolean(document.fullscreenElement);
      fullscreenButton.setAttribute("aria-pressed", String(isFull));
      fullscreenButton.textContent = isFull
        ? t("readerExitFullscreen", "Exit fullscreen")
        : t("readerFullscreen", "Fullscreen");
      onLayoutChange();
    };
    fullscreenButton.addEventListener("click", () => {
      leavePopover();
      const action = document.fullscreenElement
        ? document.exitFullscreen?.()
        : document.documentElement.requestFullscreen();
      void Promise.resolve(action).catch(() => {});
    });
    document.addEventListener("fullscreenchange", syncFullscreen);
    syncFullscreen();
  }

  frame.dataset.immersed = "off";

  return {
    toggle: () => setImmersed(!immersed),
    syncPeek,
    isActive: () => immersed,
  };
}
