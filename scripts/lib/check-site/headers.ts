// The _headers file of a site. It tells hosts such as Cloudflare Pages and Netlify what to send with
// each file.

import type { Site } from "./site.ts";

export interface Rule {
  /** The paths that it is for. A "*" stands for any text, and ":name" for a part between two slashes. */
  path: string;
  /** The headers that it adds, by their names in small letters. One without a value is taken away. */
  headers: [name: string, value?: string][];
}

export function readRules(text: string): Rule[] {
  const rules: Rule[] = [];
  for (const line of text.split("\n").map((part) => part.trim())) {
    if (/^(?:\/|\w+:\/\/)/.test(line)) rules.push({ path: line, headers: [] });
    const [, removed, name = "", value] = /^(?:!\s*([\w-]+)|([\w-]+):\s*(.*))$/.exec(line) ?? [];
    if (removed) rules.at(-1)?.headers.push([removed.toLowerCase()]);
    else if (name) rules.at(-1)?.headers.push([name.toLowerCase(), value]);
  }
  return rules;
}

/** What the server sends as a header of the file at a path. The values of several rules come one after the other. */
export function headerAt(path: string, name: string, rules: Rule[]): string {
  let values: string[] = [];
  for (const { headers } of rules.filter((rule) => fits(rule.path, path))) {
    for (const [header, value] of headers) {
      if (header === name) values = value === undefined ? [] : [...values, value];
    }
  }
  return values.join(", ");
}

function fits(pattern: string, path: string): boolean {
  const parts = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*").replace(/:[a-z]\w*/gi, "[^/]+");
  return new RegExp(`^${parts}$`).test(path);
}

/** Reports a service worker that a server on the way to the readers can keep. They would get the next one late. */
export function checkWorker(rules: Rule[], { basePath, files, report }: Site): void {
  if (!files.exists("/sw.js")) return;
  const value = headerAt(`${basePath}sw.js`, "cache-control", rules);
  if (!/\b(?:s-maxage|max-age)=["']?0*[1-9]/i.test(value) || /\b(?:no-cache|no-store|private)\b/i.test(value)) return;
  report("_headers", `a cache can keep an old service worker, since sw.js gets "Cache-Control: ${value}"`);
}
