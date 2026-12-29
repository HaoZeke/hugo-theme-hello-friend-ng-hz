// Reading-comfort preferences for standalone blog articles. Shared between theme-init.ts (before
// first paint, zero FOUC) and article-reading.ts (the interactive toolbar).

import { readRecord, savePreference } from "./preference.ts";

export const ARTICLE_READING_KEY = "hf-article-reading";

export type ArticleFont = "usual" | "serif" | "sans" | "hyperlegible" | "opendyslexic";
export type ArticleLines = "tight" | "normal" | "loose";
export type ArticleMeasure = "narrow" | "normal" | "wide";
export type ArticleSurface = "usual" | "paper" | "sepia" | "contrast";

export interface ArticleReadingPrefs {
  font: ArticleFont;
  size: number;
  lines: ArticleLines;
  measure: ArticleMeasure;
  surface: ArticleSurface;
}

export const DEFAULT_ARTICLE_READING: Readonly<ArticleReadingPrefs> = {
  font: "usual",
  size: 100,
  lines: "normal",
  measure: "normal",
  surface: "usual",
};

const FONTS = new Set<ArticleFont>(["usual", "serif", "sans", "hyperlegible", "opendyslexic"]);
const LINES = new Set<ArticleLines>(["tight", "normal", "loose"]);
const MEASURES = new Set<ArticleMeasure>(["narrow", "normal", "wide"]);
const SURFACES = new Set<ArticleSurface>(["usual", "paper", "sepia", "contrast"]);

const MIN_SIZE = 80;
const MAX_SIZE = 160;
const STEP_SIZE = 10;

function pick<T extends string>(value: unknown, allowed: ReadonlySet<T>, fallback: T): T {
  return typeof value === "string" && allowed.has(value as T) ? (value as T) : fallback;
}

function normalizeSize(value: unknown): number {
  const num = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  if (!Number.isFinite(num)) return DEFAULT_ARTICLE_READING.size;
  const snapped = Math.round(num / STEP_SIZE) * STEP_SIZE;
  return Math.min(MAX_SIZE, Math.max(MIN_SIZE, snapped));
}

export function normalizeArticleReading(raw: Record<string, unknown>): ArticleReadingPrefs {
  return {
    font: pick(raw.font, FONTS, DEFAULT_ARTICLE_READING.font),
    size: normalizeSize(raw.size),
    lines: pick(raw.lines, LINES, DEFAULT_ARTICLE_READING.lines),
    measure: pick(raw.measure, MEASURES, DEFAULT_ARTICLE_READING.measure),
    surface: pick(raw.surface, SURFACES, DEFAULT_ARTICLE_READING.surface),
  };
}

export function readArticleReading(): ArticleReadingPrefs {
  return normalizeArticleReading(readRecord(ARTICLE_READING_KEY));
}

export function saveArticleReading(prefs: ArticleReadingPrefs): boolean {
  const clean = normalizeArticleReading(prefs as unknown as Record<string, unknown>);
  return savePreference(ARTICLE_READING_KEY, JSON.stringify(clean));
}

/** Applies article reading preferences to the root element without leaving noise for default values. */
export function applyArticleReading(
  prefs: ArticleReadingPrefs,
  root: HTMLElement = document.documentElement,
): void {
  const clean = normalizeArticleReading(prefs as unknown as Record<string, unknown>);
  const setOrClear = (key: keyof DOMStringMap, value: string, usual: string): void => {
    if (value === usual) delete root.dataset[key];
    else root.dataset[key] = value;
  };
  setOrClear("articleFont", clean.font, DEFAULT_ARTICLE_READING.font);
  setOrClear("articleLines", clean.lines, DEFAULT_ARTICLE_READING.lines);
  setOrClear("articleMeasure", clean.measure, DEFAULT_ARTICLE_READING.measure);
  setOrClear("articleSurface", clean.surface, DEFAULT_ARTICLE_READING.surface);
  if (clean.size === DEFAULT_ARTICLE_READING.size) {
    delete root.dataset.articleSize;
    root.style.removeProperty("--article-size");
  } else {
    root.dataset.articleSize = String(clean.size);
    root.style.setProperty("--article-size", String(clean.size / 100));
  }
}
