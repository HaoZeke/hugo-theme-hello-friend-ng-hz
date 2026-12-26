// The button that switches between the light and the dark theme, and the parts of a page that
// have to be told about it.

import { mountBabblerFrames } from "./lib/babbler-frames.ts";
import { applyTheme, colorBrowser, currentTheme, followTheme, themeForReader } from "./lib/color-theme.ts";
import { byId } from "./lib/dom.ts";
import { setThemeInAddress } from "./lib/frames.ts";
import { onPreferenceChange, savePreference } from "./lib/preference.ts";

const ANTICS_FRAMES = 'iframe.antics-widget__frame[data-antics-widget-theme="auto"]';

const update = (): void => applyTheme(themeForReader());

update();
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", update);
onPreferenceChange("theme", update);

const button = byId("toggleTheme");
button?.addEventListener("click", () => {
  savePreference("theme", currentTheme() === "dark" ? "light" : "dark");
  update();
});
if (button) button.hidden = false;

mountBabblerFrames();
followTheme((theme) => {
  requestAnimationFrame(colorBrowser);
  for (const list of document.querySelectorAll("ookcite-collection")) list.setAttribute("theme", theme);
  for (const frame of document.querySelectorAll<HTMLIFrameElement>(ANTICS_FRAMES)) setThemeInAddress(frame, theme);
});
