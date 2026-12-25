// The texts of a cover as outlines, so that it looks the same where its font is missing.

import { type Point, type Step, element, escapeText, range, writePath } from "./pen.ts";
import type { Renderer } from "./renderer.ts";

export type Weight = "Medium" | "Bold";

/** The font of the covers. */
const FAMILY = "Literata";
const WEIGHTS: Record<Weight, number> = { Medium: 500, Bold: 700 };

/**
 * Signs such as "+", with the marks that belong to them. The bold letters are the ones for large sizes. They have
 * thick lines and thin ones, but these signs have only thin ones, which nobody sees on a small cover.
 */
const SIGNS = /((?:[\p{Sm}\p{Sk}\p{So}/\\#][\p{M}\p{Cf}]*)+)/u;

/** The size in which a text is drawn once. All others are made of that. */
const UNIT = 1000;

/** No font has a letter for this. Its outline is what stands for a letter that is missing. */
const MISSING = "\u{10FFFD}";

export interface Style {
  size: number;
  weight?: Weight;
  /** Which part of the text is at its place. */
  anchor?: "start" | "middle" | "end";
}

export interface Letters {
  /** How wide a text is, from the edge of its first letter to the edge of its last one. */
  widthOf(text: string, style: Style): number;
  /** Writes a text as a path. The place is on the line below its letters. */
  write(text: string, place: Point, style: Style): string;
}

interface Outline {
  steps: Step[];
  left: number;
  right: number;
}

export function openLetters(renderer: Renderer): Letters {
  const outlines = new Map<string, Outline>();
  const known = new Set<string>();

  const draw = (text: string, weight: Weight): Outline => {
    const key = `${weight} ${text}`;
    let outline = outlines.get(key);
    if (!outline) {
      const style = { "font-family": FAMILY, "font-weight": WEIGHTS[weight], "font-size": UNIT };
      // The signs are at the odd places. They are taken from the letters for small sizes.
      const parts = text.split(SIGNS).map(escapeText);
      const words = parts.map((part, i) => (i % 2 ? element("tspan", { "font-weight": WEIGHTS.Medium }, part) : part));
      const content = element("text", style, words.join(""));
      const svg = element("svg", { xmlns: "http://www.w3.org/2000/svg", viewBox: "0 0 1 1" }, content);
      outline = readOutline(renderer.outline(svg));
      outlines.set(key, outline);
    }
    return outline;
  };

  /** Says which letters no font has. Marks belong to the letter before them, and spaces have no outline. */
  const checkLetters = (text: string): void => {
    for (const letter of text) {
      if (known.has(letter) || /[\p{Z}\p{C}\p{M}]/u.test(letter)) continue;
      const { steps } = draw(letter, "Medium");
      if (!steps.length || JSON.stringify(steps) === JSON.stringify(draw(MISSING, "Medium").steps)) {
        throw new Error(`The fonts have no letter for "${letter}". Add a font with --font`);
      }
      known.add(letter);
    }
  };

  const outlineOf = (text: string, { weight = "Medium" }: Style): Outline => {
    checkLetters(text);
    return draw(text, weight);
  };

  return {
    widthOf(text, style) {
      const { left, right } = outlineOf(text, style);
      return ((right - left) * style.size) / UNIT;
    },
    write(text, [x, y], style) {
      const { steps, left, right } = outlineOf(text, style);
      const from = { start: left, middle: (left + right) / 2, end: right }[style.anchor ?? "start"];
      const scale = style.size / UNIT;
      const move = ([letter, ...points]: Step): Step => [
        letter,
        ...points.map(([px, py]): Point => [x + (px - from) * scale, y + py * scale]),
      ];
      return writePath(steps.map(move));
    },
  };
}

/** Reads the paths in an SVG that resvg has written. All of their numbers are absolute. */
function readOutline(svg: string): Outline {
  const steps = [...svg.matchAll(/ d="([^"]*)"/g)].flatMap(([, path = ""]) =>
    [...path.matchAll(/([MLQCZ])([^MLQCZ]*)/g)].map(([, letter = "", list = ""]): Step => {
      const numbers = list.trim().split(/\s+/).filter(Boolean).map(Number);
      const points = range(numbers.length / 2).map((i): Point => [numbers[2 * i] ?? 0, numbers[2 * i + 1] ?? 0]);
      return [letter, ...points];
    }),
  );
  // The other points of a curve can be outside of it.
  const ends = steps.flatMap(([, ...points]) => points.at(-1)?.[0] ?? []);
  return { steps, left: Math.min(...ends), right: Math.max(...ends) };
}
