// Reproducible exports for runnable articles: PEP 723 .py, .R, and Jupyter nbformat 4.5 .ipynb.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildNotebook,
  buildPep723Script,
  buildRScript,
  exportSlugOf,
  resolvePythonDeps,
  resolveRPackages,
} from "../assets/js/lib/code-export.ts";
import type { PyIndex } from "../assets/js/lib/py-files.ts";

const SAMPLE_INDEX: PyIndex = {
  py: {
    folder: "py/0.27.5",
    worker: "py/0.27.5/pyodide-worker.js",
    python: "3.12.7",
    files: [],
  },
  packages: {
    numpy: {
      file: "packages/11111111/numpy-2.2.3-cp312-cp312-pyodide.whl",
      size: 100,
      version: "2.2.3",
      imports: ["numpy"],
      needs: [],
    },
    "scikit-learn": {
      file: "packages/33333333/scikit_learn-1.6.0-cp312-cp312-pyodide.whl",
      size: 100,
      imports: ["sklearn"],
      needs: ["numpy"],
    },
    matplotlib: {
      file: "packages/55555555/matplotlib-3.8.4-cp312-cp312-pyodide.whl",
      size: 100,
      version: "3.8.4",
      imports: ["matplotlib", "pylab"],
      needs: ["numpy"],
    },
  },
};

test("exportSlugOf normalizes article paths and falls back to title or article", () => {
  assert.equal(exportSlugOf("/posts/neb-visualizations/"), "neb-visualizations");
  assert.equal(exportSlugOf("/posts/ISLR Sol 01/index.html"), "islr-sol-01");
  assert.equal(exportSlugOf("/", "My Great Post!"), "my-great-post");
  assert.equal(exportSlugOf("/", ""), "article");
});

test("resolvePythonDeps pins locked Pyodide wheels, parses wheel filename fallback, and skips stdlib", () => {
  const blocks = [
    {
      code: [
        "import os, math, json",
        "from pathlib import Path",
        "import numpy as np",
        "from sklearn.linear_model import Ridge",
        "import cv2",
      ].join("\n"),
    },
  ];
  const locked = resolvePythonDeps(blocks, ["matplotlib"], SAMPLE_INDEX);
  assert.equal(locked.requiresPython, ">=3.12");
  assert.equal(locked.pythonVersion, "3.12.7");
  assert.deepEqual(locked.dependencies, [
    "matplotlib==3.8.4",
    "numpy==2.2.3",
    "opencv-python",
    "scikit-learn==1.6.0",
  ]);

  // Without index.json (offline fallback), stdlib is still omitted and common imports map to PyPI names.
  const offline = resolvePythonDeps(blocks);
  assert.equal(offline.requiresPython, ">=3.11");
  assert.deepEqual(offline.dependencies, ["numpy", "opencv-python", "scikit-learn"]);
});

test("buildPep723Script emits valid PEP 723 inline script metadata and sectioned percent-format cells", () => {
  const script = buildPep723Script(
    [
      { heading: "Setup", title: "imports.py", code: "import numpy as np\nx = np.linspace(0, 1, 5)\n" },
      { heading: "Setup", code: "print(x.mean())" },
      { heading: "Plot", code: "import matplotlib.pyplot as plt\nplt.plot(x)" },
    ],
    {
      title: 'Curve "Fits" & """Quotes"""',
      url: "https://rgoswami.me/posts/curve-fits/",
      slug: "curve-fits",
      pyIndex: SAMPLE_INDEX,
    },
  );

  assert.match(script, /^#!\/usr\/bin\/env -S uv run --script\n# \/\/\/ script\n/);
  assert.match(script, /# requires-python = ">=3\.12"\n/);
  assert.match(script, /# dependencies = \[\n# {3}"matplotlib==3\.8\.4",\n# {3}"numpy==2\.2\.3",\n# \]\n# \/\/\//);
  assert.match(script, /Run reproducibly with: uv run curve-fits\.py/);
  assert.doesNotMatch(script.split('"""')[1] ?? "", /"""/);
  assert.match(script, /# %% \[markdown\]\n# ## Setup\n\n# %% imports\.py\nimport numpy as np/);
  assert.match(script, /# %% Block 2\nprint\(x\.mean\(\)\)/);
  assert.match(script, /# %% \[markdown\]\n# ## Plot\n\n# %% Block 3\nimport matplotlib\.pyplot as plt/);
  assert.ok(script.endsWith("\n"));
});

test("buildRScript lists non-base R packages and preserves section headers", () => {
  const blocks = [
    { heading: "Data", code: "library(stats)\nlibrary(dplyr)\nx <- ggplot2::aes(1, 2)" },
    { heading: "Summary", title: "summary.R", code: "print(x)" },
  ];
  assert.deepEqual(resolveRPackages(blocks, ["tidyr", "base"]), ["dplyr", "ggplot2", "tidyr"]);

  const script = buildRScript(blocks, {
    title: "Exploratory Notes",
    url: "https://rgoswami.me/posts/r-notes/",
    slug: "r-notes",
    alwaysPackages: ["tidyr"],
  });
  assert.match(script, /^# Exploratory Notes\n# Source: https:\/\/rgoswami\.me\/posts\/r-notes\/\n/);
  assert.match(script, /# Run with: Rscript r-notes\.R/);
  assert.match(script, /# Packages: dplyr, ggplot2, tidyr/);
  assert.match(script, /# === Data ===\n\n# --- Block 1 ---/);
  assert.match(script, /# === Summary ===\n\n# --- summary\.R ---/);
});

test("buildNotebook emits valid Jupyter nbformat 4.5 JSON for Python and R", () => {
  const pyJson = buildNotebook(
    "python",
    [
      { heading: "Model", title: "fit.py", code: "import numpy as np\nprint(np.arange(3))" },
      { heading: "Model", code: "print(42)" },
    ],
    {
      title: "Numerical Model",
      url: "https://rgoswami.me/posts/model/",
      slug: "model",
      pyIndex: SAMPLE_INDEX,
    },
  );
  const pyNb = JSON.parse(pyJson) as {
    nbformat: number;
    nbformat_minor: number;
    metadata: { kernelspec: { name: string; language: string }; language_info: { name: string; version?: string } };
    cells: Array<{
      id: string;
      cell_type: string;
      execution_count?: null;
      outputs?: unknown[];
      metadata: Record<string, unknown>;
      source: string[];
    }>;
  };

  assert.equal(pyNb.nbformat, 4);
  assert.equal(pyNb.nbformat_minor, 5);
  assert.equal(pyNb.metadata.kernelspec.name, "python3");
  assert.equal(pyNb.metadata.language_info.version, "3.12.7");
  assert.equal(pyNb.cells.length, 4); // intro, sec-1, cell-1, cell-2
  for (const cell of pyNb.cells) {
    assert.match(cell.id, /^[A-Za-z0-9-_]{1,64}$/);
  }
  assert.equal(pyNb.cells[0]?.cell_type, "markdown");
  assert.match(pyNb.cells[0]?.source.join("") ?? "", /uv pip install "numpy==2\.2\.3"/);
  assert.equal(pyNb.cells[1]?.source.join(""), "## Model");
  assert.equal(pyNb.cells[2]?.cell_type, "code");
  assert.equal(pyNb.cells[2]?.execution_count, null);
  assert.deepEqual(pyNb.cells[2]?.outputs, []);
  assert.deepEqual(pyNb.cells[2]?.metadata, { title: "fit.py" });
  assert.deepEqual(pyNb.cells[2]?.source, ["import numpy as np\n", "print(np.arange(3))"]);

  const rNb = JSON.parse(
    buildNotebook("r", [{ code: "library(ggplot2)\nplot(1:5)" }], {
      title: "R Demo",
      url: "https://rgoswami.me/posts/r-demo/",
      slug: "r-demo",
    }),
  ) as typeof pyNb;
  assert.equal(rNb.nbformat, 4);
  assert.equal(rNb.nbformat_minor, 5);
  assert.equal(rNb.metadata.kernelspec.name, "ir");
  assert.equal(rNb.metadata.language_info.name, "R");
  assert.match(rNb.cells[0]?.source.join("") ?? "", /`ggplot2`/);
  assert.deepEqual(rNb.cells[1]?.source, ["library(ggplot2)\n", "plot(1:5)"]);
});
