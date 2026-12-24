#!/usr/bin/env node
// Asks the Internet Archive for a copy of each page that is new or has changed, so that an article
// outlives its site.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { isRecord, records, text } from "../assets/js/lib/json.ts";
import { isCommand, messageOf, runCommand, sectionsIn, siteAddress, wholeNumber } from "./lib/command.ts";
import { elementsIn, labelOf, withTag } from "./lib/elements.ts";
import { bareAddress } from "./lib/html-tags.ts";
import { type Parser, loadParser } from "./lib/html.ts";
import { type Services, networkUntil } from "./lib/paced-network.ts";
import { fetchPublic } from "./lib/public-fetch.ts";
import { readText } from "./lib/response.ts";

const USAGE = `Usage: node scripts/archive-pages.ts [options]

Ask the Internet Archive for a copy of each page of a site that has none there, or
that has changed since the last one. Run it after a deployment. The sitemap in the
output directory says which pages there are, and when each of them changed.

The archive wants to know who asks. The keys of your account are on
https://archive.org/account/s3.php. The command reads them from the environment,
as ARCHIVE_ORG_ACCESS_KEY and ARCHIVE_ORG_SECRET_KEY.

Options:
  --public-dir <dir>       Built Hugo output directory (default: public)
  --site-url <url>         Canonical site base URL, e.g. https://example.com (or env SITE_URL)
  --sections <list>        Comma-separated sections, e.g. posts,notes (default: every page)
  --max-pages <n>          Maximum pages to ask for per run (default: 20)
  --delay-ms <n>           Minimum delay in ms between two requests (default: 10000)
  --max-duration-ms <n>    Overall run deadline in ms (default: 600000)
  --timeout-ms <n>         Per-request network timeout in milliseconds (default: 60000)
  -h, --help               Show this help message`;

const ARCHIVE = "https://web.archive.org";
const MAX_BYTES = 50 * 1024 * 1024;

interface Page {
  address: string;
  /** When it changed, in milliseconds since 1970. Without a date this is 0. */
  changed: number;
}

type Options = NonNullable<ReturnType<typeof readOptions>>;
type Report = Awaited<ReturnType<typeof archivePages>>;

export function readOptions(argv: string[], env: NodeJS.ProcessEnv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      "public-dir": { type: "string", default: "public" },
      "site-url": { type: "string", default: env.SITE_URL ?? "" },
      sections: { type: "string", default: "" },
      "max-pages": { type: "string", default: "20" },
      "delay-ms": { type: "string", default: "10000" },
      "max-duration-ms": { type: "string", default: "600000" },
      "timeout-ms": { type: "string", default: "60000" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return undefined;

  const publicDir = values["public-dir"].trim();
  const siteUrl = values["site-url"].trim();
  if (!publicDir) throw new Error("--public-dir must not be empty");
  if (!siteUrl) throw new Error("--site-url (or SITE_URL) is required.");
  return {
    publicDir,
    siteUrl: siteAddress(siteUrl, "--site-url"),
    sections: sectionsIn(values.sections),
    maxPages: wholeNumber("--max-pages", values["max-pages"], 1),
    hostDelayMs: wholeNumber("--delay-ms", values["delay-ms"], 0),
    maxDurationMs: wholeNumber("--max-duration-ms", values["max-duration-ms"], 1),
    timeoutMs: wholeNumber("--timeout-ms", values["timeout-ms"], 100),
    accessKey: env.ARCHIVE_ORG_ACCESS_KEY?.trim() ?? "",
    secretKey: env.ARCHIVE_ORG_SECRET_KEY?.trim() ?? "",
  };
}

/** Asks for copies of the pages without one, and then of those that have changed, the latest ones first. */
export async function archivePages(options: Options, services: Partial<Services> = {}) {
  const deadline = Date.now() + options.maxDurationMs;
  const network = networkUntil(deadline, options, services);
  const hasTime = (): boolean => Date.now() + options.hostDelayMs < deadline;
  const headers = {
    "User-Agent": `hello-friend-ng-hz-archive/1.0 (+${options.siteUrl})`,
    Accept: "application/json",
    Authorization: `LOW ${options.accessKey}:${options.secretKey}`,
  };
  const ask = (path: string, form?: Record<string, string>): Promise<string> =>
    fetchPublic(`${ARCHIVE}/${path}`, { headers, form: form && new URLSearchParams(form) }, network, readAnswer);

  const pages = pagesIn("sitemap.xml", options, await loadParser());
  const copies = newestCopies(await ask(`cdx/search/cdx?${queryForCopies(options.siteUrl)}`));
  const copyOf = ({ address }: Page): number | undefined => copies.get(bareAddress(address));
  const missing = pages.filter((page) => copyOf(page) === undefined);
  const outdated = pages.filter((page) => (copyOf(page) ?? Infinity) < page.changed);
  const due = [...missing, ...outdated.sort((a, b) => b.changed - a.changed)];

  /** The jobs of the archive that are not done, each with the address of its page. */
  const jobs = new Map<string, string>();
  const problems: string[] = [];
  const fail = (address: string, reason: unknown): void => void problems.push(`No copy of ${address}: ${text(reason)}`);
  let asked = 0;
  let archived = 0;
  try {
    for (const { address, changed } of due.slice(0, options.maxPages)) {
      if (!hasTime()) break;
      // The list of copies can be behind, so the archive has a look of its own at how old its last one is.
      const age = String(Math.floor((Date.now() - changed) / 1000));
      const answer = await ask("save", { url: address, if_not_archived_within: age, skip_first_archive: "1" });
      const { job_id: job, message } = recordIn(answer);
      asked += 1;
      if (job) jobs.set(text(job), address);
      else fail(address, message);
    }
    while (jobs.size && hasTime()) {
      const answer = await ask("save/status", { job_ids: [...jobs.keys()].join(",") });
      for (const { job_id: job, status, message } of records(JSON.parse(answer))) {
        const address = jobs.get(text(job));
        if (!address || status === "pending") continue;
        jobs.delete(text(job));
        if (status === "success") archived += 1;
        else fail(address, message);
      }
    }
  } catch (error) {
    // The archive ends what it has begun, also when nobody asks about it.
    problems.push(`The run ended early: ${messageOf(error)}`);
  }
  return {
    pages: pages.length,
    missing: missing.length,
    outdated: outdated.length,
    asked,
    archived,
    atWork: jobs.size,
    waiting: due.length - asked,
    problems,
  };
}

/** The pages in a sitemap. That of a site with several languages leads to one for each of them. */
function pagesIn(name: string, options: Options, parser: Parser): Page[] {
  const { publicDir, siteUrl, sections } = options;
  const elements = elementsIn(parser.parseFragment(readFileSync(join(publicDir, name), "utf8")));
  return withTag(elements, "url", "sitemap").flatMap((entry) => {
    const [address = "", day = ""] = ["loc", "lastmod"].map((tag) => withTag(elementsIn(entry), tag).map(labelOf)[0]);
    const path = bareAddress(address).slice(bareAddress(siteUrl).length + 1);
    if (entry.tagName === "sitemap") return pagesIn(path, options, parser);
    const isWanted = !sections.length || sections.some((section) => path.startsWith(`${section}/`));
    return isWanted ? [{ address, changed: Date.parse(day) || 0 }] : [];
  });
}

/** The question for the time and the address of every copy of the site. */
function queryForCopies(siteUrl: string): URLSearchParams {
  // The archive writes "-" for a page that was still the same.
  const filter = "statuscode:(200|-)";
  return new URLSearchParams({ url: `${siteUrl}/`, matchType: "prefix", fl: "timestamp,original", filter });
}

/** When the newest copy of each page was made. The answer has a line for each copy. */
function newestCopies(answer: string): Map<string, number> {
  const copies = new Map<string, number>();
  for (const [, stamp = "", address = ""] of answer.matchAll(/^(\d{14}) (\S+)$/gm)) {
    const time = Date.parse(stamp.replace(/^(....)(..)(..)(..)(..)(..)$/, "$1-$2-$3T$4:$5:$6Z"));
    const page = bareAddress(address);
    copies.set(page, Math.max(copies.get(page) ?? 0, time));
  }
  return copies;
}

/** The text of an answer. When the archive refuses a request, its reason goes into the error. */
async function readAnswer(response: Response): Promise<string> {
  const { text: answer } = await readText(response, MAX_BYTES);
  if (response.ok) return answer;
  let reason = "";
  try {
    reason = text(recordIn(answer).message);
  } catch {
    // This answer is a page for people.
  }
  throw new Error([`web.archive.org returned HTTP ${response.status}`, reason].filter(Boolean).join(": "));
}

function recordIn(json: string): Record<string, unknown> {
  const answer: unknown = JSON.parse(json);
  return isRecord(answer) ? answer : {};
}

export function report({ pages, missing, outdated, asked, archived, atWork, waiting, problems }: Report): string {
  const counts =
    `Internet Archive: ${pages} page(s), ${missing} without a copy and ${outdated} with an old one. ` +
    `Asked for ${asked}, got ${archived}, ${atWork} still at work; ${waiting} wait for the next run.`;
  return [counts, ...problems].join("\n");
}

export function run(argv = process.argv.slice(2), env = process.env): Promise<number> {
  return runCommand(USAGE, () => readOptions(argv, env), async (options) => {
    if (options.accessKey && options.secretKey) {
      console.log(report(await archivePages(options)));
    } else {
      console.warn("ARCHIVE_ORG_ACCESS_KEY and ARCHIVE_ORG_SECRET_KEY are required. Skipping the Internet Archive.");
    }
    return 0;
  });
}

if (isCommand(import.meta.url)) process.exitCode = await run();
