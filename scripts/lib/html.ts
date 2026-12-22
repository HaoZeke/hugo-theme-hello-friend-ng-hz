// Reading HTML outside a browser.

import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export type Parser = typeof import("parse5");

/**
 * The HTML parser. An import finds it when this theme has its packages. A site that uses the
 * theme as a submodule has them next to its own pages, so this also looks in the folder that
 * the command was started in, and in the folders of NODE_PATH.
 */
export async function loadParser(): Promise<Parser> {
  try {
    return await import("parse5");
  } catch {
    return import(pathToFileURL(findParser()).href);
  }
}

function findParser(): string {
  try {
    return createRequire(join(process.cwd(), "package.json")).resolve("parse5");
  } catch {
    throw new Error("Missing `parse5` dependency. Install it (`npm i -D parse5`) or include it in NODE_PATH.");
  }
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
