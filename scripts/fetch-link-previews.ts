// Finds out what the articles link to on other sites, for the previews of these links. Each linked page
// is asked once, by the machine that builds the site. A reader who rests on a link asks nobody else.

import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, relative } from "node:path";
import { parseArgs } from "node:util";
import { isRecord } from "../assets/js/lib/json.ts";
import { isCommand, messageOf, runCommand, siteAddress, wholeNumber } from "./lib/command.ts";
import { type Element, attribute, elementsIn, labelOf, valuesOf, withClass, withTag } from "./lib/elements.ts";
import { htmlFilesIn, replaceFile } from "./lib/files.ts";
import { webAddress } from "./lib/html-tags.ts";
import { type Parser, loadParser } from "./lib/html.ts";
import { type Summary, nextAddress, summaryOfPage, summaryOfWork } from "./lib/page-summary.ts";
import { type Services, networkUntil } from "./lib/paced-network.ts";
import { fetchPublic } from "./lib/public-fetch.ts";
import { readText } from "./lib/response.ts";

const USAGE = `Usage: node scripts/fetch-link-previews.ts [options]

Find the links to other sites in the articles of a built site, ask each linked page
for its title and its description, and keep the answers in a data file. The next
build shows them as previews of these links. Papers are asked for by their DOI.

Options:
  --public-dir <dir>       Built Hugo output directory (default: public)
  --site-url <url>         Canonical site base URL, e.g. https://rgoswami.me (or env SITE_URL)
  --data <file>            Data file with the previews (default: data/link_previews.json)
  --skip <hosts>           Comma-separated hosts that are never asked, with their subdomains
  --max-links <n>          Maximum links to ask for per run, 0 for all (default: 100)
  --host-delay-ms <n>      Minimum delay in ms between requests to the same host (default: 1000)
  --max-duration-ms <n>    Overall run deadline in ms, 0 to disable (default: 300000)
  --timeout-ms <n>         Per-request network timeout in milliseconds (default: 10000)
  -h, --help               Show this help message`;

const DAY_MS = 24 * 60 * 60 * 1000;
const LONGEST_WAIT_DAYS = 30;
/** Some pages have more than a megabyte of scripts before their description. */
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_HOSTS_AT_ONCE = 8;

const PAGE = "text/html, application/xhtml+xml;q=0.9, */*;q=0.1";
const WORK = "application/vnd.citationstyles.csl+json, text/html;q=0.5";

/** How the titles start that a server has in place of its pages, for everybody but browsers of people. */
const REFUSALS = [
  "access denied",
  "are you a",
  "attention required",
  "checking your browser",
  "client challenge",
  "database error",
  "error establishing",
  "just a moment",
  "making sure you",
  "one moment",
  "robot check",
  "security check",
  "verify you",
];
/** The titles of pages that are not there, although their server has not said so. */
const NOTHING = /^(?:error )?404\b|^(?:page )?not found\b/i;
/** The titles of pages that are only for people with an account. */
const LOGIN = /^(?:log|sign)[ -]?in\b/i;

/** What the data file has for an address. With only the day in it, the page has no title. */
interface Entry extends Partial<Summary> {
  /** The day on which the page was asked. */
  asked?: string;
  /** The page is not there any more. */
  gone?: true;
  /** How many times in a row the page gave no answer. */
  failed?: number;
}

/** Where a link is on the site. */
interface Place {
  page: string;
  /** The language of the page. */
  language: string;
}

type Options = NonNullable<ReturnType<typeof readOptions>>;
type Report = Awaited<ReturnType<typeof fetchLinkPreviews>>;

export function readOptions(argv: string[], env: NodeJS.ProcessEnv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      "public-dir": { type: "string", default: "public" },
      "site-url": { type: "string", default: env.SITE_URL ?? "" },
      data: { type: "string", default: "data/link_previews.json" },
      skip: { type: "string", default: "" },
      "max-links": { type: "string", default: "100" },
      "host-delay-ms": { type: "string", default: "1000" },
      "max-duration-ms": { type: "string", default: "300000" },
      "timeout-ms": { type: "string", default: "10000" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return undefined;

  const publicDir = values["public-dir"].trim();
  const siteUrl = values["site-url"].trim();
  const dataFile = values.data.trim();
  if (!publicDir) throw new Error("--public-dir must not be empty");
  if (!siteUrl) throw new Error("--site-url (or SITE_URL) is required.");
  if (!dataFile) throw new Error("--data must not be empty");
  return {
    publicDir,
    siteUrl: siteAddress(siteUrl, "--site-url"),
    dataFile,
    skip: values.skip.toLowerCase().split(/[\s,]+/).filter(Boolean),
    maxLinks: wholeNumber("--max-links", values["max-links"], 0) || Infinity,
    hostDelayMs: wholeNumber("--host-delay-ms", values["host-delay-ms"], 0),
    maxDurationMs: wholeNumber("--max-duration-ms", values["max-duration-ms"], 0) || Infinity,
    timeoutMs: wholeNumber("--timeout-ms", values["timeout-ms"], 100),
  };
}

/** Asks about the links that are new, and then about those that gave no answer before. */
export async function fetchLinkPreviews(options: Options, services: Partial<Services> = {}) {
  const deadline = Date.now() + options.maxDurationMs;
  const network = networkUntil(deadline, options, services);
  const parser = await loadParser();
  const entries = readEntries(options.dataFile);
  // When the file cannot be there, this fails before anybody is asked.
  mkdirSync(dirname(options.dataFile), { recursive: true });
  const places = linksIn(options, parser);
  const links = [...places.keys()];

  /** Hosts that want no more requests in this run. */
  const busy = new Set<string>();
  const ask = async (link: string): Promise<Entry> => {
    const { address, accept } = questionAbout(link);
    const { host } = new URL(address);
    if (busy.has(host)) throw new Error(`${host} has had too many requests`);
    const headers = {
      "User-Agent": `hello-friend-ng-hz-link-previews/1.0 (+${options.siteUrl})`,
      Accept: accept,
      "Accept-Language": [places.get(link)?.language, "en;q=0.5"].filter(Boolean).join(", "),
    };
    const get = (from: string): Promise<Entry | URL> =>
      fetchPublic(from, { headers }, network, (response, finalAddress) => {
        if (response.status === 429) busy.add(host);
        return entryFrom(response, new URL(finalAddress), new URL(address), parser);
      });
    const answer = await get(address);
    if (!(answer instanceof URL)) return answer;
    const next = await get(answer.href);
    return next instanceof URL ? {} : next;
  };
  const isNew = (link: string): boolean => !entries.has(link);
  const isDue = (link: string): boolean => Date.now() >= turnOf(entries.get(link));
  const due = [...links.filter(isNew), ...links.filter(isDue)];
  const asked: string[] = [];
  await eachHost(due.slice(0, options.maxLinks), async (link) => {
    if (Date.now() >= deadline) return;
    const day = new Date().toISOString().slice(0, 10);
    try {
      entries.set(link, { ...(await ask(link)), asked: day });
    } catch (error) {
      if (Date.now() >= deadline) return; // Then every request fails, and that says nothing about the page.
      console.warn(`No preview for ${link}: ${messageOf(error)}`);
      entries.set(link, { asked: day, failed: (entries.get(link)?.failed ?? 0) + 1 });
    }
    asked.push(link);
  });

  if (asked.length) writeEntries(options.dataFile, entries);
  const count = (test: (entry: Entry) => unknown): number =>
    asked.filter((link) => test(entries.get(link) ?? {})).length;
  return {
    links: links.length,
    asked: asked.length,
    withPreview: count(({ title }) => title),
    failed: count(({ failed }) => failed),
    waiting: due.length - asked.length,
    /** All links of the site that lead nowhere, each with a page that has it. */
    gone: links.filter((link) => entries.get(link)?.gone).map((link) => `${link} in ${places.get(link)?.page}`),
  };
}

function readEntries(path: string): Map<string, Entry> {
  if (!existsSync(path)) return new Map();
  const file: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isRecord(file) || Array.isArray(file)) throw new Error(`${path} must have an object with addresses`);
  return new Map(Object.entries(file) as [string, Entry][]);
}

/** Each address has its own line, so that a comparison of two versions shows what is new. */
function writeEntries(path: string, entries: Map<string, Entry>): void {
  const lines = [...entries]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([link, entry]) => `  ${JSON.stringify(link)}: ${JSON.stringify(entry)}`);
  replaceFile(path, `{\n${lines.join(",\n")}\n}\n`);
}

/** The links to other sites that can have a preview, each with its first place. */
function linksIn({ publicDir, siteUrl, skip }: Options, { parse }: Parser): Map<string, Place> {
  const { origin } = new URL(siteUrl);
  const isSkipped = (host: string): boolean => skip.some((name) => host === name || host.endsWith(`.${name}`));
  const links = new Map<string, Place>();
  for (const path of htmlFilesIn(publicDir)) {
    const html = readFileSync(path, "utf8");
    if (!html.includes("/link-previews.")) continue; // This page has no previews.
    const elements = elementsIn(parse(html));
    const place = { page: relative(publicDir, path), language: valuesOf(withTag(elements, "html"), "lang")[0] ?? "" };
    for (const link of withClass(elements, "post-content").flatMap(linksWithPreview)) {
      // The template and the script look for the same address, so it stays as the page has it.
      const address = (attribute(link, "href") ?? "").trim().replace(/#.*$/s, "");
      const url = webAddress(address);
      if (!url || url.username || url.origin === origin || isSkipped(url.hostname) || links.has(address)) continue;
      links.set(address, place);
    }
  }
  return links;
}

/** The links in an element, without those that link-previews.ts leaves alone. */
function linksWithPreview(element: Element): Element[] {
  if (element.tagName === "pre" || attribute(element, "data-no-preview") !== undefined) return [];
  if (element.tagName === "a") return labelOf(element) ? [element] : [];
  return element.childNodes.flatMap((child) => ("tagName" in child ? linksWithPreview(child) : []));
}

/** When a page is asked again: a longer time after each failure, and never when it has answered. */
function turnOf({ asked = "", gone, failed = 0 }: Entry = {}): number {
  if (!gone && !failed) return Infinity;
  const days = gone ? LONGEST_WAIT_DAYS : Math.min(2 ** (failed - 1), LONGEST_WAIT_DAYS);
  return Date.parse(asked) + days * DAY_MS;
}

/** Works on the links of several hosts at the same time, and on those of one host in their order. */
async function eachHost(links: string[], work: (link: string) => Promise<void>): Promise<void> {
  const hosts = new Map<string, string[]>();
  for (const link of links) {
    const { hostname } = new URL(questionAbout(link).address);
    hosts.set(hostname, [...(hosts.get(hostname) ?? []), link]);
  }
  // The host with the most links takes the longest, so it comes first.
  const waiting = [...hosts.values()].sort((a, b) => b.length - a.length);
  const worker = async (): Promise<void> => {
    for (let group = waiting.shift(); group; group = waiting.shift()) {
      for (const link of group) await work(link);
    }
  };
  await Promise.all(Array.from({ length: MAX_HOSTS_AT_ONCE }, worker));
}

/** Whom to ask about a link, and for what. A DOI leads to the data of a paper, which say more than its page. */
function questionAbout(link: string): { address: string; accept: string } {
  const { hostname, pathname } = new URL(link);
  const [, preprint] = /^\/(?:abs|html|pdf)\/(.+?)(?:v\d+)?(?:\.pdf)?\/?$/.exec(pathname) ?? [];
  if (preprint && /^(?:export\.|www\.)?arxiv\.org$/.test(hostname)) {
    return { address: `https://doi.org/10.48550/arXiv.${preprint}`, accept: WORK };
  }
  const isDoi = /^(?:dx\.|www\.)?doi\.org$/.test(hostname);
  return isDoi ? { address: `https://doi.org${pathname}`, accept: WORK } : { address: link, accept: PAGE };
}

/** What an answer says about its page, or where that leads. Throws when the page has to be asked again. */
async function entryFrom(response: Response, address: URL, question: URL, parser: Parser): Promise<Entry | URL> {
  if (response.status === 404 || response.status === 410) return { gone: true };
  if (!response.ok) throw new Error(`${address} answered with status ${response.status}`);
  const siteOf = ({ hostname }: URL): string => hostname.replace(/^www\./, "");
  // Many sites send everybody who looks for an old page to their front page.
  const isFrontPage = address.pathname === "/" && siteOf(address) === siteOf(question);
  if (isFrontPage && question.pathname !== "/") return { gone: true };

  const type = response.headers.get("content-type") ?? "";
  const isWork = /csl\+json/i.test(type);
  if (!isWork && !/html/i.test(type)) return {};
  const { text } = await readText(response, MAX_BYTES);
  if (isWork) return { ...summaryOfWork(JSON.parse(text), parser) };
  const elements = elementsIn(parser.parse(text));
  const next = nextAddress(elements, address);
  if (next) return next;
  const summary = summaryOfPage(elements, address);
  const title = summary?.title.toLowerCase() ?? "";
  if (REFUSALS.some((start) => title.startsWith(start))) throw new Error(`${address} answered with "${title}"`);
  if (NOTHING.test(title)) return { gone: true };
  return LOGIN.test(title) ? {} : { ...summary };
}

export function report({ links, asked, withPreview, failed, waiting, gone }: Report): string {
  const counts =
    `Link previews: ${links} link(s) to other sites, asked about ${asked}, got a preview for ${withPreview} ` +
    `and no answer for ${failed}; ${waiting} wait for the next run.`;
  return [counts, ...gone.map((link) => `Leads nowhere: ${link}`)].join("\n");
}

export function run(argv = process.argv.slice(2), env = process.env): Promise<number> {
  return runCommand(USAGE, () => readOptions(argv, env), async (options) => {
    console.log(report(await fetchLinkPreviews(options)));
    return 0;
  });
}

if (isCommand(import.meta.url)) process.exitCode = await run();
