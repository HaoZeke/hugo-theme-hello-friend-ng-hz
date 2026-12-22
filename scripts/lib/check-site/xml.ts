// Reads the XML of feeds with patterns. This is enough for what Hugo writes.

import { decodeEntities } from "../html.ts";

/** What a pattern finds inside of its elements, as it is written. */
export function contentsOf(xml: string, element: RegExp): string[] {
  return Array.from(xml.matchAll(element), ([, content = ""]) => content);
}

/** The text of these elements. */
export function textsOf(xml: string, element: RegExp): string[] {
  return contentsOf(xml, element).map((content) => {
    const cdata = content.trim().match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
    return cdata?.[1]?.trim() ?? decodeText(content);
  });
}

/** The value of an attribute as it is written, or undefined when a tag does not have it. */
export function rawAttribute(tag: string, name: string): string | undefined {
  const match = tag.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`));
  return match?.[1] ?? match?.[2];
}

export function decodeText(text: string): string {
  return decodeEntities(text).trim();
}
