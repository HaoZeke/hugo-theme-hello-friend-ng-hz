// Encodes the packed data files of a site. The format is schema/site_data.capnp, and the
// browser reads them with assets/js/lib/site-data.ts.

import {
  Organization_initRepositories,
  Organization_setCount,
  Organization_setForge,
  Organization_setHost,
  Organization_setName,
  Organization_setPrivateCount,
  Organization_setUrl,
  Page_initTerms,
  Page_setDate,
  Page_setIsoDate,
  Page_setLink,
  Page_setReadingTime,
  Page_setSection,
  Page_setSnippet,
  Page_setTitle,
  Repository_setAccess,
  Repository_setName,
  Repository_setUrl,
  SEARCH_INDEX_DWORDS,
  SEARCH_INDEX_PWORDS,
  SEARCH_TEXT_DWORDS,
  SEARCH_TEXT_PWORDS,
  SearchIndex_initPages,
  SearchIndex_setRevision,
  SearchIndex_setSchemaVersion,
  SearchText_setRevision,
  SearchText_setSchemaVersion,
  Term_setKind,
  Term_setPath,
  Term_setTitle,
  WRITE_ACCESS_DWORDS,
  WRITE_ACCESS_PWORDS,
  WriteAccess_initOrganizations,
  WriteAccess_setSchemaVersion,
} from "../../assets/js/capnp/site_data.ts";
import { type PageList, type PageText, SCHEMA_VERSION } from "../../assets/js/lib/site-data.ts";
import { type Organization, addressOn } from "../../assets/js/lib/write-access.ts";
import { MessageBuilder, StructBuilder } from "../../assets/third-party/capnp/index.ts";

// The bindings have no function that starts a List(Text), so these name its pointer.
const PAGE_TAGS = 6;
const PAGE_CATEGORIES = 7;
const SEARCH_TEXT_BODIES = 1;

/** Encodes the pages. Their text is not part of this file. */
export function encodePageList({ revision, pages }: PageList): Uint8Array {
  const builder = new MessageBuilder({ forceSingle: true });
  const root = builder.initRoot(SEARCH_INDEX_DWORDS, SEARCH_INDEX_PWORDS);
  SearchIndex_setSchemaVersion(root, SCHEMA_VERSION);
  SearchIndex_setRevision(root, revision);
  fillStructs(SearchIndex_initPages(root, pages.length), pages, (slot, page) => {
    Page_setTitle(slot, page.title);
    Page_setLink(slot, page.link);
    Page_setSection(slot, page.section);
    Page_setSnippet(slot, page.snippet);
    Page_setDate(slot, page.date);
    Page_setIsoDate(slot, page.isoDate);
    Page_setReadingTime(slot, page.readingTime);
    setTexts(builder, slot, PAGE_TAGS, page.tags);
    setTexts(builder, slot, PAGE_CATEGORIES, page.categories);
    fillStructs(Page_initTerms(slot, page.terms.length), page.terms, (termSlot, term) => {
      Term_setKind(termSlot, term.kind);
      Term_setTitle(termSlot, term.title);
      Term_setPath(termSlot, term.path);
    });
  });
  return builder.toFlat();
}

/** Encodes the text of the pages, in the order of the pages. */
export function encodePageText({ revision, bodies }: PageText): Uint8Array {
  const builder = new MessageBuilder({ forceSingle: true });
  const root = builder.initRoot(SEARCH_TEXT_DWORDS, SEARCH_TEXT_PWORDS);
  SearchText_setSchemaVersion(root, SCHEMA_VERSION);
  SearchText_setRevision(root, revision);
  setTexts(builder, root, SEARCH_TEXT_BODIES, bodies);
  return builder.toFlat();
}

/** Encodes the repositories with write access. An address that follows from the names is left out. */
export function encodeWriteAccess(organizations: Organization[]): Uint8Array {
  const builder = new MessageBuilder({ forceSingle: true });
  const root = builder.initRoot(WRITE_ACCESS_DWORDS, WRITE_ACCESS_PWORDS);
  WriteAccess_setSchemaVersion(root, SCHEMA_VERSION);
  fillStructs(WriteAccess_initOrganizations(root, organizations.length), organizations, (slot, organization) => {
    const { name, host, url, repositories } = organization;
    Organization_setName(slot, name);
    Organization_setForge(slot, organization.forge);
    Organization_setHost(slot, host);
    if (url !== addressOn(host, name)) Organization_setUrl(slot, url);
    Organization_setCount(slot, organization.count);
    Organization_setPrivateCount(slot, organization.privateCount);
    fillStructs(Organization_initRepositories(slot, repositories.length), repositories, (repoSlot, repo) => {
      Repository_setName(repoSlot, repo.name);
      Repository_setAccess(repoSlot, repo.access);
      if (repo.url !== addressOn(host, name, repo.name)) Repository_setUrl(repoSlot, repo.url);
    });
  });
  return builder.toFlat();
}

/** Writes one struct of a list for every value, starting at the first struct. */
function fillStructs<T>(first: StructBuilder, values: T[], write: (slot: StructBuilder, value: T) => void): void {
  let slot = first;
  for (const value of values) {
    write(slot, value);
    slot = slot.nextElement();
  }
}

function setTexts(builder: MessageBuilder, struct: StructBuilder, pointer: number, texts: string[]): void {
  const start = struct.initPointerList(pointer, texts.length);
  const slots = new StructBuilder(builder, start.seg, start.word, 0, texts.length);
  for (const [at, text] of texts.entries()) slots.setText(at, text);
}
