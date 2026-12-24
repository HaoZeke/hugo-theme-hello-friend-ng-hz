// Finds the tags of a page without a parser, for commands that have to run without any package.
// The page can be hostile, so the time for this grows only with its length.

import { decodeEntities } from "./html.ts";

/** A tag of a page. The name of a closing tag starts with its slash, as in "/article". */
export interface Tag {
  name: string;
  attributes: Map<string, string>;
}

/** Elements whose content is text up to their closing tag. */
const TEXT_ELEMENT = /^(?:script|style|noscript|textarea|title|iframe|noembed|noframes)$/;

/** A comment, a CDATA section, a declaration or the start of a tag. */
const TOKEN = /<!--.*?(?:-->|$)|<!\[CDATA\[.*?(?:\]\]>|$)|<[!?][^>]*|<(\/?[A-Za-z][A-Za-z\d:-]*)/gs;

/** The end of a tag, or an attribute with its value in double quotes, in single quotes or in none. */
const ATTRIBUTE = /[\s/="']*?(?:(\/?>)|([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"?|'([^']*)'?|([^\s>]*?)(?=\s|\/?>|$)))?)/y;

/** The tags of a page in their order, without those in a template. */
export function tagsIn(html: string): Tag[] {
  const tags: Tag[] = [];
  let position = 0;
  let templates = 0;

  /** Goes behind the next match, or to the end of the page when there is none. */
  const next = (pattern: RegExp): RegExpExecArray | null => {
    pattern.lastIndex = position;
    const match = pattern.exec(html);
    position = match ? pattern.lastIndex : html.length;
    return match;
  };

  for (let token = next(TOKEN); token; token = next(TOKEN)) {
    const name = token[1]?.toLowerCase();
    if (!name) continue;
    const attributes = new Map<string, string>();
    let part = next(ATTRIBUTE);
    for (; part?.[2]; part = next(ATTRIBUTE)) {
      const attribute = part[2].toLowerCase();
      let value = part[3] ?? part[4] ?? part[5] ?? "";
      // In <a href=https://example.org/> the slash belongs to the address.
      if (attribute === "href" && part[5] !== undefined && html.startsWith("/>", position)) value += "/";
      if (!attributes.has(attribute)) attributes.set(attribute, decodeEntities(value));
    }
    if (TEXT_ELEMENT.test(name)) next(new RegExp(`(?=</${name}[\\s/>])`, "gi"));
    else if (name === "template") templates += part?.[1] === "/>" ? 0 : 1;
    else if (name === "/template") templates = Math.max(0, templates - 1);
    else if (!templates) tags.push({ name, attributes });
  }
  return tags;
}

/** The address that the relative links of a page start from. */
export function baseOf(tags: Tag[], pageUrl: string): string {
  const base = tags.find(({ name, attributes }) => name === "base" && attributes.has("href"));
  return webAddress(base?.attributes.get("href") ?? "", pageUrl)?.href ?? pageUrl;
}

/** Where a link leads to, or nothing when that is not on the web. */
export function webAddress(href: string, base?: string): URL | undefined {
  const url = URL.parse(href.trim(), base);
  return url && /^https?:$/.test(url.protocol) ? url : undefined;
}

/** An address without what can differ between two addresses of the same page, as in "example.com/posts/ice". */
export function bareAddress(address: string): string {
  return (webAddress(address)?.href ?? "").replace(/^https?:\/\/(?:www\.)?|\/+$/g, "");
}
