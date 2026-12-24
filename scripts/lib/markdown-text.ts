// The marks of Markdown: puts them around texts, and keeps the other text of a page from looking like them.
// The dialect is that of GitHub, which has formulas between dollar signs.

import { FORMULA } from "../../assets/js/lib/line-breaks.ts";
import { collapse } from "../../assets/js/lib/text.ts";

/** Stands for a <br> until the paragraph around it is complete. */
export const BREAK = "\uE000";
/** Stands for the end of a line in a formula until then. */
const FORMULA_LINE = "\uE001";

/** Characters that would be marks where they are. In other places, the same characters stay as they are. */
const MARKS = new RegExp(
  [
    String.raw`\\(?=[!-/:-@[-\x60{-~\s]|$)`, // A backslash that would take away the meaning of what comes next.
    String.raw`\x60`,
    String.raw`(?<!\s)\*|\*(?!\s)`,
    String.raw`(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])`, // One in a_name is no mark.
    String.raw`~(?=~)|(?<=~)~`,
    String.raw`\[(?=\^|[^[\]]*\][(:[])`, // A footnote, a link, or the address for one.
    String.raw`<(?=[\p{L}/!?]|$)`, // HTML, also when the next element has the rest of it.
    String.raw`&(?=#?\w+;)`,
    String.raw`\$(?=[^\s$](?:[^$]*[^\s$])?\$(?!\d))`, // A formula.
  ].join("|"),
  "gu",
);

/** Starts of a line that would make a list, a heading, a quote or a table of it. */
const LINE_MARK = /^(\d{1,9}(?=[.)](?:\s|$))|(?=[-+*](?:\s|$)|(?:=+|-+)\s*$|>|#{1,6}(?:\s|$)|\|))/gm;

/** Starts of blocks that have marks of their own. They can follow a text without an empty line between them. */
const MARKED_BLOCK = /^(?:- |1\. |```|> )/;

/** The line below the head of a table says where the texts of a column are. */
const SIDES = new Map([
  ["center", ":-:"],
  ["right", "--:"],
]);

/** A text of a page, with the formulas in it. */
export function plain(text: string): string {
  let result = "";
  let done = 0;
  for (const { 0: source, index } of text.matchAll(FORMULA)) {
    const tex = source.startsWith("\\begin") ? source : source.slice(2, -2);
    result += withoutMarks(text.slice(done, index)) + formula(tex, !source.startsWith("\\("));
    done = index + source.length;
  }
  return result + withoutMarks(text.slice(done));
}

function withoutMarks(text: string): string {
  // A space that keeps words together is no part of this.
  return text.replace(/[ \t\n\f\r]+/g, (space) => (space.includes("\n") ? "\n" : " ")).replace(MARKS, "\\$&");
}

/** A formula in TeX. When it is displayed, it has lines of its own in the paragraph around it. */
export function formula(tex: string, isDisplayed: boolean): string {
  const lines = tex.split("\n").map((line) => line.trim()).filter(Boolean);
  if (!lines.length) return "";
  if (!isDisplayed) return `$${joinedLines(lines, false)}$`;
  return `\n${joinedLines(["$$", ...lines, "$$"], true)}\n`;
}

/** Markdown looks for lists and headings before it looks for formulas, so no line may start like one of them. */
function joinedLines(lines: string[], keepsLines: boolean): string {
  return lines.reduce((text, line, index) => {
    const isAfterComment = /(?<!\\)%/.test(lines[index - 1] ?? "");
    const isOwnLine = isAfterComment || (keepsLines && line.search(LINE_MARK) !== 0);
    return text + (isOwnLine ? FORMULA_LINE : " ") + line;
  });
}

/** Puts marks around a text, inside of the spaces that it starts or ends with. */
export function marked(text: string, start: string, end = start): string {
  const [, before = "", words = "", after = ""] = /^([\s\uE000]*)([^]*?)([\s\uE000]*)$/.exec(text) ?? [];
  return before + (words && start + words + end) + after;
}

/** Words in bold, unless some of them are already. */
export function bold(words: string): string {
  return words.includes("**") ? words : marked(words, "**");
}

/** The text of a page between two of its blocks. Where it has two <br> in a row, a new paragraph starts. */
export function paragraphs(text: string): string[] {
  return text.split(/(?:\s*\uE000){2,}/).flatMap((part) => {
    const words = part.replace(/ *\n\s*/g, "\n").replace(/ {2,}/g, " ").replace(/^[\s\uE000]+|[\s\uE000]+$/g, "");
    if (!words) return [];
    return words.replace(/ ?\uE000[ \n]?/g, "\\\n").replace(LINE_MARK, "$1\\").replaceAll(FORMULA_LINE, "\n");
  });
}

/** A text for a place that has only one line, such as a heading. */
export function oneLine(text: string): string {
  return text.replace(/[\s\uE000\uE001]+/g, " ").trim();
}

export function codeSpan(text: string): string {
  const code = collapse(text);
  const fence = fenceFor(code, 1);
  const space = /^`|`$/.test(code) ? " " : "";
  return code && fence + space + code + space + fence;
}

/** A block of code. `info` stands behind its first fence. */
export function codeBlock(code: string, info: string): string {
  const fence = fenceFor(code, 3);
  return `${fence}${info}\n${code.replace(/\n+$/, "")}\n${fence}`;
}

/** Backticks that are more in a row than those in the code. */
function fenceFor(code: string, min: number): string {
  const runs = [...code.matchAll(/`+/g)].map(([run]) => run.length + 1);
  return "`".repeat(Math.max(min, ...runs));
}

/** Blocks as one text. */
export function joined(blocks: string[]): string {
  return blocks.filter(Boolean).join("\n\n");
}

export function quote(blocks: string[]): string {
  const text = joined(blocks);
  return text && text.split("\n").map((line) => `> ${line}`.trimEnd()).join("\n");
}

/** A quote that GitHub shows as an alert. `word` is one of its words for that, such as "NOTE". */
export function callout(word: string, blocks: string[]): string {
  const text = joined(blocks);
  return text && quote([`[!${word}]\n${text}`]);
}

/** Blocks behind a label such as "A term:". Text starts on the same line. */
export function labelled(label: string, [first = "", ...others]: string[]): string[] {
  return MARKED_BLOCK.test(first) ? [label, first, ...others] : [`${label} ${first}`.trim(), ...others];
}

/** A list. Each item has its own blocks. In a loose list, there is an empty line between any two of them. */
export function list(items: string[][], isLoose: boolean, markOf = (_index: number): string => "- "): string {
  return items
    .map(([first = "", ...others], index) => {
      const mark = markOf(index);
      const rest = others.map((block) => (isLoose || !MARKED_BLOCK.test(block) ? "\n\n" : "\n") + block);
      return (mark + indented(first + rest.join(""), mark.length)).trimEnd();
    })
    .join(isLoose ? "\n\n" : "\n");
}

/** A table. Its first row is the head. `sides` has "center" or "right" for columns that are not on the left. */
export function table(rows: string[][], sides: string[]): string {
  const columns = [...Array(Math.max(0, ...rows.map((row) => row.length))).keys()];
  if (!columns.length) return "";
  const line = (cells: string[]): string =>
    `| ${columns.map((index) => (cells[index] ?? "").replaceAll("|", "\\|")).join(" | ")} |`;
  const [head = [], ...others] = rows;
  const rule = columns.map((index) => SIDES.get(sides[index] ?? "") ?? "---");
  return [head, rule, ...others].map(line).join("\n");
}

/** Puts spaces in front of every line of a text but the first. */
export function indented(text: string, width: number): string {
  return text.replace(/\n(?=[^\n])/g, `\n${" ".repeat(width)}`);
}
