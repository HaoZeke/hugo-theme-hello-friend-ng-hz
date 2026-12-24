#!/usr/bin/env node
// Puts articles of a built site into an archive such as Zenodo, which keeps a copy of each and registers
// a DOI for it.

import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import { isRecord, records, text } from "../assets/js/lib/json.ts";
import { isCommand, messageOf, runCommand, siteAddress, trimSlashes, wholeNumber } from "./lib/command.ts";
import { attribute, elementsIn, valuesOf, withClass, withTag } from "./lib/elements.ts";
import { type Parser, loadParser } from "./lib/html.ts";
import { type Archive, type Fields, ask, doiOf, mistakesIn, nameOf, search } from "./lib/invenio.ts";
import { blogPostings } from "./lib/json-ld.ts";

const USAGE = `Usage: node scripts/register-dois.ts [options] <page>...

Put articles of a built site into an archive that runs InvenioRDM, such as Zenodo. It
keeps the PDF and the Markdown copy of each article, and registers a DOI for it. A
page is given by its path, e.g. posts/ice.

Without --publish, the articles become drafts, which only you can see. Nobody can take
back what is published. A draft that is there already is published as it is, and an
article that is published already stays as it is.

The command reads a token of your account there from the environment, as INVENIO_TOKEN.

Options:
  --service <url>          Address of the archive, e.g. https://zenodo.org
  --type <id>              What the archive calls such a text, e.g. publication-other
  --public-dir <dir>       Built Hugo output directory (default: public)
  --publish                Publish the articles
  --timeout-ms <n>         Per-request network timeout in milliseconds (default: 60000)
  -h, --help               Show this help message`;

interface Article {
  page: string;
  address: string;
  /** The DOI that the page shows already, or "". */
  doi: string;
  /** Its language, as in "en", or "". */
  language: string;
  metadata: Fields;
  /** Its copies, by the names that they get in the archive. */
  files: Map<string, string>;
}

type Options = NonNullable<ReturnType<typeof readOptions>>;

export function readOptions(argv: string[], env: NodeJS.ProcessEnv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      service: { type: "string", default: "" },
      type: { type: "string", default: "" },
      "public-dir": { type: "string", default: "public" },
      publish: { type: "boolean", default: false },
      "timeout-ms": { type: "string", default: "60000" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return undefined;

  const service = values.service.trim();
  const type = values.type.trim();
  const publicDir = values["public-dir"].trim();
  const token = env.INVENIO_TOKEN?.trim();
  const pages = [...new Set(positionals.map(trimSlashes).filter(Boolean))];
  if (!service.startsWith("https://")) throw new Error("--service must be an address with https://");
  if (!type) throw new Error("--type is required.");
  if (!publicDir) throw new Error("--public-dir must not be empty");
  if (!token) throw new Error("INVENIO_TOKEN is required.");
  if (!pages.length) throw new Error("Name at least one page.");
  return {
    service: siteAddress(service, "--service"),
    type,
    publicDir,
    publish: values.publish,
    timeoutMs: wholeNumber("--timeout-ms", values["timeout-ms"], 100),
    token,
    pages,
  };
}

/** Does the work of the command, and returns its exit code. */
async function registerDois(options: Options): Promise<number> {
  const parser = await loadParser();
  try {
    // A page that cannot go in stops the command before the archive gets anything.
    const articles: Article[] = [];
    for (const page of options.pages) articles.push(await forPage(page, () => articleOn(page, options, parser)));
    for (const article of articles) {
      const outcome = await forPage(article.page, () => register(article, options));
      console.log(`${article.page}: ${outcome}`);
    }
    return 0;
  } catch (error) {
    console.error(messageOf(error));
    return 1;
  }
}

/** Does a part of the work. When that fails, the error names the page. */
async function forPage<Result>(page: string, work: () => Result | Promise<Result>): Promise<Result> {
  try {
    return await work();
  } catch (error) {
    throw new Error(`${page}: ${messageOf(error)}`, { cause: error });
  }
}

/** The article on a page, with what the archive wants to know about it. */
function articleOn(page: string, { publicDir, type }: Options, parser: Parser): Article {
  const path = join(publicDir, page.endsWith(".html") ? page : `${page}/index.html`);
  const elements = elementsIn(parser.parse(readFileSync(path, "utf8")));
  const [posting] = blogPostings(elements, () => {
    throw new Error("its JSON-LD is invalid");
  });
  if (!posting) throw new Error("it is no article");
  const license = licenseAt(text(posting.license));
  if (!license) throw new Error("its license is not one of Creative Commons");

  const address = text(posting.url);
  const name = basename(new URL(address).pathname, ".html");
  const files = new Map<string, string>();
  for (const pdf of valuesOf(withClass(elements, "pdf-export"), "data-pdf-slug")) {
    files.set(`${name}.pdf`, join(publicDir, "pdf", `${pdf}-light.pdf`));
  }
  files.set(`${name}.md`, path.replace(/\.html$/, ".md"));
  for (const [copy, file] of files) if (!existsSync(file)) files.delete(copy);
  if (!files.size) throw new Error("it has neither a PDF nor a copy in Markdown");

  const property = (key: string): string[] =>
    valuesOf(withTag(elements, "meta").filter((meta) => attribute(meta, "property") === key), "content");
  // Search engines get only the start of a long title or description.
  const [title = text(posting.headline)] = property("og:title");
  const [description = text(posting.description)] = property("og:description");
  return {
    page,
    address,
    doi: isRecord(posting.identifier) ? text(posting.identifier.value).replace(/^doi:/, "") : "",
    language: text(posting.inLanguage).replace(/[-_].*/, "").toLowerCase(),
    metadata: {
      resource_type: { id: type },
      title,
      creators: records(posting.author).map(creatorOf),
      publication_date: text(posting.datePublished).slice(0, 10),
      publisher: property("og:site_name")[0],
      description: description ? htmlOf(description) : undefined,
      subjects: property("article:tag").map((subject) => ({ subject })),
      identifiers: [{ scheme: "url", identifier: address }],
      rights: [{ id: license }],
    },
    files,
  };
}

/** A description as HTML. A sentence that the theme has cut off stays out, unless there is no other. */
function htmlOf(words: string): string {
  const whole = words.replace(/^(.*[.!?]["'\p{Pe}\p{Pf}]*)\s(?:\P{Ll}.*\s)?\u2026$/su, "$1");
  return `<p>${whole.replaceAll("&", "&amp;").replaceAll("<", "&lt;")}</p>`;
}

/** What the archive calls a license, as in "cc-by-4.0", or "" when it is not one of Creative Commons. */
function licenseAt(address: string): string {
  const [, terms, version] = /^https:\/\/creativecommons\.org\/[a-z]+\/([a-z-]+)\/([\d.]+)\//.exec(address) ?? [];
  if (!terms) return "";
  return `${terms === "zero" ? "cc0" : `cc-${terms}`}-${version}`;
}

/** An author as the archive wants it. The last word of a name counts as the family name. */
function creatorOf({ name, identifier, affiliation }: Fields): Fields {
  const words = text(name).split(/\s+/);
  const orcid = text(identifier).split("https://orcid.org/")[1];
  return {
    person_or_org: {
      type: "personal",
      family_name: words.pop(),
      given_name: words.join(" ") || undefined,
      identifiers: orcid ? [{ scheme: "orcid", identifier: orcid }] : [],
    },
    affiliations: records(affiliation).map((organization) => {
      const id = text(organization["@id"]).split("https://ror.org/")[1];
      return { ...(id && { id }), name: text(organization.name) };
    }),
  };
}

/** Puts an article into the archive, and says what is there now. */
async function register(article: Article, options: Options): Promise<string> {
  const { address, doi } = article;
  if (doi) return `has the DOI ${doi} already`;
  // Somebody can have given the address without the slash at its end.
  const q = `metadata.identifiers.identifier:("${address}" OR "${address.replace(/\/$/, "")}")`;
  const known = await search(options, "user/records", { q });
  const published = known.find((record) => record.is_published);
  if (published) return `published already, as ${doiOf(published)}`;
  const draft = known[0] ?? (await draftOf(article, options));
  if (!options.publish) return `draft at ${linkOf(draft)}`;
  const record = await ask(options, "POST", `records/${text(draft.id)}/draft/actions/publish`);
  return `published as ${doiOf(record) || linkOf(record)}`;
}

/** Makes a draft with the copies of an article. When that fails, nothing of it stays in the archive. */
async function draftOf({ files, language, metadata }: Article, archive: Archive): Promise<Fields> {
  const record = {
    access: { record: "public", files: "public" },
    files: { enabled: true },
    metadata: { ...metadata, languages: await languagesFor(language, archive) },
  };
  const draft = await ask(archive, "POST", "records", record);
  const path = `records/${text(draft.id)}/draft`;
  const names = [...files.keys()];
  try {
    await ask(archive, "POST", `${path}/files`, names.map((key) => ({ key })));
    for (const [name, file] of files) {
      const copy = `${path}/files/${encodeURIComponent(name)}`;
      await ask(archive, "PUT", `${copy}/content`, readFileSync(file));
      await ask(archive, "POST", `${copy}/commit`);
    }
    // The file that the archive shows to readers has to be there before a draft can name it.
    const complete = { ...record, files: { enabled: true, default_preview: names[0] } };
    const mistakes = mistakesIn(await ask(archive, "PUT", path, complete));
    if (mistakes) throw new Error(`${nameOf(archive)} does not accept it: ${mistakes}`);
    return draft;
  } catch (error) {
    await ask(archive, "DELETE", path).catch(() => console.error(`A part of it stays at ${linkOf(draft)}`));
    throw error;
  }
}

/** A language in the list of the archive, which knows English as "eng". Without one, the list is empty. */
async function languagesFor(language: string, archive: Archive): Promise<Fields[]> {
  if (!language) return [];
  const q = `id:${language} OR props.alpha_2:${language}`;
  const known = await search(archive, "vocabularies/languages", { q });
  return known.slice(0, 1).map(({ id }) => ({ id }));
}

/** The page of a record in the archive. */
function linkOf({ links }: Fields): string {
  return isRecord(links) ? text(links.self_html) : "";
}

export function run(argv = process.argv.slice(2), env = process.env): Promise<number> {
  return runCommand(USAGE, () => readOptions(argv, env), registerDois);
}

if (isCommand(import.meta.url)) process.exitCode = await run();
