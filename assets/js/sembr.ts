// Every sentence of a post on a line of its own, for readers who want that. A mark in the text says
// where a line starts, and the style sheet makes a new line of it. scripts/prepare-snapper.ts
// can put the marks into the pages of a built site. Paragraphs without them get them here.

import { t } from "./lib/i18n.ts";
import {
  type NodeReader,
  NO_TEXT,
  TEXT,
  abbreviationsOf,
  formattedStarts,
  lineStarts,
  mayHaveSentences,
  placesOf,
  readParagraph,
  simpleStarts,
} from "./lib/line-breaks.ts";
import { importModule, once, withTimeout } from "./lib/once.ts";
import { onPreferenceChange, savePreference } from "./lib/preference.ts";
import { SENTENCE_LINES, applySentenceLines } from "./lib/sentence-lines.ts";
import { type Snapper, formatterWith } from "./lib/snapper.ts";
import { sameOriginUrl } from "./lib/urls.ts";

const BUTTONS = ".sembr-toggle, [data-sembr-toggle]";
const WANTED = `p, ${BUTTONS}`;
const PARAGRAPHS = TEXT.map((part) => `${part} p:not([data-snapper-done])`).join();
/** How long Snapper can take to load, in milliseconds. */
const PATIENCE = 10_000;

/** The nodes of this page. */
const nodes: NodeReader<Node> = {
  textOf: (node) => (node.nodeType === Node.TEXT_NODE ? (node.nodeValue ?? "") : undefined),
  isOneOf: (node, selectors) => node instanceof Element && node.matches(selectors.join()),
  childrenOf: (node) => node.childNodes,
};

const { dataset: root } = document.documentElement;
const script: DOMStringMap = document.currentScript?.dataset ?? {};
const usual = setting("sembrDefault");
const engine = setting("snapperEngine");
const snapperUrl = sameOriginUrl(setting("snapperWasm"));
const language = setting("snapperLang");
const clauseBreaks = setting("snapperClauseBreaks") === "true";
const lowercaseStarts = setting("snapperLowercaseStarts") === "true";
const maxWidth = Number(setting("snapperMaxWidth"));
const abbreviations = setting("snapperExtraAbbr").split(/[,\s]+/).filter(Boolean);

type Finder = (text: string) => number[];

const rules = { clauseBreaks, lowercaseStarts, abbreviations: abbreviationsOf(language, abbreviations) };
const findBySimpleRules: Finder = (text) => simpleStarts(text, rules);

const loadSnapper = once(async (failures): Promise<Finder> => {
  const snapper = await importModule<Snapper>(snapperUrl, failures);
  await snapper.default();
  const format = formatterWith(snapper, { language, clauseBreaks, lowercaseStarts, maxWidth, abbreviations });
  return (text) => formattedStarts(text, format);
});

let waiting: ReturnType<typeof setTimeout> | undefined;

show();
onPreferenceChange(SENTENCE_LINES, show);
window.toggleSembr = toggle;
document.addEventListener("click", ({ target }) => {
  if (target instanceof Element && target.closest(BUTTONS)) toggle();
});

// Text or a button can also come later, for example when a script replaces a part of the page.
new MutationObserver((changes) => {
  const added = changes.flatMap(({ addedNodes }) => [...addedNodes]);
  if (added.some((node) => node instanceof Element && (node.matches(WANTED) || node.querySelector(WANTED)))) {
    waiting ??= setTimeout(() => {
      waiting = undefined;
      update();
    }, 50);
  }
}).observe(document.body, { childList: true, subtree: true });

/** A setting of the site. A copy of the theme's page layout may not have it, but then the script does. */
function setting(name: string): string {
  return root[name] || script[name] || "";
}

function toggle(): void {
  savePreference(SENTENCE_LINES, root.sembr === "on" ? "off" : "on");
  show();
}

function show(): void {
  applySentenceLines(usual);
  update();
}

/** Makes the buttons and the paragraphs that are on the page now fit the choice. */
function update(): void {
  const isOn = root.sembr === "on";
  const text = isOn ? t("sembrOn", "on") : t("sembrOff", "off");
  for (const button of document.querySelectorAll<HTMLElement>(BUTTONS)) {
    button.hidden = false;
    button.setAttribute("aria-pressed", String(isOn));
    const label = button.querySelector(".sembr-state");
    // Every new text would be another change of the page.
    if (label && label.textContent !== text) label.textContent = text;
  }
  if (isOn) void markLines();
}

/** Puts the marks into the paragraphs that have none yet. */
async function markLines(): Promise<void> {
  const paragraphs = [...document.querySelectorAll<HTMLElement>(PARAGRAPHS)].filter(
    (paragraph) =>
      !paragraph.closest(NO_TEXT.join()) && (maxWidth || mayHaveSentences(readParagraph(paragraph, nodes).text)),
  );
  if (!paragraphs.length) return;
  for (const paragraph of paragraphs) paragraph.dataset.snapperDone = "";
  const find = await findSentences();
  // MathJax keeps offsets into the original text nodes until it replaces the TeX.
  // A sentence break would split a node under it. If typesetting fails, keep the TeX.
  const typesetting = window.MathJax?.startup?.promise;
  if (typesetting) await typesetting.catch(() => undefined);
  for (const paragraph of paragraphs) {
    // Read again, since other scripts have had time to change it, for example for mathematics.
    const content = readParagraph(paragraph, nodes);
    for (const { piece, at } of placesOf(content, lineStarts(content.text, find))) {
      const mark = document.createElement("span");
      mark.className = "snapper-br";
      if (at === undefined) (piece.outermost as ChildNode).after(mark);
      else (piece.node as Text).splitText(at).before(mark);
    }
  }
}

/** Snapper, if the site has it and it works in time, or the simple rules. */
async function findSentences(): Promise<Finder> {
  if (engine === "precomputed") return () => [];
  if (engine === "js" || !snapperUrl) return findBySimpleRules;
  try {
    const find = await withTimeout(loadSnapper(), PATIENCE);
    return (text) => {
      try {
        return find(text);
      } catch {
        return findBySimpleRules(text);
      }
    };
  } catch {
    return findBySimpleRules;
  }
}
