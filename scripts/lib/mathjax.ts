// MathJax without a browser. It draws formulas as HTML, which needs its styles but no script.

import { createRequire } from "node:module";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { compileFunction } from "node:vm";
import type { Element, Node } from "./elements.ts";
import { findPackage } from "./html.ts";

/** A place in a text of a page. */
export interface Place {
  node: Node;
  at: number;
}

export interface Drawing {
  /** The TeX on one line. */
  tex: string;
  /** From where to where it goes, with its delimiters. */
  start: Place | undefined;
  end: Place | undefined;
  html: string;
  /** What is wrong with the TeX. MathJax draws this then. */
  error: string | undefined;
  /** False for an escaped character such as "\$", in whose place MathJax puts the character. */
  isFormula: boolean;
}

export interface MathJax {
  /** Draws the formulas in an element. They share their macros, labels and numbers, but not with other calls. */
  draw(element: Element): Promise<Drawing[]>;
  /** The styles for everything drawn so far. `fonts` says where the fonts are, as the page says it to MathJax. */
  styles(fonts: string): string;
}

/** The options of the parts of MathJax. */
interface Settings {
  loader?: { load?: string[]; paths?: Record<string, string> };
  output?: OutputSettings;
  chtml?: OutputSettings;
  [part: string]: unknown;
}

interface OutputSettings {
  scale?: number;
  matchFontHeight?: boolean;
  [option: string]: unknown;
}

/** An element or a text of the pages that MathJax makes for itself. Its adaptor works with them. */
interface OwnNode {
  readonly kind: string;
}

interface Adaptor {
  node(tag: string, attributes: Record<string, string>, children: OwnNode[]): OwnNode;
  text(text: string): OwnNode;
  comment(text: string): OwnNode;
  childNodes(element: OwnNode): OwnNode[];
  getAttribute(element: OwnNode, name: string): string | undefined;
  setAttribute(element: OwnNode, name: string, value: string): void;
  removeAttribute(element: OwnNode, name: string): void;
  setStyle(element: OwnNode, name: string, value: string): void;
  textContent(element: OwnNode): string;
  outerHTML(element: OwnNode): string;
}

interface OwnPlace {
  node: OwnNode | null;
  n: number;
}

interface OwnFormula {
  math: string;
  start: OwnPlace;
  end: OwnPlace;
  typesetRoot: OwnNode;
  isEscaped: boolean;
}

interface OwnPage {
  math: Iterable<OwnFormula>;
  findMath(): void;
  renderPromise(): Promise<void>;
}

/** What MathJax has in MathJax.startup. */
interface Startup {
  promise: Promise<void>;
  adaptor: Adaptor;
  document: OwnPage;
  output: { font: { params: { x_height: number } }; styleSheet(page: OwnPage): OwnNode };
  /** Reads TeX for the next pages, and remembers macros, labels and numbers. */
  input: unknown;
  getInputJax(): unknown;
  getDocument(content: OwnNode): OwnPage;
  defaultReady(): void;
}

interface Global {
  version: string;
  startup: Startup;
  /** The modules of MathJax. */
  _: { util: { Options: { OPTIONS: { optionError(message: string): void } } } };
}

/** From TeX to HTML, with MathML for screen readers. */
const PARTS = ["input/tex", "output/chtml", "a11y/assistive-mml", "adaptors/liteDOM"];
const DEFAULT_FONT = "@mathjax/mathjax-newcm-font";

/** Starts MathJax with the settings that a script of a page leaves in window.MathJax. This works once in a process. */
export async function startMathJax(script: string): Promise<MathJax> {
  const settings = readSettings(script);
  const file = findPackage("mathjax/package.json");
  const folder = pathToFileURL(dirname(file)).href;
  const fontFile = createRequire(file).resolve(`${DEFAULT_FONT}/package.json`);
  const fontFolder = pathToFileURL(dirname(dirname(fontFile))).href;
  const { scale = 1, matchFontHeight = true, ...output } = { ...settings.output, ...settings.chtml };

  const owner = globalThis as unknown as { MathJax: Global };
  await new Promise<void>((resolve, reject) => {
    const config = {
      ...settings,
      loader: {
        ...settings.loader,
        load: [...PARTS, ...(settings.loader?.load ?? [])],
        paths: { ...settings.loader?.paths, mathjax: folder },
        require: (address: string) => import(address),
        failed: reject,
      },
      output: {},
      // Letters have no size here that MathJax could measure. The styles say how large a formula is.
      chtml: { ...output, fontPath: `${fontFolder}/%%FONT%%-font`, matchFontHeight: false, htmlHDW: "ignore" },
      startup: {
        typeset: false,
        ready: () => {
          // Options of a part that only a browser has, such as the menu, are no mistake.
          owner.MathJax._.util.Options.OPTIONS.optionError = () => {};
          owner.MathJax.startup.defaultReady();
        },
      },
    };
    Object.assign(owner, { MathJax: config });
    import(`${folder}/startup.js`).then(() => owner.MathJax.startup.promise).then(resolve, reject);
  });

  const { startup, version } = owner.MathJax;
  const { adaptor } = startup;
  const setStyle = adaptor.setStyle.bind(adaptor);
  // For the last row of a table, MathJax 4.1.3 works out a height of "NaNem". A browser takes no notice of that.
  adaptor.setStyle = (element, name, value) => {
    if (!String(value).includes("NaN")) setStyle(element, name, value);
  };

  return {
    async draw(element) {
      const sources = new Map<OwnNode, Node>();
      const placeOf = ({ node, n }: OwnPlace): Place | undefined => {
        const source = node && sources.get(node);
        return source ? { node: source, at: n } : undefined;
      };
      startup.input = startup.getInputJax();
      const page = startup.getDocument(copyOf(element, adaptor, sources));
      page.findMath();
      // The drawings take the places of the TeX, which are gone afterwards.
      const found = [...page.math].map((formula) => {
        return { formula, start: placeOf(formula.start), end: placeOf(formula.end) };
      });
      await page.renderPromise();
      return found.map(({ formula: { math, typesetRoot, isEscaped }, start, end }) => {
        const tex = math.replace(/\s+/g, " ").trim();
        return { tex, start, end, isFormula: !isEscaped, ...readDrawing(typesetRoot, math, adaptor) };
      });
    },
    styles(fonts) {
      const size = matchFontHeight ? `${(scale / startup.output.font.params.x_height).toFixed(4)}ex` : `${scale}em`;
      const css = adaptor
        .textContent(startup.output.styleSheet(startup.document))
        .replace(/url\("([^"]+)\/([^/"]+)-font\//g, (start: string, place: string, font: string) =>
          place === fontFolder ? `url("${fonts.replace("%%FONT%%", font).replace("%%VERSION%%", version)}/` : start,
        );
      return `mjx-container[jax="CHTML"] {\n  font-size: ${size};\n}\n${css}\n`;
    },
  };
}

/** The files of the fonts that a drawing needs. The styles name fonts for some of its classes and elements. */
export function fontFilesFor(drawing: string, styles: string): string[] {
  const names = new Set(
    [...drawing.matchAll(/<([a-z][\w-]*)|\sclass="([^"]*)"/gi)].flatMap(([, tag, list = ""]) => tag ?? list.split(" ")),
  );
  const families = new Set<string>();
  for (const [, selector = "", list = ""] of styles.matchAll(/^([^@\s}][^{]*) \{[^}]*?\sfont-family: ([^;}]+)/gm)) {
    const parts = selector.replace(/\[[^\]]*\]|::[\w-]+/g, "").match(/[\w-]+/g) ?? [];
    if (parts.every((part) => names.has(part))) {
      for (const family of list.replace("!important", "").split(",")) families.add(family.trim());
    }
  }
  const rules = styles.matchAll(/^@font-face[^{]*\{\s*font-family: ([^;]+);\s*src: url\("([^"]+)"\)/gm);
  return [...rules].flatMap(([, family = "", file = ""]) => (families.has(family) ? file : []));
}

/** Runs a script for the settings that it leaves in window.MathJax. It finds a page with nothing on it. */
function readSettings(script: string): Settings {
  const window: { MathJax?: Settings } = {};
  const document = { currentScript: null, querySelector: () => null };
  compileFunction(script, ["window", "document"])(window, document);
  if (!window.MathJax) throw new Error("The script with the settings of MathJax leaves none in window.MathJax");
  return window.MathJax;
}

/** Copies a part of a page for MathJax, and remembers where each text comes from. */
function copyOf(node: Node, adaptor: Adaptor, sources: Map<OwnNode, Node>): OwnNode {
  if ("value" in node) {
    const text = adaptor.text(node.value);
    sources.set(text, node);
    return text;
  }
  if (!("tagName" in node)) return adaptor.comment("");
  const attributes = Object.fromEntries(node.attrs.map(({ name, value }) => [name, value]));
  return adaptor.node(node.tagName, attributes, node.childNodes.map((child) => copyOf(child, adaptor, sources)));
}

/** Reads a formula that is drawn. MathJax puts the TeX of each part on that part, and once is enough for a page. */
function readDrawing(root: OwnNode, tex: string, adaptor: Adaptor): Pick<Drawing, "html" | "error"> {
  let error: string | undefined;
  const read = (element: OwnNode): void => {
    if (element.kind.startsWith("#")) return;
    error ??= adaptor.getAttribute(element, "data-mjx-error");
    adaptor.removeAttribute(element, "data-latex");
    // MathJax takes the line breaks out of this one, which can join two words or make a comment longer.
    if (element.kind === "math") adaptor.setAttribute(element, "data-latex", tex.trim());
    adaptor.childNodes(element).forEach(read);
  };
  read(root);
  return { html: adaptor.outerHTML(root), error };
}
