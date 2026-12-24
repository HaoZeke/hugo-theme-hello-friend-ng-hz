// What the commands in this folder have in common.

import { existsSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { webAddress } from "./html-tags.ts";

/** Whether Node was started with this file. A test imports it instead, and then nothing should run. */
export function isCommand(moduleUrl: string): boolean {
  const started = process.argv[1];
  // Node can also run code that is in no file, and the path can be a symbolic link.
  if (!started || !existsSync(started)) return false;
  return realpathSync(started) === realpathSync(fileURLToPath(moduleUrl));
}

/**
 * Runs a command and returns its exit code. `readOptions` throws when it cannot use the
 * options, and returns nothing when they ask for the help.
 */
export async function runCommand<Options>(
  usage: string,
  readOptions: () => Options | undefined,
  work: (options: Options) => number | Promise<number>,
): Promise<number> {
  let options: Options | undefined;
  try {
    options = readOptions();
  } catch (error) {
    console.error(`${messageOf(error)}\nRun with --help for usage.`);
    return 1;
  }
  if (options) return work(options);
  console.log(usage);
  return 0;
}

/** The folder where Hugo wrote the site, for a command that works on it and has no other option. */
export function siteFolder(argv: string[]): string | undefined {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { help: { type: "boolean", short: "h" } },
  });
  if (values.help) return undefined;
  const [folder = "public", extra] = positionals;
  if (extra !== undefined) throw new Error(`Unexpected positional argument: ${extra}`);
  if (!existsSync(folder)) throw new Error(`Found no site in ${resolve(folder)}`);
  return resolve(folder);
}

/** The number that was given to an option. */
export function wholeNumber(option: string, value: string, min: number, max = Infinity): number {
  const number = /^\d+$/.test(value) ? Number(value) : Number.NaN;
  if (number >= min && number <= max) return number;
  const limits = max === Infinity ? `of at least ${min}` : `between ${min} and ${max}`;
  throw new Error(`${option} must be a whole number ${limits}`);
}

/** The address of a site that was given to an option, without slashes at its end. */
export function siteAddress(address: string, option: string): string {
  const url = webAddress(address);
  if (!url || url.username || url.password || /[?#]/.test(address)) throw new Error(`Invalid ${option}: ${address}`);
  return url.href.replace(/\/+$/, "");
}

/** The sections that were given to an option, such as "posts,snippets". */
export function sectionsIn(list: string): string[] {
  return [...new Set(list.split(",").map(trimSlashes).filter(Boolean))];
}

/** A path without slashes and spaces around it. */
export function trimSlashes(path: string): string {
  return path.trim().replace(/^\/+|\/+$/g, "");
}

export function messageOf(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  // Of a request that took too long, Node says only that it was aborted. The reason is the cause of that.
  return error.name === "AbortError" && error.cause instanceof Error ? error.cause.message : error.message;
}
