// The moons of a month. A post came out under each of the colored ones.

import type { Cover } from "../cover.ts";
import { MARGIN, type Point, TURN, WIDTH, arc, at, circle, filled, range, stroked } from "../pen.ts";

/** A new moon, and how many days it takes to the next one. */
const NEW_MOON = Date.UTC(2000, 0, 6, 18, 14);
const MONTH = 29.530588853;
const DAY = 86_400_000;

const [COLUMNS, ROWS] = [6, 5];
const NIGHTS = COLUMNS * ROWS;
const RADIUS = 32;

/** The night of the month that has the moon of this day. */
function nightOf(date: string): number {
  const months = (Date.parse(date) - NEW_MOON) / DAY / MONTH;
  return Math.floor((months - Math.floor(months)) * NIGHTS);
}

/** The part of the moon that is lit in a night. */
function lightOf(night: number, [x, y]: Point): string {
  const share = (night + 0.5) / NIGHTS;
  const [top, bottom]: [Point, Point] = [[x, y - RADIUS], [x, y + RADIUS]];
  // In the first half of the month the right side is lit, and in the second half the left side.
  const isGrowing = share < 0.5;
  // The other edge of the light is half of an ellipse. Of a thin moon, it is on the lit side.
  const across = Math.cos(share * TURN);
  const isThin = across > 0;
  const edge = arc(top, isGrowing !== isThin, Math.abs(across) * RADIUS, RADIUS);
  return `M${at(top)}${arc(bottom, isGrowing, RADIUS)}${edge}z`;
}

export function moons({ book: { posts }, colors: { ink, accent } }: Cover): string {
  const nights = new Set(posts.flatMap(({ date }) => (date ? nightOf(date) : [])));
  const pitch = (WIDTH - 2 * MARGIN - 2 * RADIUS) / (COLUMNS - 1);
  return range(NIGHTS)
    .map((night) => {
      const [column, row] = [night % COLUMNS, Math.floor(night / COLUMNS)];
      const moon: Point = [MARGIN + RADIUS + column * pitch, 354 + row * 96];
      const color = nights.has(night) ? accent : ink;
      const edge = stroked(circle(moon, RADIUS), color, 1.8, { "stroke-opacity": 0.55 });
      return filled(lightOf(night, moon), color) + edge;
    })
    .join("");
}
