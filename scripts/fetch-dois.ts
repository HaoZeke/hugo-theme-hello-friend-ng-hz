#!/usr/bin/env node
// Asks Rogue Scholar for the DOIs of the articles of a site, and keeps them in a data file. The layout
// shows them when Hugo builds the site.

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { isRecord, records, text } from "../assets/js/lib/json.ts";
import { isCommand, messageOf, runCommand, siteAddress, wholeNumber } from "./lib/command.ts";
import { readEntries, writeEntries } from "./lib/data-file.ts";
import { bareAddress } from "./lib/html-tags.ts";
import { readText } from "./lib/response.ts";

const USAGE = `Usage: node scripts/fetch-dois.ts [options]

Ask Rogue Scholar for the DOIs that it has registered for the articles of a site,
and keep them in a data file. The next build shows them. The blog has to be on
https://rogue-scholar.org already; without it there is nothing to do.

Options:
  --site-url <url>         Canonical site base URL, e.g. https://example.com (or env SITE_URL)
  --data <file>            Data file with the DOIs (default: data/dois.json)
  --timeout-ms <n>         Per-request network timeout in milliseconds (default: 60000)
  -h, --help               Show this help message`;

const SERVICE = "https://rogue-scholar.org/api";
/** An answer has the whole text of each article in it, so it is for a few articles only. */
const PER_ANSWER = 25;
/** The service shows no more than 10,000 articles of a blog. */
const MAX_ANSWERS = 400;
const MAX_BYTES = 50 * 1024 * 1024;

type Options = NonNullable<ReturnType<typeof readOptions>>;

export function readOptions(argv: string[], env: NodeJS.ProcessEnv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      "site-url": { type: "string", default: env.SITE_URL ?? "" },
      data: { type: "string", default: "data/dois.json" },
      "timeout-ms": { type: "string", default: "60000" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return undefined;

  const siteUrl = values["site-url"].trim();
  const dataFile = values.data.trim();
  if (!siteUrl) throw new Error("--site-url (or SITE_URL) is required.");
  if (!dataFile) throw new Error("--data must not be empty");
  return {
    siteUrl: siteAddress(siteUrl, "--site-url"),
    dataFile,
    timeoutMs: wholeNumber("--timeout-ms", values["timeout-ms"], 100),
  };
}

/** Does the work of the command, and returns its exit code. */
async function fetchDois(options: Options): Promise<number> {
  try {
    console.log(await fetchAndSave(options));
    return 0;
  } catch (error) {
    console.error(`DOI fetch failed: ${messageOf(error)}`);
    return 1;
  }
}

/** Adds the DOIs that are new to the data file, and tells what that did. */
async function fetchAndSave(options: Options): Promise<string> {
  const { siteUrl, dataFile } = options;
  const known = readEntries(dataFile);
  const blog = await blogAt(options);
  if (!blog) return `Rogue Scholar has no blog with the address ${siteUrl}, so there are no DOIs to fetch.`;

  const found = new Map<string, string>();
  const isNew = (path: string): boolean => known.get(path) !== found.get(path);
  let answers = 0;
  let isFull: boolean;
  let isKnown: boolean;
  do {
    answers += 1;
    // The newest articles come first, so whatever follows an answer without anything new is known as well.
    const query = { q: `parent.communities.entries.slug:${blog}`, sort: "newest", page: String(answers) };
    const articles = await search("records", { ...query, size: String(PER_ANSWER) }, options);
    const paths = articles.flatMap((article) => pathsOf(article, siteUrl));
    for (const [path, doi] of paths) if (!found.has(path)) found.set(path, doi);
    isFull = articles.length >= PER_ANSWER;
    isKnown = paths.length > 0 && !paths.some(([path]) => isNew(path));
  } while (isFull && !isKnown && answers < MAX_ANSWERS);

  const added = [...found.keys()].filter(isNew).length;
  if (added) {
    mkdirSync(dirname(dataFile), { recursive: true });
    writeEntries(dataFile, new Map([...known, ...found]));
  }
  return `Rogue Scholar has the blog as "${blog}": ${added} new DOI(s), ${known.size} known before.`;
}

/** The name of the blog with the address of the site, or "". */
async function blogAt(options: Options): Promise<string> {
  const { siteUrl } = options;
  const site = bareAddress(siteUrl);
  // The service finds an address only as it was registered: with a slash at its end, or without it.
  const blogs = await search("communities", { q: `metadata.website:("${siteUrl}" OR "${siteUrl}/")` }, options);
  const blog = blogs.find(({ metadata }) => isRecord(metadata) && bareAddress(text(metadata.website)) === site);
  return text(blog?.slug);
}

/** The paths of an article on the site, each with the DOI of the article. */
function pathsOf({ pids, metadata }: Record<string, unknown>, siteUrl: string): [string, string][] {
  const doi = isRecord(pids) && isRecord(pids.doi) ? text(pids.doi.identifier) : "";
  if (!doi || !isRecord(metadata)) return [];
  return records(metadata.identifiers)
    .filter(({ scheme }) => scheme === "url")
    .map(({ identifier }) => pathOf(text(identifier), siteUrl))
    .filter(Boolean)
    .map((path) => [path, doi]);
}

/** The path of a page below the address of the site, as in "/posts/ice". It is "" for every other page. */
function pathOf(address: string, siteUrl: string): string {
  const page = bareAddress(address);
  const site = bareAddress(siteUrl);
  return page.startsWith(`${site}/`) && !/[?#]/.test(page) ? page.slice(site.length) : "";
}

/** What the service finds of a kind. */
async function search(
  kind: "communities" | "records",
  query: Record<string, string>,
  { siteUrl, timeoutMs }: Options,
): Promise<Record<string, unknown>[]> {
  const response = await fetch(`${SERVICE}/${kind}?${new URLSearchParams(query)}`, {
    headers: { Accept: "application/json", "User-Agent": `hello-friend-ng-hz-dois/1.0 (+${siteUrl})` },
    redirect: "error",
    signal: AbortSignal.timeout(timeoutMs),
  });
  const { text: json, complete } = await readText(response, MAX_BYTES);
  if (!response.ok) throw new Error(`rogue-scholar.org returned HTTP ${response.status}`);
  if (!complete) throw new Error("the answer of rogue-scholar.org is too long");
  const answer: unknown = JSON.parse(json);
  if (isRecord(answer) && isRecord(answer.hits) && Array.isArray(answer.hits.hits)) return records(answer.hits.hits);
  throw new Error("the answer of rogue-scholar.org has no list in it");
}

export function run(argv = process.argv.slice(2), env = process.env): Promise<number> {
  return runCommand(USAGE, () => readOptions(argv, env), fetchDois);
}

if (isCommand(import.meta.url)) process.exitCode = await run();
