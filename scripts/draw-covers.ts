// Draws the covers for the e-books of a built site.

import { mkdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { isCommand, messageOf, runCommand, siteFolder } from "./lib/command.ts";
import { readBook } from "./lib/covers/book.ts";
import { type Choice, drawCover } from "./lib/covers/cover.ts";
import { type Letters, openLetters } from "./lib/covers/letters.ts";
import { type Renderer, openRenderer } from "./lib/covers/renderer.ts";
import { type Element, attribute, elementsIn } from "./lib/elements.ts";
import { filesIn, replaceFile } from "./lib/files.ts";
import { type Parser, loadParser } from "./lib/html.ts";

const USAGE = `Usage: node scripts/draw-covers.ts [publicDir] [options]

Draw the covers for the e-books of a built Hugo site, as its settings say. Each one is
made of the title, the authors and the posts of its series, and the same ones bring the
same cover every time. It takes the packages "@resvg/resvg-wasm" and "parse5".

The covers are SVG and PNG files next to the e-books. Run this before build_epub.py,
which puts them into the books, and before the commands that change the text of pages.

Options:
      --font <file>  A font for letters that Literata does not have. You can use this
                     option more than once.
  -h, --help         Show this help message`;

/** The attribute of a cover's image that says how to draw it. layouts/partials/series-cover.html writes it. */
const ORDER = "data-draw";

interface Order extends Choice {
  /** Where the SVG belongs in the site. */
  file: string;
  authors: string[];
}

/** The font of the covers. */
const FONTS = ["Bold", "Medium"].map((weight) =>
  fileURLToPath(new URL(`../assets/fonts/literata/Literata-${weight}.ttf`, import.meta.url)),
);

/** How many pixels wide the pictures are. The books have these, because not every reader can show an SVG. */
const WIDTH = 1600;

interface Options {
  site: string;
  fonts: string[];
}

function readOptions(argv: string[]): Options | undefined {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { font: { type: "string", multiple: true }, help: { type: "boolean", short: "h" } },
  });
  const site = siteFolder(values.help ? ["--help"] : ["--", ...positionals]);
  return site === undefined ? undefined : { site, fonts: values.font ?? [] };
}

/** What a cover is drawn with. */
interface Tools {
  site: string;
  parser: Parser;
  renderer: Renderer;
  letters: Letters;
}

async function drawCovers({ site, fonts }: Options): Promise<number> {
  const parser = await loadParser();
  const renderer = await openRenderer([...FONTS, ...fonts].map((path) => readFileSync(path)));
  const tools: Tools = { site, parser, renderer, letters: openLetters(renderer) };
  let [covers, mistakes] = [0, 0];
  for (const path of filesIn(site, ".html")) {
    const html = readFileSync(path, "utf8");
    if (!html.includes(ORDER)) continue;
    const elements = elementsIn(parser.parse(html));
    for (const image of elements.filter((element) => attribute(element, ORDER))) {
      try {
        writeCover(image, elements, tools);
        covers += 1;
      } catch (error) {
        console.error(`${relative(site, path)}: ${messageOf(error)}`);
        mistakes += 1;
      }
    }
  }
  console.log(`Drew ${covers} ${covers === 1 ? "cover" : "covers"}`);
  return mistakes ? 1 : 0;
}

/** Draws the cover of a series, and writes it as an SVG and as a picture. */
function writeCover(image: Element, page: Element[], { site, parser, renderer, letters }: Tools): void {
  const { file, authors, ...choice } = JSON.parse(attribute(image, ORDER) ?? "") as Order;
  const address = decodeURIComponent(attribute(image, "src") ?? "");
  if (!address.endsWith(file)) throw new Error(`The address of its cover does not end with ${file}`);
  const root = address.slice(0, -file.length);
  const name = basename(file, ".svg").replace(/^series-/, "");
  const svg = drawCover(readBook(page, name, authors, { folder: site, parser, root }), choice, letters);
  const path = join(site, file);
  mkdirSync(dirname(path), { recursive: true });
  replaceFile(path, svg);
  replaceFile(path.replace(/\.svg$/, ".png"), renderer.picture(svg, WIDTH));
}

export function run(argv = process.argv.slice(2)): Promise<number> {
  return runCommand(USAGE, () => readOptions(argv), drawCovers);
}

if (isCommand(import.meta.url)) process.exitCode = await run();
