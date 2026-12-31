// Strict client-side sanitization for rich outputs produced by runnable code blocks
// (Matplotlib SVG figures, _repr_svg_(), and _repr_html_() DataFrame/HTML tables).
// Zero external dependencies; enforces strict allowlists, SVG ID namespacing, and WCAG table structure.

import { parseMarkup } from "./trusted-types.ts";

const SVG_NS = "http://www.w3.org/2000/svg";

const SVG_TAGS: ReadonlyMap<string, string> = new Map(
  [
    "svg",
    "g",
    "defs",
    "clipPath",
    "mask",
    "pattern",
    "symbol",
    "use",
    "marker",
    "linearGradient",
    "radialGradient",
    "stop",
    "path",
    "rect",
    "circle",
    "ellipse",
    "line",
    "polyline",
    "polygon",
    "text",
    "tspan",
    "textPath",
    "title",
    "desc",
    "image",
  ].map((name) => [name.toLowerCase(), name]),
);

const SVG_ATTRS: ReadonlyMap<string, string> = new Map(
  [
    "id",
    "class",
    "viewBox",
    "preserveAspectRatio",
    "x",
    "y",
    "x1",
    "y1",
    "x2",
    "y2",
    "cx",
    "cy",
    "r",
    "rx",
    "ry",
    "width",
    "height",
    "d",
    "points",
    "transform",
    "fill",
    "fill-opacity",
    "fill-rule",
    "stroke",
    "stroke-opacity",
    "stroke-width",
    "stroke-linecap",
    "stroke-linejoin",
    "stroke-miterlimit",
    "stroke-dasharray",
    "stroke-dashoffset",
    "opacity",
    "visibility",
    "display",
    "font-family",
    "font-size",
    "font-style",
    "font-weight",
    "font-variant",
    "text-anchor",
    "dominant-baseline",
    "alignment-baseline",
    "letter-spacing",
    "word-spacing",
    "dx",
    "dy",
    "rotate",
    "textLength",
    "lengthAdjust",
    "startOffset",
    "offset",
    "stop-color",
    "stop-opacity",
    "gradientUnits",
    "gradientTransform",
    "spreadMethod",
    "patternUnits",
    "patternContentUnits",
    "patternTransform",
    "clipPathUnits",
    "clip-path",
    "clip-rule",
    "mask",
    "maskUnits",
    "maskContentUnits",
    "markerWidth",
    "markerHeight",
    "markerUnits",
    "marker-start",
    "marker-mid",
    "marker-end",
    "refX",
    "refY",
    "orient",
    "pathLength",
    "paint-order",
    "vector-effect",
    "shape-rendering",
    "color",
    "role",
    "aria-label",
    "aria-hidden",
    "lang",
  ].map((name) => [name.toLowerCase(), name]),
);

const SVG_STYLE_PROPS = new Set([
  "fill",
  "fill-opacity",
  "fill-rule",
  "stroke",
  "stroke-opacity",
  "stroke-width",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "stroke-dasharray",
  "stroke-dashoffset",
  "opacity",
  "visibility",
  "display",
  "font",
  "font-family",
  "font-size",
  "font-style",
  "font-weight",
  "font-variant",
  "text-anchor",
  "dominant-baseline",
  "alignment-baseline",
  "letter-spacing",
  "word-spacing",
  "paint-order",
  "vector-effect",
  "shape-rendering",
  "clip-path",
  "clip-rule",
  "mask",
  "stop-color",
  "stop-opacity",
  "color",
  "mix-blend-mode",
]);

const URL_REF_ATTRS = new Set(["clip-path", "mask", "fill", "stroke", "marker-start", "marker-mid", "marker-end"]);
const SAFE_DATA_IMAGE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;
const SAFE_ID = /^[A-Za-z_][\w.:-]*$/;
const SAFE_LOCAL_REF = /^#([A-Za-z_][\w.:-]*)$/;
const FORBIDDEN_CSS_VALUE = /javascript:|expression\s*\(|@import|\\|url\s*\(\s*["']?(?!#)/i;
const CSS_LOCAL_URL = /url\(\s*["']?#([A-Za-z_][\w.:-]*)["']?\s*\)/gi;

const HTML_TAGS = new Set([
  "table",
  "caption",
  "colgroup",
  "col",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
  "div",
  "span",
  "p",
  "strong",
  "em",
  "b",
  "i",
  "u",
  "s",
  "code",
  "pre",
  "kbd",
  "samp",
  "sub",
  "sup",
  "br",
  "hr",
  "small",
  "abbr",
  "blockquote",
  "ul",
  "ol",
  "li",
  "dl",
  "dt",
  "dd",
  "h3",
  "h4",
  "h5",
  "h6",
  "details",
  "summary",
  "a",
]);

const HTML_DROP_SUBTREE = new Set([
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "form",
  "input",
  "button",
  "select",
  "textarea",
  "link",
  "meta",
  "base",
  "noscript",
  "template",
  "svg",
  "math",
]);

const VALID_SCOPES = new Set(["col", "row", "colgroup", "rowgroup"]);

/**
 * Sanitizes an SVG string (such as Matplotlib SVG output or `_repr_svg_()`) into a detached
 * `SVGSVGElement` safe for inline DOM insertion. Strips scripts, styles, foreignObject, and
 * external URLs, and namespaces all internal IDs with `idPrefix` so multiple figures on one
 * page never collide on `<clipPath>` or `<defs>` references.
 */
export function sanitizeSvg(rawSvg: string, idPrefix: string): SVGSVGElement | null {
  const trimmed = rawSvg.trim();
  if (!trimmed || !trimmed.includes("<svg")) return null;
  const parsed = parseMarkup(trimmed, "image/svg+xml");
  if (parsed.querySelector("parsererror")) return null;
  const sourceRoot = parsed.documentElement;
  if (!sourceRoot || sourceRoot.localName.toLowerCase() !== "svg") return null;

  const prefix = idPrefix.replace(/[^A-Za-z0-9_-]/g, "") || "svg";
  const ids = new Set<string>();
  for (const el of [sourceRoot, ...sourceRoot.querySelectorAll("*")]) {
    const id = el.getAttribute("id")?.trim();
    if (id && SAFE_ID.test(id)) ids.add(id);
  }

  const mapId = (id: string): string => (ids.has(id) ? `${prefix}-${id}` : id);
  const rewriteUrls = (value: string): string =>
    value.replace(CSS_LOCAL_URL, (_match, target: string) => `url(#${mapId(target)})`);

  const clean = cloneSvgElement(sourceRoot, true, mapId, rewriteUrls);
  if (!clean) return null;

  // Preserve aspect ratio via viewBox while removing fixed pt/px root dimensions so the SVG scales responsively.
  if (!clean.getAttribute("viewBox")) {
    const width = parseSvgLength(sourceRoot.getAttribute("width"));
    const height = parseSvgLength(sourceRoot.getAttribute("height"));
    if (width && height) clean.setAttribute("viewBox", `0 0 ${width} ${height}`);
  }
  clean.removeAttribute("width");
  clean.removeAttribute("height");
  return clean as SVGSVGElement;
}

function cloneSvgElement(
  source: Element,
  isRoot: boolean,
  mapId: (id: string) => string,
  rewriteUrls: (value: string) => string,
): Element | null {
  const canonical = SVG_TAGS.get(source.localName.toLowerCase());
  if (!canonical) return null;
  const target = document.createElementNS(SVG_NS, canonical);

  for (const attr of [...source.attributes]) {
    const rawName = attr.name.toLowerCase();
    const rawValue = attr.value.trim();
    if (!rawValue || rawName.startsWith("on") || rawName.startsWith("xmlns")) continue;

    if (rawName === "style") {
      const cleanedStyle = sanitizeSvgStyle(rawValue, rewriteUrls);
      if (cleanedStyle) target.setAttribute("style", cleanedStyle);
      continue;
    }

    if (rawName === "href" || rawName === "xlink:href") {
      const cleanedHref = sanitizeSvgHref(canonical, rawValue, mapId);
      if (cleanedHref) target.setAttribute("href", cleanedHref);
      continue;
    }

    const allowedName = SVG_ATTRS.get(rawName);
    if (!allowedName) continue;
    if (isRoot && (allowedName === "width" || allowedName === "height")) continue;

    if (allowedName === "id") {
      if (SAFE_ID.test(rawValue)) target.setAttribute("id", mapId(rawValue));
      continue;
    }

    if (URL_REF_ATTRS.has(rawName)) {
      if (FORBIDDEN_CSS_VALUE.test(rawValue)) continue;
      target.setAttribute(allowedName, rewriteUrls(rawValue));
      continue;
    }

    target.setAttribute(allowedName, rawValue);
  }

  for (const child of [...source.childNodes]) {
    if (child.nodeType === Node.TEXT_NODE) {
      const text = child.textContent ?? "";
      if (text) target.append(document.createTextNode(text));
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      const cloned = cloneSvgElement(child as Element, false, mapId, rewriteUrls);
      if (cloned) target.append(cloned);
    }
  }
  return target;
}

function sanitizeSvgHref(tagName: string, value: string, mapId: (id: string) => string): string | null {
  const local = SAFE_LOCAL_REF.exec(value);
  if (local?.[1]) return `#${mapId(local[1])}`;
  if (tagName === "image" && SAFE_DATA_IMAGE.test(value)) return value.replace(/\s+/g, "");
  return null;
}

function sanitizeSvgStyle(rawStyle: string, rewriteUrls: (value: string) => string): string {
  const kept: string[] = [];
  for (const declaration of rawStyle.split(";")) {
    const colon = declaration.indexOf(":");
    if (colon <= 0) continue;
    const prop = declaration.slice(0, colon).trim().toLowerCase();
    const val = declaration.slice(colon + 1).trim();
    if (!prop || !val || !SVG_STYLE_PROPS.has(prop)) continue;
    if (FORBIDDEN_CSS_VALUE.test(val)) continue;
    kept.push(`${prop}: ${rewriteUrls(val)}`);
  }
  return kept.join("; ");
}

function parseSvgLength(value: string | null): number | undefined {
  if (!value) return undefined;
  const match = /^\s*([0-9]+(?:\.[0-9]+)?)(?:px|pt)?\s*$/i.exec(value);
  const parsed = match?.[1] ? Number(match[1]) : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

/**
 * Sanitizes rich HTML output (such as pandas/polars DataFrame `_repr_html_()`) into a safe
 * `DocumentFragment`. Strips scripts, scoped styles, forms, and event handlers, and upgrades
 * empty header cells and missing `scope` attributes so tables pass WCAG 2.2 AA checks.
 */
export function sanitizeHtmlOutput(rawHtml: string): DocumentFragment | null {
  const trimmed = rawHtml.trim();
  if (!trimmed) return null;
  const parsed = parseMarkup(trimmed, "text/html");
  const fragment = document.createDocumentFragment();

  for (const child of [...parsed.body.childNodes]) {
    appendSanitizedHtml(child, fragment);
  }
  normalizeTables(fragment);

  const hasElement = fragment.querySelector("*") !== null;
  const hasText = (fragment.textContent ?? "").trim().length > 0;
  return hasElement || hasText ? fragment : null;
}

function appendSanitizedHtml(node: Node, parent: Node): void {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent ?? "";
    if (text) parent.appendChild(document.createTextNode(text));
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;

  const source = node as Element;
  const tag = source.localName.toLowerCase();
  if (HTML_DROP_SUBTREE.has(tag)) return;

  if (!HTML_TAGS.has(tag)) {
    for (const child of [...source.childNodes]) appendSanitizedHtml(child, parent);
    return;
  }

  const target = document.createElement(tag);
  copySafeHtmlAttributes(tag, source, target);
  for (const child of [...source.childNodes]) appendSanitizedHtml(child, target);
  parent.appendChild(target);
}

function copySafeHtmlAttributes(tag: string, source: Element, target: HTMLElement): void {
  for (const attr of [...source.attributes]) {
    const name = attr.name.toLowerCase();
    const value = attr.value.trim();
    if (!value || name.startsWith("on") || name === "style") continue;

    if (name === "title" || name === "lang" || name === "dir") {
      target.setAttribute(name, value);
      continue;
    }
    if ((tag === "th" || tag === "td") && (name === "colspan" || name === "rowspan")) {
      if (/^[1-9]\d{0,2}$/.test(value)) target.setAttribute(name, value);
      continue;
    }
    if (tag === "th" && name === "scope" && VALID_SCOPES.has(value.toLowerCase())) {
      target.setAttribute("scope", value.toLowerCase());
      continue;
    }
    if ((tag === "col" || tag === "colgroup") && name === "span" && /^[1-9]\d{0,2}$/.test(value)) {
      target.setAttribute("span", value);
      continue;
    }
    if (tag === "ol" && name === "start" && /^-?\d{1,5}$/.test(value)) {
      target.setAttribute("start", value);
      continue;
    }
    if (tag === "ol" && name === "reversed") {
      target.setAttribute("reversed", "");
      continue;
    }
    if (tag === "details" && name === "open") {
      target.setAttribute("open", "");
      continue;
    }
    if (tag === "a" && name === "href" && /^https?:\/\//i.test(value)) {
      try {
        const parsed = new URL(value);
        if (parsed.protocol === "https:" || parsed.protocol === "http:") {
          target.setAttribute("href", parsed.href);
          target.setAttribute("rel", "noopener noreferrer");
          target.setAttribute("target", "_blank");
        }
      } catch {
        // Drop malformed URLs.
      }
    }
  }
}

function normalizeTables(root: DocumentFragment): void {
  for (const table of root.querySelectorAll("table")) {
    table.classList.add("code-result__data-table");
    for (const th of [...table.querySelectorAll("th")]) {
      const hasText = (th.textContent ?? "").trim().length > 0;
      if (!hasText) {
        // Pandas emits an empty top-left <th></th> for the index column; convert to <td> for WCAG 2.2 AA.
        const td = document.createElement("td");
        for (const attr of ["colspan", "rowspan"]) {
          const val = th.getAttribute(attr);
          if (val) td.setAttribute(attr, val);
        }
        td.append(...th.childNodes);
        th.replaceWith(td);
        continue;
      }
      if (!th.getAttribute("scope")) {
        const inHead = th.closest("thead") !== null;
        const span = Number(th.getAttribute(inHead ? "colspan" : "rowspan") ?? "1");
        th.setAttribute("scope", inHead ? (span > 1 ? "colgroup" : "col") : span > 1 ? "rowgroup" : "row");
      }
    }
  }
}
