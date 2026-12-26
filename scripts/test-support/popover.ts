// happy-dom knows the attributes of popovers, but not how they work. This adds what a browser does
// with those of the kind "auto": one is open at a time, with its events, its buttons, Escape and the focus.

import type { TestContext } from "node:test";

/** Adds popovers to the page of a test. The result tells which one is open. */
export function addPopovers(t: TestContext): () => HTMLElement | undefined {
  let open: HTMLElement | undefined;
  let focusedBefore: HTMLElement | null = null;
  const changes = new Map<HTMLElement, { from: string; task: NodeJS.Immediate }>();

  const send = (popover: HTMLElement, type: string, oldState: string, newState: string): void => {
    popover.dispatchEvent(Object.assign(new Event(type), { oldState, newState }));
  };
  /** "toggle" comes later. Two changes in a row become one event. */
  const sendToggle = (popover: HTMLElement, oldState: string, newState: string): void => {
    const waiting = changes.get(popover);
    clearImmediate(waiting?.task);
    const from = waiting?.from ?? oldState;
    const task = setImmediate(() => {
      changes.delete(popover);
      send(popover, "toggle", from, newState);
    });
    changes.set(popover, { from, task });
  };

  const show = (popover: HTMLElement): void => {
    if (popover === open) throw new Error("This popover is open already");
    send(popover, "beforetoggle", "closed", "open");
    if (open) hide(open, false);
    focusedBefore = document.activeElement as HTMLElement | null;
    open = popover;
    (popover.hasAttribute("autofocus") ? popover : popover.querySelector<HTMLElement>("[autofocus]"))?.focus();
    sendToggle(popover, "closed", "open");
  };
  const hide = (popover: HTMLElement, returnsFocus: boolean): void => {
    if (popover !== open) throw new Error("This popover is not open");
    send(popover, "beforetoggle", "open", "closed");
    open = undefined;
    sendToggle(popover, "open", "closed");
    if (returnsFocus && popover.contains(document.activeElement)) focusedBefore?.focus();
  };

  const prototype = HTMLElement.prototype;
  Object.assign(prototype, {
    showPopover(this: HTMLElement): void {
      show(this);
    },
    hidePopover(this: HTMLElement): void {
      hide(this, true);
    },
    togglePopover(this: HTMLElement): boolean {
      if (this === open) hide(this, true);
      else show(this);
      return this === open;
    },
  });
  t.after(() => {
    for (const name of ["showPopover", "hidePopover", "togglePopover"]) Reflect.deleteProperty(prototype, name);
  });

  // What a button does follows after the listeners of the page.
  window.addEventListener("click", (event) => {
    const button = (event.target as Element).closest("button");
    if (!button || event.defaultPrevented) return;
    const named = document.getElementById(button.getAttribute("popovertarget") ?? "");
    const popover = (button.popoverTargetElement ?? named) as HTMLElement | null;
    if (!popover) return;
    if (popover === open && button.popoverTargetAction !== "show") hide(popover, true);
    else if (popover !== open && button.popoverTargetAction !== "hide") show(popover);
  });
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !event.defaultPrevented && open?.popover === "auto") hide(open, true);
  });

  return () => open;
}
