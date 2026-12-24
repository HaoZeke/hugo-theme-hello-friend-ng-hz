// Marks where the sentences in the posts of a built site start, so that a page can show each on a line of
// its own. Without this, a page asks for Snapper itself, and its text moves when the answer comes.

import { existsSync, lstatSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { formattedStarts } from "../assets/js/lib/line-breaks.ts";
import { type Snapper, type SnapperOptions, formatterWith } from "../assets/js/lib/snapper.ts";
import { isCommand, messageOf, runCommand, wholeNumber } from "./lib/command.ts";
import { filesIn, replaceFile } from "./lib/files.ts";
import { loadParser } from "./lib/html.ts";
import { markSentences } from "./lib/sentence-marks.ts";

const USAGE = `Usage: node scripts/prepare-snapper.ts [publicDir] [options]

Mark where the sentences in the posts of a built Hugo site start, so that each can
have a line of its own. Run this after the commands that read the text of the pages,
such as those for a search index or for e-books.

Options:
  --wasm <dir>             Folder with Snapper (default: <publicDir>/snapper-wasm)
  --lang <code>            Language of the text, such as de (default: English)
  --[no-]clause-breaks     Also start a line after ";" and ":"
  --[no-]lowercase-starts  Let a sentence start with a small letter
  --max-width <n>          Also start a line where one would get longer than this
  --extra-abbr <list>      Comma-separated words that can have a period inside a sentence
  -h, --help               Show this help message`;

const MODULE = "snapper_fmt.js";
const BINARY = "snapper_fmt_bg.wasm";

interface CommandOptions extends SnapperOptions {
  /** Where Hugo wrote the site. */
  folder: string;
  /** Where Snapper is. */
  wasm: string;
}

export function readOptions(argv: string[]): CommandOptions | undefined {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      wasm: { type: "string" },
      lang: { type: "string", default: "" },
      "clause-breaks": { type: "boolean", default: false },
      "no-clause-breaks": { type: "boolean" },
      "lowercase-starts": { type: "boolean", default: false },
      "no-lowercase-starts": { type: "boolean" },
      "max-width": { type: "string", default: "0" },
      "extra-abbr": { type: "string", multiple: true, default: [] },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return undefined;
  const [folder = "public", extra] = positionals;
  if (extra !== undefined) throw new Error(`Unexpected positional argument: ${extra}`);
  for (const option of ["clause-breaks", "lowercase-starts"] as const) {
    if (values[option] && values[`no-${option}`]) throw new Error(`Cannot combine --${option} and --no-${option}`);
  }
  return {
    folder: resolve(folder),
    wasm: resolve(values.wasm ?? join(folder, "snapper-wasm")),
    language: values.lang.trim(),
    clauseBreaks: values["clause-breaks"],
    lowercaseStarts: values["lowercase-starts"],
    maxWidth: wholeNumber("--max-width", values["max-width"].trim(), 0),
    abbreviations: values["extra-abbr"].flatMap((list) => list.split(",").map((word) => word.trim()).filter(Boolean)),
  };
}

/** Says what is missing before any work starts. */
function requireFiles({ folder, wasm }: CommandOptions): void {
  if (!existsSync(folder)) throw new Error(`Found no site in ${folder}`);
  const isFile = (name: string): boolean => lstatSync(join(wasm, name), { throwIfNoEntry: false })?.isFile() ?? false;
  if (!isFile(MODULE) || !isFile(BINARY)) {
    throw new Error(
      `Snapper WASM bundle not found as regular files in ${wasm}. ` +
        `Place ${MODULE} and ${BINARY} in static/snapper-wasm/ or pass --wasm <dir>.`,
    );
  }
}

async function prepare({ folder, wasm, ...options }: CommandOptions): Promise<number> {
  const parser = await loadParser();
  const snapper: Snapper = await import(pathToFileURL(join(wasm, MODULE)).href);
  await snapper.default({ module_or_path: readFileSync(join(wasm, BINARY)) });
  const format = formatterWith(snapper, options);
  const sentenceStarts = (text: string): number[] => formattedStarts(text, format);

  let pages = 0;
  let paragraphs = 0;
  for (const path of filesIn(folder, ".html")) {
    const html = readFileSync(path, "utf8");
    // Only pages whose script reads the marks have this.
    if (!html.includes("data-sembr-default")) continue;
    try {
      const page = markSentences(html, parser, sentenceStarts, options.maxWidth > 0);
      if (!page.paragraphs) continue;
      replaceFile(path, page.html);
      pages += 1;
      paragraphs += page.paragraphs;
    } catch (error) {
      throw new Error(`Failed to prepare ${path}: ${messageOf(error)}`, { cause: error });
    }
  }
  console.log(`Snapper prepared ${paragraphs} paragraphs across ${pages} pages`);
  return 0;
}

export function run(argv = process.argv.slice(2)): Promise<number> {
  const readAll = (): CommandOptions | undefined => {
    const options = readOptions(argv);
    if (options) requireFiles(options);
    return options;
  };
  return runCommand(USAGE, readAll, prepare);
}

if (isCommand(import.meta.url)) process.exitCode = await run();
