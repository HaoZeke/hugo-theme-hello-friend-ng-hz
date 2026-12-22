// Lists of feeds in OPML, which a reader can import into a feed reader.

import { isWebAddress } from "./addresses.ts";
import type { Site } from "./site.ts";
import type { Language } from "./sitemap.ts";
import { contentsOf, decodeText, rawAttribute } from "./xml.ts";

const OUTLINE = /<outline\b([^>]*)\/?>/g;

/** The OPML files of a language, in the places where a site can have them. */
export function opmlFilesOf({ prefix }: Language, { files }: Site): string[] {
  const places = ["blogroll.opml", "index.opml", "feeds/index.opml", "blogroll/blogroll.opml", "blogroll/index.opml"];
  return places.map((place) => `${prefix}/${place}`).filter((path) => files.exists(path));
}

export function checkOpml(path: string, site: Site): void {
  const report = (reason: string): void => site.report(path, reason);
  const xml = site.files.read(path);
  if (!/^\s*<\?xml\b/.test(xml)) report("missing XML declaration");
  if (!/<opml\b[^>]*\s+version\s*=\s*(?:"2\.0"|'2\.0')/.test(xml)) report("expected OPML 2.0");
  if (!/<head\b[^>]*>[\s\S]*?<title\b[^>]*>[\s\S]*?<\/title>[\s\S]*?<\/head>/.test(xml)) {
    report("missing <head><title>");
  }
  if (!/<body\b[^>]*>[\s\S]*?<\/body>/.test(xml)) report("missing <body>");

  const outlines = contentsOf(xml, OUTLINE);
  if (!outlines.length) report("no <outline> entries");
  for (const outline of outlines) {
    if (!decodeText(rawAttribute(outline, "text") ?? "")) report("<outline> missing non-empty text attribute");
    for (const name of ["xmlUrl", "htmlUrl"]) {
      const address = rawAttribute(outline, name);
      if (address === undefined) continue;
      const url = decodeText(address);
      if (!isWebAddress(URL.parse(url))) report(`invalid ${name} ${url}`);
    }
  }
}
