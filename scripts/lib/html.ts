// Reading HTML outside a browser.

import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export type Parser = typeof import("parse5");

/** The HTML parser. */
export async function loadParser(): Promise<Parser> {
  return import(pathToFileURL(findPackage("parse5")).href);
}

/**
 * The path of a package, or of a file in it. This theme can have it. A site that uses the theme
 * as a submodule has its packages next to its own pages, so this also looks in the folder that
 * the command was started in, and in the folders of NODE_PATH.
 */
export function findPackage(path: string): string {
  for (const start of [import.meta.url, join(process.cwd(), "package.json")]) {
    try {
      return createRequire(start).resolve(path);
    } catch {
      // It can still be in the other one.
    }
  }
  const [name] = /^(?:@[^/]*\/)?[^/]*/.exec(path) ?? [path];
  throw new Error(`Missing \`${name}\` dependency. Install it (\`npm i -D ${name}\`) or include it in NODE_PATH.`);
}

const NAMED = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
  ["nbsp", "\u00A0"],
]);

/** Puts characters in the place of their references. `invalid` is for a number that is no character. */
export function decodeEntities(text: string, invalid = "\uFFFD"): string {
  return text.replace(
    /&(?:#x([\da-f]+)|#(\d+)|([a-z]+));/gi,
    (reference: string, hex?: string, decimal?: string, name?: string) => {
      if (name) return NAMED.get(name.toLowerCase()) ?? reference;
      const code = hex ? Number.parseInt(hex, 16) : Number(decimal);
      return isCharacter(code) ? String.fromCodePoint(code) : invalid;
    },
  );
}

function isCharacter(code: number): boolean {
  return (code > 0 && code < 0xd800) || (code > 0xdfff && code <= 0x10ffff);
}
