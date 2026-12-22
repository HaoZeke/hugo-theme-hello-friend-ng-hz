// Loads the comments of a Remark42 server, in the theme of the page.

import { type ColorTheme, currentTheme, followTheme } from "./lib/color-theme.ts";
import { addScript } from "./lib/load-file.ts";
import { serviceId, serviceUrl } from "./lib/urls.ts";

declare global {
  interface Window {
    remark_config?: { host: string; site_id: string; components: string[]; theme: ColorTheme };
    /** There once its script has run. */
    REMARK42?: { changeTheme(theme: ColorTheme): void };
  }
}

const SCRIPT = "web/embed.js";

const settings: DOMStringMap = document.currentScript?.dataset ?? {};
const script = serviceUrl(settings.remark42Host, SCRIPT);
const siteId = serviceId(settings.remark42SiteId);
if (script && siteId) {
  const config = {
    host: script.href.slice(0, -`/${SCRIPT}`.length),
    site_id: siteId,
    components: ["embed"],
    theme: currentTheme(),
  };
  window.remark_config = config;
  addScript(script.href, settings.remark42Integrity);
  followTheme((theme) => {
    config.theme = theme; // Its script reads this when it starts, and not again.
    window.REMARK42?.changeTheme(theme);
  });
}
