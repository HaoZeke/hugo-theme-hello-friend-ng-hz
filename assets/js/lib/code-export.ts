// Reproducible code exports for runnable articles: PEP 723 Python scripts (with locked Pyodide
// dependencies), runnable R scripts, and Jupyter nbformat 4.5 (.ipynb) notebooks reflecting live edits.

import { pyImportsIn } from "./py-engine.ts";
import type { PyIndex, PyPackageFile } from "./py-files.ts";

export interface ExportBlock {
  /** Source code of the block, reflecting any edits made by the reader. */
  code: string;
  /** Optional listing title from the code block header. */
  title?: string;
  /** Optional nearest preceding section heading text. */
  heading?: string;
}

export interface ExportMeta {
  title: string;
  url: string;
  slug: string;
  /** Packages pre-declared in page frontmatter (runCode / runCodePython). */
  alwaysPackages?: readonly string[];
  /** Optional locked Pyodide index fetched on demand for exact dependency pinning. */
  pyIndex?: PyIndex;
}

export interface PythonDependencies {
  requiresPython: string;
  dependencies: string[];
  pythonVersion?: string;
}

const PYTHON_STDLIB = new Set([
  "__future__",
  "abc",
  "argparse",
  "array",
  "ast",
  "asyncio",
  "base64",
  "bisect",
  "builtins",
  "bz2",
  "calendar",
  "cmath",
  "collections",
  "colorsys",
  "concurrent",
  "configparser",
  "contextlib",
  "contextvars",
  "copy",
  "csv",
  "ctypes",
  "curses",
  "dataclasses",
  "datetime",
  "decimal",
  "difflib",
  "dis",
  "doctest",
  "email",
  "enum",
  "errno",
  "faulthandler",
  "fcntl",
  "filecmp",
  "fileinput",
  "fnmatch",
  "fractions",
  "ftplib",
  "functools",
  "gc",
  "getopt",
  "getpass",
  "gettext",
  "glob",
  "graphlib",
  "grp",
  "gzip",
  "hashlib",
  "heapq",
  "hmac",
  "html",
  "http",
  "imaplib",
  "importlib",
  "inspect",
  "io",
  "ipaddress",
  "itertools",
  "json",
  "keyword",
  "linecache",
  "locale",
  "logging",
  "lzma",
  "mailbox",
  "marshal",
  "math",
  "mimetypes",
  "mmap",
  "modulefinder",
  "multiprocessing",
  "netrc",
  "numbers",
  "operator",
  "optparse",
  "os",
  "pathlib",
  "pdb",
  "pickle",
  "pickletools",
  "pkgutil",
  "platform",
  "plistlib",
  "poplib",
  "posix",
  "posixpath",
  "pprint",
  "profile",
  "pstats",
  "pty",
  "pwd",
  "py_compile",
  "pyclbr",
  "pydoc",
  "queue",
  "quopri",
  "random",
  "re",
  "readline",
  "reprlib",
  "resource",
  "rlcompleter",
  "runpy",
  "sched",
  "secrets",
  "select",
  "selectors",
  "shelve",
  "shlex",
  "shutil",
  "signal",
  "site",
  "smtplib",
  "socket",
  "socketserver",
  "sqlite3",
  "ssl",
  "stat",
  "statistics",
  "string",
  "stringprep",
  "struct",
  "subprocess",
  "sys",
  "sysconfig",
  "syslog",
  "tabnanny",
  "tarfile",
  "tempfile",
  "termios",
  "test",
  "textwrap",
  "threading",
  "time",
  "timeit",
  "tkinter",
  "token",
  "tokenize",
  "tomllib",
  "trace",
  "traceback",
  "tracemalloc",
  "tty",
  "turtle",
  "types",
  "typing",
  "unicodedata",
  "unittest",
  "urllib",
  "uuid",
  "venv",
  "warnings",
  "wave",
  "weakref",
  "webbrowser",
  "wsgiref",
  "xml",
  "xmlrpc",
  "zipapp",
  "zipfile",
  "zipimport",
  "zlib",
  "zoneinfo",
]);

const IMPORT_TO_PYPI: Readonly<Record<string, string>> = {
  bs4: "beautifulsoup4",
  cv2: "opencv-python",
  dateutil: "python-dateutil",
  PIL: "pillow",
  skimage: "scikit-image",
  sklearn: "scikit-learn",
  yaml: "pyyaml",
};

const R_COMMENTS = /^\s*#.*$/gm;
const R_PACKAGE_RE = /\b(?:library|require)\s*\(\s*["']?([A-Za-z][A-Za-z0-9.]*)["']?|\b([A-Za-z][A-Za-z0-9.]*)::/g;
const R_BASE_PACKAGES = new Set([
  "base",
  "compiler",
  "datasets",
  "graphics",
  "grDevices",
  "grid",
  "methods",
  "parallel",
  "splines",
  "stats",
  "stats4",
  "tcltk",
  "tools",
  "utils",
]);

/** Derives a safe filename slug from a page path or title. */
export function exportSlugOf(pathname: string, title = ""): string {
  const segment = pathname
    .split("/")
    .map((part) => part.trim())
    .filter((part) => part && part !== "index.html")
    .at(-1);
  const raw = (segment || title || "article").toLowerCase();
  const slug = raw
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");
  return slug || "article";
}

/** Extracts a version from a PyPackageFile entry or its PEP 427 wheel filename. */
function packageVersionOf(entry: PyPackageFile): string | undefined {
  if (entry.version && /^[0-9A-Za-z.+!_-]+$/.test(entry.version)) return entry.version;
  const fileName = entry.file.split("/").at(-1) ?? "";
  const wheelMatch = /^[^-]+-([0-9][0-9A-Za-z.+!_-]*?)-[^-]+-[^-]+-[^-]+\.whl$/.exec(fileName);
  return wheelMatch?.[1];
}

/**
 * Resolves PEP 508 dependencies and `requires-python` for Python blocks using the locked
 * Pyodide index when available, falling back cleanly to import-name heuristics when offline.
 */
export function resolvePythonDeps(
  blocks: readonly ExportBlock[],
  always: readonly string[] = [],
  pyIndex?: PyIndex,
): PythonDependencies {
  const allCode = blocks.map(({ code }) => code).join("\n");
  const imported = pyImportsIn(allCode);
  const byImport = new Map<string, { dist: string; entry: PyPackageFile }>();
  if (pyIndex) {
    for (const [name, entry] of Object.entries(pyIndex.packages)) {
      const dist = name.toLowerCase();
      byImport.set(dist, { dist, entry });
      for (const mod of entry.imports) byImport.set(mod, { dist, entry });
    }
  }

  const specs = new Map<string, string>();
  const addToken = (token: string): void => {
    const clean = token.trim();
    if (!clean || PYTHON_STDLIB.has(clean) || clean.startsWith("_")) return;
    const locked = byImport.get(clean) ?? byImport.get(clean.toLowerCase());
    if (locked) {
      const version = packageVersionOf(locked.entry);
      specs.set(locked.dist, version ? `${locked.dist}==${version}` : locked.dist);
      return;
    }
    const dist = (IMPORT_TO_PYPI[clean] ?? clean).toLowerCase().replaceAll("_", "-");
    if (!specs.has(dist)) specs.set(dist, dist);
  };

  for (const name of always) addToken(name);
  for (const mod of imported) addToken(mod);

  const rawPython = pyIndex?.py.python?.trim();
  const pyMatch = /^(\d+)\.(\d+)/.exec(rawPython ?? "");
  const requiresPython = pyMatch ? `>=${pyMatch[1]}.${pyMatch[2]}` : ">=3.11";
  const dependencies = [...specs.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, spec]) => spec);
  return {
    requiresPython,
    dependencies,
    ...(rawPython ? { pythonVersion: rawPython } : {}),
  };
}

/** Extracts non-base R packages referenced via `library(...)`, `require(...)`, or `pkg::fn`. */
export function resolveRPackages(blocks: readonly ExportBlock[], always: readonly string[] = []): string[] {
  const names = new Set<string>();
  for (const name of always) {
    const clean = name.trim();
    if (clean && !R_BASE_PACKAGES.has(clean)) names.add(clean);
  }
  const stripped = blocks.map(({ code }) => code).join("\n").replace(R_COMMENTS, "");
  for (const match of stripped.matchAll(R_PACKAGE_RE)) {
    const name = (match[1] ?? match[2] ?? "").trim();
    if (name && !R_BASE_PACKAGES.has(name)) names.add(name);
  }
  return [...names].sort();
}

/** Builds a standalone PEP 723 inline-metadata Python script (`uv run <slug>.py`). */
export function buildPep723Script(blocks: readonly ExportBlock[], meta: ExportMeta): string {
  const { requiresPython, dependencies } = resolvePythonDeps(blocks, meta.alwaysPackages, meta.pyIndex);
  const slug = meta.slug || exportSlugOf(meta.url, meta.title);
  const lines: string[] = [
    "#!/usr/bin/env -S uv run --script",
    "# /// script",
    `# requires-python = ${JSON.stringify(requiresPython)}`,
  ];
  if (dependencies.length === 0) {
    lines.push("# dependencies = []");
  } else {
    lines.push("# dependencies = [");
    for (const dep of dependencies) lines.push(`#   ${JSON.stringify(dep)},`);
    lines.push("# ]");
  }
  lines.push("# ///");

  const safeTitle = escapeDocstring(meta.title.trim() || slug);
  const safeUrl = escapeDocstring(meta.url.trim());
  lines.push('"""');
  lines.push(safeTitle);
  if (safeUrl) lines.push("", `Source: ${safeUrl}`);
  lines.push(`Run reproducibly with: uv run ${slug}.py`);
  lines.push('"""');

  let lastHeading = "";
  for (const [index, block] of blocks.entries()) {
    const heading = block.heading?.trim() ?? "";
    if (heading && heading !== lastHeading) {
      lines.push("", "# %% [markdown]", `# ## ${heading}`);
      lastHeading = heading;
    }
    const label = block.title?.trim() || `Block ${index + 1}`;
    lines.push("", `# %% ${label}`, block.code.trimEnd());
  }
  return `${lines.join("\n")}\n`;
}

/** Builds a standalone runnable R script (`Rscript <slug>.R`). */
export function buildRScript(blocks: readonly ExportBlock[], meta: ExportMeta): string {
  const slug = meta.slug || exportSlugOf(meta.url, meta.title);
  const packages = resolveRPackages(blocks, meta.alwaysPackages);
  const lines: string[] = [
    `# ${meta.title.trim() || slug}`,
    ...(meta.url.trim() ? [`# Source: ${meta.url.trim()}`] : []),
    `# Run with: Rscript ${slug}.R`,
    ...(packages.length ? [`# Packages: ${packages.join(", ")}`] : []),
  ];

  let lastHeading = "";
  for (const [index, block] of blocks.entries()) {
    const heading = block.heading?.trim() ?? "";
    if (heading && heading !== lastHeading) {
      lines.push("", `# === ${heading} ===`);
      lastHeading = heading;
    }
    const label = block.title?.trim() || `Block ${index + 1}`;
    lines.push("", `# --- ${label} ---`, block.code.trimEnd());
  }
  return `${lines.join("\n")}\n`;
}

interface NotebookCell {
  id: string;
  cell_type: "markdown" | "code";
  metadata: Record<string, unknown>;
  source: string[];
  execution_count?: null;
  outputs?: unknown[];
}

/** Builds a valid Jupyter nbformat 4.5 `.ipynb` document for Python or R blocks. */
export function buildNotebook(language: "python" | "r", blocks: readonly ExportBlock[], meta: ExportMeta): string {
  const slug = meta.slug || exportSlugOf(meta.url, meta.title);
  const title = meta.title.trim() || slug;
  const cells: NotebookCell[] = [];

  const introLines: string[] = [`# ${title}`];
  if (meta.url.trim()) introLines.push("", `Source: [${meta.url.trim()}](${meta.url.trim()})`);

  let metadata: Record<string, unknown>;
  if (language === "python") {
    const { requiresPython, dependencies, pythonVersion } = resolvePythonDeps(blocks, meta.alwaysPackages, meta.pyIndex);
    if (dependencies.length) {
      introLines.push(
        "",
        `Requires Python \`${requiresPython}\`. Install dependencies with:`,
        "",
        "```bash",
        `uv pip install ${dependencies.map((dep) => JSON.stringify(dep)).join(" ")}`,
        "```",
      );
    }
    metadata = {
      kernelspec: {
        display_name: "Python 3",
        language: "python",
        name: "python3",
      },
      language_info: {
        name: "python",
        file_extension: ".py",
        mimetype: "text/x-python",
        ...(pythonVersion ? { version: pythonVersion } : {}),
      },
    };
  } else {
    const packages = resolveRPackages(blocks, meta.alwaysPackages);
    if (packages.length) {
      introLines.push("", `R packages used: ${packages.map((pkg) => `\`${pkg}\``).join(", ")}.`);
    }
    metadata = {
      kernelspec: {
        display_name: "R",
        language: "R",
        name: "ir",
      },
      language_info: {
        name: "R",
        file_extension: ".r",
        mimetype: "text/x-r-source",
      },
    };
  }

  cells.push({
    id: "intro",
    cell_type: "markdown",
    metadata: {},
    source: toNotebookSource(introLines.join("\n")),
  });

  let lastHeading = "";
  let headingCount = 0;
  for (const [index, block] of blocks.entries()) {
    const heading = block.heading?.trim() ?? "";
    if (heading && heading !== lastHeading) {
      headingCount += 1;
      cells.push({
        id: `sec-${headingCount}`,
        cell_type: "markdown",
        metadata: {},
        source: toNotebookSource(`## ${heading}`),
      });
      lastHeading = heading;
    }
    cells.push({
      id: `cell-${index + 1}`,
      cell_type: "code",
      execution_count: null,
      metadata: block.title?.trim() ? { title: block.title.trim() } : {},
      outputs: [],
      source: toNotebookSource(block.code.trimEnd()),
    });
  }

  const notebook = {
    cells,
    metadata,
    nbformat: 4,
    nbformat_minor: 5,
  };
  return `${JSON.stringify(notebook, null, 1)}\n`;
}

function toNotebookSource(text: string): string[] {
  if (!text) return [];
  const lines = text.split("\n");
  return lines.map((line, index) => (index < lines.length - 1 ? `${line}\n` : line));
}

function escapeDocstring(text: string): string {
  return text.replaceAll('"""', '\\"\\"\\"');
}
