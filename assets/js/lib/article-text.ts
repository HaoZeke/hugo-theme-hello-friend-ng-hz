// The text of the article on a page, for everything that points to a place in it: notes, and comments on a quote.

import type {} from "../mathjax-config.ts";
import { isText } from "./dom.ts";
import { type ChapterText, type Piece, readText } from "./reader/text.ts";

const texts = new WeakMap<Element, ChapterText>();

/**
 * Runs something when the article has the text that it keeps. MathJax puts its drawings in the place of the TeX. If
 * it does not come, the TeX stays.
 */
export function whenDrawn(run: () => void): void {
  const drawn = window.MathJax?.startup?.promise;
  if (drawn) void drawn.catch(() => undefined).then(run);
  else run();
}

/** The text of an article. To read a long one takes a phone a moment, so everyone gets the same reading. */
export function articleText(content: Element): ChapterText {
  let text = texts.get(content);
  if (!text) {
    text = keepUp(content);
    texts.set(content, text);
  }
  return text;
}

/** Reads a text, and finds its pieces again when another script has divided their nodes, as one does for sentence lines. */
function keepUp(content: Element): ChapterText {
  const { text, pieces } = readText(content);
  let known = pieces;
  let isChecked = false;
  return {
    text,
    get pieces() {
      if (isChecked) return known;
      isChecked = true;
      queueMicrotask(() => {
        isChecked = false; // Nobody else divides anything before this.
      });
      if (!known.every(isWhole)) {
        const now = readText(content);
        // Something new can be there too, such as the output of a program. The places would be others then.
        if (now.text === text) known = now.pieces;
      }
      return known;
    },
  };
}

/** Whether a piece is still on the page, with all of its text in its node. */
function isWhole({ node, start, end }: Piece): boolean {
  return node.isConnected && (!isText(node) || node.length === end - start);
}
