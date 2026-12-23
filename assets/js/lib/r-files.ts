// The files of R and of its packages, as scripts/fetch-webr.ts puts them into a site.

/** What index.json says. Its paths start at the folder that it is in. */
export interface RIndex {
  r: {
    folder: string;
    /** The ones that R starts with. It loads others when code asks for them. */
    files: RFile[];
  };
  packages: Record<string, RPackageFile>;
}

export interface RFile {
  file: string;
  /** How many bytes travel. */
  size: number;
  /** How many bytes come out, when the server compresses the file on its way. */
  length?: number;
}

export interface RPackageFile extends RFile {
  /** The packages that R loads together with this one. */
  needs: string[];
}

/** A folder for R, in the form that Emscripten mounts. */
export interface PackedFolder {
  blob: Uint8Array;
  metadata: { files: PackedFile[] };
}

/** Where the bytes of a file are. The name starts with a slash. */
export interface PackedFile {
  filename: string;
  start: number;
  end: number;
}

/**
 * Unpacks the files of a package. The first four bytes say how long the list of the files is.
 * Then come the list and the files, and the places in the list start at the first file.
 */
export async function unpack(packed: Blob): Promise<PackedFolder> {
  const content = packed.stream().pipeThrough(new DecompressionStream("gzip"));
  const bytes = new Uint8Array(await new Response(content).arrayBuffer());
  const listEnd = 4 + new DataView(bytes.buffer).getUint32(0);
  const files: PackedFile[] = JSON.parse(new TextDecoder().decode(bytes.subarray(4, listEnd)));
  return { blob: bytes.subarray(listEnd), metadata: { files } };
}
