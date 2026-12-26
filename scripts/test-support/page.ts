// A page for a browser script to run in. Node has no document, so happy-dom supplies one,
// and the names that the scripts use are put where they look for them.

import type { TestContext } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { PropertySymbol, Window } from "happy-dom";

const BROWSER_NAMES = [
  "document",
  "location",
  "history",
  "navigator",
  "localStorage",
  "getComputedStyle",
  "getSelection",
  "requestAnimationFrame",
  "DOMParser",
  "Node",
  "NodeFilter",
  "Range",
  "DOMRect",
  "Element",
  "HTMLElement",
  "HTMLIFrameElement",
  "Event",
  "CustomEvent",
  "KeyboardEvent",
  "MouseEvent",
  "PointerEvent",
  "MutationObserver",
] as const;

let runs = 0;

/** The web fonts of the page. */
let fonts: { status: string; loaded: Promise<void> }[] = [];

/** A dialog that a service such as a consent manager has in every page, hidden in one of many ways. */
export const HIDDEN_DIALOGS = [
  '<div aria-modal="true" style="display: none">Cookies</div>',
  '<div aria-modal="true" style="visibility: hidden">Cookies</div>',
  '<div aria-modal="true" style="opacity: 0">Cookies</div>',
  '<div aria-hidden="true"><div aria-modal="true">Cookies</div></div>',
];

/** What media queries ask for. */
export interface Device {
  width: number;
  /** How many fingers its screen can feel. The reader of a device without such a screen has a mouse. */
  maxTouchPoints: number;
  prefersColorScheme: "light" | "dark";
  prefersReducedMotion: "no-preference" | "reduce";
  forcedColors: "none" | "active";
}

export interface TestPage {
  /** The addresses that scripts have sent the reader to. The page itself stays. */
  visits: string[];
  /** Runs a script from assets/js as if the page had loaded it. */
  run(script: string): Promise<void>;
  /** Changes the reader's device. Media queries that give another result then say so. */
  change(device: Partial<Device>): void;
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
  t.after(async () => {
    await settle(); // What a script has started ends on its own page, and not on that of the next test.
    await window.happyDOM.close();
  });

  // A range is in the document of its points. happy-dom takes every one for a range of the page, and empties
  // it when it gets a point of another document.
  const { Range } = window;
  Object.assign(window, {
    Range: class extends Range {
      constructor() {
        super();
        Object.defineProperty(this, PropertySymbol.ownerDocument, {
          get: () => this.startContainer.ownerDocument ?? this.startContainer,
        });
      }
    },
  });

  const setGlobal = (name: string, value: unknown): void => {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  };
  setGlobal("window", window);
  for (const name of BROWSER_NAMES) {
    const value: unknown = window[name];
    // A function of the window, not a class, has to know its window.
    setGlobal(name, typeof value === "function" && /^[a-z]/.test(name) ? value.bind(window) : value);
  }
  setGlobal("ResizeObserver", SizeObserver);
  setGlobal("IntersectionObserver", NearObserver);

  // happy-dom has no web fonts. Tests let the page wait for some with loadFont().
  fonts = [];
  const fontSet = Object.assign(new window.EventTarget(), { [Symbol.iterator]: () => fonts.values() });
  Object.defineProperty(document, "fonts", { value: fontSet });

  // happy-dom sends "change" for a media query only when the window gets a new size.
  const queries: { list: MediaQueryList; matched: boolean }[] = [];
  setGlobal("matchMedia", (query: string) => {
    const list = window.matchMedia(query) as unknown as MediaQueryList;
    queries.push({ list, matched: list.matches });
    return list;
  });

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
    change({ width, maxTouchPoints, ...preferences }) {
      if (width !== undefined) window.innerWidth = width;
      if (maxTouchPoints !== undefined) window.happyDOM.settings.navigator.maxTouchPoints = maxTouchPoints;
      Object.assign(window.happyDOM.settings.device, preferences);
      for (const query of queries) {
        if (query.matched === query.list.matches) continue;
        query.matched = query.list.matches;
        query.list.dispatchEvent(new Event("change"));
      }
    },
  };
}

/** happy-dom cannot work out sizes, so tests give them to elements with resize(). */
class SizeObserver implements ResizeObserver {
  static all = new Set<SizeObserver>();
  #targets = new Set<Element>();
  #callback: ResizeObserverCallback;

  constructor(callback: ResizeObserverCallback) {
    this.#callback = callback;
    SizeObserver.all.add(this);
  }
  observe(target: Element): void {
    this.#targets.add(target);
    setImmediate(() => this.report(target)); // A browser reports every element once at the start.
  }
  unobserve(target: Element): void {
    this.#targets.delete(target);
  }
  disconnect(): void {
    this.#targets.clear();
  }
  report(target: Element): void {
    if (this.#targets.has(target)) this.#callback([{ target } as ResizeObserverEntry], this);
  }
}

type Size = "clientWidth" | "clientHeight" | "scrollWidth" | "scrollHeight";

/** Gives an element a size, and tells the scripts that watch it. */
export function resize(element: Element, sizes: Partial<Record<Size, number>>): void {
  for (const [name, value] of Object.entries(sizes)) {
    Object.defineProperty(element, name, { value, configurable: true });
  }
  for (const observer of SizeObserver.all) observer.report(element);
}

/** happy-dom cannot work out places, so tests say with comeNear() what the reader has almost reached. */
class NearObserver {
  static all = new Set<NearObserver>();
  #targets = new Set<Element>();
  #callback: IntersectionObserverCallback;

  constructor(callback: IntersectionObserverCallback) {
    this.#callback = callback;
    NearObserver.all.add(this);
  }
  observe(target: Element): void {
    this.#targets.add(target);
    setImmediate(() => this.report(target, false)); // A browser reports every element once at the start.
  }
  disconnect(): void {
    this.#targets.clear();
  }
  report(target: Element, isIntersecting: boolean): void {
    if (!this.#targets.has(target)) return;
    const observer = this as unknown as IntersectionObserver;
    this.#callback([{ target, isIntersecting } as unknown as IntersectionObserverEntry], observer);
  }
}

/** Brings the reader near to an element, and tells the scripts that wait for that. */
export function comeNear(element: Element): void {
  for (const observer of NearObserver.all) observer.report(element, true);
}

/** The only element that matches. */
export function find<Kind extends HTMLElement>(selector: string, root: ParentNode = document): Kind {
  const [match, ...others] = root.querySelectorAll<Kind>(selector);
  if (!match || others.length) throw new Error(`${others.length + (match ? 1 : 0)} elements match ${selector}`);
  return match;
}

/**
 * Fails unless this is the expected element, or none. assert.equal() would write down both elements
 * with everything that hangs on them. That is the whole window, and it takes all memory.
 */
export function expectElement(element: Element | null | undefined, expected: Element | null | undefined): void {
  if ((element ?? null) === (expected ?? null)) return;
  const [found, wanted] = [element, expected].map((each) => each?.outerHTML.slice(0, 80) ?? "no element");
  throw new Error(`Found ${found}, not ${wanted}`);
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

export function type(field: HTMLInputElement | HTMLTextAreaElement, text: string): void {
  field.value = text;
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

export function choose(select: HTMLSelectElement, value: string): void {
  select.value = value;
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

/**
 * Tells the page that the reader has left it and come back, and that the browser had kept it as it was. A test can
 * look at the page in between.
 */
export function comeBack(whileAway?: () => void): void {
  const send = (event: string): boolean => window.dispatchEvent(Object.assign(new Event(event), { persisted: true }));
  send("pagehide");
  whileAway?.();
  send("pageshow");
}

/**
 * Gives the browser a name, and an answer for a site that asks it to keep its data. Without one, it has no such
 * thing. Returns how often a site has asked.
 */
export function setBrowser(vendor: string, keeps?: () => Promise<boolean>): () => number {
  let count = 0;
  const persist = (): Promise<boolean> => {
    count += 1;
    return keeps?.() ?? Promise.resolve(false);
  };
  Object.defineProperties(navigator, {
    vendor: { value: vendor, configurable: true },
    storage: { value: keeps && { persist }, configurable: true },
  });
  return () => count;
}

/**
 * Lets the page wait for one more web font, which comes or fails later. Only the font itself tells the page of
 * that, as in Safari, where it has the status "error" while other letters stand in for it. The other browsers
 * also send an event, for which there is endLoading().
 */
export function loadFont(status: "loading" | "error" = "loading"): { come(): Promise<void>; fail(): Promise<void> } {
  let settleFont: { resolve(): void; reject(reason: Error): void } | undefined;
  const loaded = new Promise<void>((resolve, reject) => {
    settleFont = { resolve, reject };
  });
  const font = { status: status as string, loaded };
  fonts.push(font);
  return {
    come() {
      font.status = "loaded";
      settleFont?.resolve();
      return settle();
    },
    fail() {
      font.status = "error";
      settleFont?.reject(new Error("The font has not come"));
      return settle();
    },
  };
}

/** Tells the page that the browser loads no font any more. Safari does not do that. */
export function endLoading(): void {
  document.fonts.dispatchEvent(new Event("loadingdone"));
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
