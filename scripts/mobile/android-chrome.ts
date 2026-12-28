// Runs the mobile reader protocol in Chrome on an Android Emulator via Playwright _android and ADB.

import { execFileSync } from "node:child_process";
import { _android as android, type AndroidDevice, type BrowserContext, type Page } from "playwright";
import { openSite } from "../browser/site.ts";
import { type MobileDevice, type Orientation, runMobileProtocol, type ScreenPoint, type ScreenSize } from "./protocol.ts";

class AndroidChromeDevice implements MobileDevice {
  readonly name: string;
  readonly slug = "android-chrome";
  readonly environment: Record<string, string>;
  private readonly device: AndroidDevice;
  private context: BrowserContext | undefined;
  private page: Page | undefined;

  constructor(device: AndroidDevice, androidRelease: string, chromeVersion: string) {
    this.device = device;
    this.name = `Android Chrome (${device.model()}, Android ${androidRelease})`;
    this.environment = {
      platform: `Android ${androidRelease}`,
      browser: `Chrome ${chromeVersion}`,
      device: device.model(),
      serial: device.serial(),
    };
  }

  async start(): Promise<void> {
    await this.device.shell("am force-stop com.android.chrome");
    // Suppress system ANR/crash modals (such as Pixel Launcher on cold CI boot), wake screen, and lock rotation.
    await this.device.shell("settings put global hide_error_dialogs 1");
    await this.device.shell("settings put secure anr_show_background 0");
    await this.device.shell("input keyevent KEYCODE_WAKEUP");
    await this.device.shell("wm dismiss-keyguard");
    await this.device.shell("svc power stayon true");
    await this.device.shell("settings put system accelerometer_rotation 0");
    await this.device.shell("settings put system user_rotation 0");
    await this.clearAnrDialog();
    this.context = await this.device.launchBrowser();
    this.page = this.context.pages()[0] ?? (await this.context.newPage());
    await this.prepareForTouch();
  }

  private async readFocusWindow(): Promise<{ raw: string; currentFocus: string; hasAnr: boolean }> {
    const raw = (
      await this.device.shell("dumpsys window | grep -E 'mCurrentFocus|mFocusedApp' || true")
    )
      .toString("utf8")
      .trim();
    const lines = raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    const currentFocus = lines.find((line) => line.startsWith("mCurrentFocus=")) ?? lines[0] ?? "";
    return { raw, currentFocus, hasAnr: /Application Not Responding/i.test(raw) };
  }

  private async tapModalButton(pattern: string): Promise<boolean> {
    const ui = (
      await this.device.shell(
        "uiautomator dump /sdcard/__mob_ui.xml >/dev/null 2>&1 && cat /sdcard/__mob_ui.xml && rm -f /sdcard/__mob_ui.xml || true",
      )
    ).toString("utf8");
    const match =
      new RegExp(`text="(${pattern})"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`).exec(ui) ??
      new RegExp(`bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"[^>]*text="(${pattern})"`).exec(ui);
    if (!match) return false;
    const isTextFirst = Number.isNaN(Number(match[1]));
    const label = (isTextFirst ? match[1] : match[5]) ?? "";
    const left = Number(isTextFirst ? match[2] : match[1]);
    const top = Number(isTextFirst ? match[3] : match[2]);
    const right = Number(isTextFirst ? match[4] : match[3]);
    const bottom = Number(isTextFirst ? match[5] : match[4]);
    const x = Math.round((left + right) / 2);
    const y = Math.round((top + bottom) / 2);
    console.log(`[android-chrome] tapping modal button "${label}" at (${x}, ${y})`);
    await this.device.shell(`input touchscreen tap ${x} ${y}`);
    return true;
  }

  private async clearAnrDialog(): Promise<void> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const { raw, currentFocus, hasAnr } = await this.readFocusWindow();
      if (!hasAnr) return;
      console.log(`[android-chrome] pre-launch ANR (attempt ${attempt + 1}): ${currentFocus.replace(/\s+/g, " ")}`);
      const anrPkg = /Application Not Responding:\s*([a-zA-Z0-9._]+)/.exec(raw)?.[1];
      if (anrPkg && anrPkg !== "com.android.chrome") {
        console.log(`[android-chrome] force-stopping ANR package ${anrPkg}`);
        await this.device.shell(`am force-stop ${anrPkg}`).catch(() => {});
        await new Promise((resolve) => setTimeout(resolve, 500));
        continue;
      }
      await this.tapModalButton("Close app|Wait");
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }

  async prepareForTouch(): Promise<void> {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const { raw, currentFocus, hasAnr } = await this.readFocusWindow();
      if (!hasAnr && currentFocus.includes("com.android.chrome")) return;
      console.log(
        `[android-chrome] focus check (attempt ${attempt + 1}): ${currentFocus.replace(/\s+/g, " ") || "(empty)"}`,
      );
      const anrPkg = /Application Not Responding:\s*([a-zA-Z0-9._]+)/.exec(raw)?.[1];
      if (anrPkg && anrPkg !== "com.android.chrome") {
        console.log(`[android-chrome] force-stopping ANR package ${anrPkg}`);
        await this.device.shell(`am force-stop ${anrPkg}`).catch(() => {});
        await new Promise((resolve) => setTimeout(resolve, 500));
        continue;
      }
      const tapped = await this.tapModalButton(
        currentFocus ? "Close app|Wait|OK|Allow|No thanks|Got it" : "Close app|Wait",
      );
      if (!tapped && !currentFocus) return;
      await new Promise((resolve) => setTimeout(resolve, 600));
    }
  }

  async stop(): Promise<void> {
    await this.context?.close().catch(() => {});
    await this.device.close().catch(() => {});
  }

  private activePage(): Page {
    if (!this.page) throw new Error("Android Chrome page is not started");
    return this.page;
  }

  async go(url: string): Promise<void> {
    await this.activePage().goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
  }

  eval<R>(fn: () => R | Promise<R>): Promise<R>;
  eval<R, A>(fn: (arg: A) => R | Promise<R>, arg: A): Promise<R>;
  async eval<R, A>(fn: (arg: A) => R | Promise<R>, arg?: A): Promise<R> {
    const page = this.activePage();
    if (arg === undefined) {
      return page.evaluate(fn as () => R | Promise<R>);
    }
    return page.evaluate(fn as (value: unknown) => R | Promise<R>, arg as unknown);
  }

  async nativeTap(point: ScreenPoint): Promise<void> {
    await this.device.input.tap({ x: Math.round(point.x), y: Math.round(point.y) });
  }

  async nativeLongPress(point: ScreenPoint, durationMs: number): Promise<void> {
    const x = Math.round(point.x);
    const y = Math.round(point.y);
    // Android input touchscreen swipe with identical start/end coordinates performs a true OS long-press.
    await this.device.shell(`input touchscreen swipe ${x} ${y} ${x} ${y} ${Math.round(durationMs)}`);
  }

  async nativeSwipe(from: ScreenPoint, to: ScreenPoint, durationMs: number): Promise<void> {
    const steps = Math.max(8, Math.round(durationMs / 5));
    await this.device.input.swipe(
      { x: Math.round(from.x), y: Math.round(from.y) },
      [{ x: Math.round(to.x), y: Math.round(to.y) }],
      steps,
    );
  }

  async nativeHandleDrag(from: ScreenPoint, to: ScreenPoint, durationMs: number): Promise<void> {
    const x1 = Math.round(from.x);
    const y1 = Math.round(from.y);
    const x2 = Math.round(to.x);
    const y2 = Math.round(to.y);
    await this.device.shell(`input touchscreen swipe ${x1} ${y1} ${x2} ${y2} ${Math.round(durationMs)}`);
  }

  async nativeType(text: string, fallbackSelector?: string): Promise<void> {
    await this.device.input.type(text);
    if (fallbackSelector) {
      const valueNow = await this.eval((sel: string) => {
        const el = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(sel);
        return el?.value ?? "";
      }, fallbackSelector);
      if (!valueNow.includes(text)) {
        await this.activePage().locator(fallbackSelector).fill(text);
      }
    }
  }

  async dismissKeyboard(): Promise<void> {
    if (await this.isKeyboardShown()) {
      await this.device.shell("input keyevent KEYCODE_BACK");
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
  }

  async isKeyboardShown(): Promise<boolean> {
    const dump = (await this.device.shell("dumpsys input_method")).toString("utf8");
    return /mInputShown=true/.test(dump);
  }

  async screenSize(): Promise<ScreenSize> {
    const sizeOut = (await this.device.shell("wm size")).toString("utf8");
    const matches = [...sizeOut.matchAll(/(\d+)x(\d+)/g)];
    const last = matches.at(-1);
    const baseW = Number(last?.[1] ?? 1080);
    const baseH = Number(last?.[2] ?? 2400);
    const rotOut = (await this.device.shell("settings get system user_rotation")).toString("utf8").trim();
    const isLandscape = rotOut === "1" || rotOut === "3";
    return isLandscape ? { width: Math.max(baseW, baseH), height: Math.min(baseW, baseH) } : { width: Math.min(baseW, baseH), height: Math.max(baseW, baseH) };
  }

  async setOrientation(orientation: Orientation): Promise<void> {
    await this.device.shell("settings put system accelerometer_rotation 0");
    await this.device.shell(`settings put system user_rotation ${orientation === "landscape" ? "1" : "0"}`);
  }

  async screenshot(filePath: string): Promise<void> {
    await this.device.screenshot({ path: filePath });
  }
}

async function main(): Promise<void> {
  const outDir = process.env.MOBILE_OUT_DIR ?? "mobile-artifacts/android-chrome";
  const site = await openSite();
  const [rawDevice] = await android.devices();
  if (!rawDevice) {
    site.close();
    throw new Error("No Android emulator or device found via ADB");
  }

  const serial = rawDevice.serial();
  const url = new URL(site.origin);
  let reversedPort: string | undefined;
  if (!site.isOnline && url.port) {
    execFileSync("adb", ["-s", serial, "reverse", `tcp:${url.port}`, `tcp:${url.port}`], { stdio: "pipe" });
    reversedPort = url.port;
  }

  const androidRelease = (await rawDevice.shell("getprop ro.build.version.release")).toString("utf8").trim();
  const chromeDump = (await rawDevice.shell("dumpsys package com.android.chrome | grep versionName")).toString("utf8");
  const chromeVersion = /versionName=([^\s]+)/.exec(chromeDump)?.[1] ?? "unknown";
  const device = new AndroidChromeDevice(rawDevice, androidRelease, chromeVersion);

  try {
    await device.start();
    const report = await runMobileProtocol(device, site.origin, outDir, process.env.BOOK);
    process.exitCode = report.passed ? 0 : 1;
  } finally {
    await Promise.race([device.stop(), new Promise((resolve) => setTimeout(resolve, 5000))]);
    if (reversedPort) {
      try {
        execFileSync("adb", ["-s", serial, "reverse", "--remove", `tcp:${reversedPort}`], { stdio: "pipe" });
      } catch {
        // Ignore cleanup failure after device disconnect.
      }
    }
    site.close();
  }
  process.exit(process.exitCode ?? 0);
}

await main();
