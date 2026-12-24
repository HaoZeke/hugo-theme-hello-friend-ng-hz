#!/usr/bin/env bash
# Run a pinned, SHA-256-verified Pagefind release against a built Hugo site.
#
# The repository never commits the Pagefind binary. This script downloads the
# matching prebuilt release archive for the host OS/architecture, verifies its
# SHA-256 digest, caches the extracted binary alongside a .sha256 stamp, and
# indexes SITE_DIR without the line numbers and language names of code, and without the links
# back from footnotes. Pagefind itself leaves out the `[data-pagefind-ignore]` elements.
#
# Usage: build-pagefind.sh [SITE_DIR] [EXTRA_PAGEFIND_ARGS...]
#   SITE_DIR              Built Hugo output directory (default: public)
#   EXTRA_PAGEFIND_ARGS   Additional arguments forwarded verbatim to pagefind
#                         (e.g. --force-language en)
#
# Environment:
#   PAGEFIND_CACHE_DIR    Directory for caching the verified pagefind binary.
#                         Defaults to ${RUNNER_TEMP}/pagefind-<ver> when
#                         RUNNER_TEMP is set, otherwise
#                         ${XDG_CACHE_HOME:-$HOME/.cache}/pagefind/<ver>.
#
# Needs curl, tar, install, and one of sha256sum, shasum, or sha256.
#
# To update, bump PAGEFIND_VERSION and the five per-target SHA-256 digests from
# the upstream GitHub release page.
set -euo pipefail

PAGEFIND_VERSION="1.6.0"

usage() {
  cat <<'EOF'
Usage: build-pagefind.sh [SITE_DIR] [EXTRA_PAGEFIND_ARGS...]

Download (or reuse a cached), SHA-256-verified Pagefind binary and build the
offline search index for SITE_DIR (default: public).

Options:
  -h, --help    Show this help message and exit.

Environment:
  PAGEFIND_CACHE_DIR  Override the cache directory for the verified binary.

Example:
  bash scripts/build-pagefind.sh public --force-language en
EOF
}

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  usage
  exit 0
fi

extra_args=()
if [[ "$#" -gt 0 ]]; then
  if [[ "$1" == -* ]]; then
    echo "build-pagefind: flags must follow SITE_DIR (got: $1)" >&2
    echo "Run 'build-pagefind.sh --help' for usage." >&2
    exit 2
  fi
  site_dir="$1"
  shift
  if [[ "$#" -gt 0 ]]; then
    extra_args=("$@")
  fi
else
  site_dir="public"
fi

if [[ ! -d "${site_dir}" ]]; then
  echo "build-pagefind: site directory not found: ${site_dir}" >&2
  echo "Run 'build-pagefind.sh --help' for usage." >&2
  exit 1
fi

os="$(uname -s)"
arch="$(uname -m)"

case "${os}:${arch}" in
  Linux:x86_64 | Linux:amd64)
    target="x86_64-unknown-linux-musl"
    expected_sha256="004d40c9a644c995dadc42b8031196c6f17e7a6dacf9a6c15c63286dd6ead5f2"
    ;;
  Linux:aarch64 | Linux:arm64)
    target="aarch64-unknown-linux-musl"
    expected_sha256="ad286f25e3109a2c6c740bb46998f75e1eae93df41f64c4699f0c2bc8db101ce"
    ;;
  Darwin:x86_64)
    target="x86_64-apple-darwin"
    expected_sha256="2459b1ab8b5d27375a4aedf856f1d6060e5508d18a769238d672c07eaca2fe96"
    ;;
  Darwin:arm64 | Darwin:aarch64)
    target="aarch64-apple-darwin"
    expected_sha256="43f17bec7ad55947f06c8f9689a1ac2c5d1ea7c96294bceaa3cc4e7152c1cf55"
    ;;
  FreeBSD:amd64 | FreeBSD:x86_64)
    target="x86_64-unknown-freebsd"
    expected_sha256="bd6c70dc9ec5723d2159a70503b19c4f5e8ec336d39b565f68538e3097687672"
    ;;
  *)
    echo "build-pagefind: unsupported platform ${os}/${arch}" >&2
    exit 1
    ;;
esac

file_sha256() {
  local path="$1"
  local out=""
  if command -v sha256sum >/dev/null 2>&1; then
    out="$(sha256sum "${path}")"
    printf '%s\n' "${out%% *}"
  elif command -v shasum >/dev/null 2>&1; then
    out="$(shasum -a 256 "${path}")"
    printf '%s\n' "${out%% *}"
  elif command -v sha256 >/dev/null 2>&1; then
    sha256 -q "${path}"
  else
    echo "build-pagefind: sha256sum, shasum, or sha256 is required but not on PATH" >&2
    return 1
  fi
}

if [[ -n "${PAGEFIND_CACHE_DIR:-}" ]]; then
  cache_dir="${PAGEFIND_CACHE_DIR}/${target}"
elif [[ -n "${RUNNER_TEMP:-}" ]]; then
  cache_dir="${RUNNER_TEMP}/pagefind-${PAGEFIND_VERSION}-${target}"
elif [[ -n "${XDG_CACHE_HOME:-}" ]]; then
  cache_dir="${XDG_CACHE_HOME}/pagefind/${PAGEFIND_VERSION}/${target}"
elif [[ -n "${HOME:-}" ]]; then
  cache_dir="${HOME}/.cache/pagefind/${PAGEFIND_VERSION}/${target}"
else
  echo "build-pagefind: set PAGEFIND_CACHE_DIR, RUNNER_TEMP, XDG_CACHE_HOME, or HOME" >&2
  exit 1
fi

bin_path="${cache_dir}/pagefind"
stamp_path="${cache_dir}/pagefind.sha256"
expected_stamp="${PAGEFIND_VERSION} ${target} ${expected_sha256}"

cache_valid=0
if [[ -f "${bin_path}" && ! -L "${bin_path}" && -x "${bin_path}" && -f "${stamp_path}" && ! -L "${stamp_path}" ]]; then
  stamp_meta=""
  stamp_bin_sha=""
  {
    IFS= read -r stamp_meta || true
    IFS= read -r stamp_bin_sha || true
  } < "${stamp_path}"
  if [[ "${stamp_meta}" == "${expected_stamp}" && -n "${stamp_bin_sha}" ]]; then
    actual_bin_sha="$(file_sha256 "${bin_path}")"
    if [[ "${actual_bin_sha}" == "${stamp_bin_sha}" ]]; then
      cache_valid=1
    fi
  fi
fi

if [[ "${cache_valid}" -eq 0 ]]; then
  for tool in curl tar install; do
    if ! command -v "${tool}" >/dev/null 2>&1; then
      echo "build-pagefind: ${tool} is required but not on PATH" >&2
      exit 1
    fi
  done

  asset="pagefind-v${PAGEFIND_VERSION}-${target}.tar.gz"
  url="https://github.com/Pagefind/pagefind/releases/download/v${PAGEFIND_VERSION}/${asset}"

  work="$(mktemp -d)"
  tmp_bin=""
  tmp_stamp=""
  cleanup() {
    set +e
    if [[ -n "${work}" ]]; then
      rm -rf "${work}"
    fi
    if [[ -n "${tmp_bin}" ]]; then
      rm -f "${tmp_bin}"
    fi
    if [[ -n "${tmp_stamp}" ]]; then
      rm -f "${tmp_stamp}"
    fi
  }
  trap cleanup EXIT

  curl -fsSL --proto '=https' --tlsv1.2 --retry 3 --retry-delay 2 \
    -o "${work}/${asset}" "${url}"

  actual_sha256="$(file_sha256 "${work}/${asset}")"
  if [[ "${actual_sha256}" != "${expected_sha256}" ]]; then
    echo "build-pagefind: SHA-256 mismatch for ${asset}" >&2
    echo "  expected: ${expected_sha256}" >&2
    echo "  actual:   ${actual_sha256}" >&2
    exit 1
  fi

  tar -xzf "${work}/${asset}" -C "${work}"
  if [[ ! -f "${work}/pagefind" || -L "${work}/pagefind" ]]; then
    echo "build-pagefind: expected regular file 'pagefind' in ${asset}" >&2
    exit 1
  fi

  bin_sha256="$(file_sha256 "${work}/pagefind")"
  install -d -m 0700 "${cache_dir}"
  tmp_bin="${bin_path}.tmp.$$"
  tmp_stamp="${stamp_path}.tmp.$$"
  install -m 0755 "${work}/pagefind" "${tmp_bin}"
  mv -f "${tmp_bin}" "${bin_path}"
  tmp_bin=""
  printf '%s\n%s\n' "${expected_stamp}" "${bin_sha256}" > "${tmp_stamp}"
  mv -f "${tmp_stamp}" "${stamp_path}"
  tmp_stamp=""
fi

"${bin_path}" --version
pagefind_args=(--site "${site_dir}")
for selector in ".ln" ".lnt" ".code-block__lang" ".footnote-backref"; do
  pagefind_args+=(--exclude-selectors "${selector}")
done
if [[ "${#extra_args[@]}" -gt 0 ]]; then
  pagefind_args+=("${extra_args[@]}")
fi
"${bin_path}" "${pagefind_args[@]}"

if [[ ! -s "${site_dir}/pagefind/pagefind.js" || ! -s "${site_dir}/pagefind/pagefind-entry.json" ]]; then
  echo "build-pagefind: expected non-empty ${site_dir}/pagefind/pagefind.js and ${site_dir}/pagefind/pagefind-entry.json" >&2
  exit 1
fi
