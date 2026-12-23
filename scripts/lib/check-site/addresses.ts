// Where links lead. A site can be in a folder of its server, which is its base path. The checks
// name a page by its path below that folder, so https://example.org/blog/posts/a/ is "/posts/a/".

import { type Element, attribute } from "../elements.ts";
import type { Site } from "./site.ts";

/** The path of a page or a file, or null when it is not on this site. */
export type Target = string | null;

/** The address that a link on the page at `from` leads to, or null when it is not an address. */
export function follow(href: string, from: string, { home }: Site): URL | null {
  const page = URL.parse(from.replace(/^\/+/, ""), home);
  return page && URL.parse(href, page);
}

/** The page or file that a link on the page at `from` leads to. */
export function targetOf(link: Element | undefined, from: string, site: Site): Target {
  return linkedPath(link && attribute(link, "href"), from, site);
}

export function linkedPath(href: string | undefined, from: string, site: Site): Target {
  return href ? ownPath(follow(href, from, site), site) : null;
}

export function ownPath(url: URL | null, { basePath, home }: Site): Target {
  return url?.origin === home.origin ? pathBelow(basePath, url) : null;
}

/** Whether an address is on the server of this site. With http: it is as well, but not with another port. */
export function isOnServer(url: URL, { home }: Site): boolean {
  return isWebAddress(url) && url.host === home.host;
}

/** The path of an address below a folder of its server, or null when it is not in there. */
export function pathBelow(folder: string, url: URL): Target {
  const path = serverPath(url);
  if (path === null || folder === "/") return path;
  if (`${path}/` === folder) return "/";
  return path.startsWith(folder) ? path.slice(folder.length - 1) : null;
}

/** The path of an address on its server, or null when it is malformed or could lead out of the site. */
export function serverPath(url: URL): string | null {
  const path = decode(url.pathname);
  const isSafe = path !== null && !path.split("/").includes("..") && !/[\0\\]/.test(path);
  return isSafe ? path : null;
}

/** The text in a part of an address, or null when it is malformed. */
export function decode(part: string): string | null {
  try {
    return decodeURIComponent(part);
  } catch {
    return null;
  }
}

/** The path of a page without the folder of its language: "/posts/a/" for "/en/posts/a/". */
export function withoutLanguage(path: string, prefix: string): string {
  return path.startsWith(`${prefix}/`) ? path.slice(prefix.length) : path;
}

export function isWebAddress(url: URL | null): boolean {
  return url?.protocol === "https:" || url?.protocol === "http:";
}
