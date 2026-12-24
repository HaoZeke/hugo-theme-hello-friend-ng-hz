// Writes the articles of a built site in Markdown: each beside its page, and all of them in one file.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { isCommand, messageOf, runCommand } from "./lib/command.ts";
import { filesIn, replaceFile } from "./lib/files.ts";
import { loadParser } from "./lib/html.ts";
import { type Copy, copyOf, fullText } from "./lib/markdown-copy.ts";

const USAGE = `Usage: node scripts/write-markdown.ts [publicDir]

Write the articles of a built Hugo site in Markdown. Each page that links to a copy of
itself gets one beside it, so that posts/ice/index.html has posts/ice/index.md. Beside
llms.txt, llms-full.txt has the text of all of them.

Run this before the commands that check the site or mark its sentences.

Options:
  -h, --help  Show this help message`;

const INDEX = "llms.txt";
const FULL_TEXT = "llms-full.txt";

/** Reads the folder where Hugo wrote the site. */
export function readOptions(argv: string[]): string | undefined {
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

async function writeCopies(site: string): Promise<number> {
  const parser = await loadParser();
  const listed = new Map<string, Copy[]>(); // By the folder of the index.
  let written = 0;
  for (const path of filesIn(site, ".html")) {
    const html = readFileSync(path, "utf8");
    if (!html.includes("text/markdown")) continue;
    try {
      const copy = copyOf(html, parser);
      if (!copy) continue;
      replaceFile(path.replace(/\.html$/, ".md"), copy.text);
      written += 1;
      const folder = indexAbove(dirname(path), site);
      if (folder) listed.set(folder, [...(listed.get(folder) ?? []), copy]);
    } catch (error) {
      throw new Error(`Failed to copy ${path}: ${messageOf(error)}`, { cause: error });
    }
  }
  if (!written) {
    console.error(`No page in ${site} links to a copy. Set markdownCopy = true in [params] and build the site again.`);
    return 1;
  }
  for (const [folder, copies] of listed) {
    replaceFile(join(folder, FULL_TEXT), fullText(readFileSync(join(folder, INDEX), "utf8"), copies));
  }
  console.log(`Wrote ${written} articles in Markdown`);
  return 0;
}

/** The nearest folder with an index. In a site with several languages, each of them can have its own. */
function indexAbove(folder: string, site: string): string | undefined {
  if (existsSync(join(folder, INDEX))) return folder;
  return folder === site ? undefined : indexAbove(dirname(folder), site);
}

export function run(argv = process.argv.slice(2)): Promise<number> {
  return runCommand(USAGE, () => readOptions(argv), writeCopies);
}

if (isCommand(import.meta.url)) process.exitCode = await run();
