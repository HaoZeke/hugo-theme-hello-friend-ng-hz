#!/usr/bin/env node
// Tells the hub of a site which of its feeds have changed. The hub passes this on, so that readers get a
// new article at once: https://www.w3.org/TR/websub/

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { isRecord, records, text } from "../assets/js/lib/json.ts";
import { isCommand, messageOf, runCommand, wholeNumber } from "./lib/command.ts";
import { readEntries, writeEntries } from "./lib/data-file.ts";
import { filesIn } from "./lib/files.ts";
import { tagsIn } from "./lib/html-tags.ts";
import { readText } from "./lib/response.ts";

const USAGE = `Usage: node scripts/notify-hub.ts [options]

Tell the WebSub hub of a site which of its feeds are new or have changed since the
last run. Run it after a deployment, because the hub reads these feeds at once. The
feeds in the output directory name the hub, when the site has params.webSubHub.

Options:
  --public-dir <dir>       Built Hugo output directory (default: public)
  --log <file>             The feeds that the hub knows about. Keep this file between runs
                           (default: .notified_feeds.json)
  --timeout-ms <n>         Per-request network timeout in milliseconds (default: 30000)
  --dry-run                List the feeds without telling the hub or updating the log
  -h, --help               Show this help message`;

/** A request can name as many feeds as this. It is the number of the clients that Google has written for its hub. */
const PER_REQUEST = 100;
/** When a hub refuses something, the start of its answer says why. */
const MAX_BYTES = 1000;

interface Feed {
  address: string;
  hubs: string[];
  /** Differs between two versions of the feed. */
  version: string;
}

type Options = NonNullable<ReturnType<typeof readOptions>>;

export function readOptions(argv: string[]) {
  const { values } = parseArgs({
    args: argv,
    options: {
      "public-dir": { type: "string", default: "public" },
      log: { type: "string", default: ".notified_feeds.json" },
      "timeout-ms": { type: "string", default: "30000" },
      "dry-run": { type: "boolean", default: false },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return undefined;

  const publicDir = values["public-dir"].trim();
  const logFile = values.log.trim();
  if (!publicDir) throw new Error("--public-dir must not be empty");
  if (!logFile) throw new Error("--log must not be empty");
  return {
    publicDir,
    logFile,
    timeoutMs: wholeNumber("--timeout-ms", values["timeout-ms"], 100),
    dryRun: values["dry-run"],
  };
}

/** Does the work of the command, and returns its exit code. */
async function notifyHubs({ publicDir, logFile, timeoutMs, dryRun }: Options): Promise<number> {
  const feeds = feedsIn(publicDir);
  const known = readEntries(logFile);
  const changed = feeds.filter(({ address, version }) => known.get(address) !== version);
  console.log(`${feeds.length} feed(s) name a hub, ${changed.length} of them are new or have changed.`);
  if (dryRun) {
    for (const { address } of changed) console.log(address);
    return 0;
  }
  if (!feeds.length) return 0;

  // When the log cannot be there, this fails before the hub hears of anything.
  mkdirSync(dirname(logFile), { recursive: true });
  const refused = new Set<string>();
  for (const hub of new Set(changed.flatMap(({ hubs }) => hubs))) {
    const addresses = changed.filter(({ hubs }) => hubs.includes(hub)).map(({ address }) => address);
    for (let start = 0; start < addresses.length; start += PER_REQUEST) {
      const part = addresses.slice(start, start + PER_REQUEST);
      try {
        await publish(hub, part, timeoutMs);
        console.log(`${hub} took ${part.length} feed(s).`);
      } catch (error) {
        console.error(`${hub} did not take ${part.length} feed(s): ${messageOf(error)}`);
        for (const address of part) refused.add(address);
      }
    }
  }
  // The next run tells the hub again about a feed that is not in the log.
  const taken = feeds.filter(({ address }) => !refused.has(address));
  writeEntries(logFile, new Map(taken.map(({ address, version }) => [address, version])));
  return refused.size ? 1 : 0;
}

/** The feeds of a built site that name a hub. */
function feedsIn(publicDir: string): Feed[] {
  const read = (path: string): string => readFileSync(path, "utf8");
  return [
    ...filesIn(publicDir, ".xml").map((path) => feedIn(read(path), linksIn)),
    ...filesIn(publicDir, ".json").map((path) => feedIn(read(path), fieldsIn)),
  ].filter(({ address, hubs }) => address && hubs.length);
}

type Links = Pick<Feed, "address" | "hubs">;

function feedIn(file: string, read: (file: string) => Links): Feed {
  return { ...read(file), version: createHash("sha256").update(file).digest("hex") };
}

/** What an RSS or Atom feed says about itself. Its entries can quote a link that says nothing about it. */
function linksIn(xml: string): Links {
  const [channel = ""] = xml.split(/<(?:item|entry)\b/, 1);
  const linked = (relation: string): string[] =>
    tagsIn(channel)
      .filter(({ name, attributes }) => (name === "atom:link" || name === "link") && attributes.get("rel") === relation)
      .map(({ attributes }) => attributes.get("href") ?? "");
  return { address: linked("self")[0] ?? "", hubs: linked("hub") };
}

/** What a JSON feed says about itself. Each of them names the version of its format. */
function fieldsIn(json: string): Links {
  const feed: unknown = json.includes("https://jsonfeed.org/version/") ? JSON.parse(json) : undefined;
  if (!isRecord(feed)) return { address: "", hubs: [] };
  const hubs = records(feed.hubs).filter(({ type }) => type === "WebSub");
  return { address: text(feed.feed_url), hubs: hubs.map(({ url }) => text(url)) };
}

/** Tells a hub that these feeds have changed. */
async function publish(hub: string, addresses: string[], timeoutMs: number): Promise<void> {
  const response = await fetch(hub, {
    method: "POST",
    headers: { "User-Agent": "hello-friend-ng-hz-hub/1.0" },
    body: new URLSearchParams([["hub.mode", "publish"], ...addresses.map((address) => ["hub.url", address])]),
    redirect: "error",
    signal: AbortSignal.timeout(timeoutMs),
  });
  const { text: answer } = await readText(response, MAX_BYTES);
  if (!response.ok) throw new Error([`HTTP ${response.status}`, answer.trim()].filter(Boolean).join(": "));
}

export function run(argv = process.argv.slice(2)): Promise<number> {
  return runCommand(USAGE, () => readOptions(argv), notifyHubs);
}

if (isCommand(import.meta.url)) process.exitCode = await run();
