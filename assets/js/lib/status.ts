// Messages for screen readers, which announce a change only in a region that was there before it.

import { append } from "./dom.ts";

export function addStatus(parent: ParentNode, className = "screen-reader-text"): HTMLElement {
  const status = append(parent, "span", className);
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  return status;
}

/** Puts a message into a region. It is announced even when it is the same as the last one. */
export function announce(status: Element, message: string): void {
  status.textContent = "";
  requestAnimationFrame(() => {
    status.textContent = message;
  });
}

const TYPING_PAUSE = 250;

/**
 * Returns a function that writes messages about a list into a region. They wait until the reader
 * has paused, so that a screen reader reads out the result and not the state after every letter.
 */
export function listStatus(status: Element): (message: string, isImmediate: boolean) => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (message, isImmediate) => {
    const write = (): void => {
      status.textContent = message;
    };
    clearTimeout(timer);
    if (isImmediate) write();
    else timer = setTimeout(write, TYPING_PAUSE);
  };
}
