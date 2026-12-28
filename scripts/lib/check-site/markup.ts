// The markup of a page, or of an article in a feed: safe under a strict content security
// policy, and with a name for everything that a reader cannot see or has to operate.

import {
  type Element,
  accessibleName,
  attribute,
  elementsIn,
  labelOf,
  mediaType,
  textOf,
  valuesOf,
  withTag,
  wordsOf,
} from "../elements.ts";
import type { Options, Report } from "./site.ts";
import { usesImportant } from "./styles.ts";

const WITH_ADDRESS = ["href", "src", "action", "formaction"];
const UNSAFE_SCHEME = /^\s*(?:(?:javascript|vbscript):|data:text\/html)/i;
/** What Hugo writes in place of a value that could do harm where a template has it. */
const REFUSED_VALUE = "ZgotmplZ";
/** Attributes of which such a value can be a part. */
const WITH_PARTS = ["style", "srcset"];
/** Scripts of these types are data, and no browser runs them. */
const DATA_TYPES = [
  "application/ld+json",
  "application/json",
  "text/plain",
  "math/tex",
  "importmap",
  "speculationrules",
];
const FORM_FIELDS = ["button", "input", "meter", "output", "progress", "select", "textarea"];
/** The ends of a display in TeX: \[ and \], or \begin{…} and \end{…}. Two backslashes before them end a line. */
const DISPLAY_ENDS = /(?<!\\)(?:\\\\)*\\(?:([[\]])|(begin|end)\{([a-zA-Z*]+)\})/g;

export function checkMarkup(elements: Element[], { requireAlt }: Options, report: Report): void {
  checkIds(elements, report);
  checkAttributes(elements, report);
  checkInlineCode(elements, report);
  checkImages(elements, requireAlt, report);
  checkCheckboxes(elements, report);
  checkDialogs(elements, report);
  if (withTag(elements, "p").some(splitsDisplay)) report("split display math delimiter");
}

function checkIds(elements: Element[], report: Report): void {
  const seen = new Set<string>();
  for (const id of valuesOf(elements, "id")) {
    if (seen.has(id)) report(`duplicate #${id}`);
    seen.add(id);
  }
}

function checkAttributes(elements: Element[], report: Report): void {
  for (const { attrs, tagName } of elements) {
    for (const { name, value } of attrs) {
      if (/^on[a-z]+$/i.test(name)) report(`inline event handler ${name} on <${tagName}>`);
      if (WITH_ADDRESS.includes(name) && UNSAFE_SCHEME.test(value)) {
        report(`unsafe URL scheme in ${name} on <${tagName}>`);
      }
      if (hasRefusedValue(name, value)) report(`value refused by Hugo in ${name} on <${tagName}>`);
    }
  }
}

/** Texts are left alone, for example the title of an article about this very word. */
function hasRefusedValue(name: string, value: string): boolean {
  if (name.includes(REFUSED_VALUE.toLowerCase())) return true;
  return WITH_PARTS.includes(name) ? value.includes(REFUSED_VALUE) : /^#?ZgotmplZ$/.test(value);
}

function checkInlineCode(elements: Element[], report: Report): void {
  const inline = withTag(elements, "script").filter((script) => !attribute(script, "src"));
  if (!inline.every((script) => DATA_TYPES.includes(mediaType(script)))) report("inline script without src");
  const styles = withTag(elements, "style").map((style) => textOf(style));
  if (styles.some(usesImportant)) report("inline <style> uses !important");
}

/** An empty text marks an image as decoration, which `needsText` does not accept. */
function checkImages(elements: Element[], needsText: boolean, report: Report): void {
  for (const image of withTag(elements, "img")) {
    const isDecoration =
      ["presentation", "none"].includes(attribute(image, "role") ?? "") || attribute(image, "aria-hidden") === "true";
    const alt = attribute(image, "alt");
    const isMissing = needsText ? !alt?.trim() : alt === undefined;
    if (isMissing && !isDecoration) report(`missing alt for ${attribute(image, "src")}`);
  }
  const [main] = withTag(elements, "main");
  if (main) {
    const highPriority = withTag(elementsIn(main), "img").filter(
      (image) => attribute(image, "fetchpriority")?.toLowerCase() === "high",
    );
    if (highPriority.length > 1) report("multiple fetchpriority=high images in main");
  }
}

function checkCheckboxes(elements: Element[], report: Report): void {
  const labels = withTag(elements, "label").filter(labelOf);
  const labelled = new Set(labels.map((label) => attribute(label, "for") || fieldIn(label)));
  for (const box of withTag(elements, "input").filter((input) => inputType(input) === "checkbox")) {
    const hasLabel = labelled.has(box) || labelled.has(attribute(box, "id") ?? "");
    if (!hasLabel && !attribute(box, "title")?.trim() && !isNamed(box, elements)) report("unlabelled checkbox");
  }
}

/** The field that a label without a "for" belongs to: the first one inside of it. */
function fieldIn(label: Element): Element | undefined {
  const fields = withTag(elementsIn(label), ...FORM_FIELDS);
  return fields.find((field) => field.tagName !== "input" || inputType(field) !== "hidden");
}

function inputType(input: Element): string | undefined {
  return attribute(input, "type")?.toLowerCase();
}

function checkDialogs(elements: Element[], report: Report): void {
  for (const dialog of withTag(elements, "dialog")) {
    const parts = elementsIn(dialog);
    const isAboutShortcuts = /shortcut/i.test(`${attribute(dialog, "id")} ${attribute(dialog, "class")}`);
    if (!isNamed(dialog, elements)) report("unlabelled <dialog>");
    if (!withTag(parts, "button").some(accessibleName)) report("<dialog> missing labelled close button");
    if (isAboutShortcuts && !withTag(parts, "kbd").length) report("shortcuts <dialog> missing <kbd> hints");
  }
}

/** Whether an element has a name for a screen reader, of its own or from the elements it refers to. */
function isNamed(element: Element, elements: Element[]): boolean {
  if (attribute(element, "aria-label")?.trim()) return true;
  return wordsOf(element, "aria-labelledby").some((id) => {
    const source = elements.filter((candidate) => attribute(candidate, "id") === id).at(-1);
    return source && labelOf(source);
  });
}

/** Whether a paragraph has one end of a display without the other. Then the TeX stays as it is written. */
function splitsDisplay(paragraph: Element): boolean {
  const open: string[] = [];
  for (const [, bracket, action, name = "]"] of textOf(paragraph, "code").matchAll(DISPLAY_ENDS)) {
    if (bracket === "[" || action === "begin") open.push(name);
    else if (open.pop() !== name) return true;
  }
  return open.length > 0;
}
