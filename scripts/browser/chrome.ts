// Chrome, driven over its DevTools protocol with real key presses and clicks.

import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable } from "node:stream";
import { setTimeout as pause } from "node:timers/promises";

export interface Chrome {
  /** Opens a tab that shares no storage and no cache with the others. */
  openTab(): Promise<Tab>;
  close(): Promise<void>;
}

export interface Tab {
  /** Every address that the tab has requested. */
  requests: string[];
  /** Errors in scripts, and what the browser reports itself, for example against the content security policy. */
  problems: string[];
  /** Why Chrome had not kept a page for the Back button. One entry for each time that it had to load it again. */
  reloads: string[];
  /** Opens a path of the site and waits until the page has loaded, or only until it is painted. */
  go(path: string, stage?: "loaded" | "painted"): Promise<void>;
  /** Goes back one page. Use until() to wait for it. */
  back(): Promise<void>;
  /** Runs a function in the page. It can use its arguments, but nothing else from outside. */
  run<Args extends unknown[], Result>(
    code: (...args: Args) => Result,
    ...args: Args
  ): Promise<Awaited<Result>>;
  /** The names that a screen reader has for the elements with a role, such as "heading". */
  namesOf(role: string): Promise<string[]>;
  /** Waits until a function that runs in the page returns true. */
  until<Args extends unknown[]>(
    isTrue: (...args: Args) => boolean | Promise<boolean>,
    ...args: Args
  ): Promise<void>;
  press(key: keyof typeof KEYS, options?: { ctrlKey?: boolean }): Promise<void>;
  /** Enters text where the focus is. */
  type(text: string): Promise<void>;
  click(selector: string): Promise<void>;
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
  /** Frees what no page needs any more. The browser does this now and then. */
  collectGarbage(): Promise<void>;
  /** Asks pages for less motion, as a reader can do for the whole computer. What is open is then visible at once. */
  reduceMotion(): Promise<void>;
  /** Shows pages in the few colors that a reader has chosen for the whole computer. */
  forceColors(): Promise<void>;
  /** Shows the page as it is on paper, or on the screen again. */
  showAsPrinted(isPrinted: boolean): Promise<void>;
  close(): Promise<void>;
}

export interface Point {
  x: number;
  y: number;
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
/** How long something in the page can take, in milliseconds. R alone needs some seconds to start. */
const PATIENCE = 20_000;

// The protocol has hundreds of messages, and few of their fields are used here.
type Fields = any;
type Listener = (event: string, params: Fields) => void;
type Send = (method: string, params?: object, sessionId?: string) => Promise<Fields>;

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
  const { send, listeners, disconnect } = await connect(await debuggerAddress(program.stderr));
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

function debuggerAddress(output: Readable): Promise<string> {
  let text = "";
  return new Promise((resolve, reject) => {
    output.on("data", (chunk) => {
      text += chunk;
      const address = /DevTools listening on (ws:\S+)/.exec(text)?.[1];
      if (address) resolve(address);
    });
    output.on("end", () => reject(new Error(`Chrome did not start: ${text}`)));
  });
}

async function connect(address: string) {
  const calls = new Map<number, { resolve: (result: Fields) => void; reject: (error: Error) => void }>();
  const listeners = new Map<string, Listener>();
  const socket = new WebSocket(address);
  socket.addEventListener("message", ({ data }) => {
    const { id, sessionId, method, params, result, error } = JSON.parse(data);
    if (method) listeners.get(sessionId)?.(method, params);
    const call = calls.get(id);
    calls.delete(id);
    if (error) call?.reject(new Error(error.message));
    else call?.resolve(result);
  });
  await once(socket, "open");

  let lastId = 0;
  const send: Send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      lastId += 1;
      calls.set(lastId, { resolve, reject });
      socket.send(JSON.stringify({ id: lastId, method, params, sessionId }));
    });
  return { send, listeners, disconnect: () => socket.close() };
}

async function openTab(origin: string, send: Send, listeners: Map<string, Listener>): Promise<Tab> {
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

  const run: Tab["run"] = async (code, ...args) => {
    const { result, exceptionDetails } = await call("Runtime.evaluate", {
      expression: `(${code})(...${JSON.stringify(args)})`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };

  const until: Tab["until"] = async (isTrue, ...args) => {
    const end = performance.now() + PATIENCE;
    // A page that is being replaced cannot answer. The next one can.
    while (!(await run(isTrue, ...args).catch(() => false))) {
      if (performance.now() > end) {
        const page = await run(() => {
          const fields = [...document.querySelectorAll("input")].map(({ id, value }) => `${id}: ${value}`);
          return [location.href, ...fields, document.body.innerText].join("\n");
        });
        throw new Error(`Still not true after ${PATIENCE} ms: ${isTrue}\n${JSON.stringify(args)}\n${page}`);
      }
      await pause(50);
    }
  };

  /**
   * Scrolls an element to the middle of the window, and returns a point on its first line. A part of
   * the page that comes into view for the first time can get another size then, and move what is
   * below it. So this waits until the element stays in its place.
   */
  const pointOn = (selector: string): Promise<Point> =>
    run(async (wanted) => {
      const element = document.querySelector(wanted);
      for (let last = { x: Number.NaN, y: Number.NaN }; ; ) {
        element?.scrollIntoView({ block: "center", behavior: "instant" });
        const box = element?.getClientRects()[0];
        if (!box) throw new Error(`No ${wanted} is shown`);
        const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        if (point.x === last.x && point.y === last.y) return point;
        last = point;
        // The browser finds the new part in the first frame, and gives it its size in the second one,
        // after the scripts of that frame. Only the third one sees where the element has gone.
        for (let frame = 0; frame < 3; frame += 1) await new Promise(requestAnimationFrame);
      }
    }, selector);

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
      const point = await pointOn(selector);
      for (const type of ["mousePressed", "mouseReleased"]) {
        await call("Input.dispatchMouseEvent", { type, ...point, button: "left", clickCount: 1 });
      }
    },
    hover: async (selector) => {
      await call("Input.dispatchMouseEvent", { type: "mouseMoved", ...(await pointOn(selector)) });
    },
    wheel: async (selector, down) => {
      const point = await pointOn(selector);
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
    holdScripts: async (isHeld) => {
      const held: string[] = [];
      let isHolding = true;
      // The page can have given the request up by then.
      const letGo = (requestId: string): Promise<void> => call("Fetch.continueRequest", { requestId }).catch(() => {});
      onPause = (requestId, address) => {
        if (isHolding && isHeld(address)) held.push(requestId);
        else void letGo(requestId);
      };
      // A script from the cache, or from a service worker, would come without a request.
      await call("Network.setCacheDisabled", { cacheDisabled: true });
      await call("Network.setBypassServiceWorker", { bypass: true });
      await call("Fetch.enable", { patterns: [{ resourceType: "Script" }] });
      return async () => {
        isHolding = false;
        await Promise.all(held.map(letGo));
      };
    },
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
