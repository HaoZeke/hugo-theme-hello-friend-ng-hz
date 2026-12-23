// Reads tar archives. The registries of Node and of R have their packages in them.

export interface ArchivedFile {
  path: string;
  data: Buffer;
}

const BLOCK = 512;

/** The files in a tar archive, without its folders and links. */
export function filesInTar(archive: Buffer): ArchivedFile[] {
  const files: ArchivedFile[] = [];
  let longPath: string | undefined;
  let at = 0;
  // An empty block ends an archive, and anything can follow it.
  while (archive[at]) {
    const header = archive.subarray(at, at + BLOCK);
    const size = Number.parseInt(textIn(header, 124, 12), 8);
    const start = at + BLOCK;
    const data = archive.subarray(start, start + size);
    if (data.length !== size) throw new Error("The tar archive is damaged");
    const type = textIn(header, 156, 1);
    // A path that is too long for a header comes in front of its file, in an entry of its own.
    if (type === "x") longPath = /^\d+ path=(.*)$/m.exec(data.toString())?.[1];
    else if (type === "L") longPath = textIn(data, 0, size);
    else {
      if (type === "" || type === "0") files.push({ path: longPath ?? pathIn(header), data });
      longPath = undefined;
    }
    at = start + Math.ceil(size / BLOCK) * BLOCK;
  }
  return files;
}

function pathIn(header: Buffer): string {
  const name = textIn(header, 0, 100);
  // Only this format has the first part of a long path here. GNU tar has times in its place.
  const folder = textIn(header, 257, 6) === "ustar" ? textIn(header, 345, 155) : "";
  return folder ? `${folder}/${name}` : name;
}

/** The text of a field. A zero byte ends one that does not fill its place. */
function textIn(data: Buffer, start: number, length: number): string {
  return data.toString("utf8", start, start + length).split("\0", 1)[0] ?? "";
}
