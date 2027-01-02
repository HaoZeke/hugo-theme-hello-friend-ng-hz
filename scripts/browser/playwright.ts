// Firefox and WebKit, the engine of Safari, driven by Playwright with real key presses and clicks. Its tabs
// can do what the tests of the reader need.

import { createHash } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import type { Browser, Route } from "playwright";
import type { Tab as ChromeTab } from "./chrome.ts";
import { type AnyTab, ONLY_REPORTED, pointOn, waitIn } from "./driver.ts";

/** What a test can do with a tab of each browser. Chrome can also keep scripts back, add one, and more. */
export type Tab = Omit<ChromeTab, "holdBooks" | "holdScripts" | "runScript" | "rolesAround" | "collectGarbage">;

export interface Engine {
  /** Opens a tab that shares no storage and no cache with the others. */
  openTab(): Promise<Tab>;
  close(): Promise<void>;
}

/** What the browsers say about files that did not come, and Firefox about pages that do not fade into each other. */
const EXPECTED = /Failed to load|downloadable font|NetworkError|Cross-Origin Request|Skipped ViewTransition/i;

/** Firefox also tells the checksum of what has come of such a file, which is nothing. */
const CHECKSUMS_OF_NOTHING = ["sha256", "sha384", "sha512"].map((name) => createHash(name).digest("base64"));

const isExpected = (message: string): boolean =>
  [EXPECTED, ONLY_REPORTED].some((known) => known.test(message)) ||
  CHECKSUMS_OF_NOTHING.some((checksum) => message.includes(checksum));

/** A page hears of the mouse a little later than of a key, in milliseconds. */
const DELAY = 60;

/**
 * The browsers ask this proxy for everything that is not of the site, and nobody listens there. So the tests do not
 * depend on other services, and visits are not counted anywhere. Playwright could also hold each request back and
 * look at its address, but an old WebKit loses one in 500 pages then.
 */
const NOWHERE = "http://127.0.0.1:9";

/** Starts "firefox" or "webkit" for one site. The tests see no request that a service worker answers. */
export async function startEngine(
  name: string,
  origin: string,
  serviceWorkers: "allow" | "block" = "block",
): Promise<Engine> {
  const engines = await import("playwright"); // The tests in Chrome do without it.
  if (name !== "firefox" && name !== "webkit") throw new Error(`The tests know no engine with the name ${name}`);
  const browser = await engines[name].launch({ proxy: { server: NOWHERE, bypass: new URL(origin).hostname } });
  return { openTab: () => openTab(origin, browser, serviceWorkers), close: () => browser.close() };
}

async function openTab(origin: string, browser: Browser, serviceWorkers: "allow" | "block"): Promise<Tab> {
  const context = await browser.newContext({ hasTouch: true, serviceWorkers });
  // While one page fades into the next, a picture of both lies over them and takes the clicks.
  await context.addInitScript(() => {
    window.addEventListener("pagereveal", ({ viewTransition }) => {
      viewTransition?.ready.catch(() => {}); // It is never ready then, which is no mistake.
      viewTransition?.skipTransition();
    });
  });
  const page = await context.newPage();
  const requests: string[] = [];
  /** The files that the page still waits for. */
  const awaited = new Set<string>();
  /** The files that did not come, for example because the test left the page before that. */
  const givenUp = new Set<string>();
  /** Firefox says of a picture that it is truncated when the page has given it up, and also when its file is broken. */
  const isGivenUp = (message: string): boolean =>
    message.includes("Image corrupt or truncated") && [...givenUp].some((address) => message.includes(`"${address}"`));
  const problems: string[] = [];
  const questions: string[] = [];
  page.on("request", (request) => {
    requests.push(request.url());
    awaited.add(request.url());
  });
  page.on("requestfinished", (request) => awaited.delete(request.url()));
  page.on("requestfailed", (request) => {
    awaited.delete(request.url());
    givenUp.add(request.url());
  });
  page.on("pageerror", ({ message, stack }) => problems.push(`${message}\n${stack}`));
  page.on("console", (message) => {
    const text = message.text();
    if (message.type() === "error" && !isExpected(text) && !isGivenUp(text)) problems.push(text);
  });
  page.on("dialog", (dialog) => {
    questions.push(dialog.message());
    void dialog.accept();
  });

  const run: AnyTab["run"] = (code, ...args) => page.evaluate<any>(`(${code})(...${JSON.stringify(args)})`);
  const addressOf = (path: string): string => new URL(path, origin).href;
  const click: Tab["click"] = async (selector, { shiftKey = false } = {}) => {
    const { x, y } = await pointOn(run, selector);
    if (shiftKey) await page.keyboard.down("Shift");
    await page.mouse.click(x, y);
    if (shiftKey) await page.keyboard.up("Shift");
    await pause(DELAY);
  };

  return {
    requests,
    problems,
    reloads: [], // Only Chrome says why it has not kept a page.
    questions,
    run,
    until: waitIn(run),
    namesOf: async (role) => {
      // Playwright finds elements by a name, but does not tell it. So their role stands for the names here.
      const all = page.getByRole(role as Parameters<typeof page.getByRole>[0]);
      const nameless = page.getByRole(role as Parameters<typeof page.getByRole>[0], { name: /^\s*$/ });
      const [count, without] = await Promise.all([all.count(), nameless.count()]);
      return Array.from({ length: count }, (_, index) => (index < without ? "" : role));
    },
    // A page that has loaded has been painted as well.
    go: async (path, stage) => {
      const address = addressOf(path);
      await page.goto(address, { waitUntil: stage === "begun" ? "commit" : "load" }).catch((cause: unknown) => {
        throw new Error(`${address} has not loaded. It waits for ${[...awaited].join(", ") || "no file"}`, { cause });
      });
    },
    back: () => run(() => history.back()),
    press: (key, { ctrlKey = false, shiftKey = false } = {}) =>
      page.keyboard.press(`${ctrlKey ? "Control+" : ""}${shiftKey ? "Shift+" : ""}${key === " " ? "Space" : key}`),
    type: (text) => page.keyboard.insertText(text),
    click,
    hover: async (selector) => {
      const { x, y } = await pointOn(run, selector);
      await page.mouse.move(x, y);
    },
    wheel: async (selector, down) => {
      const { x, y } = await pointOn(run, selector);
      await page.mouse.move(x, y);
      await page.mouse.wheel(0, down);
    },
    drag: async (from, to, whileHeld) => {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 4 });
      await whileHeld?.();
      await page.mouse.up();
      await pause(DELAY);
    },
    swipe: async ({ x, y }, right) => {
      if (!right) {
        await page.touchscreen.tap(x, y);
        return pause(DELAY);
      }
      // Playwright has no finger that moves. So the page gets the events of one.
      await run(
        (fromX, fromY, by) => {
          const target = document.elementFromPoint(fromX, fromY) ?? document.body;
          const send = (type: string, clientX: number): void => {
            const finger = { pointerId: 7, pointerType: "touch", isPrimary: true, bubbles: true, cancelable: true };
            target.dispatchEvent(new PointerEvent(type, { ...finger, clientX, clientY: fromY }));
          };
          send("pointerdown", fromX);
          for (const share of [0.25, 0.5, 0.75, 1]) send("pointermove", fromX + share * by);
          send("pointerup", fromX + by);
        },
        x,
        y,
        right,
      );
    },
    download: async (selector) => {
      const [download] = await Promise.all([page.waitForEvent("download"), click(selector)]);
      return { name: download.suggestedFilename(), path: await download.path() };
    },
    chooseFile: async (selector, path) => {
      const [chooser] = await Promise.all([page.waitForEvent("filechooser"), click(selector)]);
      await chooser.setFiles(path);
    },
    resize: (width, height = 800) => page.setViewportSize({ width, height }),
    block: async (patterns) => {
      if (!patterns.length) await page.unrouteAll();
      for (const pattern of patterns) await page.route(`**/${pattern}`, (route) => route.abort());
    },
    holdFonts: async () => {
      const held: Route[] = [];
      let isHolding = true;
      // The page can have given the request up by then.
      const letGo = (route: Route): Promise<void> => route.continue().catch(() => {});
      await page.route("**/*.woff2", (route) => {
        if (isHolding) held.push(route);
        else void letGo(route);
      });
      return async () => {
        isHolding = false;
        await Promise.all(held.map(letGo));
      };
    },
    reduceMotion: () => page.emulateMedia({ reducedMotion: "reduce" }),
    forceColors: () => page.emulateMedia({ forcedColors: "active" }),
    showAsPrinted: (isPrinted) => page.emulateMedia({ media: isPrinted ? "print" : null }),
    close: () => context.close(),
  };
}
