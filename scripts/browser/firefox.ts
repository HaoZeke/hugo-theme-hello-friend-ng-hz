// Firefox, driven over WebDriver BiDi with real clicks. It is for what browsers do in different ways, so
// its tabs can do less than those of chrome.ts.

import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { type AnyTab, type Fields, ONLY_REPORTED, type Send, addressIn, connect, pointOn, waitIn } from "./driver.ts";

export interface Firefox {
  /** Opens a tab that shares no storage and no cache with the others. */
  openTab(): Promise<AnyTab>;
  close(): Promise<void>;
}

type Listener = (entry: Fields) => void;

/** What Firefox says about files that did not come. */
const ABOUT_THE_NETWORK = /^(?:Failed to load|Loading failed|Cross-Origin Request Blocked)/;

/**
 * What Firefox says about a formula of which only a part has come, when it draws the page before the rest is
 * there. For a page that is complete, brokenFormulas in texts.ts finds the same mistake.
 */
const ABOUT_HALF_A_FORMULA = /^Invalid markup: Incorrect number of children for <m\w+\/> tag\.$/;

/** How long Firefox has to open a tab, in milliseconds. */
const TAB_LIMIT = 30_000;

/** The size of the window in which pages open. Firefox has room for it below its bars and messages. */
const VIEWPORT = { width: 1280, height: 600 };

/** Starts Firefox for one site. FIREFOX names the program. The one that Playwright installs cannot open a tab here. */
export async function startFirefox(origin: string): Promise<Firefox> {
  const profile = mkdtempSync(join(tmpdir(), "firefox-"));
  const settings = Object.entries({
    // Nothing but the site can be reached, because this proxy does not exist. The tests do not depend on
    // other services, and visits are not counted anywhere.
    "network.proxy.type": 1,
    "network.proxy.http": "127.0.0.1",
    "network.proxy.http_port": 9,
    "network.proxy.ssl": "127.0.0.1",
    "network.proxy.ssl_port": 9,
    "network.proxy.no_proxies_on": new URL(origin).hostname,
    "ui.prefersReducedMotion": 1,
  }).map(([name, value]) => `user_pref("${name}", ${JSON.stringify(value)});`);
  writeFileSync(join(profile, "user.js"), settings.join("\n"));
  const program = spawn(
    process.env.FIREFOX ?? "firefox",
    ["--headless", "--no-remote", "--profile", profile, "--remote-debugging-port=0", "about:blank"],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  const listeners = new Map<string, Listener>();
  const address = await addressIn(program.stderr, /WebDriver BiDi listening on (ws:\S+)/);
  const { send, disconnect } = await connect(`${address}/session`, (_event, entry) =>
    listeners.get(entry.source.context)?.(entry),
  );
  await send("session.new", { capabilities: {} });
  await send("session.subscribe", { events: ["log.entryAdded"] });
  return {
    openTab: () => openTab(origin, send, listeners),
    close: async () => {
      const exit = once(program, "exit");
      void send("browser.close");
      await exit;
      disconnect();
      rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}

async function openTab(origin: string, send: Send, listeners: Map<string, Listener>): Promise<AnyTab> {
  const { userContext } = await send("browser.createUserContext");
  const { context } = await Promise.race([
    send("browsingContext.create", { type: "tab", userContext }),
    pause(TAB_LIMIT, undefined, { ref: false }).then(() => {
      const program = process.env.FIREFOX ?? "firefox";
      throw new Error(`${program} has opened no tab in ${TAB_LIMIT / 1000} s. FIREFOX can name another Firefox`);
    }),
  ]);
  // Without this, pages are lower while Firefox shows a message above them.
  await send("browsingContext.setViewport", { context, viewport: VIEWPORT });
  const problems: string[] = [];
  listeners.set(context, ({ level, text }) => {
    const isExpected = [ABOUT_THE_NETWORK, ABOUT_HALF_A_FORMULA, ONLY_REPORTED].some((known) => known.test(text));
    if (level === "error" && !isExpected) problems.push(text);
  });

  const run: AnyTab["run"] = async (code, ...args) => {
    // Firefox describes a value in a format of its own. As text in JSON it comes as it is.
    const { result, exceptionDetails } = await send("script.evaluate", {
      expression: `(async () => JSON.stringify(await (${code})(...${JSON.stringify(args)})))()`,
      target: { context },
      awaitPromise: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.text);
    return result.value && JSON.parse(result.value);
  };

  return {
    problems,
    run,
    until: waitIn(run),
    go: (path) => send("browsingContext.navigate", { context, url: new URL(path, origin).href, wait: "complete" }),
    click: async (selector) => {
      const { x, y } = await pointOn(run, selector);
      const actions = [
        { type: "pointerMove", x: Math.round(x), y: Math.round(y) },
        { type: "pointerDown", button: 0 },
        { type: "pointerUp", button: 0 },
      ];
      await send("input.performActions", { context, actions: [{ type: "pointer", id: "mouse", actions }] });
    },
    // It has started with this setting.
    reduceMotion: async () => {},
    close: async () => {
      listeners.delete(context);
      await send("browser.removeUserContext", { userContext });
    },
  };
}
