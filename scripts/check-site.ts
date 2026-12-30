// Checks a site that Hugo has built, before anybody visits it: its markup, links and anchors,
// what its pages load, the order of its series, its styles and its feeds. This reads files, and
// needs no server.

import { readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { type Options, type Presence, type SiteFiles, checkSite } from "./lib/check-site/site.ts";
import { isCommand, messageOf, runCommand, sectionsIn, trimSlashes, wholeNumber } from "./lib/command.ts";
import { loadParser } from "./lib/html.ts";

const USAGE = `Usage: node scripts/check-site.ts [publicDir] [options]

Verify HTML, accessibility, internal links, anchors, the content security policy,
series order, CSS, the web manifest, and feeds for a built Hugo site without
starting a server.

Options:
  --sections <list>    Comma-separated article section prefixes (default: posts,snippets)
  --base-path <path>   Override baseURL subpath, e.g. /blog/ (auto-detected from sitemap.xml)
  --require-index      Require /index.json to exist and match articles
  --no-index           Skip /index.json validation even if present
  --require-feed       Require /feed.json to exist and match articles
  --no-feed            Skip /feed.json validation even if present
  --feed-limit <n>     Expected maximum item count in /feed.json (default: <= article count)
  --check-rss          Validate /index.xml and /<section>/index.xml when present (default)
  --require-rss        Require these feeds where there are articles, and only articles in them
  --no-rss             Skip RSS XML feed checks
  --check-atom         Validate /atom.xml and /<section>/atom.xml when present (default)
  --require-atom       Require these Atom feeds where there are articles, and only articles in them
  --no-atom            Skip Atom XML feed checks
  --require-404        Require /404.html to exist and pass HTML/link/recovery checks
  --require-alt        Require text in the alt of every image that screen readers do not skip
  --ignore-css <regex> Skip !important check for local CSS paths matching regex
  --strict-authors     Require h-entry, p-author, meta[name=author], meta[name=prism.genre],
                       JSON-LD BlogPosting, and feed author parity
  -h, --help           Show this help message`;

interface CommandOptions extends Options {
  /** Where Hugo wrote the site. */
  folder: string;
}

export function readOptions(argv: string[]): CommandOptions | undefined {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      sections: { type: "string", default: "posts,snippets" },
      "base-path": { type: "string" },
      "require-index": { type: "boolean" },
      "no-index": { type: "boolean" },
      "require-feed": { type: "boolean" },
      "no-feed": { type: "boolean" },
      "feed-limit": { type: "string" },
      "check-rss": { type: "boolean" },
      "require-rss": { type: "boolean" },
      "no-rss": { type: "boolean" },
      "check-atom": { type: "boolean" },
      "require-atom": { type: "boolean" },
      "no-atom": { type: "boolean" },
      "require-404": { type: "boolean" },
      "require-alt": { type: "boolean" },
      "ignore-css": { type: "string" },
      "strict-authors": { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return undefined;
  const [folder, extra] = positionals;
  if (extra !== undefined) throw new Error(`Unexpected positional argument: ${extra}`);
  const basePath = values["base-path"];
  const feedLimit = values["feed-limit"];
  const ignoreCss = values["ignore-css"];
  // The one that is given last wins.
  const isWithoutRss = argv.lastIndexOf("--no-rss") > argv.lastIndexOf("--check-rss");
  const isWithoutAtom = argv.lastIndexOf("--no-atom") > argv.lastIndexOf("--check-atom");
  return {
    folder: folder || "public",
    sections: sectionsIn(values.sections),
    basePath: basePath === undefined ? undefined : folderPath(basePath),
    searchIndex: presenceOf("index", values["require-index"], values["no-index"]),
    jsonFeed: presenceOf("feed", values["require-feed"], values["no-feed"]),
    feedLimit: feedLimit === undefined ? undefined : wholeNumber("--feed-limit", feedLimit, 0),
    rss: presenceOf("rss", values["require-rss"], isWithoutRss),
    atom: presenceOf("atom", values["require-atom"], isWithoutAtom),
    require404: values["require-404"] ?? false,
    requireAlt: values["require-alt"] ?? false,
    ignoreCss: ignoreCss ? new RegExp(ignoreCss) : undefined,
    strictAuthors: values["strict-authors"] ?? false,
  };
}

function presenceOf(file: string, isRequired = false, isSkipped = false): Presence {
  if (isRequired && isSkipped) throw new Error(`Cannot combine --require-${file} and --no-${file}`);
  if (isRequired) return "require";
  return isSkipped ? "skip" : "auto";
}

/** The path of a folder with slashes around it: "/blog/" for "blog", and "/" for "". */
function folderPath(folder: string): string {
  const path = trimSlashes(folder);
  return path ? `/${path}/` : "/";
}

/** Prints how much was checked, and what is wrong. Returns the exit code. */
async function check({ folder, ...options }: CommandOptions): Promise<number> {
  try {
    const result = checkSite(filesIn(folder), options, await loadParser());
    console.log(
      `Checked ${result.pages} pages, ${result.articles} articles, ` +
        `${result.searchEntries} search entries, ${result.feedItems} feed items, ` +
        `${result.rssFeeds} RSS feeds, ${result.atomFeeds} Atom feeds, ${result.opmlFeeds} OPML feeds, ` +
        `${result.opdsFeeds} OPDS catalogs`,
    );
    for (const error of result.errors) console.error(error);
    return result.errors.length ? 1 : 0;
  } catch (error) {
    console.error(messageOf(error));
    return 1;
  }
}

/** The files in a folder. The file of a page is the index.html in the folder of the page. */
function filesIn(folder: string): SiteFiles {
  const root = resolve(folder);
  const fileAt = (path: string): string => {
    const file = join(root, path, path.endsWith("/") ? "index.html" : "");
    if (relative(root, file).startsWith("..")) throw new Error(`Invalid site path ${file}`);
    return file;
  };
  const isFile = (path: string): boolean => statSync(fileAt(path), { throwIfNoEntry: false })?.isFile() ?? false;
  return {
    exists: (path) => isFile(path) || isFile(`${path}/`),
    read: (path) => readFileSync(fileAt(isFile(path) ? path : `${path}/`), "utf8"),
  };
}

function run(): Promise<number> {
  return runCommand(USAGE, () => readOptions(process.argv.slice(2)), check);
}

if (isCommand(import.meta.url)) process.exitCode = await run();
