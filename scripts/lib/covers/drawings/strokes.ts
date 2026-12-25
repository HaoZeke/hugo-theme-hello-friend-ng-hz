// The three strokes that begin a comment for Doxygen. The longer a post, the more lines a stroke has.

import type { Cover } from "../cover.ts";
import { MARGIN, filled, mix, range, rect } from "../pen.ts";

const [TOP, BOTTOM] = [312, 790];
/** How far the upper end of a stroke is to the right of the lower one. */
const LEAN = 132;

export function strokes({ book: { posts }, colors: { ink, accent } }: Cover): string {
  // With more than three posts, each stroke is for every third one. With fewer, a post has more than one stroke.
  const minutes = range(3).map((i) => {
    const own = posts.length < 3 ? [posts[i % posts.length]] : posts.filter((_, k) => k % 3 === i);
    return own.reduce((sum, post) => sum + (post?.minutes ?? 0), 0);
  });
  const longest = Math.max(1, ...minutes);
  return minutes
    .map((length, i) => {
      const count = Math.round(mix(9, 30, length / longest));
      const step = (BOTTOM - TOP) / count;
      const lines = range(count).map((k) => {
        const lean = LEAN * (1 - (k + 0.5) / count);
        return rect(MARGIN + 4 + i * 138 + lean, TOP + (k + 0.2) * step, 104, step * 0.6);
      });
      return filled(lines.join(""), i === 1 ? accent : ink);
    })
    .join("");
}
