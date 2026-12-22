// Decodes the packed data files of a site. The format is schema/site_data.capnp.

import { Message, type Ptr } from "../../third-party/capnp/index.ts";
import {
  Organization_getCount,
  Organization_getForge,
  Organization_getHost,
  Organization_getName,
  Organization_getPrivateCount,
  Organization_getRepositories,
  Organization_getUrl,
  Page_getCategories,
  Page_getDate,
  Page_getIsoDate,
  Page_getLink,
  Page_getReadingTime,
  Page_getSection,
  Page_getSnippet,
  Page_getTags,
  Page_getTerms,
  Page_getTitle,
  Repository_getAccess,
  Repository_getName,
  Repository_getUrl,
  SearchIndex_getPages,
  SearchIndex_getRevision,
  SearchIndex_getSchemaVersion,
  SearchText_getBodies,
  SearchText_getRevision,
  SearchText_getSchemaVersion,
  Term_getKind,
  Term_getPath,
  Term_getTitle,
  WriteAccess_getOrganizations,
  WriteAccess_getSchemaVersion,
} from "../capnp/site_data.ts";
import type { SearchPage } from "./search-page.ts";
import { webUrl } from "./urls.ts";
import { type Organization, addressOn } from "./write-access.ts";

export const SCHEMA_VERSION = 1;

/** The largest decoded file that is written or read. */
export const MAX_BYTES = 32 * 1024 * 1024;

export interface PageList {
  /** The same in both files when they come from one build. */
  revision: string;
  pages: SearchPage[];
}

export interface PageText {
  revision: string;
  bodies: string[];
}

export function decodePageList(bytes: Uint8Array): PageList {
  const root = openMessage(bytes);
  requireVersion(SearchIndex_getSchemaVersion(root));
  return {
    revision: SearchIndex_getRevision(root),
    pages: structs(SearchIndex_getPages(root), toPage),
  };
}

export function decodePageText(bytes: Uint8Array): PageText {
  const root = openMessage(bytes);
  requireVersion(SearchText_getSchemaVersion(root));
  return {
    revision: SearchText_getRevision(root),
    bodies: texts(SearchText_getBodies(root)),
  };
}

export function decodeWriteAccess(bytes: Uint8Array): Organization[] {
  const root = openMessage(bytes);
  requireVersion(WriteAccess_getSchemaVersion(root));
  return structs(WriteAccess_getOrganizations(root), toOrganization);
}

function openMessage(bytes: Uint8Array): Ptr {
  if (bytes.length > MAX_BYTES) throw new Error("The file is too large");
  const message = Message.viewFlat(bytes, {
    maxSegments: 1,
    depthLimit: 8,
    // Reading everything once costs the size in words. This allows twice that, so
    // a damaged file whose lists overlap runs out instead of growing.
    traversalWords: bytes.length / 4,
  });
  const headerBytes = 8;
  if (bytes.length !== headerBytes + message.segWords(0) * 8) {
    throw new Error("The file is cut short or has extra bytes");
  }
  return message.root("struct");
}

function requireVersion(version: number): void {
  if (version !== SCHEMA_VERSION) throw new Error(`Unknown format version ${version}`);
}

function toPage(page: Ptr): SearchPage {
  return {
    title: Page_getTitle(page),
    link: Page_getLink(page),
    section: Page_getSection(page),
    snippet: Page_getSnippet(page),
    contents: "",
    date: Page_getDate(page),
    isoDate: Page_getIsoDate(page),
    readingTime: Page_getReadingTime(page),
    tags: texts(Page_getTags(page)),
    categories: texts(Page_getCategories(page)),
    terms: structs(Page_getTerms(page), (term) => ({
      kind: Term_getKind(term),
      title: Term_getTitle(term),
      path: Term_getPath(term),
    })),
  };
}

function toOrganization(organization: Ptr): Organization {
  const name = Organization_getName(organization);
  const host = Organization_getHost(organization);
  return {
    name,
    forge: Organization_getForge(organization),
    host,
    url: webUrl(Organization_getUrl(organization)) || addressOn(host, name),
    count: Organization_getCount(organization),
    privateCount: Organization_getPrivateCount(organization),
    repositories: structs(Organization_getRepositories(organization), (repo) => {
      const repoName = Repository_getName(repo);
      return {
        name: repoName,
        access: Repository_getAccess(repo),
        url: webUrl(Repository_getUrl(repo)) || addressOn(host, name, repoName),
      };
    }),
  };
}

function structs<T>(list: Ptr, read: (struct: Ptr) => T): T[] {
  return items(list, (from, at) => read(from.listGetStruct(at)));
}

function texts(list: Ptr): string[] {
  return items(list, (from, at) => from.listGetText(at));
}

function items<T>(list: Ptr, read: (list: Ptr, at: number) => T): T[] {
  return Array.from({ length: list.listLen() }, (_, at) => read(list, at));
}
