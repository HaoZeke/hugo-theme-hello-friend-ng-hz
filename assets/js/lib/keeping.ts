// How long a browser keeps what this site stores in it.

/**
 * Asks the browser to keep the data of this site, and says whether it can still delete them while the reader stays
 * away. Safari does so when he has used it for seven days without coming here, see
 * https://webkit.org/tracking-prevention/. Other browsers do that only when the disk is full. Firefox, which has no
 * vendor, is left out: it would ask the reader.
 */
export async function canForget(): Promise<boolean> {
  if (!navigator.vendor) return false;
  const isKept = await navigator.storage?.persist?.().catch(() => false); // Only a page with HTTPS has a storage.
  return !isKept && navigator.vendor.startsWith("Apple");
}
