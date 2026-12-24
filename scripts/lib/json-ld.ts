// What a page says about its content in JSON-LD, which search engines read.

import { isRecord, records } from "../../assets/js/lib/json.ts";
import { type Element, attribute, textOf, withTag } from "./elements.ts";

/** The blog posts that a page describes. `onInvalid` is called for each script that is no JSON. */
export function blogPostings(elements: Element[], onInvalid: () => void): Record<string, unknown>[] {
  return withTag(elements, "script")
    .filter((script) => attribute(script, "type") === "application/ld+json")
    .flatMap((script) => {
      try {
        return thingsIn(JSON.parse(textOf(script)));
      } catch {
        onInvalid();
        return [];
      }
    })
    .filter((thing) => [thing["@type"]].flat().includes("BlogPosting"));
}

/** What JSON-LD describes: one thing, a list of them, or those in its graph. */
function thingsIn(schema: unknown): Record<string, unknown>[] {
  const graph = isRecord(schema) ? schema["@graph"] : undefined;
  return records(Array.isArray(graph) ? graph : [schema].flat());
}
