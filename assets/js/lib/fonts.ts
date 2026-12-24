// Fonts that come after the text. It stands there in other letters until then, which need more room or less.

/**
 * Calls back when fonts have come or failed, so that a text can be laid out again. The function that this returns is
 * for the moment after a text has been laid out: that is when a browser asks for the fonts of a text.
 */
export function fontWaiter(callback: () => void, signal?: AbortSignal): () => void {
  document.fonts?.addEventListener("loadingdone", callback, { signal });

  // Safari does not send that event, so the fonts themselves are asked as well. Firefox needs the event: it can leave
  // a font without an answer that it has not found on the computer.
  const known = new Set<FontFace>();
  // While other letters stand in for a font, Safari calls it an error, as if it had failed. One that really has
  // failed is known from then on, and is not asked again.
  const isMissing = (font: FontFace): boolean =>
    (font.status === "loading" || font.status === "error") && !known.has(font);
  return () => {
    const missing = Array.from(document.fonts ?? []).filter(isMissing);
    if (!missing.length) return;
    for (const font of missing) known.add(font);
    void Promise.allSettled(missing.map(({ loaded }) => loaded)).then(() => {
      if (!signal?.aborted) callback();
    });
  };
}
