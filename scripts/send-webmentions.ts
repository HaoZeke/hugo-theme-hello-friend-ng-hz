// Tells other sites when an article links to them. It finds the links in the pages of a built site,
// asks each linked page where it takes webmentions, and sends one for every link that is new.

import { lookup as lookupHost } from "node:dns/promises";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { isCommand, messageOf, runCommand, sectionsIn, wholeNumber } from "./lib/command.ts";
import { htmlFilesIn } from "./lib/files.ts";
import { type Tag, baseOf, tagsIn, webAddress } from "./lib/html-tags.ts";
import { pinnedFetch } from "./lib/pinned-fetch.ts";
import type { Network } from "./lib/public-fetch.ts";
import { findEndpoint, sendMention } from "./lib/webmention-endpoint.ts";

const USAGE = `Usage: node scripts/send-webmentions.ts [options]

Scan built Hugo HTML pages for external links, discover W3C Webmention endpoints
(HTTP Link header or HTML <link>/<a> rel="webmention"), and send form-encoded
Webmentions idempotently using a persistent sent-log file.

Options:
  --public-dir <dir>       Built Hugo output directory (default: public)
  --site-url <url>         Canonical site base URL, e.g. https://rgoswami.me (or env SITE_URL)
  --sections <list>        Comma-separated section prefixes (default: posts,snippets)
  --log <file>             Persistent TSV log of sent (source, target) pairs, of targets without
                           an endpoint, and of failures (default: .sent_webmentions.log)
  --max-targets <n>        Maximum new Webmentions to attempt per run (default: 50)
  --max-per-host <n>       Maximum target attempts per host per run, 0 to disable (default: 10)
  --host-delay-ms <n>      Minimum delay in ms between repeated requests to the same host (default: 250)
  --max-duration-ms <n>    Overall run deadline in ms, 0 to disable (default: 300000)
  --timeout-ms <n>         Per-request network timeout in milliseconds (default: 10000)
  --dry-run                Discover endpoints and report without sending or updating the log
  -h, --help               Show this help message`;

const DAY_MS = 24 * 60 * 60 * 1000;
const LONGEST_WAIT_MS = 30 * DAY_MS;

/** How the log marks a target without an endpoint. Such a target is asked again after the longest wait. */
const NO_ENDPOINT = "NO_ENDPOINT";
/** How the log marks a webmention that failed. It waits for a day, and each time it fails again twice as long. */
const FAILED = "FAILED";

type Options = NonNullable<ReturnType<typeof readOptions>>;

export function readOptions(argv: string[], env: NodeJS.ProcessEnv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      "public-dir": { type: "string", default: "public" },
      "site-url": { type: "string", default: env.SITE_URL ?? "" },
      sections: { type: "string", default: "posts,snippets" },
      log: { type: "string", default: ".sent_webmentions.log" },
      "max-targets": { type: "string", default: "50" },
      "max-per-host": { type: "string", default: "10" },
      "host-delay-ms": { type: "string", default: "250" },
      "max-duration-ms": { type: "string", default: "300000" },
      "timeout-ms": { type: "string", default: "10000" },
      "dry-run": { type: "boolean", default: false },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return undefined;

  const publicDir = values["public-dir"].trim();
  const siteUrl = values["site-url"].trim();
  const sections = sectionsIn(values.sections);
  const logFile = values.log.trim();
  if (!publicDir) throw new Error("--public-dir must not be empty");
  if (!siteUrl) throw new Error("--site-url (or SITE_URL) is required.");
  if (!sections.length) throw new Error("--sections must contain at least one section");
  if (!logFile) throw new Error("--log must not be empty");
  return {
    publicDir,
    siteUrl: siteAddress(siteUrl, "--site-url"),
    sections,
    logFile,
    maxTargets: wholeNumber("--max-targets", values["max-targets"], 1),
    maxPerHost: wholeNumber("--max-per-host", values["max-per-host"], 0) || Infinity,
    hostDelayMs: wholeNumber("--host-delay-ms", values["host-delay-ms"], 0),
    maxDurationMs: wholeNumber("--max-duration-ms", values["max-duration-ms"], 0) || Infinity,
    timeoutMs: wholeNumber("--timeout-ms", values["timeout-ms"], 100),
    dryRun: values["dry-run"],
  };
}

/** The address of a site without slashes at its end. */
function siteAddress(address: string, option: string): string {
  const url = webAddress(address);
  if (!url || url.username || url.password || /[?#]/.test(address)) throw new Error(`Invalid ${option}: ${address}`);
  return url.href.replace(/\/+$/, "");
}

interface Article {
  url: string;
  published: number;
  /** The pages of other sites that it links to. */
  links: string[];
}

/** The articles in the sections of a built site, the newest first. */
export function articlesIn(publicDir: string, siteUrl: string, sections: string[]): Article[] {
  return sections
    .flatMap((section) => pagesBelow(join(publicDir, section)))
    .map((path) => {
      const folder = relative(publicDir, dirname(path)).replaceAll(sep, "/");
      const url = `${siteUrl}/${encodeURI(folder).replace(/[?#]/g, encodeURIComponent)}/`;
      const tags = tagsIn(readFileSync(path, "utf8"));
      return { url, published: publishedAt(tags), links: linksToOthers(tags, url) };
    })
    .sort((a, b) => b.published - a.published || b.url.localeCompare(a.url));
}

/** The pages below a folder, without its own page and without the numbered pages of a list. */
function pagesBelow(folder: string): string[] {
  return htmlFilesIn(folder).filter((path) => {
    const own = dirname(path);
    const isNumbered = basename(dirname(own)) === "page" && /^\d+$/.test(basename(own));
    return basename(path) === "index.html" && own !== folder && !isNumbered;
  });
}

/** When a page came out. A page without a date counts as older than all others. */
function publishedAt(tags: Tag[]): number {
  const isDate = ({ name, attributes }: Tag) =>
    name === "meta" && /^article:published_time$/i.test(attributes.get("property") || attributes.get("name") || "");
  const dates = tags.filter(isDate).map(({ attributes }) => attributes.get("content"));
  const times = tags.filter(({ name }) => name === "time").map(({ attributes }) => attributes.get("datetime"));
  const known = [...dates, ...times].map((date = "") => Date.parse(date.trim())).find(Number.isFinite);
  return known ?? Number.MIN_SAFE_INTEGER;
}

/** The links to other sites in the first article of a page, which can have articles inside it. */
function linksToOthers(tags: Tag[], pageUrl: string): string[] {
  const base = baseOf(tags, pageUrl);
  const { origin } = new URL(pageUrl);
  const links = new Set<string>();
  let depth = 0;
  for (const { name, attributes } of tags) {
    if (name === "article") depth += 1;
    if (name === "/article" && depth === 1) break;
    if (name === "/article" && depth > 1) depth -= 1;
    const href = attributes.get("href")?.trim();
    if (!depth || name !== "a" || !href || href.startsWith("#")) continue;
    const link = webAddress(href, base);
    if (!link || link.username || link.password || link.origin === origin) continue;
    link.hash = "";
    links.add(link.href);
  }
  return [...links];
}

/**
 * Reads what earlier runs found out, the oldest first. A line has the source and the target of a
 * webmention that was sent. Behind NO_ENDPOINT and a time it has a target that took no webmentions
 * then, and behind FAILED and a time a webmention that failed then. Other lines are comments. They
 * get into `sent` as well, but are equal to no webmention.
 */
function readLog(path: string) {
  const sent = new Set<string>();
  const withoutEndpoint = new Set<string>();
  /** When each webmention that failed gets its next turn, and how long it waits for that. */
  const failed = new Map<string, { turn: number; wait: number }>();
  const text = existsSync(path) ? readFileSync(path, "utf8") : "";
  for (const line of text.split("\n")) {
    const [mark, time, ...addresses] = line.trim().split("\t");
    const subject = addresses.join("\t");
    if (mark === NO_ENDPOINT) {
      if (Date.now() - Number(time) < LONGEST_WAIT_MS) withoutEndpoint.add(subject);
    } else if (mark === FAILED) {
      const wait = Math.min(2 * (failed.get(subject)?.wait ?? DAY_MS / 2), LONGEST_WAIT_MS);
      failed.set(subject, { turn: Number(time) + wait, wait });
    } else {
      sent.add(line.trim());
    }
  }
  return { sent, withoutEndpoint, failed };
}

/** What reaches out of this process. Tests have their own. */
interface Services extends Pick<Network, "fetch" | "lookup"> {
  delay: (ms: number) => Promise<unknown>;
}

/** The network, with time between two requests to the same host and an end of all requests at the deadline. */
function networkUntil(deadline: number, options: Options, services: Partial<Services>): Network {
  const { fetch = pinnedFetch, lookup = lookupHost, delay = sleep } = services;
  const lastRequests = new Map<string, number>();
  return {
    fetch,
    lookup,
    waitFor: async (host) => {
      const turn = (lastRequests.get(host) ?? 0) + options.hostDelayMs;
      if (turn > Date.now() && turn < deadline) await delay(turn - Date.now());
      lastRequests.set(host, Date.now());
    },
    timeLimit: () => {
      const timeLeft = deadline - Date.now();
      if (timeLeft <= 0) throw new Error("The time of this run is over");
      return AbortSignal.timeout(Math.min(options.timeoutMs, timeLeft));
    },
  };
}

type Summary = Awaited<ReturnType<typeof sendWebmentions>>;

/** Sends the webmentions that are new, first those of the newest articles. */
export async function sendWebmentions(options: Options, services: Partial<Services> = {}) {
  const deadline = Date.now() + options.maxDurationMs;
  const network = networkUntil(deadline, options, services);
  const articles = articlesIn(options.publicDir, siteAddress(options.siteUrl, "siteUrl"), options.sections);
  const { sent, withoutEndpoint, failed } = readLog(options.logFile);
  // When the log cannot be there, this fails before anything is sent.
  if (!options.dryRun) mkdirSync(dirname(options.logFile), { recursive: true });
  // Several articles can link to the same page. It is asked only once, also when that fails.
  const endpoints = new Map<string, Promise<string | undefined>>();
  const attempts = new Map<string, number>();
  const summary = {
    scannedPages: articles.length,
    pairsChecked: 0,
    sent: 0,
    skippedExisting: 0,
    skippedNoEndpoint: 0,
    skippedFailed: 0,
    skippedHostCap: 0,
    noEndpoint: 0,
    failed: 0,
  };

  /** Returns the counter for what came of a webmention. */
  const attempt = async (source: string, target: string) => {
    const search = endpoints.get(target) ?? findEndpoint(target, network);
    endpoints.set(target, search);
    try {
      const endpoint = await search;
      if (!endpoint) return "noEndpoint";
      if (!options.dryRun) await sendMention(source, target, endpoint, network);
      return "sent";
    } catch (error) {
      console.warn(`Webmention from ${source} to ${target} failed: ${messageOf(error)}`);
      return "failed";
    }
  };
  /** Writes down a result at once, so that a run which is stopped loses nothing. */
  const record = (line: string) => {
    if (!options.dryRun) appendFileSync(options.logFile, `${line}\n`);
  };

  for (const { source, target } of articles.flatMap(mentionsOf)) {
    const pair = `${source}\t${target}`;
    const host = new URL(target).hostname;
    const attemptsBefore = attempts.get(host) ?? 0;
    if (sent.has(pair)) summary.skippedExisting += 1;
    else if (withoutEndpoint.has(target)) summary.skippedNoEndpoint += 1;
    else if (Date.now() < (failed.get(pair)?.turn ?? 0)) summary.skippedFailed += 1;
    else if (attemptsBefore >= options.maxPerHost) summary.skippedHostCap += 1;
    else if (summary.pairsChecked >= options.maxTargets || Date.now() >= deadline) break;
    else {
      summary.pairsChecked += 1;
      attempts.set(host, attemptsBefore + 1);
      const outcome = await attempt(source, target);
      summary[outcome] += 1;
      if (outcome === "sent") {
        sent.add(pair);
        record(pair);
      } else if (outcome === "noEndpoint") {
        withoutEndpoint.add(target);
        record(`${NO_ENDPOINT}\t${Date.now()}\t${target}`);
      } else if (Date.now() < deadline) {
        // After the deadline every request fails, and that says nothing about the target.
        record(`${FAILED}\t${Date.now()}\t${pair}`);
      }
    }
  }
  return { ...summary, timedOut: Date.now() >= deadline };
}

function mentionsOf({ url, links }: Article): { source: string; target: string }[] {
  return links.map((target) => ({ source: url, target }));
}

export function report(summary: Summary, dryRun: boolean): string {
  return (
    `Webmentions${dryRun ? " (dry-run)" : ""}: scanned ${summary.scannedPages} page(s), ` +
    `checked ${summary.pairsChecked} new target(s), sent ${summary.sent}, ` +
    `skipped ${summary.skippedExisting} already sent, ${summary.skippedNoEndpoint} known to have no endpoint, ` +
    `${summary.skippedFailed} that failed lately and ${summary.skippedHostCap} over the per-host limit, ` +
    `${summary.noEndpoint} without endpoint, ${summary.failed} failed.` +
    (summary.timedOut ? " Stopped at the run deadline." : "")
  );
}

export function run(argv = process.argv.slice(2), env = process.env): Promise<number> {
  return runCommand(USAGE, () => readOptions(argv, env), async (options) => {
    console.log(report(await sendWebmentions(options), options.dryRun));
    return 0;
  });
}

if (isCommand(import.meta.url)) process.exitCode = await run();
