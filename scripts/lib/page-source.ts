// Changes a page in its source. A parser reads the page, but does not write it, so every other byte of it stays.

import { replaceParts } from "../../assets/js/lib/line-breaks.ts";
import { type Node, textOf } from "./elements.ts";
import type { Parser } from "./html.ts";

/** Text for the place of a part of the source. It is an addition when that part is empty. */
export interface Change {
  start: number;
  end: number;
  text: string;
}

/** Makes all these changes. Two of them at the same place come in the order in which they are given. */
export function changeSource(html: string, changes: readonly Change[]): string {
  let result = "";
  let done = 0;
  for (const { start, end, text } of [...changes].sort((a, b) => a.start - b.start)) {
    result += html.slice(done, start) + text;
    done = end;
  }
  return result + html.slice(done);
}

/**
 * The place in the source of a place in a text. The source can have references to characters.
 * When the parser had to repair the text, its places are not those in the source, and there is none.
 */
export function placeInText(node: Node, at: number, html: string, parser: Parser): number | undefined {
  const location = node.sourceCodeLocation;
  if (!location) return undefined;
  const { result, placeOf } = replaceParts(
    html.slice(location.startOffset, location.endOffset),
    /&#?\w+;?|\r\n?/g,
    (part) => (part.startsWith("&") ? characterOf(part, parser) : "\n"),
  );
  return result === textOf(node) ? location.startOffset + placeOf(at) : undefined;
}

const characters = new Map<string, string>();

function characterOf(reference: string, parser: Parser): string {
  let character = characters.get(reference);
  if (character === undefined) {
    character = textOf(parser.parseFragment(reference));
    characters.set(reference, character);
  }
  return character;
}
