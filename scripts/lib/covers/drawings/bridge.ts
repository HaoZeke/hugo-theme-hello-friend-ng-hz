// A bridge that hangs on its cables. Each pylon has one cable on either side for every post.

import type { Cover } from "../cover.ts";
import { filled, group, line, mix, range, rect, stroked } from "../pen.ts";

/** The upper end of the pylons, and the road. */
const TOP = 316;
const ROAD = 706;

export function bridge({ book: { posts }, colors: { ink, accent } }: Cover): string {
  /** The cables of a pylon, at this share of their height. A share below 0 is for what the water shows of them. */
  const cables = (x: number, part: number): string =>
    [-1, 1]
      .flatMap((side) =>
        range(posts.length).map((i) => {
          const share = (i + 1) / posts.length;
          const height = (ROAD - TOP - 14) * mix(0.5, 1, share) * part;
          return line([[x, ROAD - height], [x + side * mix(18, 222, share), ROAD]]);
        }),
      )
      .join("");
  const pylon = (x: number): string => rect(x - 4.5, TOP, 9, ROAD - TOP + 34);
  const [left, right] = [150, 450];
  return [
    group({ opacity: 0.32 }, stroked(cables(left, -0.2), accent, 1.6), stroked(cables(right, -0.2), ink, 1.6)),
    stroked(cables(right, 1), ink, 2.2),
    stroked(cables(left, 1), accent, 2.2),
    filled(pylon(right), ink),
    filled(pylon(left), accent),
    filled(rect(-10, ROAD - 4, 620, 8), ink),
  ].join("");
}
