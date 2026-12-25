// Chrome, driven over its DevTools protocol with real key presses and clicks.

import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type AnyTab, type Fields, type Point, type Send, addressIn, connect, pointOn, waitIn } from "./driver.ts";

export type { Point } from "./driver.ts";

export interface Chrome {
  /** Opens a tab that shares no storage and no cache with the others. */
  openTab(): Promise<Tab>;
  close(): Promise<void>;
}

export interface Tab extends AnyTab {
  /** Every address that the tab has requested. */
  requests: string[];
  /** Why Chrome had not kept a page for the Back button. One entry for each time that it had to load it again. */
  reloads: string[];
  /** Opens a path of the site and waits until the page has loaded, or is painted, or only until it has begun. */
  go(path: string, stage?: "loaded" | "painted" | "begun"): Promise<void>;
  /** Goes back one page. Use until() to wait for it. */
  back(): Promise<void>;
  /** The names that a screen reader has for the elements with a role, such as "heading". */
  namesOf(role: string): Promise<string[]>;
  press(key: keyof typeof KEYS, options?: { ctrlKey?: boolean }): Promise<void>;
  /** Enters text where the focus is. */
  type(text: string): Promise<void>;
  /** Moves the mouse onto an element. */
  hover(selector: string): Promise<void>;
  /** Turns the wheel of the mouse over an element, down by so many pixels. */
  wheel(selector: string, down: number): Promise<void>;
  /** Presses the button of the mouse on one point of the window and lets it go on another, as for selecting text. */
  drag(from: Point, to: Point): Promise<void>;
  /** Puts a finger on a point of the window, moves it to the right by so many pixels, and lifts it. */
  swipe(from: Point, right: number): Promise<void>;
  /** Changes the size of the window. */
  resize(width: number, height?: number): Promise<void>;
  /** Lets every request fail whose address matches one of the patterns. */
  block(patterns: string[]): Promise<void>;
  /** Keeps the scripts back whose address is held. Returns a function that lets all of them come. */
  holdScripts(isHeld: (address: string) => boolean): Promise<() => Promise<void>>;
  /** Keeps all web fonts back. Returns a function that lets them come. A page has not loaded before that. */
  holdFonts(): Promise<() => Promise<void>>;
  /** Runs the text of a script in the page, also when its content security policy lets no such script run. */
  runScript(text: string): Promise<void>;
  /** Frees what no page needs any more. The browser does this now and then. */
  collectGarbage(): Promise<void>;
  /** Shows pages in the few colors that a reader has chosen for the whole computer. */
  forceColors(): Promise<void>;
  /** Shows the page as it is on paper, or on the screen again. */
  showAsPrinted(isPrinted: boolean): Promise<void>;
}

const KEYS = {
  Enter: { code: "Enter", windowsVirtualKeyCode: 13, text: "\r" },
  Escape: { code: "Escape", windowsVirtualKeyCode: 27, text: undefined },
  " ": { code: "Space", windowsVirtualKeyCode: 32, text: " " },
  PageUp: { code: "PageUp", windowsVirtualKeyCode: 33, text: undefined },
  PageDown: { code: "PageDown", windowsVirtualKeyCode: 34, text: undefined },
  End: { code: "End", windowsVirtualKeyCode: 35, text: undefined },
  Home: { code: "Home", windowsVirtualKeyCode: 36, text: undefined },
  ArrowLeft: { code: "ArrowLeft", windowsVirtualKeyCode: 37, text: undefined },
  ArrowRight: { code: "ArrowRight", windowsVirtualKeyCode: 39, text: undefined },
  "/": { code: "Slash", windowsVirtualKeyCode: 191, text: "/" },
  "+": { code: "Equal", windowsVirtualKeyCode: 187, text: "+" },
  a: { code: "KeyA", windowsVirtualKeyCode: 65, text: "a" },
  b: { code: "KeyB", windowsVirtualKeyCode: 66, text: "b" },
  c: { code: "KeyC", windowsVirtualKeyCode: 67, text: "c" },
  k: { code: "KeyK", windowsVirtualKeyCode: 75, text: "k" },
  l: { code: "KeyL", windowsVirtualKeyCode: 76, text: "l" },
  m: { code: "KeyM", windowsVirtualKeyCode: 77, text: "m" },
  n: { code: "KeyN", windowsVirtualKeyCode: 78, text: "n" },
  o: { code: "KeyO", windowsVirtualKeyCode: 79, text: "o" },
  r: { code: "KeyR", windowsVirtualKeyCode: 82, text: "r" },
};
const CONTROL = 2;

type Listener = (event: string, params: Fields) => void;

/** Starts Chrome for one site. CHROME names the program, and CHROME_FLAGS adds to its arguments. */
export async function startChrome(origin: string): Promise<Chrome> {
  const profile = mkdtempSync(join(tmpdir(), "chrome-"));
  const program = spawn(
    process.env.CHROME ?? "google-chrome",
    [
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      // Nothing but the site can be reached. The tests do not depend on other services,
      // and visits are not counted anywhere.
      `--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE ${new URL(origin).hostname}`,
      ...(process.env.CHROME_FLAGS?.split(" ") ?? []),
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  const listeners = new Map<string | undefined, Listener>();
  const { send, disconnect } = await connect(
    await addressIn(program.stderr, /DevTools listening on (ws:\S+)/),
    (event, params, sessionId) => listeners.get(sessionId)?.(event, params),
  );
  return {
    openTab: () => openTab(origin, send, listeners),
    close: async () => {
      const exit = once(program, "exit");
      void send("Browser.close");
      await exit;
      disconnect();
      // Processes that Chrome has started can still write to the folder for a moment.
      rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}

async function openTab(origin: string, send: Send, listeners: Map<string | undefined, Listener>): Promise<Tab> {
  const { browserContextId } = await send("Target.createBrowserContext");
  const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const call = (method: string, params?: object) => send(method, params, sessionId);

  const requests: string[] = [];
  const problems: string[] = [];
  const reloads: string[] = [];
  let onLoad = (): void => {};
  let onPause = (_requestId: string, _address: string): void => {};
  listeners.set(sessionId, (event, { request, requestId, exceptionDetails, entry, notRestoredExplanations }) => {
    if (event === "Page.loadEventFired") onLoad();
    if (event === "Fetch.requestPaused") onPause(requestId, request.url);
    if (event === "Network.requestWillBeSent") requests.push(request.url);
    if (event === "Runtime.exceptionThrown") {
      problems.push(exceptionDetails.exception?.description ?? exceptionDetails.text);
    }
    // Other hosts cannot be reached here, so what the browser says about the network does not count.
    if (event === "Log.entryAdded" && entry.level === "error" && entry.source !== "network") problems.push(entry.text);
    if (event === "Page.backForwardCacheNotUsed") {
      reloads.push(notRestoredExplanations.map(({ reason }: Fields) => reason).join(", "));
    }
  });
  for (const domain of ["Page", "Network", "Runtime", "Log"]) await call(`${domain}.enable`);
  // Only one tab has the real focus. This lets each one behave as if it had it.
  await call("Emulation.setFocusEmulationEnabled", { enabled: true });

  const evaluate = async (expression: string): Promise<Fields> => {
    const { result, exceptionDetails } = await call("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  const run: Tab["run"] = (code, ...args) => evaluate(`(${code})(...${JSON.stringify(args)})`);
  const until = waitIn(run);

  const hold = async (resourceType: "Font" | "Script", isHeld: (address: string) => boolean) => {
    const held: string[] = [];
    let isHolding = true;
    // The page can have given the request up by then.
    const letGo = (requestId: string): Promise<void> => call("Fetch.continueRequest", { requestId }).catch(() => {});
    onPause = (requestId, address) => {
      if (isHolding && isHeld(address)) held.push(requestId);
      else void letGo(requestId);
    };
    // A file from the cache, or from a service worker, would come without a request.
    await call("Network.setCacheDisabled", { cacheDisabled: true });
    await call("Network.setBypassServiceWorker", { bypass: true });
    await call("Fetch.enable", { patterns: [{ resourceType }] });
    return async (): Promise<void> => {
      isHolding = false;
      await Promise.all(held.map(letGo));
    };
  };

  return {
    requests,
    problems,
    reloads,
    run,
    namesOf: async (role) => {
      const { nodes } = await call("Accessibility.getFullAXTree");
      return nodes.filter((node: Fields) => node.role?.value === role).map((node: Fields) => node.name?.value ?? "");
    },
    until,
    go: async (path, stage = "loaded") => {
      const isLoaded = new Promise<void>((resolve) => {
        onLoad = resolve;
      });
      const { errorText } = await call("Page.navigate", { url: new URL(path, origin).href });
      if (errorText) throw new Error(`${path}: ${errorText}`);
      if (stage === "loaded") return isLoaded;
      if (stage === "begun") return;
      await until(() => performance.getEntriesByName("first-contentful-paint").length > 0);
      await until(() => document.readyState !== "loading" && document.fonts.status === "loaded");
      // Text in a font that has just come is drawn with the next frame, and has a new place only then.
      await run(async () => {
        for (let frame = 0; frame < 2; frame += 1) await new Promise(requestAnimationFrame);
      });
    },
    back: () => run(() => history.back()),
    press: async (key, { ctrlKey = false } = {}) => {
      const { text, ...rest } = KEYS[key];
      const event = { key, ...rest, modifiers: ctrlKey ? CONTROL : 0 };
      await call("Input.dispatchKeyEvent", { type: "keyDown", ...event, text: ctrlKey ? undefined : text });
      await call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
    },
    type: (text) => call("Input.insertText", { text }),
    click: async (selector) => {
      const point = await pointOn(run, selector);
      for (const type of ["mousePressed", "mouseReleased"]) {
        await call("Input.dispatchMouseEvent", { type, ...point, button: "left", clickCount: 1 });
      }
    },
    hover: async (selector) => {
      await call("Input.dispatchMouseEvent", { type: "mouseMoved", ...(await pointOn(run, selector)) });
    },
    wheel: async (selector, down) => {
      const point = await pointOn(run, selector);
      await call("Input.dispatchMouseEvent", { type: "mouseWheel", ...point, deltaX: 0, deltaY: down });
    },
    drag: async (from, to) => {
      const mouse = (type: string, point: Point, buttons: number): Promise<void> =>
        call("Input.dispatchMouseEvent", { type, ...point, button: "left", buttons, clickCount: 1 });
      await mouse("mousePressed", from, 1);
      await mouse("mouseMoved", to, 1);
      await mouse("mouseReleased", to, 0);
    },
    swipe: async ({ x, y }, right) => {
      const touch = (type: string, ...touchPoints: Point[]): Promise<void> =>
        call("Input.dispatchTouchEvent", { type, touchPoints });
      await call("Emulation.setTouchEmulationEnabled", { enabled: true });
      await touch("touchStart", { x, y });
      for (const share of right ? [0.25, 0.5, 0.75, 1] : []) await touch("touchMove", { x: x + share * right, y });
      await touch("touchEnd");
    },
    resize: (width, height = 800) =>
      call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }),
    block: async (patterns) => {
      // A service worker could have the file already.
      await call("Network.setBypassServiceWorker", { bypass: patterns.length > 0 });
      await call("Network.setBlockedURLs", { urls: patterns });
    },
    holdScripts: (isHeld) => hold("Script", isHeld),
    holdFonts: () => hold("Font", () => true),
    runScript: evaluate,
    collectGarbage: () => call("HeapProfiler.collectGarbage"),
    reduceMotion: () =>
      call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] }),
    forceColors: () => call("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "active" }] }),
    showAsPrinted: (isPrinted) => call("Emulation.setEmulatedMedia", { media: isPrinted ? "print" : "" }),
    close: async () => {
      listeners.delete(sessionId);
      await send("Target.disposeBrowserContext", { browserContextId });
    },
  };
}
