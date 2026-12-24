// The files that a page makes the browser load: scripts, styles, images, media, frames, and what
// the theme names for its own scripts.

import { candidatesIn } from "../../../assets/js/lib/srcset.ts";
import { type Element, valuesOf, withRelation, withTag } from "../elements.ts";

export interface Load {
  address: string;
  /** The directive of a content security policy that decides about it. */
  directive: string;
}

const ELEMENTS: [directive: string, attribute: string, ...tags: string[]][] = [
  ["script-src", "src", "script"],
  ["img-src", "src", "img"],
  ["img-src", "poster", "video"],
  ["media-src", "src", "audio", "video", "source", "track"],
  ["frame-src", "src", "iframe"],
  ["object-src", "src", "embed"],
  ["object-src", "data", "object"],
];

/** Attributes with the address of a file that a script of the theme fetches, or imports as a module. */
const FOR_SCRIPTS: [directive: string, attribute: string][] = [
  ["connect-src", "data-index-pages"],
  ["connect-src", "data-index-text"],
  ["connect-src", "data-write-access-packed"],
  ["connect-src", "data-write-access-src"],
  ["script-src", "data-index-reader"],
  ["script-src", "data-snapper-wasm"],
  ["script-src", "data-write-access-reader"],
  ["worker-src", "data-worker"],
];

export function loadsOf(elements: Element[]): Load[] {
  const loads = (directive: string, addresses: string[]): Load[] =>
    addresses.map((address) => ({ address, directive }));
  const versions = valuesOf(withTag(elements, "img", "source"), "srcset").flatMap(candidatesIn);
  // Search with Algolia has the name of its index in the same attribute.
  const indexes = valuesOf(elements, "data-index").filter((value) => /^(?:\/|https?:)/.test(value));
  return [
    ...ELEMENTS.flatMap(([directive, name, ...tags]) => loads(directive, valuesOf(withTag(elements, ...tags), name))),
    ...FOR_SCRIPTS.flatMap(([directive, name]) => loads(directive, valuesOf(elements, name))),
    ...loads("connect-src", indexes),
    ...loads("img-src", versions.map(({ address }) => address)),
    ...loads("manifest-src", valuesOf(withRelation(elements, "manifest"), "href")),
    ...loads("style-src", valuesOf(withRelation(elements, "stylesheet"), "href")),
  ];
}
