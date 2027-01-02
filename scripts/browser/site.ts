// The site that the browser tests open. SITE is a folder that Hugo wrote, or the address
// of a site that is online.

import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join } from "node:path";
import type { TestContext } from "node:test";

interface Server {
  origin: string;
  /** Whether other people can open it too. Closing it here changes nothing then. */
  isOnline: boolean;
  close(): void;
  /** Answers again after it was closed, at the same address. */
  reopen(): Promise<void>;
}

export interface Site extends Server {
  /** The index of the site, with the latest page first. */
  rows: Row[];
  /** The latest post that has this in its HTML, or "" when there is none. */
  postWith(part: RegExp): Promise<string>;
}

interface Row {
  title: string;
  link: string;
  section: string;
  contents: string;
}

/** What a build of the example site lacks. All tests but those for these things have to run on such a build. */
export const without = process.env.WITHOUT?.split(", ");

/** Skips a test on a site that does not have what it is about. */
export function skip(t: TestContext, missing: string): void {
  if (without) assert.ok(without.includes(missing), `This build has no ${missing}`);
  t.skip(`This site has no ${missing}`);
}

const CONTENT_TYPES: Record<string, string> = {
  ".css": "text/css",
  ".gz": "application/gzip",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".xml": "application/xml",
};

interface Api {
  path: string;
  send(request: Request): Promise<Response>;
}

async function answer(api: Api, request: IncomingMessage, response: ServerResponse): Promise<void> {
  const headers = new Headers();
  for (const [name, values] of Object.entries(request.headers)) {
    for (const value of [values ?? []].flat()) headers.append(name, value);
  }
  const parts: Buffer[] = [];
  for await (const chunk of request) parts.push(chunk);
  const url = new URL(request.url!, "http://" + request.headers.host);
  const reply = await api.send(new Request(url, {
    method: request.method,
    headers,
    body: parts.length ? new Uint8Array(Buffer.concat(parts)) : null,
  }));
  response.writeHead(reply.status, Object.fromEntries(reply.headers));
  response.end(Buffer.from(await reply.arrayBuffer()));
}

export async function openSite(api?: Api): Promise<Site> {
  const site = process.env.SITE ?? "exampleSite/public";
  const server = /^https?:/.test(site)
    ? { origin: new URL(site).origin, isOnline: true, close: () => {}, reopen: async () => {} }
    : await serve(site, api);
  const { origin } = server;
  const rows = (await (await fetch(`${origin}/index.json`)).json()) as Row[];
  return {
    ...server,
    rows,
    postWith: async (part) => {
      for (const { section, link } of rows) {
        if (section !== "posts") continue;
        const page = await fetch(new URL(link, origin));
        if (part.test(await page.text())) return link;
      }
      return "";
    },
  };
}

async function serve(site: string, api?: Api): Promise<Server> {
  const rules = readRules(site);
  const server = createServer((request, response) => {
    const url = request.url ?? "/";
    if (api && url === api.path) return void answer(api, request, response);
    const { pathname } = new URL(url, "http://localhost");
    const path = join(site, decodeURIComponent(pathname));
    const file = existsSync(path) && statSync(path).isDirectory() ? join(path, "index.html") : path;
    const isFound = existsSync(file);
    response.writeHead(isFound ? 200 : 404, {
      "Content-Type": CONTENT_TYPES[isFound ? extname(file) : ".html"] ?? "application/octet-stream",
      "Content-Security-Policy": policyFor(pathname, rules),
    });
    response.end(readFileSync(isFound ? file : join(site, "404.html")));
  });
  const listen = async (port: number): Promise<number> => {
    server.listen(port, "127.0.0.1");
    await once(server, "listening");
    return (server.address() as AddressInfo).port;
  };
  const port = await listen(0);
  return {
    origin: `http://127.0.0.1:${port}`,
    isOnline: false,
    close: () => {
      server.close();
      server.closeAllConnections();
    },
    reopen: async () => {
      if (!server.listening) await listen(port);
    },
  };
}

/** A rule of a _headers file. A star in its path is for any text. */
interface Rule {
  paths: RegExp;
  lines: string[];
}

function readRules(site: string): Rule[] {
  const file = join(site, "_headers");
  const rules: Rule[] = [];
  for (const line of existsSync(file) ? readFileSync(file, "utf8").split("\n") : []) {
    if (/^\s/.test(line)) rules.at(-1)?.lines.push(line.trim());
    else if (line.startsWith("/")) {
      const pattern = line.trim().replace(/[.+?()[\]{}|^$\\]/g, "\\$&").replace("*", ".*");
      rules.push({ paths: new RegExp(`^${pattern}$`), lines: [] });
    }
  }
  return rules;
}

/** The policy for a path, from all rules that fit it. One of them can take away ("! Name") what others have set. */
function policyFor(path: string, rules: Rule[]): string {
  let policies: string[] = [];
  for (const line of rules.filter(({ paths }) => paths.test(path)).flatMap(({ lines }) => lines)) {
    const [, isRemoved, policy] = /^(! )?Content-Security-Policy(?:: (.+))?$/i.exec(line) ?? [];
    if (isRemoved) policies = [];
    else if (policy) policies.push(policy);
  }
  return policies.join(", ");
}
