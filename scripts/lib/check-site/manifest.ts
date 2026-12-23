// The web manifest: the name and the icons that a phone uses after a reader installs the site.

import { records, text } from "../../../assets/js/lib/json.ts";
import { checkLinks } from "./links.ts";
import { fieldsOf, readListing } from "./listing.ts";
import type { Site } from "./site.ts";

/** Such as "192x192", or "any" for a drawing. */
const SIZES = /^(?:any|\d+x\d+)(?: \d+x\d+)*$/;

/** Checks a manifest that a page names. When it is missing, the page has the report about it. */
export function checkManifest(path: string, site: Site): void {
  const file = readListing(path, "auto", site);
  if (file === undefined) return;
  const name = path.slice(1);
  const manifest = fieldsOf(file);
  const icons = records(manifest.icons);
  if (!text(manifest.name).trim() || !text(manifest.short_name).trim()) site.report(name, "missing name or short_name");
  if (!icons.length || !icons.every((icon) => text(icon.src) && SIZES.test(text(icon.sizes)))) {
    site.report(name, "missing or incomplete icons");
  }
  checkLinks(icons.flatMap((icon) => text(icon.src) || []), path, site, name);
}
