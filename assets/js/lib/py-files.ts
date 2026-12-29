// The files of Python (Pyodide) and of its wheels, as scripts/fetch-pyodide.ts puts them into a site.

/** What index.json says. Its paths start at the folder that it is in. */
export interface PyIndex {
  py: {
    folder: string;
    /** Same-origin module worker script that hosts Pyodide. */
    worker: string;
    /** The runtime files preloaded before Python starts. */
    files: PyFile[];
  };
  packages: Record<string, PyPackageFile>;
}

export interface PyFile {
  file: string;
  /** How many bytes travel. */
  size: number;
  /** How many bytes come out, when the server compresses the file on its way. */
  length?: number;
}

export interface PyPackageFile extends PyFile {
  /** Top-level Python module names provided by this package (such as "sklearn" for scikit-learn). */
  imports: string[];
  /** Other locked packages that this package depends on. */
  needs: string[];
}
