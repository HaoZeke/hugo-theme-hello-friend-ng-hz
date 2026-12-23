// The site that the browser tests open. SITE is a folder that Hugo wrote, or the address
// of a site that is online.

import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join } from "node:path";
import type { TestContext } from "node:test";

interface Server {
  origin: string;
  close(): void;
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

/** What a build of the example site lacks. All tests but the one for that have to run on such a build. */
export const without = process.env.WITHOUT;

/** Skips a test on a site that does not have what it is about. */
export function skip(t: TestContext, missing: string): void {
  if (without !== undefined) assert.equal(missing, without);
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
};

// For a site without a _headers file. Scripts have to be files, as the theme promises.
const STRICT_POLICY =
  "default-src 'self' https:; script-src 'self' https: 'wasm-unsafe-eval'; " +
  "style-src 'self' https: 'unsafe-inline'; img-src 'self' https: data:; object-src 'none'";

export async function openSite(): Promise<Site> {
  const site = process.env.SITE ?? "exampleSite/public";
  const isOnline = /^https?:/.test(site);
  const { origin, close } = isOnline ? { origin: new URL(site).origin, close: () => {} } : await serve(site);
  const rows = (await (await fetch(`${origin}/index.json`)).json()) as Row[];
  return {
    origin,
    rows,
    postWith: async (part) => {
      for (const { section, link } of rows) {
        if (section !== "posts") continue;
        const page = await fetch(new URL(link, origin));
        if (part.test(await page.text())) return link;
      }
      return "";
    },
    close,
  };
}

async function serve(site: string): Promise<Server> {
  const policy = policyOf(site);
  const server = createServer(({ url = "/" }, response) => {
    const path = join(site, decodeURIComponent(new URL(url, "http://localhost").pathname));
    const file = existsSync(path) && statSync(path).isDirectory() ? join(path, "index.html") : path;
    const isFound = existsSync(file);
    response.writeHead(isFound ? 200 : 404, {
      "Content-Type": CONTENT_TYPES[isFound ? extname(file) : ".html"] ?? "application/octet-stream",
      "Content-Security-Policy": policy,
    });
    response.end(readFileSync(isFound ? file : join(site, "404.html")));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${port}`,
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}

/** The policy that the _headers file of a site sets for all of its pages. */
function policyOf(site: string): string {
  const file = join(site, "_headers");
  const rules = existsSync(file) ? readFileSync(file, "utf8") : "";
  return /^\/\*\n(?:[ \t].*\n)*?[ \t]+Content-Security-Policy: (.+)$/m.exec(rules)?.[1] ?? STRICT_POLICY;
}
