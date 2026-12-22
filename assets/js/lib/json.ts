// Reads JSON field by field, for files that a site can write in its own way and for the
// replies of services.

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** The objects in a list, or none when the value is not a list. */
export function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

/** A single value as text. A list, an object or a missing value gives "". */
export function text(value: unknown): string {
  return value == null || typeof value === "object" ? "" : String(value);
}
