// Reads a ZIP archive while it comes in. Whoever has the files that he needs can stop there, and
// the browser does not load the rest.

type Bytes = Uint8Array<ArrayBuffer>;

/** Four bytes stand before every file. Behind the last one, a list of all files follows. */
const FILE_SIGNATURE = 0x04034b50;
const HEADER_SIZE = 30;
/** The archive was written as a stream, and gives the size of a file only behind it. */
const SIZE_FOLLOWS = 0b1000;
const STORED = 0;
const DEFLATED = 8;

export interface ZippedFile {
  name: string;
  /** Unpacks the file and reads it as UTF-8. */
  text(): Promise<string>;
}

/** Whether the browser can unpack what is in an archive. */
export function canUnzip(): boolean {
  try {
    return Boolean(new DecompressionStream("deflate-raw"));
  } catch {
    return false; // Some have the class, but do not know the format.
  }
}

/**
 * The files of an archive, in their order. A loop that ends early also ends the download. The function gets
 * every part of the archive as it comes.
 */
export async function* filesInZip(
  archive: ReadableStream<Bytes>,
  onPart: (part: Bytes) => void = () => {},
): AsyncGenerator<ZippedFile, void> {
  const source = byteSource(archive, onPart);
  try {
    for (;;) {
      const header = new DataView((await source.take(HEADER_SIZE)).buffer);
      if (header.getUint32(0, true) !== FILE_SIGNATURE) return;
      const method = header.getUint16(8, true);
      if (header.getUint16(6, true) & SIZE_FOLLOWS || (method !== STORED && method !== DEFLATED)) {
        throw new Error("This kind of archive cannot be read.");
      }
      const name = new TextDecoder().decode(await source.take(header.getUint16(26, true)));
      await source.take(header.getUint16(28, true));
      const data = await source.take(header.getUint32(18, true));
      yield { name, text: () => unpack(data, method === DEFLATED) };
    }
  } finally {
    source.close();
  }
}

/** Hands out a stream in parts of the size that is asked for. */
function byteSource(stream: ReadableStream<Bytes>, onPart: (part: Bytes) => void) {
  const reader = stream.getReader();
  let rest: Bytes = new Uint8Array();
  return {
    async take(size: number): Promise<Bytes> {
      const bytes = new Uint8Array(size);
      for (let filled = 0; filled < size; ) {
        if (!rest.length) {
          const { done, value } = await reader.read();
          if (done) throw new Error("The archive ends too early.");
          onPart(value);
          rest = value;
        }
        const part = rest.subarray(0, size - filled);
        bytes.set(part, filled);
        filled += part.length;
        rest = rest.subarray(part.length);
      }
      return bytes;
    },
    close(): void {
      reader.cancel().catch(() => {}); // The stream may have failed already.
    },
  };
}

function unpack(data: Bytes, isDeflated: boolean): Promise<string> {
  const packed = new Blob([data]);
  return new Response(
    isDeflated ? packed.stream().pipeThrough(new DecompressionStream("deflate-raw")) : packed,
  ).text();
}
