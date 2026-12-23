// Writes tar archives, for tests of what reads them.

const BLOCK = 512;

/** One entry of an archive. `type` is "0" for a file and "5" for a folder. */
export function tarEntry(path: string, content: string | Buffer, type = "0", folder = ""): Buffer {
  const data = Buffer.from(content);
  const header = Buffer.alloc(BLOCK);
  header.write(path, 0);
  header.write("0000644\0", 100);
  header.write(`${data.length.toString(8).padStart(11, "0")}\0`, 124);
  header.write(type, 156);
  header.write("ustar\x0000", 257);
  header.write(folder, 345);
  const space = Buffer.alloc((BLOCK - (data.length % BLOCK)) % BLOCK);
  return Buffer.concat([header, data, space]);
}

/** An archive with these entries. */
export function tarOf(...entries: Buffer[]): Buffer {
  return Buffer.concat([...entries, Buffer.alloc(2 * BLOCK)]);
}
