// Runs the mobile reader protocol in Mobile Safari on an iOS Simulator via Appium XCUITest
// using Node's built-in node:http (no 300s undici headersTimeout) and xcrun simctl for screenshots.

import { execFileSync } from "node:child_process";
import { request as httpRequest } from "node:http";
import { openSite } from "../browser/site.ts";
import { type MobileDevice, type Orientation, runMobileProtocol, type ScreenPoint, type ScreenSize } from "./protocol.ts";

interface WdResponse<T> {
  value: T;
}

class IosSafariDevice implements MobileDevice {
  readonly name: string;
  readonly slug = "ios-safari";
  readonly environment: Record<string, string>;
  private readonly baseUrl: string;
  private readonly udid: string;
  private sessionId = "";
  private currentContext = "";

  constructor(baseUrl: string, udid: string, deviceName: string, iosVersion: string) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.udid = udid;
    this.name = `iPhone Safari (${deviceName}, iOS ${iosVersion})`;
    this.environment = {
      platform: "iOS Simulator",
      browser: "Mobile Safari",
      device: deviceName,
      iosVersion,
      udid,
    };
  }

  private async req<T>(method: string, path: string, body?: unknown, timeoutMs = 600_000): Promise<T> {
    const url = new URL(`${this.baseUrl}${path}`);
    const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body), "utf8");
    const { status, text } = await new Promise<{ status: number; text: string }>((resolve, reject) => {
      const req = httpRequest(
        {
          hostname: url.hostname,
          port: url.port,
          path: `${url.pathname}${url.search}`,
          method,
          headers: {
            "content-type": "application/json",
            ...(payload ? { "content-length": String(payload.length) } : {}),
          },
          timeout: timeoutMs,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => chunks.push(chunk));
          res.on("end", () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8") }));
        },
      );
      req.on("timeout", () => {
        req.destroy(new Error(`WebDriver ${method} ${path} timed out after ${timeoutMs}ms`));
      });
      req.on("error", reject);
      if (payload) req.write(payload);
      req.end();
    });
    let parsed: WdResponse<T> | undefined;
    try {
      parsed = JSON.parse(text) as WdResponse<T>;
    } catch {
      throw new Error(`WebDriver ${method} ${path} returned HTTP ${status}: ${text.slice(0, 400)}`);
    }
    if (status < 200 || status >= 300) {
      throw new Error(`WebDriver ${method} ${path} failed (${status}): ${JSON.stringify(parsed.value)}`);
    }
    return parsed.value;
  }

  private async sessionReq<T>(method: string, suffix: string, body?: unknown): Promise<T> {
    return this.req<T>(method, `/session/${this.sessionId}${suffix}`, body);
  }

  async start(deviceName: string, iosVersion: string): Promise<void> {
    const derivedDataPath = process.env.WDA_DERIVED_DATA_PATH;
    const sessionBody = {
      capabilities: {
        alwaysMatch: {
          platformName: "iOS",
          browserName: "Safari",
          "appium:automationName": "XCUITest",
          "appium:udid": this.udid,
          "appium:deviceName": deviceName,
          "appium:platformVersion": iosVersion,
          "appium:connectHardwareKeyboard": false,
          "appium:showXcodeLog": true,
          ...(derivedDataPath ? { "appium:derivedDataPath": derivedDataPath, "appium:usePrebuiltWDA": true } : {}),
          "appium:wdaLaunchTimeout": 300000,
          "appium:wdaConnectionTimeout": 300000,
          "appium:webviewConnectTimeout": 60000,
          "appium:webviewConnectRetries": 40,
          "appium:safariInitialUrl": "about:blank",
          "appium:newCommandTimeout": 300,
          "appium:includeSafariInWebviews": true,
        },
      },
    };
    let created: { sessionId: string } | undefined;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        created = await this.req<{ sessionId: string }>("POST", "/session", sessionBody);
        break;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const isWebviewConnect = /remote debugger|webview/i.test(msg);
        if (!isWebviewConnect || attempt === 3) throw err;
        try {
          execFileSync("xcrun", ["simctl", "terminate", this.udid, "com.apple.mobilesafari"], { stdio: "pipe" });
        } catch {
          // Mobile Safari may not be running yet.
        }
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
    if (!created) throw new Error("Failed to create Appium Safari session");
    this.sessionId = created.sessionId;
    await this.sessionReq("POST", "/timeouts", { script: 30000, pageLoad: 60000 }).catch(() => {});
    await this.switchToWebView();
  }

  async stop(): Promise<void> {
    if (!this.sessionId) return;
    await this.req("DELETE", `/session/${this.sessionId}`).catch(() => {});
    this.sessionId = "";
  }

  private async switchToNative(): Promise<void> {
    if (this.currentContext === "NATIVE_APP") return;
    await this.sessionReq("POST", "/context", { name: "NATIVE_APP" });
    this.currentContext = "NATIVE_APP";
  }

  private async switchToWebView(): Promise<void> {
    if (this.currentContext.startsWith("WEBVIEW_")) {
      const contexts = await this.sessionReq<string[]>("GET", "/contexts");
      if (contexts.includes(this.currentContext)) return;
    }
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      const contexts = await this.sessionReq<string[]>("GET", "/contexts");
      const webview = contexts.filter((c) => c.startsWith("WEBVIEW_")).at(-1);
      if (webview) {
        await this.sessionReq("POST", "/context", { name: webview });
        this.currentContext = webview;
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    throw new Error("Timed out waiting for Safari WEBVIEW context");
  }

  async go(url: string): Promise<void> {
    await this.switchToWebView();
    await this.sessionReq("POST", "/url", { url });
  }

  eval<R>(fn: () => R | Promise<R>): Promise<R>;
  eval<R, A>(fn: (arg: A) => R | Promise<R>, arg: A): Promise<R>;
  async eval<R, A>(fn: (arg: A) => R | Promise<R>, arg?: A): Promise<R> {
    await this.switchToWebView();
    const script = `
      const __cb = arguments[arguments.length - 1];
      const __args = Array.prototype.slice.call(arguments, 0, -1);
      Promise.resolve((${fn.toString()}).apply(null, __args))
        .then((val) => __cb({ ok: true, val }))
        .catch((err) => __cb({ ok: false, msg: err && err.message ? err.message : String(err) }));
    `;
    const result = await this.sessionReq<{ ok: boolean; val?: R; msg?: string }>("POST", "/execute/async", {
      script,
      args: arg === undefined ? [] : [arg],
    });
    if (!result.ok) throw new Error(`Page eval error: ${result.msg ?? "unknown"}`);
    return result.val as R;
  }

  private async dismissKeyboardOnboarding(): Promise<void> {
    // First time a fresh iOS Simulator shows the software keyboard, iOS may show a "Speed Up Your Typing"
    // / "Continue" onboarding sheet over the keyboard. Tap Continue if present.
    await this.switchToNative();
    const buttons = await this.sessionReq<Array<Record<string, string>>>("POST", "/elements", {
      using: "-ios predicate string",
      value: 'type == "XCUIElementTypeButton" AND (name == "Continue" OR label == "Continue")',
    }).catch(() => []);
    const first = buttons[0];
    const elementId = first?.["element-6066-11e4-a52e-4f735466cecf"] ?? first?.ELEMENT;
    if (elementId) {
      await this.sessionReq("POST", `/element/${elementId}/click`, {}).catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }

  async nativeTap(point: ScreenPoint): Promise<void> {
    await this.switchToNative();
    await this.sessionReq("POST", "/execute/sync", {
      script: "mobile: tap",
      args: [{ x: point.x, y: point.y }],
    });
  }

  async nativeLongPress(point: ScreenPoint, durationMs: number): Promise<void> {
    await this.switchToNative();
    await this.sessionReq("POST", "/execute/sync", {
      script: "mobile: touchAndHold",
      args: [{ x: point.x, y: point.y, duration: Math.max(0.5, durationMs / 1000) }],
    });
  }

  async nativeSwipe(from: ScreenPoint, to: ScreenPoint, durationMs: number): Promise<void> {
    await this.switchToNative();
    const dist = Math.hypot(to.x - from.x, to.y - from.y);
    const velocity = Math.max(300, Math.round(dist / Math.max(0.12, durationMs / 1000)));
    await this.sessionReq("POST", "/execute/sync", {
      script: "mobile: dragFromToWithVelocity",
      args: [
        {
          fromX: from.x,
          fromY: from.y,
          toX: to.x,
          toY: to.y,
          pressDuration: 0,
          holdDuration: 0,
          velocity,
        },
      ],
    });
  }

  async nativeHandleDrag(from: ScreenPoint, to: ScreenPoint, durationMs: number): Promise<void> {
    await this.switchToNative();
    const dist = Math.hypot(to.x - from.x, to.y - from.y);
    const velocity = Math.max(120, Math.min(350, Math.round(dist / Math.max(0.35, durationMs / 1000))));
    await this.sessionReq("POST", "/execute/sync", {
      script: "mobile: dragFromToWithVelocity",
      args: [
        {
          fromX: from.x,
          fromY: from.y,
          toX: to.x,
          toY: to.y,
          pressDuration: 0.12,
          holdDuration: 0.1,
          velocity,
        },
      ],
    });
  }

  async nativeType(text: string, fallbackSelector?: string): Promise<void> {
    await this.dismissKeyboardOnboarding();
    await this.switchToNative();
    // Send W3C keyboard actions in NATIVE_APP so real iOS software keyboard types into the focused field.
    const actions: Array<{ type: string; value: string }> = [];
    for (const ch of text) {
      actions.push({ type: "keyDown", value: ch }, { type: "keyUp", value: ch });
    }
    let typed = false;
    try {
      await this.sessionReq("POST", "/actions", {
        actions: [{ type: "key", id: "keyboard", actions }],
      });
      typed = true;
    } catch {
      typed = false;
    }
    if (fallbackSelector) {
      const valueNow = await this.eval((sel: string) => {
        const el = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(sel);
        return el?.value ?? "";
      }, fallbackSelector);
      if (!typed || !valueNow.includes(text)) {
        await this.switchToWebView();
        const elem = await this.sessionReq<Record<string, string>>("POST", "/element", {
          using: "css selector",
          value: fallbackSelector,
        });
        const id = elem["element-6066-11e4-a52e-4f735466cecf"] ?? elem.ELEMENT;
        if (id) {
          await this.sessionReq("POST", `/element/${id}/value`, { text, value: [...text] });
        }
      }
    }
  }

  async dismissKeyboard(): Promise<void> {
    await this.switchToNative();
    // Safari's keyboard accessory toolbar includes a Done / dismiss button on iPhone.
    for (const name of ["Done", "done", "Dismiss", "Hide keyboard"]) {
      const buttons = await this.sessionReq<Array<Record<string, string>>>("POST", "/elements", {
        using: "-ios predicate string",
        value: `type == "XCUIElementTypeButton" AND (name == "${name}" OR label == "${name}")`,
      }).catch(() => []);
      const first = buttons[0];
      const id = first?.["element-6066-11e4-a52e-4f735466cecf"] ?? first?.ELEMENT;
      if (id) {
        await this.sessionReq("POST", `/element/${id}/click`, {}).catch(() => {});
        await new Promise((resolve) => setTimeout(resolve, 250));
        if (!(await this.isKeyboardShown())) return;
      }
    }
    // Never pass "Search" or "return" here: pressing Search submits #reader-search and auto-closes it.
    await this.sessionReq("POST", "/execute/sync", {
      script: "mobile: hideKeyboard",
      args: [{ keys: ["Done", "Hide keyboard"] }],
    }).catch(() => {});
    if (await this.isKeyboardShown()) {
      await this.eval(() => {
        (document.activeElement as HTMLElement | null)?.blur();
      }).catch(() => {});
    }
  }

  async isKeyboardShown(): Promise<boolean> {
    await this.dismissKeyboardOnboarding();
    await this.switchToNative();
    const shown = await this.sessionReq<boolean>("POST", "/execute/sync", {
      script: "mobile: isKeyboardShown",
      args: [],
    }).catch(() => false);
    if (shown) return true;
    const kb = await this.sessionReq<Array<Record<string, string>>>("POST", "/elements", {
      using: "class name",
      value: "XCUIElementTypeKeyboard",
    }).catch(() => []);
    return kb.length > 0;
  }

  async screenSize(): Promise<ScreenSize> {
    await this.switchToNative();
    const rect = await this.sessionReq<{ width: number; height: number }>("GET", "/window/rect");
    return { width: rect.width, height: rect.height };
  }

  async setOrientation(orientation: Orientation): Promise<void> {
    await this.switchToNative();
    await this.sessionReq("POST", "/orientation", {
      orientation: orientation === "landscape" ? "LANDSCAPE" : "PORTRAIT",
    });
  }

  async screenshot(filePath: string): Promise<void> {
    execFileSync("xcrun", ["simctl", "io", this.udid, "screenshot", "--type=png", filePath], {
      stdio: "pipe",
    });
  }
}

async function main(): Promise<void> {
  const udid = process.env.IOS_SIM_UDID;
  const deviceName = process.env.IOS_SIM_NAME ?? "iPhone";
  const iosVersion = process.env.IOS_SIM_VERSION ?? "unknown";
  const appiumUrl = process.env.APPIUM_URL ?? "http://127.0.0.1:4723";
  const outDir = process.env.MOBILE_OUT_DIR ?? "mobile-artifacts/ios-safari";
  if (!udid) throw new Error("IOS_SIM_UDID is required");

  const site = await openSite();
  const device = new IosSafariDevice(appiumUrl, udid, deviceName, iosVersion);
  try {
    await device.start(deviceName, iosVersion);
    const report = await runMobileProtocol(device, site.origin, outDir, process.env.BOOK);
    process.exitCode = report.passed ? 0 : 1;
  } finally {
    await Promise.race([device.stop(), new Promise((resolve) => setTimeout(resolve, 5000))]);
    site.close();
  }
  process.exit(process.exitCode ?? 0);
}

await main();
