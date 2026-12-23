/** A part of the page that the template marks with data-reader-<name>. Nothing works without it. */
export function partOf<Kind extends HTMLElement = HTMLElement>(root: ParentNode, name: string): Kind {
  const part = root.querySelector<Kind>(`[data-reader-${name}]`);
  if (!part) throw new Error(`The page has no data-reader-${name}.`);
  return part;
}
