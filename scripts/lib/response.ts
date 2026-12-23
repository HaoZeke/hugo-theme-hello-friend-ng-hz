// Answers from other servers.

/** The text of an answer. When it is longer than the limit, the rest is not downloaded. */
export async function readText(
  response: Response,
  maxBytes: number,
): Promise<{ text: string; complete: boolean }> {
  const chunks: Uint8Array[] = [];
  let room = maxBytes;
  for await (const chunk of response.body ?? []) {
    chunks.push(chunk.subarray(0, room));
    room -= chunk.length;
    if (room < 0) break; // This cancels the rest.
  }
  const bytes = Buffer.concat(chunks);
  return { text: decoderFor(response, bytes).decode(bytes), complete: room >= 0 };
}

/** Decodes the text in its own encoding, which the server names, or else a page at its start. */
function decoderFor(response: Response, bytes: Buffer): TextDecoder {
  const type = response.headers.get("content-type") ?? "";
  const start = /html/i.test(type) ? bytes.toString("latin1", 0, 1024) : "";
  const [, name] = /\bcharset=["']?([\w:-]+)/i.exec(type) ?? /<meta\s[^>]*?\bcharset=["']?([\w:-]+)/i.exec(start) ?? [];
  try {
    return new TextDecoder(name);
  } catch {
    return new TextDecoder(); // No encoding has this name.
  }
}
