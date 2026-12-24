// Asks an archive that runs InvenioRDM, as Zenodo and Rogue Scholar do. Its requests are described on
// https://inveniordm.docs.cern.ch/reference/rest_api_index/

import { isRecord, records, text } from "../../assets/js/lib/json.ts";
import { readText } from "./response.ts";

export interface Archive {
  /** Its address, as in "https://zenodo.org". */
  service: string;
  timeoutMs: number;
  /** That of an account there. Without it, the archive shows only what everybody can see. */
  token?: string;
  /** The site that asks, so that the archive knows who it is. */
  siteUrl?: string;
}

/** An answer, or an object in one. */
export type Fields = Record<string, unknown>;

/** The answer to a search can have the whole text of each article in it. */
const MAX_BYTES = 50 * 1024 * 1024;
/** The longest time in seconds to wait when the archive has had too many requests. */
const MAX_WAIT = 60;

/** Sends a request with these fields or this file in it. The answer can have no fields. */
export async function ask(
  archive: Archive,
  method: string,
  path: string,
  content?: Fields | Fields[] | Uint8Array<ArrayBuffer>,
): Promise<Fields> {
  const { service, siteUrl, timeoutMs, token } = archive;
  const isFile = content instanceof Uint8Array;
  const send = (): Promise<Response> =>
    fetch(`${service}/api/${path}`, {
      method,
      headers: {
        Accept: "application/vnd.inveniordm.v1+json",
        "User-Agent": `hello-friend-ng-hz-dois/1.0${siteUrl ? ` (+${siteUrl})` : ""}`,
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(content && { "Content-Type": isFile ? "application/octet-stream" : "application/json" }),
      },
      body: isFile ? content : content && JSON.stringify(content),
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });

  let response = await send();
  const wait = response.status === 429 ? Number(response.headers.get("retry-after")) : 0;
  if (wait > 0 && wait <= MAX_WAIT) {
    await response.body?.cancel();
    await new Promise((resolve) => setTimeout(resolve, wait * 1000));
    response = await send();
  }

  const { text: json, complete } = await readText(response, MAX_BYTES);
  if (!response.ok) {
    const failure = `${nameOf(archive)} returned HTTP ${response.status}`;
    throw new Error([failure, reasonIn(json)].filter(Boolean).join(": "));
  }
  if (!complete) throw new Error(`the answer of ${nameOf(archive)} is too long`);
  const answer: unknown = json && JSON.parse(json);
  return isRecord(answer) ? answer : {};
}

/** What the archive finds under a path, such as "records". */
export async function search(archive: Archive, path: string, query: Record<string, string>): Promise<Fields[]> {
  const { hits } = await ask(archive, "GET", `${path}?${new URLSearchParams(query)}`);
  if (isRecord(hits) && Array.isArray(hits.hits)) return records(hits.hits);
  throw new Error(`the answer of ${nameOf(archive)} has no list in it`);
}

/** The archive as people know it, as in "zenodo.org". */
export function nameOf({ service }: Archive): string {
  return new URL(service).host;
}

/** The DOI of a record, or "". */
export function doiOf({ pids }: Fields): string {
  return isRecord(pids) && isRecord(pids.doi) ? text(pids.doi.identifier) : "";
}

/** What the archive does not accept in a record, or "". It can save a draft all the same. */
export function mistakesIn({ errors }: Fields): string {
  return records(errors)
    .map(({ field, messages }) => `${text(field)}: ${[messages].flat().map(text).join(" ")}`)
    .join("; ");
}

/** Why a request has failed. The answer can also be a page for people, which says nothing here. */
function reasonIn(json: string): string {
  try {
    const answer: unknown = JSON.parse(json);
    return isRecord(answer) ? mistakesIn(answer) || text(answer.message) : "";
  } catch {
    return "";
  }
}
