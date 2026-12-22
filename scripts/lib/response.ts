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
  return { text: new TextDecoder().decode(Buffer.concat(chunks)), complete: room >= 0 };
}
