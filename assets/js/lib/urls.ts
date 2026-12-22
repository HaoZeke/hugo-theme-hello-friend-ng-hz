// Addresses that come from data attributes, a search index or a hosted service.
// Every helper returns one that is safe to fetch or link to, or nothing.

const CONTROL_OR_BACKSLASH = /[\x00-\x1f\x7f\\]/;

function parse(value: unknown, base?: string): URL | null {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw || raw.startsWith("//") || CONTROL_OR_BACKSLASH.test(raw)) return null;
  try {
    const url = new URL(raw, base);
    return /^https?:$/.test(url.protocol) && url.hostname && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

/** The address of any website, or "". A relative one needs a base. */
export function webUrl(value: unknown, base?: string): string {
  return parse(value, base)?.href ?? "";
}

/** The origin of a service that is reached over HTTPS, or "". */
export function httpsOrigin(value: unknown): string {
  const url = parse(value);
  return url?.protocol === "https:" ? url.origin : "";
}

/** The full address when it is on this site, otherwise "". */
export function sameOriginUrl(value: unknown): string {
  const url = parse(value, location.origin);
  return url?.origin === location.origin ? url.href : "";
}

/** The same, for an address that nothing works without. */
export function requireSameOriginUrl(value: unknown): string {
  const url = sameOriginUrl(value);
  if (!url) throw new Error(`Not an address on this site: ${String(value)}`);
  return url;
}

/** The address of the search page with a query filled in, or "" when the page is not on this site. */
export function searchPageUrl(page: unknown, query: string): string {
  const address = sameOriginUrl(page);
  if (!address || !query) return address;
  const url = new URL(address);
  url.searchParams.set("q", query);
  return url.href;
}

/** A script or stylesheet on this site, or on another host over HTTPS. */
export function assetUrl(value: unknown): URL | null {
  const url = parse(value, location.origin);
  return url && (url.origin === location.origin || url.protocol === "https:") ? url : null;
}

/** This origin, and the one the site is published at, which differs on a preview or a mirror. */
export function trustedOrigins(siteOrigin: unknown): ReadonlySet<string> {
  const site = parse(siteOrigin);
  return new Set(site ? [location.origin, site.origin] : [location.origin]);
}

/** A link from a hosted service, moved to this origin. Null when it points anywhere else. */
export function localizedUrl(value: unknown, origins: ReadonlySet<string>): URL | null {
  const url = parse(value, location.href);
  if (!url || !origins.has(url.origin)) return null;
  // Set part by part: resolved as one string, a path of "//host/x" would name a host.
  const local = new URL(location.origin);
  local.pathname = url.pathname;
  local.search = url.search;
  local.hash = url.hash;
  return local;
}

/** An address below that of a service, which can have a path itself. Null when it is not on HTTPS. */
export function serviceUrl(service: unknown, path: string): URL | null {
  const url = parse(service);
  if (url?.protocol !== "https:") return null;
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/${path}`;
  url.search = "";
  url.hash = "";
  return url;
}

/** The ID that a service has given a site, or "". Nothing in it has a meaning in an address. */
export function serviceId(value: unknown): string {
  const id = typeof value === "string" ? value.trim() : "";
  return /^\w[\w.~-]{0,127}$/.test(id) ? id : "";
}
