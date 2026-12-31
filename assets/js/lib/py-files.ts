// The files of Python (Pyodide) and of its wheels, as scripts/fetch-pyodide.ts puts them into a site.

/** What index.json says. Its paths start at the folder that it is in. */
export interface PyIndex {
  py: {
    folder: string;
    /** Same-origin module worker script that hosts Pyodide. */
    worker: string;
    /** Python interpreter version shipped by this Pyodide runtime (such as "3.12.7"). */
    python?: string;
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
  /** Locked package version from pyodide-lock.json (such as "2.2.3"). */
  version?: string;
  /** Top-level Python module names provided by this package (such as "sklearn" for scikit-learn). */
  imports: string[];
  /** Other locked packages that this package depends on. */
  needs: string[];
}
