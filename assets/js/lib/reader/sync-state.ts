// One clock per part of an annotation. Editing the question of a card does not overwrite a review on another device.
// An absent mark has a deletion record, so that a phone which still has the mark cannot put it back by reconnecting.

export type Field = "place" | "mark" | "note" | "color" | "card" | "review";
export type Contents = string | null;
export type Change = readonly [when: number, device: string, value: Contents];
export type Journal = Map<string, Change>;
export type Page = Map<string, { value: string; when: number }>;

const FIELDS = new Set<string>(["place", "mark", "note", "color", "card", "review"]);

export function key(book: string, field: Field, id = ""): string {
  return JSON.stringify([book, field, id]);
}

function isField(value: unknown): value is Field {
  return typeof value === "string" && FIELDS.has(value);
}

function parts(name: string): [string, Field, string] {
  const address: unknown = JSON.parse(name);
  if (Array.isArray(address) && address.length === 3) {
    const [book, field, id] = address;
    if (
      typeof book === "string" && book && isField(field) && typeof id === "string" &&
      (field === "place") === !id && name === key(book, field, id)
    ) {
      return [book, field, id];
    }
  }
  throw new Error("Unknown field in reading data");
}

function time(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value < Number.MAX_SAFE_INTEGER;
}

/** Validate before touching any of the books on this device. */
export function readJournal(source: string): Journal {
  const data: unknown = JSON.parse(source);
  if (!Array.isArray(data) || data[0] !== 1) throw new Error("Unknown reading data version");
  const result: Journal = new Map();
  for (const entry of data.slice(1)) {
    if (!Array.isArray(entry) || entry.length !== 4) throw new Error("Incomplete reading data");
    const [name, when, device, value] = entry;
    if (
      typeof name !== "string" || result.has(name) || !time(when) ||
      typeof device !== "string" || !device || (value !== null && typeof value !== "string")
    ) throw new Error("Invalid reading data");
    parts(name);
    result.set(name, [when, device, value]);
  }
  return result;
}

export function writeJournal(journal: Journal): string {
  return JSON.stringify([1, ...[...journal.keys()].sort().map((name) => [name, ...journal.get(name)!])]);
}

/** A timestamp can tie, even in one tab. Break the tie the same way whichever device makes the comparison. */
function newer([at, by, value]: Change, [then, other, theirValue]: Change): boolean {
  if (at !== then) return at > then;
  if ((value === null) !== (theirValue === null)) return value === null;
  return by !== other ? by > other : (value ?? "") > (theirValue ?? "");
}

export function merge(left: Journal, right: Journal): Journal {
  const result = new Map(left);
  for (const [name, change] of right) {
    const known = result.get(name);
    if (!known || newer(change, known)) result.set(name, change);
  }
  return result;
}

/** Compare against what this device last applied, before merging with anything it just received. */
export function record(previous: Journal, books: ReadonlyMap<string, Page>, device: string, now: number): Journal {
  const result = new Map(previous);
  for (const [name, [when, , value]] of previous) {
    const here = books.get(parts(name)[0]);
    if (here && !here.has(name) && value !== null) result.set(name, [Math.max(when + 1, now), device, null]);
  }
  for (const [book, entries] of books) {
    for (const [name, { when, value }] of entries) {
      if (parts(name)[0] !== book || !time(when)) throw new Error("Invalid book or time");
      const known = previous.get(name);
      if (known?.[2] === value) continue;
      // A first pairing preserves the date of the original. A later change must follow the version it edits.
      const stamp = known ? Math.max(when, known[0] + 1) : when;
      result.set(name, [stamp, device, value]);
    }
  }
  return result;
}

export function items(journal: Journal, wanted: string, kind: Field): string[] {
  const result: string[] = [];
  for (const [name, [, , value]] of journal) {
    if (value === null) continue;
    const [book, field, id] = parts(name);
    if (wanted === book && kind === field) result.push(id);
  }
  return result.sort();
}
