// Finds elements in the tree that the HTML parser makes of a page.

import type { DefaultTreeAdapterTypes } from "parse5";

export type Element = DefaultTreeAdapterTypes.Element;
export type Node = DefaultTreeAdapterTypes.Node;

/** The elements of a tree in the order of the page. An element is the first one of its own tree. */
export function elementsIn(node: Node, found: Element[] = []): Element[] {
  if ("tagName" in node) found.push(node);
  if ("childNodes" in node) for (const child of node.childNodes) elementsIn(child, found);
  return found;
}

export function withTag(elements: Element[], ...tags: string[]): Element[] {
  return elements.filter(({ tagName }) => tags.includes(tagName));
}

export function withClass(elements: Element[], name: string): Element[] {
  return elements.filter((element) => hasClass(element, name));
}

/** The <link> elements with a relation, such as "stylesheet". A page may write it in capitals. */
export function withRelation(elements: Element[], relation: string): Element[] {
  const hasRelation = (link: Element): boolean =>
    wordsOf(link, "rel").some((word) => word.toLowerCase() === relation);
  return withTag(elements, "link").filter(hasRelation);
}

export function linksIn(element: Element): Element[] {
  return withTag(elementsIn(element), "a");
}

export function hasClass(element: Element, name: string): boolean {
  return wordsOf(element, "class").includes(name);
}

export function attribute(element: Element, name: string): string | undefined {
  return element.attrs.find((candidate) => candidate.name === name)?.value;
}

/** The words of an attribute that has a list, such as a class or the relation of a link. */
export function wordsOf(element: Element, name: string): string[] {
  return attribute(element, name)?.split(/\s+/).filter(Boolean) ?? [];
}

/** What these elements have in an attribute. Those where it is empty or missing are left out. */
export function valuesOf(elements: Element[], name: string): string[] {
  return elements.flatMap((element) => attribute(element, name) || []);
}

/** The type of a script or a link, without parameters such as a charset. */
export function mediaType(element: Element): string {
  return (attribute(element, "type") ?? "").replace(/;.*/s, "").trim().toLowerCase();
}

/** The text of an element on one line. */
export function labelOf(element: Element): string {
  return textOf(element).replace(/\s+/g, " ").trim();
}

/** What a screen reader calls a link or a button: its text, or else its label. */
export function accessibleName(element: Element): string {
  return labelOf(element) || (attribute(element, "aria-label") ?? "").trim();
}

/** The text of an element, without what is in elements with the tag `skipped`. */
export function textOf(node: Node, skipped?: string): string {
  if ("value" in node) return node.value;
  if (!("childNodes" in node) || node.nodeName === skipped) return "";
  return node.childNodes.map((child) => textOf(child, skipped)).join("");
}
