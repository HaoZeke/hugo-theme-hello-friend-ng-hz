// What a voice says for a formula: a short one in words, and a long one only by its name, since nobody
// can follow it by ear.

/** A formula has no more words than this when it is read out. */
const LONGEST = 9;

/** Commands that are said as they are called. */
const NAMES = new Set(
  (
    "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon " +
    "phi chi psi omega log"
  ).split(" "),
);
const SIGNS = new Map([
  ["=", "equals"],
  ["+", "plus"],
  ["-", "minus"],
  ["−", "minus"],
  ["/", "over"],
  ["%", "percent"],
  ["\\%", "percent"],
  ["<", "less than"],
  [">", "greater than"],
  ["\\le", "at most"],
  ["\\leq", "at most"],
  ["\\ge", "at least"],
  ["\\geq", "at least"],
  ["\\approx", "about"],
  ["\\times", "times"],
  ["\\cdot", "times"],
  ["\\to", "to"],
  ["→", "to"],
  ["^", "to the"],
  [",", ","],
  ["_", ""], // An index is said after its letter.
  ["\\,", ""], // A space
]);

/** A word in quotes, a command, a number or any other sign. Braces only hold these together. */
const PARTS = /"[^"]+"|\\[a-z]+|\d+(?:,\d{3})*(?:\.\d+)?|\\?[^\s{}]/giu;

/** What a voice says for TeX with its delimiters. A stop or a comma at its end stays. */
export function sayFormula(tex: string): string {
  const [, formula = "", stop = ""] =
    /^(?:\\[([]|\$\$)?([^]*?)([.,;]?)\s*(?:\\[)\]]|\$\$)?$/.exec(tex.trim()) ?? [];
  const words = [...inOrder(formula).matchAll(PARTS)].map(({ 0: part }) => wordFor(part)).filter((word) => word !== "");
  const isShort = words.length <= LONGEST && !words.includes(undefined);
  return (isShort ? words.join(" ").replaceAll(" ,", ",") : "formula") + stop;
}

/** Writes what no sign stands for as a word in quotes, where it is said: "x squared", "mu hat", "f of x". */
function inOrder(formula: string): string {
  return formula
    .replace(/\\(?:mathrm|mathbf|operatorname|text)\{([\w ]+)\}/g, ' "$1" ')
    .replace(/\\(hat|bar)\s*(?:\{([^{}]*)\}|(\\[a-z]+|[a-z]))/gi, ' $2$3 "$1" ')
    .replace(/\((\\[a-z]+|[a-z])\)/gi, ' "of" $1 ')
    .replace(/\^(?:2(?!\d)|\{2\})/g, ' "squared" ')
    .replace(/\^(?:3(?!\d)|\{3\})/g, ' "cubed" ');
}

/** The word for a part of a formula. Undefined when there is none. */
function wordFor(part: string): string | undefined {
  if (/^[\p{L}\p{N}]/u.test(part)) return part;
  if (part.startsWith('"')) return part.slice(1, -1);
  const name = part.slice(1);
  return NAMES.has(name.toLowerCase()) ? name : SIGNS.get(part);
}
