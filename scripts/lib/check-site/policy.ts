// The content security policy that a _headers file sends with every page. A browser leaves out
// what the policy does not allow, and the page itself shows no error.

import { type Element, valuesOf, withTag } from "../elements.ts";
import { follow, isWebAddress } from "./addresses.ts";
import { type Load, loadsOf } from "./loads.ts";
import type { Site } from "./site.ts";

/** The sources that each directive allows. */
export type Policy = Map<string, string[]>;

const HEADER = "content-security-policy:";

/** What decides when a policy does not have a directive. For the others this is default-src. */
const STAND_INS: Record<string, string[]> = {
  "form-action": [],
  "frame-src": ["child-src", "default-src"],
  "worker-src": ["child-src", "script-src", "default-src"],
};

/** Reads the policy for all pages, from the rule with the path that fits every address. */
export function readPolicy(headers: string): Policy {
  const policy: Policy = new Map();
  let path = "";
  for (const line of headers.split("\n").map((text) => text.trim())) {
    if (/^(?:\/|\w+:\/\/)/.test(line)) path = line;
    if (path !== "/*" || !line.toLowerCase().startsWith(HEADER)) continue;
    for (const part of line.slice(HEADER.length).split(";")) {
      const [name = "", ...sources] = part.trim().split(/\s+/);
      // The first one counts when a policy has a directive twice.
      if (name && !policy.has(name.toLowerCase())) policy.set(name.toLowerCase(), sources);
    }
  }
  return policy;
}

/** Reports what the policy keeps from the page at a path. Code inside of the page is reported in any case. */
export function checkPolicy(elements: Element[], path: string, site: Site): void {
  const forms = valuesOf(withTag(elements, "form"), "action");
  const targets = forms.map((address): Load => ({ address, directive: "form-action" }));
  for (const { address, directive } of [...loadsOf(elements), ...targets]) {
    const url = follow(address, path, site);
    if (!url || !/^(?:https?|data|blob):$/.test(url.protocol)) continue;
    const sources = sourcesOf(directive, site.policy);
    if (!sources || sources.some((source) => allows(source, url, site.home))) continue;
    site.report(path, `${directive} blocks ${address.length > 100 ? `${address.slice(0, 100)}…` : address}`);
  }
}

/** What a directive allows, or undefined when it has no limits. */
function sourcesOf(directive: string, policy: Policy): string[] | undefined {
  const names = [`${directive}-elem`, directive, ...(STAND_INS[directive] ?? ["default-src"])];
  return names.map((name) => policy.get(name)).find(Boolean);
}

/** Whether a source allows an address. This compares schemes and hosts, and not the path that a source can have. */
function allows(source: string, url: URL, home: URL): boolean {
  if (source === "'self'") return url.origin === home.origin;
  // A nonce or a hash is about the element, and its address can be any.
  if (source.startsWith("'")) return /^'(?:nonce-|sha\d|strict-dynamic)/.test(source);
  if (source.endsWith(":")) return url.protocol === source || (source === "http:" && url.protocol === "https:");
  if (!isWebAddress(url)) return false;
  const allowed = URL.parse(source.includes("://") ? source : `${home.protocol}//${source}`);
  // A source for all ports of a host cannot be read like this, and is not worth a wrong report.
  if (!allowed) return true;
  // An address with https: is fine when the source has http:, but not the other way round.
  if (url.protocol !== allowed.protocol && url.protocol !== "https:") return false;
  const { host } = allowed;
  return host === "*" || host === url.host || (host.startsWith("*.") && url.host.endsWith(host.slice(1)));
}
