// A floating return chip shown after non-linear jumps (contents, links, search, slider, chapter skips).

import { t } from "../i18n.ts";
import { announce } from "../status.ts";

/** Maximum number of jump origins retained in the return stack. */
const MAX_DEPTH = 20;

export interface JumpOrigin {
  chapter: number;
  offset: number;
  title: string;
  /** 1-based page number in paged mode, or null in scroll mode. */
  page: number | null;
}

export interface JumpBackParts {
  box: HTMLElement;
  go: HTMLButtonElement;
  dismiss: HTMLButtonElement;
  status: HTMLElement;
}

export interface JumpBackEvents {
  onReturn(origin: JumpOrigin): void;
  onDismiss(): void;
  onVisibilityChange(): void;
}

export interface JumpBack {
  /** Pushes a jump origin onto the stack and reveals the chip. */
  push(origin: JumpOrigin): void;
  /** Drops the most recent origin silently (e.g. when browser Back navigates via popstate). */
  drop(): void;
  /** Clears the stack silently. */
  clear(): void;
  /** Number of origins currently stored. */
  depth(): number;
}

/** Formats the button label for a saved reading origin. */
function labelOf({ title, page }: JumpOrigin): string {
  return page !== null
    ? t("readerJumpBackToPage", "Back to {chapter}, page {page}", { chapter: title, page })
    : t("readerJumpBackToChapter", "Back to {chapter}", { chapter: title });
}

/** Formats the screen-reader confirmation after returning to a saved reading origin. */
function returnedTextOf({ title, page }: JumpOrigin): string {
  return page !== null
    ? t("readerJumpBackReturnedPage", "Returned to {chapter}, page {page}", { chapter: title, page })
    : t("readerJumpBackReturned", "Returned to {chapter}", { chapter: title });
}

/** Mounts the jump-back navigation chip and its return stack. */
export function mountJumpBack(
  { box, go, dismiss, status }: JumpBackParts,
  { onReturn, onDismiss, onVisibilityChange }: JumpBackEvents,
): JumpBack {
  const stack: JumpOrigin[] = [];

  const sync = (): void => {
    const wasHidden = box.hidden;
    const top = stack.at(-1);
    if (!top) {
      if (!box.hidden) box.hidden = true;
      if (go.textContent) go.textContent = "";
      if ("readingJumpBack" in document.documentElement.dataset) {
        delete document.documentElement.dataset.readingJumpBack;
      }
    } else {
      const nextLabel = labelOf(top);
      if (go.textContent !== nextLabel) go.textContent = nextLabel;
      if (box.hidden) box.hidden = false;
      if (document.documentElement.dataset.readingJumpBack !== "on") {
        document.documentElement.dataset.readingJumpBack = "on";
      }
    }
    if (wasHidden !== box.hidden) onVisibilityChange();
  };

  go.addEventListener("click", () => {
    const origin = stack.pop();
    sync();
    if (!origin) return;
    onReturn(origin);
    announce(status, returnedTextOf(origin));
  });

  dismiss.addEventListener("click", () => {
    if (!stack.length) return;
    stack.length = 0;
    sync();
    onDismiss();
    announce(status, t("readerJumpBackDismissed", "Jump back dismissed"));
  });

  sync();

  return {
    push(origin) {
      const top = stack.at(-1);
      if (top && top.chapter === origin.chapter && Math.abs(top.offset - origin.offset) < 10) return;
      stack.push(origin);
      if (stack.length > MAX_DEPTH) stack.shift();
      sync();
    },
    drop() {
      if (!stack.length) return;
      stack.pop();
      sync();
    },
    clear() {
      if (!stack.length) return;
      stack.length = 0;
      sync();
    },
    depth: () => stack.length,
  };
}
