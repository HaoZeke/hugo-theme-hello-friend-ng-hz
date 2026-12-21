#!/usr/bin/env bash
# Sync package.json version for Cocogitto pre_bump_hooks.
set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "Usage: $0 <semver-version>" >&2
  exit 1
fi

VERSION="${1#v}"
if ! [[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$ ]]; then
  echo "Error: invalid semver version: $VERSION" >&2
  exit 1
fi

python3 - "$VERSION" <<'PY'
import json
import sys
from pathlib import Path

version = sys.argv[1]
updated: list[str] = []
for rel in ("package.json",):
    p = Path(rel)
    if p.is_file():
        data = json.loads(p.read_text(encoding="utf-8"))
        if "version" in data:
            data["version"] = version
            p.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
            updated.append(rel)

if updated:
    print(f"Updated version to {version} in: {', '.join(updated)}")
else:
    print(f"No package.json with version field found; tag-only release {version}")
PY
