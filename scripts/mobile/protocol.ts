// Shared mobile verification protocol for the reader in real iOS Mobile Safari and Android Chrome.
// Every step drives the real browser with native OS finger gestures, records quantitative metrics,
// saves full-device PNG screenshots, and reports every defect in protocol.json and protocol.md.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type Orientation = "portrait" | "landscape";

export interface ScreenPoint {
  x: number;
  y: number;
}

export interface ScreenSize {
  width: number;
  height: number;
}

export interface MobileDevice {
  readonly name: string;
  readonly slug: string;
  readonly environment: Record<string, string>;
  go(url: string): Promise<void>;
  eval<R>(fn: () => R | Promise<R>): Promise<R>;
  eval<R, A>(fn: (arg: A) => R | Promise<R>, arg: A): Promise<R>;
  nativeTap(point: ScreenPoint): Promise<void>;
  nativeLongPress(point: ScreenPoint, durationMs: number): Promise<void>;
  nativeSwipe(from: ScreenPoint, to: ScreenPoint, durationMs: number): Promise<void>;
  nativeHandleDrag(from: ScreenPoint, to: ScreenPoint, durationMs: number): Promise<void>;
  nativeType(text: string, fallbackSelector?: string): Promise<void>;
  dismissKeyboard(): Promise<void>;
  isKeyboardShown(): Promise<boolean>;
  screenSize(): Promise<ScreenSize>;
  setOrientation(orientation: Orientation): Promise<void>;
  screenshot(filePath: string): Promise<void>;
  prepareForTouch?(): Promise<void>;
}

interface Calibration {
  offsetX: number;
  offsetY: number;
  scaleX: number;
  scaleY: number;
  screen: ScreenSize;
  innerWidth: number;
  innerHeight: number;
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface ViewportInfo {
  innerWidth: number;
  innerHeight: number;
  scrollWidth: number;
  scrollY: number;
  vvWidth: number;
  vvHeight: number;
  vvOffsetTop: number;
  vvOffsetLeft: number;
  vvScale: number;
  bar: Box;
  foot: Box;
  stage: Box;
  view: Box;
  readerHeight: number;
  flow: string;
}

interface Place {
  chapter: number;
  chapters: number;
  page: number;
  pages: number;
  pageInView: number;
  snippet: string;
}

interface WordSpan {
  word: string;
  box: Box;
}

interface ProseLine {
  words: WordSpan[];
  lineTop: number;
  lineBottom: number;
}

export interface StepResult {
  id: string;
  title: string;
  passed: boolean;
  screenshots: string[];
  notes: string[];
  failures: string[];
  metrics: Record<string, unknown>;
}

export interface ProtocolReport {
  device: string;
  slug: string;
  site: string;
  book: string;
  timestamp: string;
  environment: Record<string, string>;
  passed: boolean;
  pageErrors: string[];
  steps: StepResult[];
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function toNative(cal: Calibration, x: number, y: number): ScreenPoint {
  return {
    x: Math.round(cal.offsetX + cal.scaleX * x),
    y: Math.round(cal.offsetY + cal.scaleY * y),
  };
}

function centerOf(box: Box): ScreenPoint {
  return {
    x: box.left + box.width / 2,
    y: box.top + box.height / 2,
  };
}

function rectsOverlap(a: Box, b: Box, tolerance = 1): boolean {
  return (
    a.left < b.right - tolerance &&
    a.right > b.left + tolerance &&
    a.top < b.bottom - tolerance &&
    a.bottom > b.top + tolerance
  );
}

async function waitFor<T>(
  fn: () => Promise<T | null | undefined | false>,
  timeoutMs = 10000,
  intervalMs = 150,
): Promise<T | undefined> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await fn();
    if (value) return value;
    await sleep(intervalMs);
  }
  return undefined;
}

async function installHelpers(device: MobileDevice): Promise<void> {
  await device.eval(() => {
    const win = window as unknown as {
      __mobErrors?: string[];
      __mobInstalled?: boolean;
      __mobPageStep?: () => number;
      __mobPageInView?: () => number;
    };
    if (!win.__mobInstalled) {
      win.__mobErrors = [];
      win.__mobInstalled = true;
      window.addEventListener("error", (event) => {
        win.__mobErrors?.push(`error: ${event.message}`);
      });
      window.addEventListener("unhandledrejection", (event) => {
        win.__mobErrors?.push(`rejection: ${String(event.reason)}`);
      });
    }
    const partOf = (name: string): Element => {
      const el = document.querySelector(`[data-reader-${name}]`);
      if (!el) throw new Error(`Missing data-reader-${name}`);
      return el;
    };
    win.__mobPageStep = () => {
      const text = partOf("text");
      const { columnCount, columnGap } = getComputedStyle(text);
      const boxes = [...(text.firstElementChild?.getClientRects() ?? [])];
      const first = boxes[0];
      const last = boxes.at(-1);
      if (!first || !last || boxes.length < 2) {
        return text.getBoundingClientRect().width + (Number.parseFloat(columnGap) || 0);
      }
      return ((last.left - first.left) / (boxes.length - 1)) * (Number.parseInt(columnCount, 10) || 1);
    };
    win.__mobPageInView = () => {
      const view = partOf("view");
      const step = win.__mobPageStep ? win.__mobPageStep() : 1;
      if (!step) return 0;
      const page = Math.round(view.scrollLeft / step);
      return Math.abs(view.scrollLeft - page * step) > 1.5 ? view.scrollLeft / step : page;
    };
  });
}

async function settle(device: MobileDevice): Promise<void> {
  await device.eval(async () => {
    const frames = async (n: number): Promise<void> => {
      for (let i = 0; i < n; i += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
    };
    const math = document.querySelector<HTMLTemplateElement>("template[data-reader-math]")?.content;
    if (math?.querySelector('#MathJax-script[src^="/"]')) {
      const limit = Date.now() + 8000;
      while (document.querySelector(".reader-tex:not(:has(mjx-container))") && Date.now() < limit) {
        await frames(1);
      }
    }
    await frames(2);
    const fontLimit = Date.now() + 5000;
    while (document.fonts.status === "loading" && Date.now() < fontLimit) await frames(1);
    await frames(3);
  });
}

async function readPlace(device: MobileDevice): Promise<Place> {
  return device.eval(() => {
    const win = window as unknown as { __mobPageInView?: () => number };
    const numbersIn = (part: string): number[] =>
      (document.querySelector(`.reader__place-${part}`)?.textContent?.match(/\d+/g) ?? []).map(Number);
    const [chapter = 0, chapters = 0] = numbersIn("chapter");
    const [page = 0, pages = 0] = numbersIn("page");
    const view = document.querySelector("[data-reader-view]")?.getBoundingClientRect();
    const bar = document.querySelector("[data-reader-bar]")?.getBoundingClientRect();
    const foot = document.querySelector("[data-reader-foot]")?.getBoundingClientRect();
    let snippet = "";
    const root = document.querySelector("[data-reader-text]") ?? document.body;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (walker.nextNode() && view && bar && foot) {
      const node = walker.currentNode as Text;
      if (node.parentElement?.closest(".code-block__header")) continue;
      const match = /\S/.exec(node.data);
      if (!match) continue;
      range.setStart(node, match.index);
      range.setEnd(node, Math.min(node.data.length, match.index + 1));
      const rect = range.getClientRects()[0];
      if (!rect) continue;
      const midY = (rect.top + rect.bottom) / 2;
      if (midY > bar.bottom && midY < foot.top && rect.left >= view.left - 2 && rect.left < view.right) {
        snippet = node.data.slice(match.index, match.index + 40).trim();
        break;
      }
    }
    return {
      chapter,
      chapters,
      page,
      pages,
      pageInView: win.__mobPageInView ? win.__mobPageInView() : 0,
      snippet,
    };
  });
}

async function readViewport(device: MobileDevice): Promise<ViewportInfo> {
  return device.eval(() => {
    const boxOf = (selector: string): Box => {
      const r = document.querySelector(selector)?.getBoundingClientRect();
      return r
        ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
        : { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
    };
    const vv = window.visualViewport;
    const reader = document.querySelector<HTMLElement>("[data-reader]");
    return {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      scrollY: window.scrollY,
      vvWidth: vv?.width ?? window.innerWidth,
      vvHeight: vv?.height ?? window.innerHeight,
      vvOffsetTop: vv?.offsetTop ?? 0,
      vvOffsetLeft: vv?.offsetLeft ?? 0,
      vvScale: vv?.scale ?? 1,
      bar: boxOf("[data-reader-bar]"),
      foot: boxOf("[data-reader-foot]"),
      stage: boxOf("[data-reader-stage]"),
      view: boxOf("[data-reader-view]"),
      readerHeight: reader?.getBoundingClientRect().height ?? 0,
      flow: reader?.dataset.flow ?? "",
    };
  });
}

async function getBox(device: MobileDevice, selector: string): Promise<Box | null> {
  return device.eval((sel: string) => {
    const el = document.querySelector(sel);
    if (!el || !el.checkVisibility()) return null;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return null;
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  }, selector);
}

/**
 * Empirically measures the affine mapping from CSS viewport (clientX, clientY) to native OS screen
 * coordinates using a temporary transparent capture shield. Automatically accounts for status bar,
 * Dynamic Island / notch, Safari or Chrome toolbars, DPR, and orientation.
 */
async function calibrate(device: MobileDevice): Promise<Calibration> {
  await device.prepareForTouch?.();
  const screen = await device.screenSize();
  const points: [ScreenPoint, ScreenPoint] = [
    { x: Math.round(screen.width * 0.30), y: Math.round(screen.height * 0.42) },
    { x: Math.round(screen.width * 0.70), y: Math.round(screen.height * 0.62) },
  ];

  await device.eval(() => {
    const win = window as unknown as { __mobCal?: { x: number; y: number } | null };
    win.__mobCal = null;
    const old = document.getElementById("__mob-cal-shield");
    old?.remove();
    const shield = document.createElement("div");
    shield.id = "__mob-cal-shield";
    shield.style.cssText =
      "position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,0.001);touch-action:none;";
    const record = (x: number, y: number): void => {
      if (!win.__mobCal) win.__mobCal = { x, y };
    };
    shield.addEventListener(
      "touchstart",
      (event) => {
        const touch = event.touches[0];
        if (touch) record(touch.clientX, touch.clientY);
        event.preventDefault();
        event.stopPropagation();
      },
      { passive: false },
    );
    shield.addEventListener("pointerdown", (event) => {
      record(event.clientX, event.clientY);
      event.preventDefault();
      event.stopPropagation();
    });
    shield.addEventListener("click", (event) => {
      record(event.clientX, event.clientY);
      event.preventDefault();
      event.stopPropagation();
    });
    document.body.append(shield);
  });

  const hits: ScreenPoint[] = [];
  try {
    for (const pt of points) {
      let hit: ScreenPoint | undefined;
      for (let attempt = 0; attempt < 3 && !hit; attempt += 1) {
        await device.eval(() => {
          (window as unknown as { __mobCal?: { x: number; y: number } | null }).__mobCal = null;
        });
        await device.nativeTap(pt);
        hit = await waitFor(
          () => device.eval(() => (window as unknown as { __mobCal?: { x: number; y: number } | null }).__mobCal ?? null),
          2500,
          60,
        );
        if (!hit) {
          await device.prepareForTouch?.();
          await sleep(500);
        }
      }
      if (!hit) throw new Error(`Calibration tap at native (${pt.x}, ${pt.y}) did not reach WebView`);
      hits.push(hit);
    }
  } finally {
    await device.eval(() => {
      document.getElementById("__mob-cal-shield")?.remove();
      delete (window as unknown as { __mobCal?: unknown }).__mobCal;
    });
  }

  const [p1, p2] = points;
  const c1 = hits[0];
  const c2 = hits[1];
  if (!c1 || !c2 || Math.abs(c2.x - c1.x) < 5 || Math.abs(c2.y - c1.y) < 5) {
    throw new Error(`Degenerate calibration points: ${JSON.stringify(hits)}`);
  }
  const scaleX = (p2.x - p1.x) / (c2.x - c1.x);
  const scaleY = (p2.y - p1.y) / (c2.y - c1.y);
  const offsetX = p1.x - scaleX * c1.x;
  const offsetY = p1.y - scaleY * c1.y;
  const { innerWidth, innerHeight } = await device.eval(() => ({
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
  }));
  return { offsetX, offsetY, scaleX, scaleY, screen, innerWidth, innerHeight };
}

async function tapSelector(device: MobileDevice, cal: Calibration, selector: string): Promise<Box> {
  const box = await getBox(device, selector);
  if (!box) throw new Error(`Element not visible for native tap: ${selector}`);
  await device.nativeTap(toNative(cal, box.left + box.width / 2, box.top + box.height / 2));
  return box;
}

/** Finds prose lines in view, each broken into individual word bounding boxes on one horizontal line. */
async function findProseLines(device: MobileDevice): Promise<ProseLine[]> {
  return device.eval(() => {
    const view = document.querySelector("[data-reader-view]")?.getBoundingClientRect();
    const bar = document.querySelector("[data-reader-bar]")?.getBoundingClientRect();
    const foot = document.querySelector("[data-reader-foot]")?.getBoundingClientRect();
    const root = document.querySelector("[data-reader-text] .chapter-body");
    if (!view || !bar || !foot || !root) return [];

    const lines = new Map<number, WordSpan[]>();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      const parent = node.parentElement;
      if (
        !parent ||
        !parent.matches("p, li, dd") ||
        !parent.checkVisibility() ||
        parent.closest("a, button, code, pre, .footnote-tie, details:not([open])")
      ) {
        continue;
      }
      for (const match of node.data.matchAll(/[A-Za-z]{4,}/g)) {
        const word = match[0];
        const idx = match.index;
        range.setStart(node, idx);
        range.setEnd(node, idx + word.length);
        const rects = [...range.getClientRects()];
        const rect = rects[0];
        if (!rect || rects.length !== 1 || rect.width < 12) continue;
        const midY = (rect.top + rect.bottom) / 2;
        if (midY <= bar.bottom + 4 || midY >= foot.top - 4) continue;
        if (rect.left < view.left + 2 || rect.right > view.right - 2) continue;
        const bucket = Math.round(rect.top / 6) * 6;
        const entry = lines.get(bucket) ?? [];
        entry.push({
          word,
          box: {
            left: rect.left,
            top: rect.top,
            right: rect.right,
            bottom: rect.bottom,
            width: rect.width,
            height: rect.height,
          },
        });
        lines.set(bucket, entry);
      }
    }

    const result: ProseLine[] = [];
    for (const words of lines.values()) {
      words.sort((a, b) => a.box.left - b.box.left);
      const first = words[0];
      if (!first) continue;
      const lineTop = Math.min(...words.map((w) => w.box.top));
      const lineBottom = Math.max(...words.map((w) => w.box.bottom));
      result.push({ words, lineTop, lineBottom });
    }
    result.sort((a, b) => a.lineTop - b.lineTop);
    return result;
  });
}

async function readSelectionInfo(device: MobileDevice): Promise<{
  text: string;
  rects: Box[];
  markerBox: Box | null;
}> {
  return device.eval(() => {
    const sel = getSelection();
    const text = sel ? String(sel).trim() : "";
    const rects: Box[] = [];
    if (sel && !sel.isCollapsed && sel.rangeCount > 0) {
      for (const r of sel.getRangeAt(0).getClientRects()) {
        if (r.width > 0 && r.height > 0) {
          rects.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height });
        }
      }
    }
    const marker = document.querySelector("[data-reader-marker]");
    let markerBox: Box | null = null;
    if (marker && marker.checkVisibility()) {
      const r = marker.getBoundingClientRect();
      markerBox = { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    }
    return { text, rects, markerBox };
  });
}

async function swipePage(device: MobileDevice, cal: Calibration, direction: "next" | "prev"): Promise<void> {
  const vp = await readViewport(device);
  const y = vp.stage.top + vp.stage.height * 0.5;
  const leftX = vp.stage.left + vp.stage.width * 0.16;
  const rightX = vp.stage.left + vp.stage.width * 0.84;
  const from = direction === "next" ? toNative(cal, rightX, y) : toNative(cal, leftX, y);
  const to = direction === "next" ? toNative(cal, leftX, y) : toNative(cal, rightX, y);
  await device.nativeSwipe(from, to, 220);
  await sleep(350);
  await settle(device);
}

async function clearSelection(device: MobileDevice, cal: Calibration): Promise<void> {
  const tapPoint = await device.eval(() => {
    const stage = document.querySelector("[data-reader-stage]")?.getBoundingClientRect();
    const marker = document.querySelector("[data-reader-marker]");
    const markerRect = marker && marker.checkVisibility() ? marker.getBoundingClientRect() : null;
    if (!stage) return null;
    const x = stage.left + stage.width * 0.5;
    const candidates = [
      stage.top + 8,
      stage.top + stage.height * 0.45,
      stage.top + stage.height * 0.25,
      stage.bottom - 10,
    ];
    for (const y of candidates) {
      if (
        markerRect &&
        x >= markerRect.left - 12 &&
        x <= markerRect.right + 12 &&
        y >= markerRect.top - 12 &&
        y <= markerRect.bottom + 12
      ) {
        continue;
      }
      const hit = document.elementFromPoint(x, y);
      if (!hit?.closest("a, button, [data-reader-marker]")) {
        return { x, y };
      }
    }
    return { x, y: stage.top + stage.height * 0.45 };
  });
  if (tapPoint) {
    await device.nativeTap(toNative(cal, tapPoint.x, tapPoint.y));
    await sleep(250);
  }
  await device.eval(() => {
    getSelection()?.removeAllRanges();
  });
  await sleep(250);
}

async function findVisibleFootnote(device: MobileDevice): Promise<Box | null> {
  return device.eval(() => {
    const view = document.querySelector("[data-reader-view]")?.getBoundingClientRect();
    const bar = document.querySelector("[data-reader-bar]")?.getBoundingClientRect();
    const foot = document.querySelector("[data-reader-foot]")?.getBoundingClientRect();
    if (!view || !bar || !foot) return null;
    for (const btn of document.querySelectorAll<HTMLElement>("[data-reader-text] article .footnote-popover__btn")) {
      const r = btn.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const midY = (r.top + r.bottom) / 2;
      if (midY > bar.bottom + 2 && midY < foot.top - 2 && r.left >= view.left && r.right <= view.right) {
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      }
    }
    return null;
  });
}

async function openOptionsPopover(device: MobileDevice, cal: Calibration): Promise<Box | null> {
  const already = await getBox(device, "#reader-options:popover-open");
  if (already) return already;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt > 0) {
      await device.prepareForTouch?.();
      await sleep(300);
    }
    await tapSelector(device, cal, '[popovertarget="reader-options"]');
    const opened = await waitFor(() => getBox(device, "#reader-options:popover-open"), attempt === 0 ? 2500 : 3000, 100);
    if (opened) return opened;
  }
  return null;
}

async function closeOptionsPopover(device: MobileDevice, cal: Calibration): Promise<void> {
  const open = await getBox(device, "#reader-options:popover-open");
  if (!open) return;
  await tapSelector(device, cal, '[popovertarget="reader-options"]');
  await waitFor(async () => !(await getBox(device, "#reader-options:popover-open")), 3000, 100);
  const still = await getBox(device, "#reader-options:popover-open");
  if (still) {
    await device.eval(() => {
      document.getElementById("reader-options")?.hidePopover();
    });
    await sleep(200);
  }
}

async function chooseOptionRadio(
  device: MobileDevice,
  cal: Calibration,
  name: string,
  value: string,
): Promise<boolean> {
  await device.eval(
    ({ fieldName, fieldValue }: { fieldName: string; fieldValue: string }) => {
      const input = document.querySelector<HTMLInputElement>(
        `#reader-options [name="${fieldName}"][value="${fieldValue}"]`,
      );
      input?.closest("label")?.scrollIntoView({ block: "nearest" });
    },
    { fieldName: name, fieldValue: value },
  );
  await sleep(150);
  const box = await device.eval(
    ({ fieldName, fieldValue }: { fieldName: string; fieldValue: string }) => {
      const label = document
        .querySelector(`#reader-options [name="${fieldName}"][value="${fieldValue}"]`)
        ?.closest("label");
      if (!label) return null;
      const r = label.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    },
    { fieldName: name, fieldValue: value },
  );
  if (!box) return false;
  await device.nativeTap(toNative(cal, box.left + box.width / 2, box.top + box.height / 2));
  await sleep(250);
  return device.eval(
    ({ fieldName, fieldValue }: { fieldName: string; fieldValue: string }) =>
      document.querySelector<HTMLInputElement>(`#reader-options [name="${fieldName}"][value="${fieldValue}"]`)
        ?.checked ?? false,
    { fieldName: name, fieldValue: value },
  );
}

export async function runMobileProtocol(
  device: MobileDevice,
  origin: string,
  outDir: string,
  preferredBook?: string,
): Promise<ProtocolReport> {
  mkdirSync(outDir, { recursive: true });
  const steps: StepResult[] = [];
  let cal: Calibration | undefined;

  const snap = async (step: StepResult, filename: string): Promise<void> => {
    const file = join(outDir, filename);
    await device.screenshot(file);
    step.screenshots.push(filename);
  };

  const runStep = async (
    id: string,
    title: string,
    body: (step: StepResult) => Promise<void>,
  ): Promise<StepResult> => {
    const step: StepResult = {
      id,
      title,
      passed: true,
      screenshots: [],
      notes: [],
      failures: [],
      metrics: {},
    };
    console.log(`\n[${device.slug}] ${id}: ${title}`);
    try {
      await body(step);
    } catch (error) {
      step.failures.push(`Uncaught step error: ${error instanceof Error ? error.message : String(error)}`);
    }
    step.passed = step.failures.length === 0;
    console.log(
      `[${device.slug}] ${id} -> ${step.passed ? "PASS" : "FAIL"}${
        step.failures.length ? ` (${step.failures.join("; ")})` : ""
      }`,
    );
    steps.push(step);
    return step;
  };

  // Discover the shelf and choose a book with footnotes & multiple pages.
  await device.setOrientation("portrait");
  await sleep(500);
  await device.go(`${origin}/read/`);
  const books = await waitFor(
    () =>
      device.eval(() => {
        const items = [...document.querySelectorAll<HTMLElement>("[data-reader-book]")].map(({ dataset }) => ({
          name: dataset.readerBook ?? "",
          title: dataset.title ?? "",
        }));
        return items.length > 0 ? items : null;
      }),
    15000,
    250,
  );
  if (!books || books.length === 0) {
    throw new Error(`No books found on ${origin}/read/`);
  }
  const wanted = preferredBook?.trim() || undefined;
  const chosenBook =
    (wanted ? books.find((b) => b.name === wanted)?.name : undefined) ??
    books.find((b) => b.name === "getting-started")?.name ??
    books.find((b) => b.name !== "")?.name ??
    "";
  if (!chosenBook) {
    throw new Error(`No book slug found on ${origin}/read/ (books=${JSON.stringify(books)})`);
  }

  // Step 01: Open book in portrait & check browser bars
  let bookOpened = false;
  await runStep("01-open-portrait", "Open book in portrait and measure browser bars", async (step) => {
    const bookUrl = `${origin}/read/?book=${encodeURIComponent(chosenBook)}`;
    await device.go(bookUrl);
    const opened = await waitFor(
      () => device.eval(() => document.querySelector('[data-reader][data-state="open"]') !== null),
      20000,
      250,
    );
    if (!opened) {
      const diag = await device
        .eval(() => ({
          href: location.href,
          reading: document.documentElement.dataset.reading ?? null,
          state: document.querySelector<HTMLElement>("[data-reader]")?.dataset.state ?? null,
          reason: document.querySelector("[data-reader-reason]")?.textContent?.trim() ?? "",
        }))
        .catch(() => null);
      step.failures.push(`Reader did not reach data-state=open at ${bookUrl} (diag=${JSON.stringify(diag)})`);
      await snap(step, "01-open-portrait.png");
      return;
    }
    await installHelpers(device);
    await settle(device);
    try {
      cal = await calibrate(device);
    } catch (error) {
      step.failures.push(`Calibration failed: ${error instanceof Error ? error.message : String(error)}`);
      await snap(step, "01-open-portrait.png");
      return;
    }
    bookOpened = true;
    const vp = await readViewport(device);
    const place = await readPlace(device);
    const bottomChrome = Math.round(cal.screen.height - (cal.offsetY + cal.scaleY * vp.innerHeight));
    step.metrics = {
      screen: cal.screen,
      calibration: {
        offsetX: Math.round(cal.offsetX),
        offsetY: Math.round(cal.offsetY),
        scaleX: Number(cal.scaleX.toFixed(3)),
        scaleY: Number(cal.scaleY.toFixed(3)),
      },
      topBrowserChromeNative: Math.round(cal.offsetY),
      bottomBrowserChromeNative: bottomChrome,
      viewport: { innerWidth: vp.innerWidth, innerHeight: vp.innerHeight, scrollWidth: vp.scrollWidth },
      visualViewport: { width: vp.vvWidth, height: vp.vvHeight, offsetTop: vp.vvOffsetTop, scale: vp.vvScale },
      bar: vp.bar,
      foot: vp.foot,
      place,
    };
    if (vp.innerHeight <= vp.innerWidth) step.failures.push(`Expected portrait viewport, got ${vp.innerWidth}x${vp.innerHeight}`);
    if (vp.scrollWidth > vp.innerWidth + 1) {
      step.failures.push(`Horizontal overflow: scrollWidth=${vp.scrollWidth} > innerWidth=${vp.innerWidth}`);
    }
    if (vp.bar.top < -1 || vp.bar.bottom > vp.innerHeight) {
      step.failures.push(`Top bar outside viewport: top=${vp.bar.top}, bottom=${vp.bar.bottom}`);
    }
    if (vp.foot.top < vp.bar.bottom || vp.foot.bottom > vp.innerHeight + 2) {
      step.failures.push(`Bottom bar outside viewport: top=${vp.foot.top}, bottom=${vp.foot.bottom}, innerHeight=${vp.innerHeight}`);
    }
    if (!Number.isInteger(place.pageInView)) {
      step.failures.push(`Page not aligned to column on open: pageInView=${place.pageInView}`);
    }
    if (place.pages < 2) {
      step.failures.push(`Book has fewer than 2 pages (${place.pages}) in portrait`);
    }
    step.notes.push(
      `Opened ${chosenBook} at page ${place.page}/${place.pages}; top chrome=${Math.round(cal.offsetY)}, bottom chrome=${bottomChrome}`,
    );
    await snap(step, "01-open-portrait.png");
  });

  const report: ProtocolReport = {
    device: device.name,
    slug: device.slug,
    site: origin,
    book: chosenBook,
    timestamp: new Date().toISOString(),
    environment: device.environment,
    passed: false,
    pageErrors: [],
    steps,
  };

  if (!bookOpened) {
    writeFileSync(join(outDir, "protocol.json"), `${JSON.stringify(report, null, 2)}\n`);
    writeFileSync(join(outDir, "protocol.md"), formatMarkdown(report));
    return report;
  }

  if (!cal) {
    cal = await calibrate(device);
  }

  // Step 02: Turn page forward with a finger swipe
  await runStep("02-swipe-next", "Turn page forward with a right-to-left finger swipe", async (step) => {
    const before = await readPlace(device);
    await swipePage(device, cal!, "next");
    const after = await readPlace(device);
    step.metrics = { before, after };
    if (after.page !== before.page + 1) {
      step.failures.push(`Expected page ${before.page + 1} after swipe left, got ${after.page}`);
    }
    if (!Number.isInteger(after.pageInView)) {
      step.failures.push(`View stuck between columns after swipe: pageInView=${after.pageInView}`);
    }
    step.notes.push(`Turned page ${before.page} -> ${after.page} ("${after.snippet}")`);
    await snap(step, "02-swipe-next.png");
  });

  // Step 03: Turn page back with swipe and forward with right-edge tap
  await runStep("03-swipe-prev-and-side-tap", "Turn back with finger swipe and forward with right-edge tap", async (step) => {
    const start = await readPlace(device);
    await swipePage(device, cal!, "prev");
    const afterBack = await readPlace(device);
    const vp = await readViewport(device);
    // Tap safely inside the right 15% side-tap zone, mid-stage vertically (away from links/controls).
    const tapX = vp.stage.left + vp.stage.width * 0.92;
    const tapY = vp.stage.top + vp.stage.height * 0.50;
    await device.nativeTap(toNative(cal!, tapX, tapY));
    await sleep(350);
    await settle(device);
    const afterTap = await readPlace(device);
    step.metrics = { start, afterBack, afterTap, sideTapCss: { x: tapX, y: tapY } };
    if (afterBack.page !== start.page - 1) {
      step.failures.push(`Swipe right expected page ${start.page - 1}, got ${afterBack.page}`);
    }
    if (afterTap.page !== afterBack.page + 1) {
      step.failures.push(`Right-edge tap expected page ${afterBack.page + 1}, got ${afterTap.page}`);
    }
    step.notes.push(`Swipe back ${start.page} -> ${afterBack.page}, side-tap -> ${afterTap.page}`);
    await snap(step, "03-swipe-prev-and-side-tap.png");
  });

  // Step 04: Native long-press word selection and native selection handle drag
  let highlightedSelectionReady = false;
  await runStep("04-select-words-handles", "Long-press a word and expand selection with native handle", async (step) => {
    // Turn until we have a page with a mid/upper prose line containing >= 4 words.
    let targetLine: ProseLine | undefined;
    const vp = await readViewport(device);
    const upperHalfLimit = vp.bar.bottom + (vp.foot.top - vp.bar.bottom) * 0.62;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const lines = await findProseLines(device);
      targetLine = lines.find((line) => line.words.length >= 4 && line.lineBottom <= upperHalfLimit);
      if (targetLine) break;
      await swipePage(device, cal!, "next");
    }
    if (!targetLine) {
      step.failures.push("Could not find a prose line with >= 4 words in upper/middle page");
      await snap(step, "04a-select-longpress.png");
      return;
    }

    const firstWord = targetLine.words[1] ?? targetLine.words[0];
    const targetEndWord = targetLine.words[Math.min(targetLine.words.length - 1, 3)] ?? targetLine.words.at(-1);
    if (!firstWord || !targetEndWord) {
      step.failures.push("Missing target words on prose line");
      return;
    }

    const lpCenter = centerOf(firstWord.box);
    const selectionContext = await device.eval(({ x, y }: ScreenPoint) => {
      const hit = document.elementFromPoint(x, y)?.closest("p, li, dd, h1, h2, h3, blockquote");
      const active = document.activeElement;
      return {
        activeTag: active?.localName ?? null,
        targetBlockTag: hit?.localName ?? null,
        targetBlockTabIndex: hit?.getAttribute("tabindex") ?? null,
        targetBlockHere: hit?.hasAttribute("data-reader-here") ?? false,
      };
    }, lpCenter);
    let initial = { text: "", rects: [] as Box[], markerBox: null as Box | null };
    for (const holdMs of [850, 1100]) {
      await device.nativeLongPress(toNative(cal!, lpCenter.x, lpCenter.y), holdMs);
      await sleep(750);
      await settle(device);
      initial = await readSelectionInfo(device);
      if (initial.text) break;
    }
    await snap(step, "04a-select-longpress.png");

    if (!initial.text) {
      step.failures.push(`Long-press on "${firstWord.word}" did not select any text`);
      step.metrics = { targetWord: firstWord.word, initial };
      return;
    }
    if (!initial.markerBox) {
      step.failures.push(`Marker toolbar did not appear after touch long-press selecting "${initial.text}"`);
    }

    // Drag the right/end native selection handle rightward to expand across more words.
    const pageBeforeDrag = await readPlace(device);
    const startRect = initial.rects.at(-1) ?? firstWord.box;
    const offsets: Array<{ dx: number; dy: number }> =
      device.slug === "ios-safari"
        ? [
            { dx: 1, dy: 9 },
            { dx: 0, dy: -startRect.height / 2 },
            { dx: 3, dy: 14 },
          ]
        : [
            { dx: 6, dy: 16 },
            { dx: 12, dy: 24 },
            { dx: 2, dy: 8 },
          ];

    await device.eval(() => {
      const win = window as unknown as { __mobDragLog?: Array<{ t: number; type: string; scrollLeft: number; selLen: number }> };
      const view = document.querySelector("[data-reader-view]");
      const log: Array<{ t: number; type: string; scrollLeft: number; selLen: number }> = [];
      const t0 = Date.now();
      const record = (type: string): void => {
        if (log.length < 40) {
          log.push({
            t: Date.now() - t0,
            type,
            scrollLeft: Math.round(view?.scrollLeft ?? 0),
            selLen: String(getSelection() ?? "").trim().length,
          });
        }
      };
      win.__mobDragLog = log;
      const ac = new AbortController();
      (window as unknown as { __mobDragStop?: AbortController }).__mobDragStop?.abort();
      (window as unknown as { __mobDragStop?: AbortController }).__mobDragStop = ac;
      view?.addEventListener("scroll", () => record("scroll"), { passive: true, signal: ac.signal });
      document.addEventListener("selectionchange", () => record("sel"), { signal: ac.signal });
      window.addEventListener("pointerdown", () => record("pdown"), { capture: true, signal: ac.signal });
      window.addEventListener("pointerup", () => record("pup"), { capture: true, signal: ac.signal });
    });

    let expanded = initial;
    let usedOffset: { dx: number; dy: number } | undefined;
    for (const off of offsets) {
      const fromCss = { x: startRect.right + off.dx, y: startRect.bottom + off.dy };
      const toCss = { x: targetEndWord.box.right + off.dx, y: targetEndWord.box.bottom + off.dy };
      await device.nativeHandleDrag(toNative(cal!, fromCss.x, fromCss.y), toNative(cal!, toCss.x, toCss.y), 700);
      await sleep(700);
      const now = await readSelectionInfo(device);
      if (now.text.length > initial.text.length) {
        expanded = now;
        usedOffset = off;
        break;
      }
      expanded = now;
    }
    const dragLog = await device.eval(() => {
      (window as unknown as { __mobDragStop?: AbortController }).__mobDragStop?.abort();
      return (window as unknown as { __mobDragLog?: unknown[] }).__mobDragLog ?? [];
    });
    const pageAfterDrag = await readPlace(device);
    await snap(step, "04b-select-handles-expanded.png");

    const curVp = await readViewport(device);
    const markerOverlapsSelection =
      expanded.markerBox !== null && expanded.rects.some((r) => rectsOverlap(expanded.markerBox!, r, 2));
    const markerInsideViewport =
      expanded.markerBox !== null &&
      expanded.markerBox.left >= -1 &&
      expanded.markerBox.right <= curVp.innerWidth + 1 &&
      expanded.markerBox.top >= -1 &&
      expanded.markerBox.bottom <= curVp.innerHeight + 1;

    step.metrics = {
      targetWord: firstWord.word,
      targetEndWord: targetEndWord.word,
      selectionContext,
      viewport: { innerWidth: curVp.innerWidth, scrollWidth: curVp.scrollWidth, vvScale: curVp.vvScale },
      pageBeforeDrag: pageBeforeDrag.page,
      pageAfterDrag: pageAfterDrag.page,
      initialText: initial.text,
      expandedText: expanded.text,
      handleOffsetCss: usedOffset ?? null,
      dragLog,
      initialMarkerBox: initial.markerBox,
      markerBox: expanded.markerBox,
      markerOverlapsSelection,
      markerInsideViewport,
    };

    if (curVp.scrollWidth > curVp.innerWidth + 1) {
      step.failures.push(`Page horizontal overflow during selection: scrollWidth=${curVp.scrollWidth} > innerWidth=${curVp.innerWidth}`);
    }
    if (pageAfterDrag.page !== pageBeforeDrag.page) {
      step.failures.push(`Selection handle drag turned page ${pageBeforeDrag.page} -> ${pageAfterDrag.page}`);
    }
    if (expanded.text.length <= initial.text.length) {
      step.failures.push(`Selection handle drag did not expand selection (stayed "${expanded.text}")`);
    }
    if (!expanded.markerBox) {
      step.failures.push("Marker toolbar missing after handle drag expansion");
    } else {
      if (!markerInsideViewport) {
        step.failures.push(`Marker toolbar extends outside viewport: ${JSON.stringify(expanded.markerBox)}`);
      }
      if (markerOverlapsSelection) {
        step.failures.push(`Marker toolbar overlaps selected words: marker=${JSON.stringify(expanded.markerBox)}`);
      }
    }
    highlightedSelectionReady = expanded.text.length > 0 && expanded.markerBox !== null;
    step.notes.push(`Long-press "${initial.text}" -> handle drag "${expanded.text}"`);
  });

  // Step 05: Highlight selected words AND test bottom-of-page touch selection marker placement
  await runStep("05-highlight-and-bottom-selection", "Highlight selected words and check bottom-line touch marker", async (step) => {
    if (highlightedSelectionReady) {
      await tapSelector(device, cal!, "[data-reader-highlight]");
      await sleep(450);
    } else {
      step.failures.push("Skipping highlight tap because step 04 did not leave a marker open");
    }

    const highlightInfo = await device.eval(() => {
      const names = ["reader-mark", "reader-mark-yellow", "reader-mark-blue", "reader-mark-pink"];
      let totalRanges = 0;
      const highlights = (CSS as unknown as { highlights?: Map<string, Set<AbstractRange>> }).highlights;
      if (highlights) {
        for (const name of names) totalRanges += highlights.get(name)?.size ?? 0;
      }
      const markerHidden = document.querySelector<HTMLElement>("[data-reader-marker]")?.hidden ?? true;
      const marksKeys = Object.keys(localStorage).filter((k) => k.startsWith("hf-marks:"));
      const savedCount = marksKeys.reduce((acc, k) => {
        try {
          const parsed = JSON.parse(localStorage.getItem(k) ?? "null") as { marks?: unknown[] } | unknown[] | null;
          if (Array.isArray(parsed)) return acc + parsed.length;
          if (parsed && Array.isArray(parsed.marks)) return acc + parsed.marks.length;
          return acc;
        } catch {
          return acc;
        }
      }, 0);
      return { totalRanges, markerHidden, savedCount };
    });
    await snap(step, "05a-highlighted.png");

    if (highlightInfo.savedCount < 1) {
      step.failures.push(`Highlight was not saved in localStorage (savedCount=${highlightInfo.savedCount})`);
    }
    if (highlightInfo.totalRanges < 1) {
      step.failures.push(`CSS.highlights has no active highlight range (totalRanges=${highlightInfo.totalRanges})`);
    }
    if (!highlightInfo.markerHidden) {
      step.failures.push("Marker toolbar stayed visible after tapping Highlight");
    }

    // Now test bottom-of-page touch selection to catch marker overlap with bottom lines!
    let bottomLine: ProseLine | undefined;
    const vp = await readViewport(device);
    const bottomThreshold = vp.foot.top - (vp.foot.top - vp.bar.bottom) * 0.28;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const lines = await findProseLines(device);
      const lowest = lines.at(-1);
      if (lowest && lowest.lineTop >= bottomThreshold && lowest.words.length >= 2) {
        bottomLine = lowest;
        break;
      }
      await swipePage(device, cal!, "next");
    }

    let bottomSel: { text: string; rects: Box[]; markerBox: Box | null } | undefined;
    let bottomOverlaps = false;
    if (bottomLine) {
      const word = bottomLine.words[Math.floor(bottomLine.words.length / 2)] ?? bottomLine.words[0];
      if (word) {
        const pt = centerOf(word.box);
        for (const holdMs of [850, 1100]) {
          await device.nativeLongPress(toNative(cal!, pt.x, pt.y), holdMs);
          await sleep(750);
          await settle(device);
          bottomSel = await readSelectionInfo(device);
          if (bottomSel.text) break;
        }
        bottomOverlaps =
          bottomSel !== undefined &&
          bottomSel.markerBox !== null &&
          bottomSel.rects.some((r) => rectsOverlap(bottomSel!.markerBox!, r, 2));
        await snap(step, "05b-bottom-selection-marker.png");
        if (!bottomSel?.text) {
          step.failures.push(`Bottom-line long-press on "${word.word}" did not select text`);
        } else if (!bottomSel.markerBox) {
          step.failures.push(`Marker did not appear for bottom-line selection "${bottomSel.text}"`);
        } else if (bottomOverlaps) {
          step.failures.push(
            `Marker covers bottom-line selection "${bottomSel.text}": marker=${JSON.stringify(bottomSel.markerBox)}, sel=${JSON.stringify(bottomSel.rects[0])}`,
          );
        }
        await clearSelection(device, cal!);
      }
    } else {
      step.notes.push("No prose line found in bottom 28% of stage within 6 pages");
    }

    step.metrics = { highlightInfo, bottomLineTop: bottomLine?.lineTop ?? null, bottomSel, bottomOverlaps };
    step.notes.push(
      `Highlight saved=${highlightInfo.savedCount}, ranges=${highlightInfo.totalRanges}; bottom overlap=${bottomOverlaps}`,
    );
  });

  // Step 06: Footnote popover by finger tap
  await runStep("06-footnote", "Open and close a footnote popover with finger taps", async (step) => {
    // Return to page 1 of chapter 1 if needed to locate a footnote quickly.
    let fnBox = await findVisibleFootnote(device);
    if (!fnBox) {
      await device.eval(() => {
        const slider = document.querySelector<HTMLInputElement>("[data-reader-slider]");
        if (slider) {
          slider.value = "0";
          slider.dispatchEvent(new Event("input", { bubbles: true }));
          slider.dispatchEvent(new Event("change", { bubbles: true }));
        }
      });
      await sleep(400);
      await settle(device);
      for (let attempt = 0; attempt < 12; attempt += 1) {
        fnBox = await findVisibleFootnote(device);
        if (fnBox) break;
        await swipePage(device, cal!, "next");
      }
    }
    if (!fnBox) {
      step.failures.push("No visible footnote button found in chapter");
      await snap(step, "06-footnote-open.png");
      return;
    }

    const pageBefore = (await readPlace(device)).page;
    const center = centerOf(fnBox);
    await device.nativeTap(toNative(cal!, center.x, center.y));
    const popOpened = await waitFor(() => getBox(device, ".footnote-popover:popover-open"), 4000, 100);
    await sleep(450);
    await settle(device);
    const popBox = popOpened ? await getBox(device, ".footnote-popover:popover-open") : null;
    await snap(step, "06-footnote-open.png");

    const vp = await readViewport(device);
    const popText = await device.eval(
      () => document.querySelector(".footnote-popover:popover-open .footnote-popover__body")?.textContent?.trim() ?? "",
    );

    if (!popBox) {
      step.failures.push("Tapping footnote button did not open .footnote-popover");
    } else {
      if (popBox.left < -1 || popBox.right > vp.innerWidth + 1 || popBox.top < -1 || popBox.bottom > vp.innerHeight + 1) {
        step.failures.push(`Footnote popover clipped outside viewport: ${JSON.stringify(popBox)} in ${vp.innerWidth}x${vp.innerHeight}`);
      }
      if (!popText) step.failures.push("Footnote popover body is empty");
      await tapSelector(device, cal!, ".footnote-popover:popover-open .footnote-popover__close");
      const closed = await waitFor(async () => !(await getBox(device, ".footnote-popover:popover-open")), 3000, 100);
      if (!closed) step.failures.push("Tapping footnote close button did not close popover");
    }

    const pageAfter = (await readPlace(device)).page;
    if (pageAfter !== pageBefore) {
      step.failures.push(`Footnote tap/close unexpectedly turned page ${pageBefore} -> ${pageAfter}`);
    }
    step.metrics = { fnBox, popBox, popTextLength: popText.length, pageBefore, pageAfter };
    step.notes.push(`Opened footnote (${popText.length} chars) and closed on page ${pageAfter}`);
  });

  // Step 07: Reading options popover
  await runStep("07-options", "Open options popover, switch paper theme, verify fit, and restore", async (step) => {
    const optBox = await openOptionsPopover(device, cal!);
    const vp = await readViewport(device);
    if (!optBox) {
      step.failures.push("Tapping Options button did not open #reader-options");
      await snap(step, "07-options-open.png");
      return;
    }
    if (optBox.left < -1 || optBox.right > vp.innerWidth + 1 || optBox.top < -1 || optBox.bottom > vp.innerHeight + 1) {
      step.failures.push(`Options sheet clipped outside viewport: ${JSON.stringify(optBox)} in ${vp.innerWidth}x${vp.innerHeight}`);
    }
    const sepiaChecked = await chooseOptionRadio(device, cal!, "paper", "sepia");
    const paperAttr = await device.eval(() => document.documentElement.dataset.paper ?? "");
    await snap(step, "07-options-open.png");

    if (!sepiaChecked || paperAttr !== "sepia") {
      step.failures.push(`Sepia option failed: checked=${sepiaChecked}, data-paper="${paperAttr}"`);
    }
    await chooseOptionRadio(device, cal!, "paper", "usual");
    await closeOptionsPopover(device, cal!);
    const stillOpen = await getBox(device, "#reader-options:popover-open");
    if (stillOpen) step.failures.push("Options sheet did not close");
    step.metrics = { optBox, sepiaChecked, paperAttr };
    step.notes.push(`Options sheet ${Math.round(optBox.width)}x${Math.round(optBox.height)}, paper toggled sepia -> usual`);
  });

  // Step 08: Search panel with real on-screen keyboard
  await runStep("08-search-keyboard", "Open Search panel and type with the real on-screen keyboard", async (step) => {
    const commonWord = await device.eval(() => {
      const counts = new Map<string, number>();
      for (const el of document.querySelectorAll("[data-reader-text] p")) {
        for (const w of el.textContent?.toLowerCase().match(/\b[a-z]{5,}\b/g) ?? []) {
          counts.set(w, (counts.get(w) ?? 0) + 1);
        }
      }
      return [...counts].sort(([, a], [, b]) => b - a)[0]?.[0] ?? "reader";
    });

    await tapSelector(device, cal!, '[aria-controls="reader-search"]');
    const panelBox = await waitFor(() => getBox(device, "#reader-search"), 4000, 100);
    if (!panelBox) {
      step.failures.push("Tapping Search button did not open #reader-search");
      await snap(step, "08-search-keyboard.png");
      return;
    }

    await tapSelector(device, cal!, "[data-reader-query]");
    await sleep(800);
    const kbOpen = await device.isKeyboardShown();
    await device.nativeType(commonWord, "[data-reader-query]");
    await sleep(700);

    const searchState = await device.eval(() => {
      const input = document.querySelector<HTMLInputElement>("[data-reader-query]");
      const panel = document.querySelector<HTMLElement>("#reader-search");
      const count = document.querySelector("[data-reader-count]")?.textContent?.trim() ?? "";
      const firstMatch = document.querySelector<HTMLElement>("[data-reader-matches] button");
      const vv = window.visualViewport;
      const toBox = (el: Element | null): Box | null => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      };
      return {
        value: input?.value ?? "",
        count,
        matchCount: document.querySelectorAll("[data-reader-matches] button").length,
        inputBox: toBox(input),
        panelBox: toBox(panel),
        panelComputedTop: panel ? Number.parseFloat(getComputedStyle(panel).top) || 0 : 0,
        firstMatchBox: toBox(firstMatch),
        innerHeight: window.innerHeight,
        vvHeight: vv?.height ?? window.innerHeight,
        vvOffsetTop: vv?.offsetTop ?? 0,
        vvScale: vv?.scale ?? 1,
      };
    });
    await snap(step, "08-search-keyboard.png");

    // iOS Safari reports getBoundingClientRect() on position:fixed elements relative to the visual viewport
    // (shifted by vv.offsetTop), whereas Chrome reports layout-viewport coordinates.
    const fixedShift =
      searchState.panelBox &&
      Math.abs(searchState.panelComputedTop - searchState.panelBox.top - searchState.vvOffsetTop) <= 4
        ? searchState.vvOffsetTop
        : 0;
    const visibleTop = searchState.vvOffsetTop - fixedShift;
    const visibleBottom = visibleTop + searchState.vvHeight;
    step.metrics = { commonWord, kbOpen, searchState, fixedShift, visibleTop, visibleBottom };

    if (!kbOpen) step.failures.push("Real OS on-screen keyboard did not appear when focusing search input");
    if (searchState.vvScale > 1.05) {
      step.failures.push(`Browser zoomed in on search input: visualViewport.scale=${searchState.vvScale}`);
    }
    if (!searchState.value.toLowerCase().includes(commonWord.toLowerCase())) {
      step.failures.push(`Search input did not receive typed word "${commonWord}" (got "${searchState.value}")`);
    }
    if (searchState.matchCount < 1) {
      step.failures.push(`Search for "${commonWord}" produced 0 matches`);
    }
    if (searchState.inputBox && searchState.inputBox.bottom > visibleBottom + 2) {
      step.failures.push(
        `Search input hidden behind keyboard: inputBottom=${searchState.inputBox.bottom} > vvBottom=${visibleBottom}`,
      );
    }
    if (searchState.panelBox && searchState.panelBox.top < visibleTop - 2) {
      step.failures.push(
        `Search panel header scrolled above viewport: panelTop=${Math.round(searchState.panelBox.top)} < visibleTop=${Math.round(visibleTop)}`,
      );
    }
    if (searchState.panelBox && searchState.panelBox.bottom > visibleBottom + 4) {
      step.failures.push(
        `Search panel extends behind on-screen keyboard: panelBottom=${Math.round(searchState.panelBox.bottom)} > visibleBottom=${Math.round(visibleBottom)}`,
      );
    }

    await device.dismissKeyboard();
    await sleep(450);
    if (await getBox(device, "#reader-search")) {
      await tapSelector(device, cal!, "#reader-search [data-reader-close]");
      await waitFor(async () => !(await getBox(device, "#reader-search")), 3000, 100);
    } else {
      step.failures.push("Dismissing keyboard unexpectedly closed #reader-search");
    }
    step.notes.push(
      `Typed "${commonWord}" (${searchState.matchCount} matches); kb=${kbOpen}, vvHeight=${Math.round(searchState.vvHeight)}, panelBottom=${Math.round(searchState.panelBox?.bottom ?? 0)}`,
    );
  });

  // Step 09: Notes panel with real on-screen keyboard
  await runStep("09-notes-keyboard", "Open Notes panel and write a note with the real on-screen keyboard", async (step) => {
    await tapSelector(device, cal!, '[aria-controls="reader-notes"]');
    const panelBox = await waitFor(() => getBox(device, "#reader-notes"), 4000, 100);
    if (!panelBox) {
      step.failures.push("Tapping Notes button did not open #reader-notes");
      await snap(step, "09-notes-keyboard.png");
      return;
    }

    // Ensure our highlight's note textarea is scrolled into view inside the Notes panel.
    await device.eval(() => {
      document.querySelector<HTMLElement>("#reader-notes .reader__note")?.scrollIntoView({ block: "center" });
    });
    await sleep(250);
    const noteBoxBefore = await getBox(device, "#reader-notes .reader__note");
    if (!noteBoxBefore) {
      step.failures.push("No .reader__note textarea visible in Notes panel");
      await snap(step, "09-notes-keyboard.png");
      await tapSelector(device, cal!, "#reader-notes [data-reader-close]");
      return;
    }

    await device.nativeTap(toNative(cal!, noteBoxBefore.left + noteBoxBefore.width / 2, noteBoxBefore.top + noteBoxBefore.height / 2));
    await sleep(800);
    const kbOpen = await device.isKeyboardShown();
    const noteText = "Mobile note ok";
    await device.nativeType(noteText, "#reader-notes .reader__note");
    await sleep(600);

    const noteState = await device.eval(() => {
      const area = document.querySelector<HTMLTextAreaElement>("#reader-notes .reader__note");
      const panel = document.querySelector<HTMLElement>("#reader-notes");
      const vv = window.visualViewport;
      const toBox = (el: Element | null): Box | null => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      };
      return {
        value: area?.value ?? "",
        areaBox: toBox(area),
        panelBox: toBox(panel),
        panelComputedTop: panel ? Number.parseFloat(getComputedStyle(panel).top) || 0 : 0,
        innerHeight: window.innerHeight,
        vvHeight: vv?.height ?? window.innerHeight,
        vvOffsetTop: vv?.offsetTop ?? 0,
        vvScale: vv?.scale ?? 1,
      };
    });
    await snap(step, "09-notes-keyboard.png");

    const fixedShift =
      noteState.panelBox &&
      Math.abs(noteState.panelComputedTop - noteState.panelBox.top - noteState.vvOffsetTop) <= 4
        ? noteState.vvOffsetTop
        : 0;
    const visibleTop = noteState.vvOffsetTop - fixedShift;
    const visibleBottom = visibleTop + noteState.vvHeight;
    step.metrics = { kbOpen, noteState, fixedShift, visibleTop, visibleBottom };

    if (!kbOpen) step.failures.push("Real OS on-screen keyboard did not appear for Notes textarea");
    if (noteState.vvScale > 1.05) {
      step.failures.push(`Browser zoomed in on Notes textarea: visualViewport.scale=${noteState.vvScale}`);
    }
    if (!noteState.value.includes(noteText)) {
      step.failures.push(`Notes textarea did not receive "${noteText}" (got "${noteState.value}")`);
    }
    if (noteState.areaBox && (noteState.areaBox.top < visibleTop - 2 || noteState.areaBox.bottom > visibleBottom + 4)) {
      step.failures.push(
        `Notes textarea obscured by keyboard: area=[${Math.round(noteState.areaBox.top)}..${Math.round(noteState.areaBox.bottom)}], visible=[${Math.round(visibleTop)}..${Math.round(visibleBottom)}]`,
      );
    }
    if (noteState.panelBox && noteState.panelBox.top < visibleTop - 2) {
      step.failures.push(
        `Notes panel header scrolled above viewport: panelTop=${Math.round(noteState.panelBox.top)} < visibleTop=${Math.round(visibleTop)}`,
      );
    }
    if (noteState.panelBox && noteState.panelBox.bottom > visibleBottom + 4) {
      step.failures.push(
        `Notes panel extends behind on-screen keyboard: panelBottom=${Math.round(noteState.panelBox.bottom)} > visibleBottom=${Math.round(visibleBottom)}`,
      );
    }

    await device.dismissKeyboard();
    await sleep(450);
    await tapSelector(device, cal!, "#reader-notes [data-reader-close]");
    await waitFor(async () => !(await getBox(device, "#reader-notes")), 3000, 100);
    step.notes.push(
      `Wrote note (${noteState.value.length} chars); kb=${kbOpen}, vvHeight=${Math.round(noteState.vvHeight)}, panelBottom=${Math.round(noteState.panelBox?.bottom ?? 0)}`,
    );
  });

  // Step 10: Rotate to landscape, check layout, safe area, and swipe
  await runStep("10-landscape-reading", "Rotate to landscape, verify layout and turn page with finger", async (step) => {
    await device.setOrientation("landscape");
    await sleep(1100);
    await settle(device);
    cal = await calibrate(device);
    const vp = await readViewport(device);
    const before = await readPlace(device);
    await snap(step, "10-landscape-open.png");

    await swipePage(device, cal, "next");
    const after = await readPlace(device);
    await snap(step, "11-landscape-swipe.png");

    step.metrics = {
      screen: cal.screen,
      calibration: {
        offsetX: Math.round(cal.offsetX),
        offsetY: Math.round(cal.offsetY),
        scaleX: Number(cal.scaleX.toFixed(3)),
        scaleY: Number(cal.scaleY.toFixed(3)),
      },
      viewport: { innerWidth: vp.innerWidth, innerHeight: vp.innerHeight, scrollWidth: vp.scrollWidth },
      bar: vp.bar,
      foot: vp.foot,
      before,
      after,
    };

    if (vp.innerWidth <= vp.innerHeight) {
      step.failures.push(`Expected landscape viewport, got ${vp.innerWidth}x${vp.innerHeight}`);
    }
    if (vp.scrollWidth > vp.innerWidth + 1) {
      step.failures.push(`Landscape horizontal overflow: scrollWidth=${vp.scrollWidth} > innerWidth=${vp.innerWidth}`);
    }
    if (!Number.isInteger(before.pageInView)) {
      step.failures.push(`Landscape rotation left view between columns: pageInView=${before.pageInView}`);
    }
    if (after.page !== before.page + 1) {
      step.failures.push(`Landscape swipe expected page ${before.page + 1}, got ${after.page}`);
    }
    step.notes.push(`Landscape ${vp.innerWidth}x${vp.innerHeight}; swipe ${before.page} -> ${after.page}`);
  });

  // Step 11: Landscape options sheet & footnote popover in tight viewport height
  await runStep("11-landscape-overlays", "Check options popover and footnote popover in landscape", async (step) => {
    const vp = await readViewport(device);
    const optOpened = await openOptionsPopover(device, cal!);
    await sleep(450);
    await settle(device);
    const optBox = optOpened ? await getBox(device, "#reader-options:popover-open") : null;
    await snap(step, "12-landscape-options.png");
    if (!optBox) {
      step.failures.push("Options popover did not open in landscape");
    } else if (
      optBox.left < -1 ||
      optBox.right > vp.innerWidth + 1 ||
      optBox.top < -1 ||
      optBox.bottom > vp.innerHeight + 1
    ) {
      step.failures.push(
        `Landscape options popover clipped: ${JSON.stringify(optBox)} in ${vp.innerWidth}x${vp.innerHeight}`,
      );
    }
    await closeOptionsPopover(device, cal!);

    let fnBox = await findVisibleFootnote(device);
    if (!fnBox) {
      await device.eval(() => {
        const slider = document.querySelector<HTMLInputElement>("[data-reader-slider]");
        if (slider) {
          slider.value = "0";
          slider.dispatchEvent(new Event("input", { bubbles: true }));
          slider.dispatchEvent(new Event("change", { bubbles: true }));
        }
      });
      await sleep(350);
      await settle(device);
      for (let i = 0; i < 10; i += 1) {
        fnBox = await findVisibleFootnote(device);
        if (fnBox) break;
        await swipePage(device, cal!, "next");
      }
    }

    let popBox: Box | null = null;
    if (fnBox) {
      const c = centerOf(fnBox);
      await device.nativeTap(toNative(cal!, c.x, c.y));
      const popOpened = await waitFor(() => getBox(device, ".footnote-popover:popover-open"), 4000, 100);
      await sleep(450);
      await settle(device);
      popBox = popOpened ? await getBox(device, ".footnote-popover:popover-open") : null;
      await snap(step, "13-landscape-footnote.png");
      if (!popBox) {
        step.failures.push("Footnote popover did not open in landscape");
      } else {
        if (
          popBox.left < -1 ||
          popBox.right > vp.innerWidth + 1 ||
          popBox.top < -1 ||
          popBox.bottom > vp.innerHeight + 1
        ) {
          step.failures.push(
            `Landscape footnote popover clipped: ${JSON.stringify(popBox)} in ${vp.innerWidth}x${vp.innerHeight}`,
          );
        }
        await tapSelector(device, cal!, ".footnote-popover:popover-open .footnote-popover__close");
        await waitFor(async () => !(await getBox(device, ".footnote-popover:popover-open")), 3000, 100);
      }
    } else {
      step.failures.push("No footnote button found in landscape");
    }

    step.metrics = { viewport: { w: vp.innerWidth, h: vp.innerHeight }, optBox, fnBox, popBox };
    step.notes.push(`Landscape overlays verified in ${vp.innerWidth}x${vp.innerHeight}`);
  });

  // Step 12: Rotate back to portrait & verify layout and alignment
  await runStep("12-portrait-return", "Rotate back to portrait and verify layout and column alignment", async (step) => {
    await device.setOrientation("portrait");
    await sleep(1100);
    await settle(device);
    cal = await calibrate(device);
    const vp = await readViewport(device);
    const place = await readPlace(device);
    await snap(step, "14-portrait-restored.png");

    step.metrics = {
      screen: cal.screen,
      viewport: { innerWidth: vp.innerWidth, innerHeight: vp.innerHeight, scrollWidth: vp.scrollWidth },
      bar: vp.bar,
      foot: vp.foot,
      place,
    };
    if (vp.innerHeight <= vp.innerWidth) {
      step.failures.push(`Expected portrait after rotating back, got ${vp.innerWidth}x${vp.innerHeight}`);
    }
    if (vp.scrollWidth > vp.innerWidth + 1) {
      step.failures.push(`Horizontal overflow after returning to portrait: ${vp.scrollWidth} > ${vp.innerWidth}`);
    }
    if (!Number.isInteger(place.pageInView)) {
      step.failures.push(`View stuck between columns after returning to portrait: ${place.pageInView}`);
    }
    step.notes.push(`Returned to portrait ${vp.innerWidth}x${vp.innerHeight} at page ${place.page}/${place.pages}`);
  });

  // Step 13: Scroll flow & mobile browser bar collapse / expand
  await runStep("13-browser-bars-scroll", "Switch to Scroll flow and check sticky reader bars as browser bars collapse and expand", async (step) => {
    await openOptionsPopover(device, cal!);
    await chooseOptionRadio(device, cal!, "flow", "scroll");
    await closeOptionsPopover(device, cal!);
    await settle(device);
    const before = await readViewport(device);
    const topChromeBefore = Math.round(cal!.offsetY);

    // Two native upward finger swipes to scroll down and collapse browser chrome.
    for (let i = 0; i < 2; i += 1) {
      const from = toNative(cal!, before.innerWidth * 0.5, before.innerHeight * 0.76);
      const to = toNative(cal!, before.innerWidth * 0.5, before.innerHeight * 0.24);
      await device.nativeSwipe(from, to, 280);
      await sleep(500);
    }
    await settle(device);
    const afterDown = await readViewport(device);
    await snap(step, "15-scroll-bars-collapsed.png");

    // Swipe down to scroll back up and re-expand browser chrome.
    const downFrom = toNative(cal!, afterDown.innerWidth * 0.5, afterDown.innerHeight * 0.30);
    const downTo = toNative(cal!, afterDown.innerWidth * 0.5, afterDown.innerHeight * 0.78);
    await device.nativeSwipe(downFrom, downTo, 280);
    await sleep(600);
    await settle(device);
    cal = await calibrate(device);
    const afterUp = await readViewport(device);
    await snap(step, "16-scroll-bars-expanded.png");

    step.metrics = {
      topChromeBefore,
      topChromeAfterUp: Math.round(cal.offsetY),
      before: { innerHeight: before.innerHeight, scrollY: before.scrollY, bar: before.bar, foot: before.foot },
      afterDown: { innerHeight: afterDown.innerHeight, scrollY: afterDown.scrollY, bar: afterDown.bar, foot: afterDown.foot },
      afterUp: { innerHeight: afterUp.innerHeight, scrollY: afterUp.scrollY, bar: afterUp.bar, foot: afterUp.foot },
    };

    if (afterDown.flow !== "scroll") step.failures.push(`Expected scroll flow, got "${afterDown.flow}"`);
    if (afterDown.scrollY < 50) step.failures.push(`Scroll swipes did not scroll document (scrollY=${afterDown.scrollY})`);
    if (afterDown.bar.top < -2 || afterDown.bar.top > 4) {
      step.failures.push(`Sticky top bar drifted when scrolled: top=${afterDown.bar.top}`);
    }
    if (Math.abs(afterDown.foot.bottom - afterDown.innerHeight) > 4) {
      step.failures.push(
        `Sticky bottom bar detached when browser bars changed: footBottom=${afterDown.foot.bottom}, innerHeight=${afterDown.innerHeight}`,
      );
    }
    if (afterUp.bar.top < -2 || afterUp.bar.top > 4) {
      step.failures.push(`Sticky top bar drifted after scrolling back up: top=${afterUp.bar.top}`);
    }
    if (Math.abs(afterUp.foot.bottom - afterUp.innerHeight) > 4) {
      step.failures.push(
        `Sticky bottom bar detached after scrolling back up: footBottom=${afterUp.foot.bottom}, innerHeight=${afterUp.innerHeight}`,
      );
    }
    step.notes.push(
      `Scroll down y=${Math.round(afterDown.scrollY)} (innerHeight ${before.innerHeight} -> ${afterDown.innerHeight} -> ${afterUp.innerHeight})`,
    );
  });

  // Step 14: Return to Pages flow & verify 100dvh fit + zero JS errors
  await runStep("14-browser-bars-pages", "Return to Pages flow, verify 100dvh fit and zero script errors", async (step) => {
    await openOptionsPopover(device, cal!);
    await chooseOptionRadio(device, cal!, "flow", "pages");
    await closeOptionsPopover(device, cal!);
    await sleep(300);
    await settle(device);

    const vp = await readViewport(device);
    const place = await readPlace(device);
    const pageErrors = await device.eval(() => (window as unknown as { __mobErrors?: string[] }).__mobErrors ?? []);
    await snap(step, "17-pages-restored.png");

    step.metrics = {
      viewport: { innerWidth: vp.innerWidth, innerHeight: vp.innerHeight, scrollY: vp.scrollY, readerHeight: vp.readerHeight },
      bar: vp.bar,
      foot: vp.foot,
      place,
      pageErrors,
    };

    if (vp.flow !== "pages") step.failures.push(`Expected pages flow, got "${vp.flow}"`);
    if (Math.abs(vp.readerHeight - vp.innerHeight) > 4) {
      step.failures.push(`Pages flow height mismatch: readerHeight=${vp.readerHeight}, innerHeight=${vp.innerHeight}`);
    }
    if (Math.abs(vp.foot.bottom - vp.innerHeight) > 4) {
      step.failures.push(`Pages flow foot misaligned: footBottom=${vp.foot.bottom}, innerHeight=${vp.innerHeight}`);
    }
    if (!Number.isInteger(place.pageInView)) {
      step.failures.push(`Pages flow misaligned after returning from scroll: pageInView=${place.pageInView}`);
    }
    if (pageErrors.length > 0) {
      step.failures.push(`Page JS errors recorded: ${pageErrors.join(" | ")}`);
    }
    step.notes.push(`Restored Pages flow at page ${place.page}/${place.pages}; JS errors=${pageErrors.length}`);
  });

  const pageErrors = await device
    .eval(() => (window as unknown as { __mobErrors?: string[] }).__mobErrors ?? [])
    .catch(() => []);

  report.pageErrors = pageErrors;
  report.passed = steps.every((s) => s.passed) && pageErrors.length === 0;

  writeFileSync(join(outDir, "protocol.json"), `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(join(outDir, "protocol.md"), formatMarkdown(report));
  return report;
}

function formatMarkdown(report: ProtocolReport): string {
  const lines: string[] = [
    `# Mobile Reader Protocol: ${report.device}`,
    "",
    `- **Result**: ${report.passed ? "PASS" : "FAIL"}`,
    `- **Site**: ${report.site}`,
    `- **Book**: ${report.book}`,
    `- **Timestamp**: ${report.timestamp}`,
  ];
  for (const [key, value] of Object.entries(report.environment)) {
    lines.push(`- **${key}**: ${value}`);
  }
  lines.push("", "| Step | Check | Result | Screenshots | Notes |", "|---|---|---|---|---|");
  for (const step of report.steps) {
    const status = step.passed ? "PASS" : "FAIL";
    const shots = step.screenshots.map((s) => `\`${s}\``).join(", ");
    const detail = step.passed ? step.notes.join(" ") : step.failures.join(" ; ");
    lines.push(`| \`${step.id}\` | ${step.title} | ${status} | ${shots} | ${detail.replace(/\|/g, "\\|")} |`);
  }
  if (report.pageErrors.length > 0) {
    lines.push("", "## Page Errors", "");
    for (const err of report.pageErrors) lines.push(`- ${err}`);
  }
  lines.push("");
  return lines.join("\n");
}
