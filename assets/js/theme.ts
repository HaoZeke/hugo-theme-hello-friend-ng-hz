// The button that switches between the light and the dark theme, and the parts of a page that
// have to be told about it.

import { mountBabblerFrames } from "./lib/babbler-frames.ts";
import { applyTheme, currentTheme, followTheme, themeForReader } from "./lib/color-theme.ts";
import { byId } from "./lib/dom.ts";
import { setThemeInAddress } from "./lib/frames.ts";
import { onPreferenceChange, savePreference } from "./lib/preference.ts";

const ANTICS_FRAMES = 'iframe.antics-widget__frame[data-antics-widget-theme="auto"]';

const update = (): void => applyTheme(themeForReader());

/** Some browsers draw their own bars in this colour. */
function setBrowserColor(): void {
  const color = getComputedStyle(document.body).getPropertyValue("--bg-header").trim();
  if (!color) return;
  for (const tag of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) tag.content = color;
}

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
  requestAnimationFrame(setBrowserColor);
  for (const list of document.querySelectorAll("ookcite-collection")) list.setAttribute("theme", theme);
  for (const frame of document.querySelectorAll<HTMLIFrameElement>(ANTICS_FRAMES)) setThemeInAddress(frame, theme);
});
