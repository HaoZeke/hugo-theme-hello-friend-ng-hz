// Frames that show a page of another site. The two sides can only send each other messages.

import { isRecord, text } from "./json.ts";
import { httpsOrigin } from "./urls.ts";

/** Sends a message to the page in a frame, once that has loaded. */
export function sendToFrame(frame: HTMLIFrameElement, origin: string, message: object): void {
  // Before that the frame has an empty page of this site, and the browser would report an error.
  if (!origin || frame.contentDocument?.URL === "about:blank") return;
  frame.contentWindow?.postMessage(message, origin);
}

/** Runs when a page has loaded in one of these frames, also in one that is added later. */
export function onFrameLoad(frames: string, run: (frame: HTMLIFrameElement) => void): void {
  // A "load" event does not bubble, but it can be captured.
  document.addEventListener(
    "load",
    ({ target }) => {
      if (target instanceof HTMLIFrameElement && target.matches(frames)) run(target);
    },
    true,
  );
}

/** Runs for every message from the page in one of these frames, and for no other. */
export function onFrameMessage(
  frames: string,
  originOf: (frame: HTMLIFrameElement) => string,
  receive: (frame: HTMLIFrameElement, message: Record<string, unknown>) => void,
): void {
  window.addEventListener("message", ({ data, origin, source }) => {
    if (!source || !isRecord(data)) return;
    for (const frame of document.querySelectorAll<HTMLIFrameElement>(frames)) {
      if (frame.contentWindow === source && originOf(frame) === origin) receive(frame, data);
    }
  });
}

/** Gives a frame the height that its page asks for, within limits. */
export function fitFrame(frame: HTMLIFrameElement, height: unknown, min: number, max: number): void {
  const pixels = Math.round(Number.parseFloat(text(height)));
  if (Number.isFinite(pixels)) frame.style.height = `${Math.min(max, Math.max(min, pixels))}px`;
}

/** Changes the theme of a page that reads it from its address. */
export function setThemeInAddress(frame: HTMLIFrameElement, theme: string): void {
  if (!httpsOrigin(frame.src)) return;
  const url = new URL(frame.src);
  if (url.searchParams.get("theme") === theme) return;
  url.searchParams.set("theme", theme);
  // A new address in a frame that has loaded adds a step to the Back button. A new frame does not.
  const next = frame.cloneNode() as HTMLIFrameElement;
  next.src = url.href;
  frame.replaceWith(next);
}
