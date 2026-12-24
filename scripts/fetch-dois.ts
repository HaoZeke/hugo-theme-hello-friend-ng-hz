#!/usr/bin/env node
// Asks an archive such as Rogue Scholar for the DOIs of the articles of a site, and keeps them in a data
// file. The layout shows them when Hugo builds the site.

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { isRecord, records, text } from "../assets/js/lib/json.ts";
import { isCommand, messageOf, runCommand, siteAddress, wholeNumber } from "./lib/command.ts";
import { readEntries, writeEntries } from "./lib/data-file.ts";
import { bareAddress } from "./lib/html-tags.ts";
import { type Fields, doiOf, nameOf, search } from "./lib/invenio.ts";

const USAGE = `Usage: node scripts/fetch-dois.ts [options]

Ask Rogue Scholar for the DOIs that it has registered for the articles of a site,
and keep them in a data file. The next build shows them. The blog has to be on
https://rogue-scholar.org already, with the address of the site or that of a page on
it, such as a category; without it there is nothing to do.

Other archives with the same software, such as Zenodo, have no list of blogs. There,
the command finds the articles by the ORCID iD of their author.

Options:
  --site-url <url>         Canonical site base URL, e.g. https://example.com (or env SITE_URL)
  --service <url>          Address of the archive (default: https://rogue-scholar.org)
  --orcid <iD>             ORCID iD of the author, e.g. 0000-0002-1825-0097
  --data <file>            Data file with the DOIs (default: data/dois.json)
  --timeout-ms <n>         Per-request network timeout in milliseconds (default: 60000)
  -h, --help               Show this help message`;

const ROGUE_SCHOLAR = "https://rogue-scholar.org";
/** An answer has the whole text of each article in it, so it is for a few articles only. */
const PER_ANSWER = 25;
/** An archive shows no more than 10,000 articles. */
const MAX_ANSWERS = 400;

type Options = NonNullable<ReturnType<typeof readOptions>>;

export function readOptions(argv: string[], env: NodeJS.ProcessEnv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      "site-url": { type: "string", default: env.SITE_URL ?? "" },
      service: { type: "string", default: ROGUE_SCHOLAR },
      orcid: { type: "string", default: "" },
      data: { type: "string", default: "data/dois.json" },
      "timeout-ms": { type: "string", default: "60000" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return undefined;

  const siteUrl = values["site-url"].trim();
  const orcid = values.orcid.trim();
  const dataFile = values.data.trim();
  if (!siteUrl) throw new Error("--site-url (or SITE_URL) is required.");
  if (orcid && !/^(?:\d{4}-){3}\d{3}[\dX]$/.test(orcid)) throw new Error(`Invalid --orcid: ${orcid}`);
  if (!dataFile) throw new Error("--data must not be empty");
  return {
    siteUrl: siteAddress(siteUrl, "--site-url"),
    service: siteAddress(values.service, "--service"),
    orcid,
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
  const { siteUrl, orcid, dataFile } = options;
  const archive = options.service === ROGUE_SCHOLAR ? "Rogue Scholar" : nameOf(options);
  const known = readEntries(dataFile);
  const blogs = orcid ? [] : await blogsOn(options);
  if (!orcid && !blogs.length) return `${archive} has no blog on ${siteUrl}, so there are no DOIs to fetch.`;

  const q = orcid
    ? `metadata.creators.person_or_org.identifiers.identifier:"${orcid}"`
    : `parent.communities.entries.slug:("${blogs.join('" OR "')}")`;
  const found = new Map<string, string>();
  const isNew = (path: string): boolean => known.get(path) !== found.get(path);
  let answers = 0;
  let isFull: boolean;
  let isKnown: boolean;
  do {
    answers += 1;
    // The newest articles come first, so whatever follows an answer without anything new is known as well.
    const query = { q, sort: "newest", page: String(answers), size: String(PER_ANSWER) };
    const articles = await search(options, "records", query);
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
  const source = orcid ? `the records of ${orcid}` : `the blog as "${blogs.join('" and "')}"`;
  return `${archive} has ${source}: ${added} new DOI(s), ${known.size} known before.`;
}

/** The names of the blogs that are registered with the address of the site, or with that of a page on it. */
async function blogsOn(options: Options): Promise<string[]> {
  const { siteUrl } = options;
  // Outside of quotes, * stands for the rest of an address, and other characters could have a meaning as well.
  const below = `${siteUrl.replace(/[^\w.]/g, "\\$&")}\\/*`;
  const blogs = await search(options, "communities", { q: `metadata.website:("${siteUrl}" OR ${below})` });
  const isHere = ({ metadata }: Fields): boolean => {
    const address = isRecord(metadata) ? text(metadata.website) : "";
    return bareAddress(address) === bareAddress(siteUrl) || pathOf(address, siteUrl) !== "";
  };
  return blogs.filter(isHere).map(({ slug }) => text(slug));
}

/** The paths of an article on the site, each with the DOI of the article. */
function pathsOf(article: Fields, siteUrl: string): [string, string][] {
  const { metadata } = article;
  const doi = doiOf(article);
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

export function run(argv = process.argv.slice(2), env = process.env): Promise<number> {
  return runCommand(USAGE, () => readOptions(argv, env), fetchDois);
}

if (isCommand(import.meta.url)) process.exitCode = await run();
