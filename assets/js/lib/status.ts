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
