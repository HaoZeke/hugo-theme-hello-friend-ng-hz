// What the covers are drawn with: numbers, points, paths, and the elements of an SVG.

/** The size of a cover, in its own unit. */
export const WIDTH = 600;
export const HEIGHT = 900;
/** The space beside its text. */
export const MARGIN = 48;

export const TURN = 2 * Math.PI;

export type Point = readonly [x: number, y: number];

export function range(count: number): number[] {
  return Array.from({ length: count }, (_, index) => index);
}

export const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max);

/** What is this share of the way from one number, or one point, to another. */
export const mix = (from: number, to: number, share: number): number => from + (to - from) * share;
export const mixPoints = (from: Point, to: Point, share: number): Point => [
  mix(from[0], to[0], share),
  mix(from[1], to[1], share),
];

export const distance = (from: Point, to: Point): number => Math.hypot(to[0] - from[0], to[1] - from[1]);

/** The point that is this far from another one. An angle of 0 leads to the right, and a larger one turns clockwise. */
export function around([x, y]: Point, far: number, angle: number): Point {
  return [x + far * Math.cos(angle), y + far * Math.sin(angle)];
}

/** A number with one digit after the point, or with more of them. */
export const short = (value: number, digits = 1): string => String(Math.round(value * 10 ** digits) / 10 ** digits);

/** A point as a path has it. */
export const at = ([x, y]: Point): string => `${short(x)} ${short(y)}`;

/** A part of a path: the letter that SVG has for it, such as "C", and the points that belong to it. */
export type Step = readonly [letter: string, ...points: Point[]];

/**
 * Writes a path with one digit after the point. Its points are relative to the one before, which takes less
 * room. They are measured from where that one is after rounding, so the errors do not add up.
 */
export function writePath(steps: readonly Step[]): string {
  let path = "";
  let last = "";
  let here: Point = [0, 0];
  let start = here;
  for (const [name, ...points] of steps) {
    // Only the first letter is absolute, so that a path can stand behind another one.
    const letter = path ? name.toLowerCase() : name;
    const places = points.map(([x, y]): Point => [Math.round(x * 10), Math.round(y * 10)]);
    const [fromX, fromY] = here;
    const numbers = places.map(([x, y]) => `${(x - fromX) / 10} ${(y - fromY) / 10}`).join(" ");
    path += (letter === last ? " " : letter) + numbers;
    last = name === "M" ? "" : letter; // More points behind an "M" would be a line.
    here = places.at(-1) ?? start;
    if (name === "M") start = here;
  }
  return path;
}

/** A line through these points. */
export function line(points: readonly Point[], isClosed = false): string {
  const steps = points.map((point, i): Step => [i ? "L" : "M", point]);
  return writePath(isClosed ? [...steps, ["Z"]] : steps);
}

/** A smooth curve through these points, as Catmull and Rom have described it. */
export function curve(points: readonly Point[], isClosed = false): string {
  const count = points.length;
  const at = (i: number): Point => points[isClosed ? (i + count) % count : clamp(i, 0, count - 1)] as Point;
  /** Where a curve bends that goes through a point in the direction from one point to another. */
  const bend = ([x, y]: Point, from: Point, to: Point): Point => [x + (to[0] - from[0]) / 6, y + (to[1] - from[1]) / 6];
  const steps = range(isClosed ? count : count - 1).map((i): Step => {
    const [from, to] = [at(i), at(i + 1)];
    return ["C", bend(from, at(i - 1), to), bend(to, at(i + 2), from), to];
  });
  return writePath([["M", at(0)], ...steps, ...(isClosed ? [["Z"] as const] : [])]);
}

export function circle([x, y]: Point, r: number): string {
  const half = `a${short(r)} ${short(r)} 0 1 0`;
  return `M${short(x - r)} ${short(y)}${half} ${short(2 * r)} 0${half} ${short(-2 * r)} 0z`;
}

export function rect(x: number, y: number, width: number, height: number): string {
  return `M${short(x)} ${short(y)}h${short(width)}v${short(height)}h${short(-width)}z`;
}

/** The part of a path that goes to a point on a circle with this radius, or on an ellipse with two of them. */
export function arc(to: Point, isClockwise: boolean, r: number, down = r): string {
  return `A${short(r)} ${short(down)} 0 0 ${isClockwise ? 1 : 0} ${at(to)}`;
}

type Attributes = Readonly<Record<string, string | number>>;

/** Areas in this color. */
export function filled(path: string, color: string, more: Attributes = {}): string {
  return element("path", { d: compact(path), fill: color, ...more });
}

/** Lines in this color. Their ends and corners are round. */
export function stroked(path: string, color: string, width: number, more: Attributes = {}): string {
  const round = { "stroke-linecap": "round", "stroke-linejoin": "round" };
  return element("path", { d: compact(path), fill: "none", stroke: color, "stroke-width": width, ...round, ...more });
}

export function group(attributes: Attributes, ...content: string[]): string {
  return element("g", attributes, content.join(""));
}

export function element(name: string, attributes: Attributes, content = ""): string {
  const write = (value: string | number): string => (typeof value === "number" ? short(value, 2) : value);
  const list = Object.entries(attributes).map(([key, value]) => ` ${key}="${write(value)}"`);
  return `<${name}${list.join("")}${content ? `>${content}</${name}>` : "/>"}`;
}

/** A text in an SVG. */
export const escapeText = (text: string): string => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

/** A minus sign also ends the number before it. */
export const compact = (path: string): string => path.replaceAll(" -", "-");
