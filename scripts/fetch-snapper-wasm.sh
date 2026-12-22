#!/usr/bin/env bash
# Build Snapper's in-browser formatter (WebAssembly) from a pinned release.
#
# The site never commits the binary. This script downloads the source
# archive of one TurtleTech-ehf/snapper release, checks its sha256, and
# compiles the "wasm" feature with wasm-pack. It leaves two files in the
# destination directory, which the theme loads on demand:
#
#   snapper_fmt.js        wasm-bindgen glue (ES module)
#   snapper_fmt_bg.wasm   the formatter
#
# Usage: fetch-snapper-wasm.sh [DEST]      (default: static/snapper-wasm)
#
# Needs curl, sha256sum, tar, cargo with the wasm32-unknown-unknown
# target (Rust 1.88 or newer) and wasm-pack 0.15. The upstream project
# publishes no prebuilt WebAssembly release asset, so this builds it.
#
# To update, change both values below to a new release and its
# source.tar.gz.sha256 from the release page.
set -euo pipefail

SNAPPER_VERSION="0.12.0"
SNAPPER_SOURCE_SHA256="289757bcbabd5ea4b9d390cd3d7ff3c82bf2ccd45b117a805945152405a824a3"
SNAPPER_SOURCE_URL="https://github.com/TurtleTech-ehf/snapper/releases/download/v${SNAPPER_VERSION}/source.tar.gz"

dest="${1:-static/snapper-wasm}"
stamp="${dest}/.snapper-version"
expected="${SNAPPER_VERSION} ${SNAPPER_SOURCE_SHA256}"

if [[ -f "${stamp}" && "$(cat "${stamp}")" == "${expected}" \
  && -f "${dest}/snapper_fmt.js" && -f "${dest}/snapper_fmt_bg.wasm" ]]; then
  echo "snapper wasm ${SNAPPER_VERSION}: already in ${dest}"
  exit 0
fi

for tool in curl sha256sum tar cargo wasm-pack; do
  if ! command -v "${tool}" >/dev/null 2>&1; then
    echo "fetch-snapper-wasm: ${tool} is required but not on PATH" >&2
    exit 1
  fi
done

wasm_pack_ver_raw="$(wasm-pack --version 2>&1 || true)"
if [[ ! "${wasm_pack_ver_raw}" =~ ([0-9]+)\.([0-9]+) ]]; then
  echo "fetch-snapper-wasm: unable to parse wasm-pack version from '${wasm_pack_ver_raw}' (need >= 0.15)" >&2
  exit 1
fi
wasm_pack_major="${BASH_REMATCH[1]}"
wasm_pack_minor="${BASH_REMATCH[2]}"
if (( 10#${wasm_pack_major} == 0 && 10#${wasm_pack_minor} < 15 )); then
  echo "fetch-snapper-wasm: wasm-pack >= 0.15 is required (found ${wasm_pack_ver_raw})" >&2
  exit 1
fi

work="$(mktemp -d)"
trap 'rm -rf "${work}"' EXIT

curl -fsSL --proto '=https' --tlsv1.2 --retry 3 --retry-delay 2 -o "${work}/source.tar.gz" \
  "${SNAPPER_SOURCE_URL}"
echo "${SNAPPER_SOURCE_SHA256}  ${work}/source.tar.gz" | sha256sum -c -

tar -tzf "${work}/source.tar.gz" > "${work}/archive.list"
while IFS= read -r member; do
  [[ -z "${member}" ]] && continue
  if [[ "${member}" == /* || "${member}" == ".." || "${member}" == ../* || "${member}" == */.. || "${member}" == */../* ]]; then
    echo "fetch-snapper-wasm: refusing unsafe archive path: ${member}" >&2
    exit 1
  fi
done < "${work}/archive.list"

tar -xzf "${work}/source.tar.gz" -C "${work}"
src="${work}/snapper-fmt-${SNAPPER_VERSION}"

(
  cd "${src}"
  CARGO_TARGET_DIR="${work}/target" wasm-pack build \
    --target web --release \
    --out-dir "${work}/pkg" --out-name snapper_fmt \
    -- --locked --no-default-features --features wasm
)

mkdir -p "${dest}"
install -m 0644 "${work}/pkg/snapper_fmt.js" "${work}/pkg/snapper_fmt_bg.wasm" "${dest}/"
echo "${expected}" > "${stamp}"
sha256sum "${dest}/snapper_fmt.js" "${dest}/snapper_fmt_bg.wasm"
echo "snapper wasm ${SNAPPER_VERSION}: wrote ${dest}"
