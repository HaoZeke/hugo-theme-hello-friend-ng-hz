// A page for a browser script to run in. Node has no document, so happy-dom supplies one,
// and the names that the scripts use are put where they look for them.

import type { TestContext } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { Window } from "happy-dom";

const BROWSER_NAMES = [
  "document",
  "location",
  "history",
  "navigator",
  "localStorage",
  "DOMParser",
  "Element",
  "Event",
  "CustomEvent",
  "KeyboardEvent",
  "MouseEvent",
  "MutationObserver",
] as const;

let runs = 0;

export interface TestPage {
  /** The addresses that scripts have sent the reader to. The page itself stays. */
  visits: string[];
  /** Runs a script from assets/js as if the page had loaded it. */
  run(script: string): Promise<void>;
}

/** Opens a page with this markup. It is closed again when the test ends. */
export function openPage(t: TestContext, markup: string, address = "https://example.com/"): TestPage {
  const window = new Window({
    url: address,
    settings: {
      // An error in a listener fails the test. By default it is only printed.
      disableErrorCapturing: true,
      navigation: { disableMainFrameNavigation: true, disableFallbackToSetURL: true },
    },
  });
  t.after(() => window.happyDOM.close());

  Object.defineProperty(globalThis, "window", { value: window, configurable: true });
  for (const name of BROWSER_NAMES) {
    Object.defineProperty(globalThis, name, { value: window[name], configurable: true, writable: true });
  }
  document.body.innerHTML = markup;
  for (const option of document.querySelectorAll<HTMLOptionElement>("option[selected]")) {
    option.selected = true; // happy-dom takes the second option when this one comes later.
  }

  // In a browser a dialog that closes gives the focus back, and its "close" event comes with
  // the next frame. happy-dom leaves the focus where it is and sends the event at once.
  let opener: HTMLElement | null = null;
  Object.assign(window.HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement): void {
      opener = document.activeElement as HTMLElement | null;
      this.open = true;
    },
    close(this: HTMLDialogElement): void {
      if (!this.open) return;
      this.open = false;
      opener?.focus();
      window.setTimeout(() => this.dispatchEvent(new Event("close")), 16);
    },
  });

  const visits: string[] = [];
  location.assign = (url) => void visits.push(new URL(url, location.href).href);

  return {
    visits,
    // The number makes every run a new instance, as it is on a page that has just loaded.
    run: (script) => import(new URL(`../../assets/js/${script}?run=${(runs += 1)}`, import.meta.url).href),
  };
}

/** The only element that matches. */
export function find<Kind extends HTMLElement>(selector: string, root: ParentNode = document): Kind {
  const [match, ...others] = root.querySelectorAll<Kind>(selector);
  if (!match || others.length) throw new Error(`${others.length + (match ? 1 : 0)} elements match ${selector}`);
  return match;
}

/** The text of every element that matches. */
export function textsOf(selector: string, root: ParentNode = document): string[] {
  return [...root.querySelectorAll(selector)].map((element) => element.textContent ?? "");
}

/** Presses a key. Returns the event, which says whether a script has handled it. */
export function press(target: EventTarget, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

export function click(target: EventTarget, init: MouseEventInit = {}): MouseEvent {
  const event = new MouseEvent("click", { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

export function type(field: HTMLInputElement, text: string): void {
  field.value = text;
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

export function choose(select: HTMLSelectElement, value: string): void {
  select.value = value;
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

/** Tells the page that the reader has left it and come back, and that the browser had kept it as it was. */
export function comeBack(): void {
  for (const event of ["pagehide", "pageshow"]) {
    window.dispatchEvent(Object.assign(new Event(event), { persisted: true }));
  }
}

/** Lets work that is already due finish. */
export async function settle(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) await nextTurn();
}

/** Waits for something that takes a while, such as an import. */
export async function until(isTrue: () => boolean): Promise<void> {
  const end = performance.now() + 5000;
  while (!isTrue()) {
    if (performance.now() > end) throw new Error(`Still not true after 5 seconds: ${isTrue}`);
    await nextTurn();
  }
}
