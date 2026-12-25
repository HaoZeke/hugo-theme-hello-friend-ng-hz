// A tunnel to another machine.

import type { Cover } from "../cover.ts";
import { type Point, circle, filled, mixPoints, range, stroked } from "../pen.ts";

const RINGS = 12;
/** The first ring and the last one. Each of them is in the one before. */
const NEAR = { center: [290, 560] as Point, r: 234 };
const FAR = { center: [381, 457] as Point, r: 21 };

export function tunnel({ colors: { ink, accent } }: Cover): string {
  const rings = range(RINGS).map((i) => {
    const r = NEAR.r * (FAR.r / NEAR.r) ** (i / (RINGS - 1));
    const center = mixPoints(NEAR.center, FAR.center, (NEAR.r - r) / (NEAR.r - FAR.r));
    return stroked(circle(center, r), ink, 1 + 0.036 * r);
  });
  return rings.join("") + filled(circle(FAR.center, 12), accent);
}
