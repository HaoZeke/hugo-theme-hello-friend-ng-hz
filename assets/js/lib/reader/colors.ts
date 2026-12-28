// The four colors of highlights, with the names that the reader can give them.

import { t } from "../i18n.ts";
import { isRecord, text } from "../json.ts";
import { onPreferenceChange, readRecord, savePreference } from "../preference.ts";

/** The four colors that this reader draws. The first is the default for highlights without one. */
export const HIGHLIGHT_COLORS = ["green", "yellow", "blue", "pink"] as const;
export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number];
export const DEFAULT_COLOR: HighlightColor = "green";

export const DEFAULT_COLOR_NAMES: Readonly<Record<HighlightColor, string>> = {
  green: "Green",
  yellow: "Yellow",
  blue: "Blue",
  pink: "Pink",
};

const COLOR_KEYS: Readonly<Record<HighlightColor, string>> = {
  green: "readerColorGreen",
  yellow: "readerColorYellow",
  blue: "readerColorBlue",
  pink: "readerColorPink",
};

/** The localized default name for one of the four colors. */
export function defaultColorName(color: HighlightColor): string {
  return t(COLOR_KEYS[color], DEFAULT_COLOR_NAMES[color]);
}

function isDefaultColorName(color: HighlightColor, label: string): boolean {
  return label === DEFAULT_COLOR_NAMES[color] || label === defaultColorName(color);
}

const STORAGE_KEY = "hf-colors";
const MAX_NAME = 40;

/** Hex values from Thorium Reader's annotation export, mapped to their standard names. */
const HEX_TO_NAME: Readonly<Record<string, string>> = {
  "#eb9694": "pink",
  "#fad0c3": "orange",
  "#fef3bd": "yellow",
  "#c1eac5": "green",
  "#bed3f3": "blue",
  "#d4c4fb": "purple",
};

/** Colors from other readers that have no swatch of their own here are drawn in the nearest one. */
const FOREIGN_DISPLAY: Readonly<Record<string, HighlightColor>> = {
  orange: "yellow",
  purple: "pink",
};

export interface Colors {
  /** The color chosen last, used by "Highlight", "h", and "Note" on a new selection. */
  chosen(): HighlightColor;
  choose(color: HighlightColor): void;
  /** The label shown for a mark's color, using the reader's name if one is set. */
  nameOf(color: string | undefined): string;
  /** The custom name set for one of the four colors, or "" when it keeps its usual name. */
  customName(color: HighlightColor): string;
  rename(color: HighlightColor, name: string): void;
  /** Only the colors whose names differ from the usual ones. */
  customNames(): Partial<Record<HighlightColor, string>>;
  /** Adopts custom names from a file for colors that still have their usual name here. */
  merge(others: Partial<Record<HighlightColor, string>>): boolean;
}

export function isHighlightColor(value: string): value is HighlightColor {
  return (HIGHLIGHT_COLORS as readonly string[]).includes(value);
}

/** Normalizes a custom color name from input or a file. */
export function sanitizeColorName(value: unknown): string {
  return text(value).replace(/\s+/g, " ").trim().slice(0, MAX_NAME);
}

/** Normalizes a color from storage or a file. Unknown names stay as written so they survive a round trip. */
export function normalizeColor(value: unknown): string | undefined {
  const raw = text(value).trim().toLowerCase();
  if (!raw) return undefined;
  return HEX_TO_NAME[raw] ?? raw;
}

/** Which of the four colors this reader draws for a mark's stored color. */
export function displayColor(color: string | undefined): HighlightColor {
  const normalized = normalizeColor(color);
  if (!normalized) return DEFAULT_COLOR;
  if (isHighlightColor(normalized)) return normalized;
  return FOREIGN_DISPLAY[normalized] ?? DEFAULT_COLOR;
}

/** The CSS highlight layer name for a color, with or without a note. Green keeps the original names. */
export function highlightName(color: HighlightColor, hasNote: boolean): string {
  const base = hasNote ? "reader-note" : "reader-mark";
  return color === DEFAULT_COLOR ? base : `${base}-${color}`;
}

/** Keeps the chosen color and any custom names in the browser. The function runs after every change. */
export function keepColors(onChange: () => void): Colors {
  let active: HighlightColor = DEFAULT_COLOR;
  let names: Partial<Record<HighlightColor, string>> = {};

  const read = (): void => {
    const kept = readRecord(STORAGE_KEY);
    const storedChosen = normalizeColor(kept.chosen);
    active = storedChosen && isHighlightColor(storedChosen) ? storedChosen : DEFAULT_COLOR;
    const nextNames: Partial<Record<HighlightColor, string>> = {};
    if (isRecord(kept.names)) {
      for (const color of HIGHLIGHT_COLORS) {
        const label = sanitizeColorName(kept.names[color]);
        if (label && !isDefaultColorName(color, label)) nextNames[color] = label;
      }
    }
    names = nextNames;
  };
  const save = (): void => {
    const record: Record<string, unknown> = {};
    if (active !== DEFAULT_COLOR) record.chosen = active;
    if (Object.keys(names).length) record.names = names;
    savePreference(STORAGE_KEY, JSON.stringify(record));
    read();
    onChange();
  };

  read();
  onPreferenceChange(STORAGE_KEY, () => {
    read();
    onChange();
  });

  return {
    chosen: () => active,
    choose(color) {
      read();
      if (active === color) return;
      active = color;
      save();
    },
    nameOf(color) {
      const shown = displayColor(color);
      return names[shown] ?? defaultColorName(shown);
    },
    customName: (color) => names[color] ?? "",
    rename(color, name) {
      read();
      const cleaned = sanitizeColorName(name);
      const next = cleaned && !isDefaultColorName(color, cleaned) ? cleaned : undefined;
      if (names[color] === next) return;
      if (next) names = { ...names, [color]: next };
      else {
        const { [color]: _, ...rest } = names;
        names = rest;
      }
      save();
    },
    customNames: () => ({ ...names }),
    merge(others) {
      read();
      let changed = false;
      const next = { ...names };
      for (const color of HIGHLIGHT_COLORS) {
        if (next[color]) continue;
        const label = sanitizeColorName(others[color]);
        if (!label || isDefaultColorName(color, label)) continue;
        next[color] = label;
        changed = true;
      }
      if (!changed) return false;
      names = next;
      save();
      return true;
    },
  };
}
