// The web manifest: the name, install metadata, icons, and shortcuts that a device uses after a reader installs the site.

import { isRecord, records, text } from "../../../assets/js/lib/json.ts";
import { checkLinks } from "./links.ts";
import { fieldsOf, readListing } from "./listing.ts";
import type { Site } from "./site.ts";

/** Such as "192x192", or "any" for a drawing. */
const SIZES = /^(?:any|\d+x\d+)(?: \d+x\d+)*$/;
const DISPLAY_MODES = new Set(["fullscreen", "standalone", "minimal-ui", "browser"]);
const PURPOSES = new Set(["any", "maskable", "monochrome"]);

function validPurpose(value: unknown): boolean {
  if (value === undefined) return true;
  if (typeof value !== "string") return false;
  const tokens = value.trim().split(/\s+/).filter(Boolean);
  return tokens.length > 0 && tokens.every((token) => PURPOSES.has(token));
}

/** Checks a manifest that a page names. When it is missing, the page has the report about it. */
export function checkManifest(path: string, site: Site): void {
  const file = readListing(path, "auto", site);
  if (file === undefined) return;
  const name = path.slice(1);
  const manifest = fieldsOf(file);
  const icons = records(manifest.icons);
  if (!text(manifest.name).trim() || !text(manifest.short_name).trim()) site.report(name, "missing name or short_name");
  if (manifest.display !== undefined && !DISPLAY_MODES.has(text(manifest.display))) {
    site.report(name, `invalid display mode "${String(manifest.display)}"`);
  }
  const linked: string[] = [];
  if (manifest.start_url !== undefined) {
    const startURL = text(manifest.start_url).trim();
    if (!startURL) site.report(name, "empty start_url");
    else linked.push(startURL);
  }
  if (!icons.length || !icons.every((icon) => text(icon.src) && SIZES.test(text(icon.sizes)) && validPurpose(icon.purpose))) {
    site.report(name, "missing or incomplete icons");
  }
  for (const icon of icons) {
    const src = text(icon.src);
    if (src) linked.push(src);
  }
  if (manifest.shortcuts !== undefined) {
    if (!Array.isArray(manifest.shortcuts)) {
      site.report(name, "shortcuts must be an array");
    } else {
      for (const [index, entry] of manifest.shortcuts.entries()) {
        if (!isRecord(entry) || !text(entry.name).trim() || !text(entry.url).trim()) {
          site.report(name, `shortcuts[${index}] needs non-empty name and url`);
          continue;
        }
        linked.push(text(entry.url).trim());
        if (entry.icons !== undefined) {
          const sIcons = records(entry.icons);
          if (!Array.isArray(entry.icons) || sIcons.length !== entry.icons.length || !sIcons.every((icon) => text(icon.src) && SIZES.test(text(icon.sizes)))) {
            site.report(name, `shortcuts[${index}] has incomplete icons`);
          }
          for (const icon of sIcons) {
            const src = text(icon.src);
            if (src) linked.push(src);
          }
        }
      }
    }
  }
  checkLinks(linked, path, site, name);
}
