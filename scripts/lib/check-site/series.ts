// The articles of a series. Its archive lists the parts in order. A part links to the parts
// before and after it, and can have a list of all of them for its reader.

import { isDeepStrictEqual } from "node:util";
import { type Target, targetOf } from "./addresses.ts";
import { type Element, attribute, elementsIn, labelOf, linksIn, withClass, withTag, wordsOf } from "../elements.ts";
import type { Site } from "./site.ts";

/** What a page says about series. A series has the path of its archive. */
export interface SeriesLinks {
  isArchive: boolean;
  /** The parts that an archive lists. */
  parts: Target[];
  /** The place of an article in each of its series. */
  positions: Map<Target, Position>;
  /** The parts in the reading list of each series. */
  readingLists: Map<Target, Target[]>;
}

interface Position {
  /** Normalised "current/total" from the localized position label (e.g. "Part 2 of 3", "Partie 2 sur 3"). */
  label?: string;
  previous: string;
  next: string;
}

function positionLabel(place: Element): string | undefined {
  const directSpans = ("childNodes" in place ? place.childNodes : []).filter(
    (node): node is Element => "tagName" in node && node.tagName === "span",
  );
  for (const span of directSpans) {
    const numbers = labelOf(span).match(/(\d+)\D+(\d+)/);
    if (numbers) return `${numbers[1]}/${numbers[2]}`;
  }
  const english = labelOf(place).match(/Part (\d+) of (\d+)/);
  return english ? `${english[1]}/${english[2]}` : undefined;
}

export function readSeries(elements: Element[], name: string, isArchive: boolean, site: Site): SeriesLinks {
  const target = (link?: Element): Target => targetOf(link, name, site);

  const positions = new Map<Target, Position>();
  for (const place of withClass(elements, "series-position")) {
    const links = linksIn(place);
    const series = target(links[0]);
    const neighbour = (rel: string, prefix: string): string =>
      links
        .filter((link) => {
          const aria = attribute(link, "aria-label")?.trim() ?? "";
          if (wordsOf(link, "rel").includes(rel)) return Boolean(aria);
          return aria.startsWith(prefix);
        })
        .map(target)
        .join();
    if (!series || positions.has(series)) site.report(name, "invalid series navigation");
    positions.set(series, {
      label: positionLabel(place),
      previous: neighbour("prev", "Previous part,"),
      next: neighbour("next", "Next part,"),
    });
  }

  const readingLists = new Map<Target, Target[]>();
  for (const list of withClass(withTag(elements, "nav"), "series-index")) {
    const series = target(linksIn(list)[0]);
    const entries = withClass(elementsIn(list), "series-part");
    const isCurrent = (entry: Element): boolean => attribute(entry, "aria-current") === "page";
    if (!series || readingLists.has(series) || entries.filter(isCurrent).length !== 1) {
      site.report(name, `invalid reading list for ${series}`);
    }
    readingLists.set(series, entries.map((entry) => (isCurrent(entry) ? name : target(entry))));
  }

  const parts = isArchive ? withTag(withClass(elements, "series-part"), "a").map(target) : [];
  return { isArchive, parts, positions, readingLists };
}

/** Compares the archive of each series with what its parts say. */
export function checkSeries({ pages, report }: Site): void {
  for (const [path, { series }] of pages) {
    const { isArchive, parts, positions, readingLists } = series;
    if (isArchive && !parts.length) report(path, "empty series");
    if (new Set(parts).size !== parts.length) report(path, "duplicate series entry");
    for (const [at, part] of parts.entries()) {
      const position = pages.get(part ?? "")?.series.positions.get(path);
      const expected = {
        label: `${at + 1}/${parts.length}`,
        previous: parts[at - 1] ?? "",
        next: parts[at + 1] ?? "",
      };
      if (!isDeepStrictEqual(position, expected)) report(path, `wrong reading order at ${part}`);
    }
    for (const archive of positions.keys()) {
      if (!pages.get(archive ?? "")?.series.parts.includes(path)) report(path, `absent from ${archive}`);
    }
    for (const [archive, list] of readingLists) {
      const listed = pages.get(archive ?? "")?.series.parts;
      if (!positions.has(archive) || !isDeepStrictEqual(list, listed)) {
        report(path, `wrong chapter list for ${archive}`);
      }
    }
  }
}
