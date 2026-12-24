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
  const heard = [...document.querySelectorAll('main [aria-hidden="true"]')].flatMap((mark) => {
    const [before, after] = [mark.previousSibling?.textContent ?? "", mark.nextSibling?.textContent ?? ""];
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
