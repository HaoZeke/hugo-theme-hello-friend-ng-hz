// The site that the browser tests open. SITE is a folder that Hugo wrote, or the address
// of a site that is online.

import { once } from "node:events";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join } from "node:path";

export interface Site {
  origin: string;
  close(): void;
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
  if (/^https?:/.test(site)) return { origin: new URL(site).origin, close: () => {} };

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
