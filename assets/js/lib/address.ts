/** The text that the address of this page gives under a name, or "". */
export function textInAddress(name: string): string {
  return new URLSearchParams(location.search).get(name) ?? "";
}

/** A choice that the address makes, such as an order. People write links by hand, so its case is ignored. */
export function choiceInAddress(name: string): string {
  return textInAddress(name).trim().toLowerCase();
}

/**
 * Writes values into the address of this page, so that a filtered list can be linked
 * to and is still filtered after a reload. An empty value is left out.
 */
export function setAddressParams(values: Record<string, string>): void {
  const url = new URL(location.href);
  for (const [name, value] of Object.entries(values)) {
    if (value) url.searchParams.set(name, value);
    else url.searchParams.delete(name);
  }
  if (url.href === location.href) return;
  try {
    history.replaceState(null, "", url);
  } catch {
    // Safari limits how often a page may change its address.
  }
}
