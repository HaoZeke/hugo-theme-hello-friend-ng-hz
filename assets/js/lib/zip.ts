// Reads and writes ZIP archives. One can be read while it comes in: whoever has the files that he needs
// stops there, and the browser does not load the rest.

export type Bytes = Uint8Array<ArrayBuffer>;

/** Four bytes stand before every file. Behind the last one, a list of all files follows. */
const FILE_SIGNATURE = 0x04034b50;
const HEADER_SIZE = 30;
/** The same for every file in the list, and for the end of the list, which says where it starts. */
const ENTRY_SIGNATURE = 0x02014b50;
const ENTRY_SIZE = 46;
const END_SIGNATURE = 0x06054b50;
const END_SIZE = 22;
/** The archive was written as a stream, and gives the size of a file only behind it. */
const SIZE_FOLLOWS = 0b1000;
const STORED = 0;
const DEFLATED = 8;
/** What a program has to know to read a stored file: version 2.0 of the format. */
const VERSION = 20;
/** The first day that the format has, 1 January 1980, so that an archive does not tell when it was made. */
const FIRST_DAY = 0b0000000_0001_00001;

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
      // The signature comes alone, because an archive without files is shorter than the header of one.
      const signature = new DataView((await source.take(4)).buffer);
      if (signature.getUint32(0, true) !== FILE_SIGNATURE) return;
      const header = new DataView((await source.take(HEADER_SIZE - 4)).buffer);
      const method = header.getUint16(4, true);
      if (header.getUint16(2, true) & SIZE_FOLLOWS || (method !== STORED && method !== DEFLATED)) {
        throw new Error("This kind of archive cannot be read.");
      }
      const name = new TextDecoder().decode(await source.take(header.getUint16(22, true)));
      await source.take(header.getUint16(24, true));
      const data = await source.take(header.getUint32(14, true));
      yield { name, text: () => unpack(data, method === DEFLATED) };
    }
  } finally {
    source.close();
  }
}

/**
 * Reads one file of a whole archive as UTF-8, or gives undefined when there is none with this name. A file
 * with more bytes than the limit is refused. This works for an archive that was written as a stream as well.
 */
export async function textInZip(archive: Bytes, name: string, limit: number): Promise<string | undefined> {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.length);
  let end = archive.length - END_SIZE; // Only a comment can follow.
  while (view.getUint32(end, true) !== END_SIGNATURE) end -= 1;
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left; left -= 1) {
    const nameAt = at + ENTRY_SIZE;
    const nameEnd = nameAt + view.getUint16(at + 28, true);
    if (new TextDecoder().decode(archive.subarray(nameAt, nameEnd)) === name) {
      const start = view.getUint32(at + 42, true);
      const from = start + HEADER_SIZE + view.getUint16(start + 26, true) + view.getUint16(start + 28, true);
      const data = archive.subarray(from, from + view.getUint32(at + 20, true));
      return unpack(data, view.getUint16(at + 10, true) === DEFLATED, limit);
    }
    at = nameEnd + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return undefined;
}

/** An archive with one file in it, which is not packed. Its name can only have the letters of ASCII. */
export function zipWith(name: string, text: string): Blob {
  const letters = new TextEncoder().encode(name);
  const data = new TextEncoder().encode(text);
  /** What stands both before the file and in the list. */
  const about = [
    ...short(VERSION, 0, STORED, 0, FIRST_DAY),
    ...long(checksumOf(data), data.length, data.length),
    ...short(letters.length, 0),
  ];
  const header = [...long(FILE_SIGNATURE), ...about, ...letters];
  const entry = [...long(ENTRY_SIGNATURE), ...short(VERSION), ...about, ...short(0, 0, 0), ...long(0, 0), ...letters];
  const place = header.length + data.length;
  const end = [...long(END_SIGNATURE), ...short(0, 0, 1, 1), ...long(entry.length, place), ...short(0)];
  return new Blob([new Uint8Array(header), data, new Uint8Array([...entry, ...end])]);
}

/** Numbers of two bytes, as an archive has them: the lower byte first. */
const short = (...numbers: number[]): number[] =>
  numbers.flatMap((number) => [number & 0xff, (number >>> 8) & 0xff]);

/** Numbers of four bytes. */
const long = (...numbers: number[]): number[] => numbers.flatMap((number) => short(number, number >>> 16));

/** The checksum that the format wants, which is a CRC-32. */
function checksumOf(data: Uint8Array): number {
  let sum = -1;
  for (const byte of data) {
    sum ^= byte;
    for (let bit = 0; bit < 8; bit += 1) sum = (sum >>> 1) ^ (sum & 1 ? 0xedb88320 : 0);
  }
  return ~sum;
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

function unpack(data: Bytes, isDeflated: boolean, limit = Infinity): Promise<string> {
  const packed = new Blob([data]).stream();
  const unpacked = isDeflated ? packed.pipeThrough(new DecompressionStream("deflate-raw")) : packed;
  let size = 0;
  const count = new TransformStream<Bytes, Bytes>({
    transform(part, output) {
      size += part.length;
      if (size > limit) throw new Error("A file in the archive is too large.");
      output.enqueue(part);
    },
  });
  return new Response(unpacked.pipeThrough(count)).text();
}
