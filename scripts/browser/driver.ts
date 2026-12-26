// What the drivers of both browsers share: a connection to the program, and ways to wait for a page.

import { once } from "node:events";
import type { Readable } from "node:stream";
import { setTimeout as pause } from "node:timers/promises";

/** What a test can do with a tab of each browser. The one of Chrome can do more, see chrome.ts. */
export interface AnyTab {
  /** Errors in scripts, and what the browser reports itself, for example against the content security policy. */
  problems: string[];
  /** Opens a path of the site and waits until the page has loaded. */
  go(path: string): Promise<void>;
  /** Runs a function in the page. It can use its arguments, but nothing else from outside. */
  run<Args extends unknown[], Result>(
    code: (...args: Args) => Result,
    ...args: Args
  ): Promise<Awaited<Result>>;
  /** Waits until a function that runs in the page returns true. */
  until<Args extends unknown[]>(
    isTrue: (...args: Args) => boolean | Promise<boolean>,
    ...args: Args
  ): Promise<void>;
  click(selector: string): Promise<void>;
  /** Asks pages for less motion, as a reader can do for the whole computer. What is open is then visible at once. */
  reduceMotion(): Promise<void>;
  close(): Promise<void>;
}

export interface Point {
  x: number;
  y: number;
}

// The protocols have hundreds of messages, and few of their fields are used here.
export type Fields = any;
export type Send = (method: string, params?: object, sessionId?: string) => Promise<Fields>;

/**
 * What browsers say about a policy that only reports, and blocks nothing. A site has it from the network in front of
 * it, on some of its pages, when that keeps a list of the scripts.
 */
export const ONLY_REPORTED = /\(Report-Only policy\)|^\[Report Only\]/;

/** How long something in the page can take, in milliseconds. R alone needs some seconds to start. */
const PATIENCE = 20_000;

/** The address in a line that a browser writes once a test can connect to it. */
export function addressIn(output: Readable, line: RegExp): Promise<string> {
  let text = "";
  return new Promise((resolve, reject) => {
    output.on("data", (chunk) => {
      text += chunk;
      const address = line.exec(text)?.[1];
      if (address) resolve(address);
    });
    output.on("end", () => reject(new Error(`The browser did not start: ${text}`)));
  });
}

/** Connects to a browser. `onEvent` gets what the browser tells without being asked. */
export async function connect(
  address: string,
  onEvent: (event: string, params: Fields, sessionId?: string) => void,
): Promise<{ send: Send; disconnect: () => void }> {
  const calls = new Map<number, { resolve: (result: Fields) => void; reject: (error: Error) => void }>();
  const socket = new WebSocket(address);
  socket.addEventListener("message", ({ data }) => {
    const { id, sessionId, method, params, result, error, message } = JSON.parse(data);
    if (method) onEvent(method, params, sessionId);
    const call = calls.get(id);
    calls.delete(id);
    // Chrome has the message in the error, and Firefox beside it.
    if (error) call?.reject(new Error(error.message ?? `${error}: ${message}`));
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
  return { send, disconnect: () => socket.close() };
}

/** Waits for a page in which `run` runs a function. */
export function waitIn(run: AnyTab["run"]): AnyTab["until"] {
  return async (isTrue, ...args) => {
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
}

/**
 * Scrolls an element to the middle of the window, and returns a point on its first line. A part of
 * the page that comes into view for the first time can get another size then, and move what is
 * below it. An open book shows the whole page that has the element. So this waits until the element
 * stays in its place.
 */
export function pointOn(run: AnyTab["run"], selector: string): Promise<Point> {
  return run(async (wanted) => {
    const element = document.querySelector(wanted);
    const findPoint = (): Point => {
      const box = element?.getClientRects()[0];
      if (!box) throw new Error(`No ${wanted} is shown`);
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    const show = (): void => element?.scrollIntoView({ block: "center", behavior: "instant" });
    show();
    for (let last = findPoint(); ; show()) {
      // The browser finds the new part in the first frame, and gives it its size in the second one,
      // after the scripts of that frame. Only the third one sees where the element has gone.
      for (let frame = 0; frame < 3; frame += 1) await new Promise(requestAnimationFrame);
      const point = findPoint();
      if (point.x === last.x && point.y === last.y) return point;
      last = point;
    }
  }, selector);
}
