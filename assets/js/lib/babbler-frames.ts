// Babbler's comments run in a frame from its own host. This page tells them which theme to
// use, and they say how high they are.

import { currentTheme, followTheme } from "./color-theme.ts";
import { fitFrame, onFrameMessage, sendToFrame } from "./frames.ts";
import { httpsOrigin } from "./urls.ts";

const FRAMES = "#ttech-comments iframe, iframe[data-babbler-frame]";

const boxOf = (frame: HTMLIFrameElement): DOMStringMap | undefined =>
  frame.closest<HTMLElement>("#ttech-comments")?.dataset;

function originOf(frame: HTMLIFrameElement): string {
  const box = boxOf(frame);
  return (
    httpsOrigin(frame.dataset.babblerOrigin) ||
    httpsOrigin(box?.babblerOrigin) ||
    httpsOrigin(box?.babblerHost) ||
    httpsOrigin(frame.src)
  );
}

function sendTheme(frame: HTMLIFrameElement): void {
  const fixed = boxOf(frame)?.babblerTheme;
  const theme = fixed === "light" || fixed === "dark" ? fixed : currentTheme();
  sendToFrame(frame, originOf(frame), { type: "ttech-comments-theme", theme });
}

export function mountBabblerFrames(): void {
  followTheme(() => document.querySelectorAll<HTMLIFrameElement>(FRAMES).forEach(sendTheme));

  // Babbler's own script can add its frame later, so this listens for all of them at once.
  // A "load" event does not bubble, but it can be captured.
  document.addEventListener(
    "load",
    ({ target }) => {
      if (target instanceof HTMLIFrameElement && target.matches(FRAMES)) sendTheme(target);
    },
    true,
  );
  onFrameMessage(FRAMES, originOf, (frame, { type, height }) => {
    if (type === "ttech-comments-theme-request") sendTheme(frame);
    if (type === "ttech-comments-resize") fitFrame(frame, height, 120, 12_000);
  });
}
