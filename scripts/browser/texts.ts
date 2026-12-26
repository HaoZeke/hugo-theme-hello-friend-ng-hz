// What can be wrong with the texts of a page. These functions run in the browser, and return what they find.

/** What people read in attributes and lists look for in them, where it was escaped twice. */
export function escapedTwice(): string[] {
  const names = ["alt", "aria-label", "title", "data-title", "data-search"];
  return [...document.querySelectorAll("*")]
    .flatMap((element) => names.map((name) => element.getAttribute(name) ?? ""))
    .filter((text) => /&(?:amp|hellip|[mn]dash|[lr][ds]quo);/.test(text));
}

/**
 * Words that people read as one. For a screen reader, the space between them is in a part that is
 * hidden from it. For the others, it was at the end of a text in a flex box, which drops it there.
 */
export const joinedWords = (): string[] => {
  /** Whether a part has lines of its own, as a figure has. What stands before and after it is read apart then. */
  const isBlock = (part: Node | null): boolean =>
    part instanceof Element &&
    !/^(?:inline|contents|none)/.test(getComputedStyle(part).display) &&
    !/flex|grid/.test(getComputedStyle(part.parentElement ?? part).display);
  const heard = [...document.querySelectorAll('main [aria-hidden="true"]')].flatMap((mark) => {
    const beside = [mark.previousSibling, mark.nextSibling];
    if ([mark, ...beside].some(isBlock)) return [];
    const [before = "", after = ""] = beside.map((node) => node?.textContent ?? "");
    return /\w$/.test(before) && /^\w/.test(after) ? [`${before.slice(-20)}${after.slice(0, 20)}`] : [];
  });
  const range = document.createRange();
  const edgesOf = (node: Node): DOMRect => {
    range.selectNode(node);
    return range.getBoundingClientRect();
  };
  const boxes = [...document.querySelectorAll("main *")].filter((box) => /flex$/.test(getComputedStyle(box).display));
  const seen = boxes.flatMap((box) => [...box.childNodes]).flatMap((node) => {
    const next = node.nextSibling;
    if (!next || !(node instanceof Text || next instanceof Text)) return [];
    const words = `${node.textContent}|${next.textContent}`;
    const isJoined = /\w(?:\s+\||\|\s)\s*\w/.test(words) && Math.abs(edgesOf(next).left - edgesOf(node).right) < 1;
    return isJoined ? [words.replace(/\s+/g, " ")] : [];
  });
  return [...heard, ...seen];
};

/**
 * The numbers of footnotes and the formulas in a text that stand in another line than a mark beside them, or, for
 * a number, than the word before it. A browser can end a line on both sides of such a box. Where it must not, the
 * number or the mark can reach over the edge of the text instead, and these count as well.
 */
export const strayMarks = (): string[] => {
  const NUMBERS = ".footnote-ref, .footnote-popover__btn";
  const FORMULAS = 'mjx-container:not([display="true"]), .katex';
  const BLOCKS = "p, li, dt, dd, th, td, figcaption, blockquote, h1, h2, h3, h4, h5, h6";
  const boxes = [...document.querySelectorAll(`.post-content :is(${NUMBERS}, ${FORMULAS})`)];
  const range = document.createRange();
  /** The middle of the first line of something, or of its last one. */
  const middleOf = (part: Element | Range, line: 0 | -1): number => {
    const box = [...part.getClientRects()].filter(({ width }) => width > 0).at(line);
    return box ? (box.top + box.bottom) / 2 : Number.NaN;
  };
  return boxes.flatMap((box) => {
    if (!box.checkVisibility() || box.closest("[popover]")) return [];
    const block = box.closest(BLOCKS) ?? document.body;
    const lineHeight = Number.parseFloat(getComputedStyle(block).lineHeight);
    const edges = [...block.getClientRects()];
    /** The letters at the end of a line can be some pixels wider than their room. */
    const isInText = (part: Element | Range): boolean =>
      [...part.getClientRects()].every(({ left, right }) =>
        edges.some((edge) => left > edge.left - 3 && right < edge.right + 3),
      );
    const texts = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    const textBeside = (step: "previousNode" | "nextNode"): Text | null => {
      texts.currentNode = box;
      let text = texts[step]();
      while (text && box.contains(text)) text = texts[step]();
      return text as Text | null;
    };
    const isInLine = (text: Text, letter: number, [ofText, ofBox]: [0 | -1, 0 | -1]): boolean => {
      range.setStart(text, letter);
      range.setEnd(text, letter + 1);
      const formula = text.parentElement?.closest(FORMULAS);
      if (Math.abs(middleOf(formula ?? range, ofText) - middleOf(box, ofBox)) > lineHeight / 2) return false;
      return formula ? true : isInText(range);
    };
    const [before, after] = [textBeside("previousNode"), textBeside("nextNode")];
    const belongsToIt = box.matches(NUMBERS) ? /[^ \n\t]$/ : /[\p{Ps}\p{Pi}\p{Pf}"'\u00a0\u202f]$/u;
    const isWhole =
      (!box.matches(NUMBERS) || isInText(box)) &&
      (!before || !belongsToIt.test(before.data) || isInLine(before, before.length - 1, [-1, 0])) &&
      (!after || !/^[\p{Pe}\p{Pi}\p{Pf}\p{Pd}\p{Po}]/u.test(after.data) || isInLine(after, 0, [0, -1]));
    const words = [before?.data.slice(-20), box.textContent?.slice(0, 20), after?.data.slice(0, 20)];
    return isWhole ? [] : [words.join("|").replace(/\s+/g, " ")];
  });
};

/** The parts of formulas in MathML that have more or fewer parts of their own than they need. */
export const brokenFormulas = (): string[] => {
  const needed = { mfrac: 2, mroot: 2, msub: 2, msup: 2, munder: 2, mover: 2, msubsup: 3, munderover: 3 };
  return Object.entries(needed).flatMap(([name, count]) => {
    const broken = [...document.querySelectorAll(name)].filter(({ childElementCount }) => childElementCount !== count);
    return broken.map(({ outerHTML }) => outerHTML);
  });
};

/** Text that vanishes in forced colors, because it has the color of the box that the browser puts behind it. */
export const lostTexts = (): string[] => {
  const sample = document.body.appendChild(document.createElement("div"));
  sample.style.color = "Canvas";
  const { color: colorOfBox } = getComputedStyle(sample);
  sample.remove();
  return [...document.body.querySelectorAll("*")].flatMap((element) => {
    const isText = [...element.childNodes].some((node) => node instanceof Text && node.data.trim());
    const { color, forcedColorAdjust } = getComputedStyle(element);
    const isLost = isText && color === colorOfBox && forcedColorAdjust === "auto";
    return isLost ? [`${element.className}: ${element.textContent}`] : [];
  });
};
