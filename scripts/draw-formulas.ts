// Draws the formulas of a built site, so that its pages need no script for them.

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, posix, relative } from "node:path";
import { FORMULA_STYLES } from "../assets/js/lib/formula-styles.ts";
import { isCommand, messageOf, runCommand, siteFolder } from "./lib/command.ts";
import { type Element, attribute, elementsIn, withRelation, withTag } from "./lib/elements.ts";
import { filesIn, replaceFile } from "./lib/files.ts";
import { type Parser, loadParser } from "./lib/html.ts";
import { type Drawing, type MathJax, fontFilesFor, startMathJax } from "./lib/mathjax.ts";
import { type Change, changeSource, placeInText } from "./lib/page-source.ts";

const USAGE = `Usage: node scripts/draw-formulas.ts [publicDir]

Draw the formulas in the pages of a built Hugo site. MathJax does this here as it would
in a browser, with the settings of the site, and the pages then need no script for it.
It takes the packages "mathjax" and "parse5".

Run this after the commands that read the text of the pages, such as those for a search
index, for copies in Markdown or for e-books.

Options:
  -h, --help  Show this help message`;

/** The ID of the script that draws formulas in a browser. */
const MATHJAX = "MathJax-script";
/** The script with this attribute has the settings. The attribute says where the fonts are. */
const FONTS = "data-mathjax-fonts";

/** Why a page has to draw its formulas in the browser. That works, so the command goes on. */
class Obstacle extends Error {}

/** A page with TeX. */
interface Page {
  html: string;
  body: Element;
  /** What draws its formulas in a browser. */
  scripts: Element[];
  /** The file with the settings of MathJax. */
  settings: string;
  /** Where the fonts are, as seen from the folder with the styles. */
  fonts: string;
  link: LinkPlace;
}

/** Where a page gets a link to the styles of its formulas. */
interface LinkPlace {
  at: number;
  /** What the addresses on this page have in front of a path. */
  root: string;
}

interface DrawnPage {
  path: string;
  changes: Change[];
  link: LinkPlace;
  /** How many there are. */
  formulas: number;
  /** What is wrong with their TeX. */
  mistakes: string[];
}

async function drawFormulas(site: string): Promise<number> {
  const parser = await loadParser();
  const pages: DrawnPage[] = [];
  let mathjax: MathJax | undefined;
  let first: Page | undefined;
  for (const path of filesIn(site, ".html")) {
    const html = readFileSync(path, "utf8");
    if (!html.includes(MATHJAX)) continue;
    try {
      const page = readPage(html, site, parser);
      if (!page) continue;
      first ??= page;
      if (page.settings !== first.settings || page.fonts !== first.fonts) {
        throw new Obstacle("other pages have other settings");
      }
      mathjax ??= await startMathJax(readFileSync(page.settings, "utf8"));
      const drawings = await mathjax.draw(page.body);
      pages.push({
        path,
        changes: changesFor(page, drawings, parser),
        link: page.link,
        formulas: drawings.filter(({ isFormula }) => isFormula).length,
        mistakes: drawings.flatMap(({ tex, error }) => (error ? `${error}: ${tex}` : [])),
      });
    } catch (error) {
      if (!(error instanceof Obstacle)) {
        throw new Error(`Failed to draw the formulas of ${path}: ${messageOf(error)}`, { cause: error });
      }
      console.warn(`${relative(site, path)} keeps MathJax: ${error.message}`);
    }
  }
  if (mathjax && first) writePages(site, pages, mathjax.styles(first.fonts));
  for (const { path, mistakes } of pages) {
    for (const mistake of mistakes) console.error(`${relative(site, path)}: ${mistake}`);
  }
  const formulas = pages.reduce((sum, page) => sum + page.formulas, 0);
  console.log(`Drew ${formulas} formulas on ${pages.length} pages`);
  return pages.some(({ mistakes }) => mistakes.length) ? 1 : 0;
}

/** Reads what a page has for MathJax. The reader of books has it only in a template, and keeps it. */
function readPage(html: string, site: string, parser: Parser): Page | undefined {
  const elements = elementsIn(parser.parse(html, { sourceCodeLocationInfo: true }));
  const scripts = withTag(elements, "script");
  const mathjax = scripts.find((script) => attribute(script, "id") === MATHJAX);
  if (!mathjax) return undefined;
  const settings = scripts.find((script) => attribute(script, FONTS));
  if (!settings) throw new Obstacle(`no script has ${FONTS}`);
  const { root, path } = fileOf(settings, site);
  // MathJax would put the folder of its own script there.
  const folder = (): string => `../${dirname(fileOf(mathjax, site).path)}`;
  const fonts = (attribute(settings, FONTS) ?? "").replace("[mathjax]", folder);
  const [body] = withTag(elements, "body");
  const at = withRelation(elements, "stylesheet").at(-1)?.sourceCodeLocation?.endOffset;
  if (!body || at === undefined) throw new Obstacle("it has no style sheet");
  return { html, body, scripts: [settings, mathjax], settings: join(site, path), fonts, link: { at, root } };
}

/** The file of a script. Its address can start with a slash, with ".." or with the address of the site. */
function fileOf(script: Element, site: string): { root: string; path: string } {
  const address = attribute(script, "src") ?? "";
  const parts = address.split("/");
  for (const start of parts.keys()) {
    const path = parts.slice(start).join("/");
    if (/^[./]/.test(path) || !statSync(join(site, path), { throwIfNoEntry: false })?.isFile()) continue;
    return { root: address.slice(0, -path.length), path };
  }
  throw new Obstacle(`the site has no file ${address}`);
}

/** Puts the drawings in the places of the TeX, and takes the scripts away. */
function changesFor({ html, scripts }: Page, drawings: Drawing[], parser: Parser): Change[] {
  const changes = drawings.map((drawing) => {
    const [start, end] = [drawing.start, drawing.end].map(
      (place) => place && placeInText(place.node, place.at, html, parser),
    );
    if (start === undefined || end === undefined) {
      throw new Obstacle(`there is a mistake in the HTML around ${drawing.tex}`);
    }
    return { start, end, text: drawing.html };
  });
  for (const { sourceCodeLocation: place } of scripts) {
    if (place) changes.push({ start: place.startOffset, end: place.endOffset, text: "" });
  }
  return changes;
}

/** Writes the pages, and one file with the styles for all of them. */
function writePages(site: string, pages: DrawnPage[], styles: string): void {
  const digest = createHash("sha256").update(styles).digest();
  const file = `css/formulas.${digest.toString("hex")}.css`;
  // Where a file of the styles is, as seen from a page.
  const addressOf = (name: string, root: string): string =>
    /^(?:\/|[a-z][a-z\d+.-]*:)/i.test(name) ? name : root + posix.join(posix.dirname(file), name);
  mkdirSync(join(site, "css"), { recursive: true });
  replaceFile(join(site, file), styles);
  for (const { path, changes, link, formulas } of pages) {
    if (formulas) {
      const attributes = `href="${link.root}${file}" integrity="sha256-${digest.toString("base64")}"`;
      const tag = `<link id="${FORMULA_STYLES}" rel="stylesheet" ${attributes}>`;
      // A browser would look for a font only after it has read the styles and laid out the page, and for
      // some of them only when it has another one.
      const fonts = fontFilesFor(changes.map(({ text }) => text).join(""), styles).map(
        (name) => `<link rel="preload" as="font" type="font/woff2" crossorigin href="${addressOf(name, link.root)}">`,
      );
      changes.push({ start: link.at, end: link.at, text: fonts.join("") + tag });
    }
    replaceFile(path, changeSource(readFileSync(path, "utf8"), changes));
  }
}

export function run(argv = process.argv.slice(2)): Promise<number> {
  return runCommand(USAGE, () => siteFolder(argv), drawFormulas);
}

if (isCommand(import.meta.url)) process.exitCode = await run();
