// A horizontal reading guide that dims surrounding lines so one line or paragraph stays easy to track.

import { t } from "../i18n.ts";
import { announce } from "../status.ts";

export interface RulerParts {
  frame: HTMLElement;
  bar: HTMLElement;
  stage: HTMLElement;
  text: HTMLElement;
  foot: HTMLElement;
  ruler: HTMLElement;
  status: HTMLElement;
}

export interface Ruler {
  /** Refreshes visibility, bounds, and band height after layout or option changes. */
  sync(): void;
  /** Toggles the reading guide on or off via the options switch and announces the new state. */
  toggle(): void;
  /** Moves the band up (-1) or down (1) by one line when active. */
  nudge(by: 1 | -1): void;
}

/** Keeps a horizontal focus band positioned over the active reading line inside the stage. */
export function mountRuler(
  { frame, bar, stage, text, foot, ruler, status }: RulerParts,
  toggleOption: () => boolean,
): Ruler {
  let top: number | undefined;
  let pendingY: number | undefined;
  let rafId = 0;

  const isActive = (): boolean => frame.dataset.ruler === "on";

  const lineStep = (): number => {
    const style = getComputedStyle(text);
    const lineHeight = Number.parseFloat(style.lineHeight);
    if (Number.isFinite(lineHeight) && lineHeight > 0) return lineHeight;
    const fontSize = Number.parseFloat(style.fontSize);
    return Number.isFinite(fontSize) && fontSize > 0 ? fontSize * 1.6 : 26;
  };

  const bounds = (): { barBottom: number; footTop: number; left: number; right: number } => {
    const viewHeight = window.innerHeight || 800;
    const viewWidth = window.innerWidth || 1280;
    const barBottom = Math.max(0, bar.getBoundingClientRect().bottom);
    const rawFootTop = foot.getBoundingClientRect().top;
    const footTop = rawFootTop > barBottom && rawFootTop <= viewHeight ? rawFootTop : viewHeight;
    const stageRect = stage.getBoundingClientRect();
    const left = Math.max(0, stageRect.left);
    const right = stageRect.width > 0 ? Math.max(0, viewWidth - stageRect.right) : 0;
    return { barBottom, footTop, left, right };
  };

  const defaultHeight = (): number => Math.max(28, Math.round(lineStep() * 1.45));

  const apply = (desiredTop?: number, customHeight?: number): void => {
    if (!isActive()) {
      if (!ruler.hidden) ruler.hidden = true;
      return;
    }
    if (ruler.hidden) ruler.hidden = false;
    const { barBottom, footTop, left, right } = bounds();
    const height = Math.max(28, Math.min(customHeight ?? defaultHeight(), Math.max(28, footTop - barBottom)));
    if (desiredTop !== undefined) {
      top = desiredTop;
    } else if (top === undefined) {
      const focused = document.activeElement instanceof Element && text.contains(document.activeElement)
        ? document.activeElement.getBoundingClientRect()
        : undefined;
      top = focused && focused.height > 0 ? focused.top - 3 : barBottom + (footTop - barBottom - height) / 3;
    }
    const maxTop = Math.max(barBottom, footTop - height);
    top = Math.max(barBottom, Math.min(top, maxTop));
    ruler.style.setProperty("--ruler-top", `${Math.round(top)}px`);
    ruler.style.setProperty("--ruler-height", `${Math.round(height)}px`);
    ruler.style.setProperty("--ruler-bar-bottom", `${Math.round(barBottom)}px`);
    ruler.style.setProperty("--ruler-foot-top", `${Math.round(footTop)}px`);
    ruler.style.setProperty("--ruler-left", `${Math.round(left)}px`);
    ruler.style.setProperty("--ruler-right", `${Math.round(right)}px`);
  };

  stage.addEventListener("pointermove", (event) => {
    if (!isActive() || event.pointerType === "touch") return;
    pendingY = event.clientY;
    if (rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      if (pendingY === undefined) return;
      const center = pendingY;
      pendingY = undefined;
      const height = defaultHeight();
      apply(center - height / 2, height);
    });
  });

  text.addEventListener("focusin", ({ target }) => {
    if (!isActive() || !(target instanceof Element) || !text.contains(target)) return;
    const rect = target.getBoundingClientRect();
    if (rect.height <= 0) return;
    const height = Math.max(defaultHeight(), Math.min(Math.round(rect.height + 6), Math.round(lineStep() * 4)));
    apply(rect.top - 3, height);
  });

  window.addEventListener("resize", () => {
    if (isActive()) apply(top);
  });

  apply();

  return {
    sync() {
      if (!isActive()) {
        top = undefined;
        if (!ruler.hidden) ruler.hidden = true;
        return;
      }
      apply(top);
    },
    toggle() {
      const on = toggleOption();
      top = undefined;
      apply();
      announce(status, on ? t("readerRulerOn", "Reading guide on") : t("readerRulerOff", "Reading guide off"));
    },
    nudge(by) {
      if (!isActive()) return;
      const { barBottom } = bounds();
      apply((top ?? barBottom) + by * lineStep());
    },
  };
}
