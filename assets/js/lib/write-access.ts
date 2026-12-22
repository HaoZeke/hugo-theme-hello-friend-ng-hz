// The repositories that the author of a site can write to, by organization. A site
// publishes the names of the public ones, and only the number of the private ones.

import { isRecord, records, text } from "./json.ts";
import { requireSameOriginUrl, webUrl } from "./urls.ts";

export interface Repository {
  name: string;
  /** What the author can do there, such as "write" or "admin". */
  access: string;
  url: string;
}

export interface Organization {
  name: string;
  /** The ID of the forge that hosts it, such as "github". */
  forge: string;
  /** Where that forge is, such as "github.com". */
  host: string;
  url: string;
  /** Public and private repositories together. */
  count: number;
  privateCount: number;
  /** The public ones. */
  repositories: Repository[];
}

export async function fetchWriteAccess(source: string): Promise<Organization[]> {
  const response = await fetch(requireSameOriginUrl(source));
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return organizationsFromJson(await response.json());
}

/** Reads the list that a site wrote. In its first form it had no forges, and was about GitHub. */
export function organizationsFromJson(data: unknown): Organization[] {
  if (!isRecord(data)) throw new Error("not a list of organizations");
  const forges = data.forges ?? [{ id: "github", host: "github.com", orgs: data.orgs }];
  return records(forges).flatMap((forge) => records(forge.orgs).map((org) => toOrganization(org, forge)));
}

type Fields = Record<string, unknown>;

function toOrganization(org: Fields, forge: Fields): Organization {
  const name = text(org.org);
  const url = webUrl(org.url);
  // Some lists give the host as an address, or only that of the organization.
  const host = (text(forge.host) || text(org.host)).replace(/^https?:\/\/|\/+$/gi, "") || (url && new URL(url).host);
  const repositories = records(org.repos)
    .filter((repo) => !repo.private)
    .map((repo) => {
      const fullName = text(repo.full_name);
      return {
        name: text(repo.name) || fullName,
        access: text(repo.access) || "write",
        url: webUrl(repo.url) || addressOn(host, fullName),
      };
    });
  const privateCount = Number(org.private_count) || 0;
  return {
    name,
    forge: text(forge.id),
    host,
    url: url || addressOn(host, name),
    count: Number(org.count) || repositories.length + privateCount,
    privateCount,
    repositories,
  };
}

function addressOn(host: string, path: string): string {
  return host && path ? webUrl(`https://${host}/${path}`) : "";
}
