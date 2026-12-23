// OokCite can also show a reading list as a page of its own, in a frame. This page tells it which
// theme to use, and it says how high it is.

import { currentTheme, followTheme } from "./color-theme.ts";
import { fitFrame, onFrameLoad, onFrameMessage, sendToFrame, setThemeInAddress } from "./frames.ts";
import { OOKCITE } from "./ookcite-list.ts";
import { httpsOrigin } from "./urls.ts";

const FRAMES = "iframe[data-ookcite-token]";

const originOf = (frame: HTMLIFrameElement): string => httpsOrigin(frame.dataset.apiHost || OOKCITE);

const sendTheme = (frame: HTMLIFrameElement): void =>
  sendToFrame(frame, originOf(frame), { type: "ookcite:theme", theme: currentTheme() });

export function mountOokciteFrames(): void {
  // The address was written for the usual theme of the site, and this reader can have the other one.
  for (const frame of document.querySelectorAll<HTMLIFrameElement>(FRAMES)) {
    const isItsPage = httpsOrigin(frame.src) === originOf(frame);
    if (isItsPage && new URL(frame.src).searchParams.has("theme")) setThemeInAddress(frame, currentTheme());
  }
  followTheme(() => document.querySelectorAll<HTMLIFrameElement>(FRAMES).forEach(sendTheme));
  onFrameLoad(FRAMES, sendTheme);
  onFrameMessage(FRAMES, originOf, (frame, { type, token, height }) => {
    if (type === "ookcite:resize" && token === frame.dataset.ookciteToken) fitFrame(frame, height, 160, 4000);
  });
}
