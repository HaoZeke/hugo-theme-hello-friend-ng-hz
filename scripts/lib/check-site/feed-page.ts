// The page that a person gets who opens a feed in a browser. The stylesheet and the script of the feed make it.

import { linkedPath } from "./addresses.ts";
import { type Rule, headerAt } from "./headers.ts";
import type { Site } from "./site.ts";
import { contentsOf, decodeText, rawAttribute } from "./xml.ts";

const STYLESHEET = /<\?xml-stylesheet\b([\s\S]*?)\?>/g;
const SCRIPT = /<script\b([^>]*)>/g;
/** With a type such as application/atom+xml, Firefox downloads a feed, and Chrome shows its source. */
const SHOWN_TYPE = /^(?:application|text)\/xml\s*(?:;|$)/i;

/**
 * Checks the stylesheets and scripts that a feed names, and that browsers show a feed with a stylesheet. `xml` has no
 * CDATA, because a quotation in it is no element.
 */
export function checkFeedPage(xml: string, feed: string, rules: Rule[], site: Site): void {
  const isThere = (address: string): boolean => {
    const path = linkedPath(address, feed, site);
    return path !== null && site.files.exists(path);
  };
  const stylesheets = contentsOf(xml, STYLESHEET);
  const type = headerAt(`${site.basePath}${feed.slice(1)}`, "content-type", rules);
  if (stylesheets.length && type && !SHOWN_TYPE.test(type)) {
    site.report("_headers", `browsers show no page for ${feed} with Content-Type: ${type}, only with application/xml`);
  }
  for (const attributes of stylesheets) {
    const language = rawAttribute(attributes, "type")?.toLowerCase();
    const address = decodeText(rawAttribute(attributes, "href") ?? "");
    if (language === "text/xsl") site.report(feed, `stylesheet ${address} is XSLT, which Chrome does not run`);
    else if (language !== "text/css" || !address) site.report(feed, "invalid <?xml-stylesheet?> attributes");
    else if (!isThere(address)) site.report(feed, `missing stylesheet ${address}`);
  }
  for (const attributes of contentsOf(xml, SCRIPT)) {
    const address = decodeText(rawAttribute(attributes, "src") ?? "");
    if (!isThere(address)) site.report(feed, `missing script ${address}`);
  }
}
