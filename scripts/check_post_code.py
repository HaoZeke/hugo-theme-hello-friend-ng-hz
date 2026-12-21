"""Check pinned source-code panels in data/post_code.toml against sources and rendered HTML."""

import argparse
import json
import os
import re
import subprocess
import sys
import tomllib
from collections import Counter, defaultdict
from html.parser import HTMLParser
from pathlib import Path

DEFAULT_HOSTS = ("github.com", "gitlab.com", "codeberg.org")
DEFAULT_SECTIONS = ("posts", "snippets")
FIELDS = {"repository", "host", "kind", "ref", "commit", "path", "label", "note", "submodules"}
COMPONENT = re.compile(r"[a-zA-Z0-9_][a-zA-Z0-9._-]*")
HOST_RE = re.compile(r"[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?)+")
SHA = re.compile(r"[0-9a-f]{40}")

def parse_csv(value):
    return tuple(dict.fromkeys(item.strip().strip("/") for item in value.split(",") if item.strip().strip("/")))

def safe_path(value):
    return bool(value) and all(
        COMPONENT.fullmatch(part) and ".." not in part and not part.endswith((".", ".lock"))
        for part in value.split("/")
    )

def forge_kind(host):
    lower = host.lower()
    if lower == "gitlab.com" or "gitlab" in lower:
        return "gitlab"
    if lower == "codeberg.org" or any(token in lower for token in ("codeberg", "gitea", "forgejo")):
        return "forgejo"
    return "github"

def repository(row, hosts=DEFAULT_HOSTS):
    host = row.get("host", hosts[0])
    repo = row.get("repository", "")
    if host not in hosts or not safe_path(repo) or "/" not in repo or repo.endswith(".git"):
        allowed = ", ".join(hosts)
        raise ValueError(f"expected a repository on {allowed} such as owner/repo")
    if host in ("github.com", "codeberg.org") and repo.count("/") != 1:
        raise ValueError(f"use owner/repo for {host}")
    return f"https://{host}/{repo}"

def ref_name(row):
    kind, ref = row.get("kind"), row.get("ref", "")
    if kind == "commit" and "ref" not in row:
        return None
    if kind not in ("branch", "tag") or not safe_path(ref):
        raise ValueError("use a branch or tag with a ref, or a commit without a ref")
    return ("refs/heads/" if kind == "branch" else "refs/tags/") + ref

def validate(slug, row, hosts=DEFAULT_HOSTS):
    if not COMPONENT.fullmatch(slug) or not isinstance(row, dict):
        raise ValueError("use a table named for the exported post or bundle")
    extra = row.keys() - FIELDS
    if extra:
        raise ValueError(f"unknown fields {sorted(extra)}")
    if not isinstance(row.get("submodules", False), bool):
        raise ValueError("submodules takes true or false")
    for key, value in row.items():
        if key != "submodules" and (not isinstance(value, str) or not value.strip()):
            raise ValueError(f"{key} must be a nonempty string")
    repository(row, hosts)
    ref_name(row)
    if not SHA.fullmatch(row.get("commit", "")):
        raise ValueError("commit must contain all 40 lowercase hexadecimal digits")
    if "path" in row and not safe_path(row["path"]):
        raise ValueError("path must be a directory relative to the repository root")

YAML_ESCAPES = {
    "0": "\0",
    "a": "\a",
    "b": "\b",
    "t": "\t",
    "\t": "\t",
    "n": "\n",
    "v": "\v",
    "f": "\f",
    "r": "\r",
    "e": "\x1b",
    " ": " ",
    '"': '"',
    "/": "/",
    "\\": "\\",
    "N": "\x85",
    "_": "\xa0",
    "L": "\u2028",
    "P": "\u2029",
}
YAML_ESCAPE_RE = re.compile(r'\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|.)')
MARKDOWN_SUFFIXES = {".md", ".markdown"}
LANG_SUFFIX_RE = re.compile(r"^(?P<base>.+)\.(?P<lang>[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8})?)$")

def _decode_yaml_escape(match):
    token = match.group(1)
    if token in YAML_ESCAPES:
        return YAML_ESCAPES[token]
    if token[0] in ("x", "u", "U"):
        codepoint = int(token[1:], 16)
        if 0 <= codepoint <= 0x10FFFF:
            return chr(codepoint)
    return token

def _parse_yaml_scalar(raw):
    value = raw.strip()
    if not value:
        return ""
    if value[0] == '"':
        match = re.match(r'^"((?:[^"\\]|\\.)*)"(?:\s*(?:#.*)?)?$', value)
        if match:
            return YAML_ESCAPE_RE.sub(_decode_yaml_escape, match.group(1)).strip()
    elif value[0] == "'":
        match = re.match(r"^'((?:[^']|'')*)'(?:\s*(?:#.*)?)?$", value)
        if match:
            return match.group(1).replace("''", "'").strip()
    else:
        value = re.split(r"\s+#", value, maxsplit=1)[0].strip()
    if value.lower() in ("null", "~"):
        return ""
    return value

def parse_front_matter(text, path):
    text = text.lstrip("\ufeff").replace("\r\n", "\n").replace("\r", "\n")
    draft = False
    slug = None

    if text.startswith("+++\n") or re.match(r"^\+\+\+[ \t]+\n", text):
        first_nl = text.index("\n") + 1
        end = re.search(r"^\+\+\+[ \t]*$", text[first_nl:], re.M)
        if not end:
            raise ValueError(f"unterminated TOML front matter in {path}")
        block = text[first_nl:first_nl + end.start()]
        try:
            meta = tomllib.loads(block)
        except tomllib.TOMLDecodeError as error:
            raise ValueError(f"invalid TOML front matter in {path}: {error}") from error
        draft = bool(meta.get("draft", False))
        raw_slug = meta.get("slug")
        if isinstance(raw_slug, str) and raw_slug.strip():
            slug = raw_slug.strip()
        return draft, slug

    if text.startswith("---\n") or re.match(r"^---[ \t]+\n", text):
        first_nl = text.index("\n") + 1
        end = re.search(r"^(?:---|\.\.\.)[ \t]*$", text[first_nl:], re.M)
        if not end:
            raise ValueError(f"unterminated YAML front matter in {path}")
        block = text[first_nl:first_nl + end.start()]
        for line in block.splitlines():
            if not line or line[0] in (" ", "\t", "#"):
                continue
            draft_match = re.match(r"^draft[ \t]*:[ \t]*(.*)$", line)
            if draft_match:
                val = _parse_yaml_scalar(draft_match.group(1)).lower()
                draft = val in ("true", "yes", "on", "y")
                continue
            slug_match = re.match(r"^slug[ \t]*:[ \t]*(.*)$", line)
            if slug_match:
                val = _parse_yaml_scalar(slug_match.group(1))
                if val:
                    slug = val
        return draft, slug

    if text.startswith("{"):
        try:
            meta, _ = json.JSONDecoder().raw_decode(text)
        except json.JSONDecodeError as error:
            raise ValueError(f"invalid JSON front matter in {path}: {error}") from error
        if isinstance(meta, dict):
            draft = bool(meta.get("draft", False))
            raw_slug = meta.get("slug")
            if isinstance(raw_slug, str) and raw_slug.strip():
                slug = raw_slug.strip()
        return draft, slug

    return draft, slug

def _base_stem(md_path):
    stem = md_path.stem
    match = LANG_SUFFIX_RE.match(stem)
    return match.group("base") if match else stem

def _is_leaf_index(md_path):
    return md_path.suffix.lower() in MARKDOWN_SUFFIXES and _base_stem(md_path) == "index"

def _is_branch_index(md_path):
    return md_path.suffix.lower() in MARKDOWN_SUFFIXES and _base_stem(md_path) == "_index"

def _has_leaf_index(directory):
    return any(
        child.is_file() and _is_leaf_index(child)
        for child in directory.iterdir()
    )

def _inside_leaf_bundle(md_path, section_dir):
    parent = md_path.parent
    if _is_leaf_index(md_path):
        parent = parent.parent
    while parent != section_dir and section_dir in parent.parents:
        if _has_leaf_index(parent):
            return True
        parent = parent.parent
    return False

def published_markdown(content_dir, sections=DEFAULT_SECTIONS):
    if not content_dir.is_dir():
        raise ValueError(f"content directory does not exist: {content_dir}")
    counts = Counter()
    seen_per_content_base = set()
    for section in sections:
        section_dir = content_dir / section
        if not section_dir.is_dir():
            continue
        md_files = sorted(
            p for p in section_dir.rglob("*")
            if p.is_file() and p.suffix.lower() in MARKDOWN_SUFFIXES
        )
        for md_path in md_files:
            if _is_branch_index(md_path):
                continue
            if _is_leaf_index(md_path) and md_path.parent == section_dir:
                continue
            if _inside_leaf_bundle(md_path, section_dir):
                continue
            draft, _ = parse_front_matter(md_path.read_text(encoding="utf-8"), md_path)
            if draft:
                continue
            # Match Hugo's .File.ContentBaseName semantics (strip optional .<lang> suffix).
            if _is_leaf_index(md_path):
                key = md_path.parent.name
                canonical_target = md_path.parent
            else:
                key = _base_stem(md_path)
                canonical_target = md_path.parent / key
            # Multilingual translations of the same article share one ContentBaseName.
            if (section, canonical_target) in seen_per_content_base:
                continue
            seen_per_content_base.add((section, canonical_target))
            counts[key] += 1
    return counts

def published_org(source):
    if not source.is_dir():
        raise ValueError(f"org directory does not exist: {source}")
    counts = Counter()
    for file in sorted(source.rglob("*.org")):
        text = file.read_text(encoding="utf-8").replace("\r\n", "\n")
        front = re.split(r"^\*+ ", text, maxsplit=1, flags=re.M)[0]
        if re.search(r"^#\+hugo_draft:[ \t]+(?:false|nil)[ \t]*$", front, re.M | re.I):
            for key in ("hugo_bundle", "export_file_name"):
                match = re.search(r"^#\+" + key + r":[ \t]+(\S+)", front, re.M | re.I)
                if match:
                    counts[match.group(1).removesuffix(".md")] += 1
                    break
        for heading in re.split(r"(?=^\*+ )", text, flags=re.M):
            if not re.match(r"^\*+ DONE ", heading):
                continue
            properties = heading.partition("\n:END:")[0]
            for key in ("HUGO_BUNDLE", "FILE_NAME"):
                match = re.search(r"^:EXPORT_" + key + r":[ \t]+(\S+)", properties, re.M)
                if match:
                    counts[match.group(1).removesuffix(".md")] += 1
                    break
    return counts

def read_refs(repo, names):
    patterns = [suffix for name in sorted(names) for suffix in (name, name + "^{}")]
    try:
        result = subprocess.run(
            ["git", "ls-remote", repo + ".git", *patterns],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=60, check=True,
            env={**os.environ, "GIT_TERMINAL_PROMPT": "0"},
        )
    except (OSError, subprocess.SubprocessError) as error:
        raise ValueError(f"failed to read remote refs from {repo}.git: {error}") from error
    refs = {}
    for line in result.stdout.splitlines():
        parts = line.split(maxsplit=1)
        if len(parts) == 2:
            sha, name = parts
            refs[name] = sha
    return refs

def resolve(refs, name):
    # An annotated tag names a tag object; the peeled entry points to the commit.
    sha = refs.get(name + "^{}", refs.get(name, ""))
    if not SHA.fullmatch(sha):
        raise ValueError(f"missing ref {name}")
    return sha

def check_ref(row, refs):
    name = ref_name(row)
    target = resolve(refs, name)
    if target != row["commit"]:
        if row["kind"] == "tag":
            raise ValueError(f"{name} points to {target} instead of {row['commit']}")
        print(f"{name} is at {target}. Keeping the example at {row['commit']}.")

class CodePanel(HTMLParser):
    def __init__(self):
        super().__init__()
        self.pins = []
        self.links = set()
        self.command = ""
        self.panel_depth = 0
        self.code = False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "aside":
            if self.panel_depth > 0:
                self.panel_depth += 1
            elif "data-code-commit" in attrs:
                self.panel_depth = 1
                self.pins.append(attrs["data-code-commit"])
        if self.panel_depth > 0 and tag == "a":
            self.links.add(attrs.get("href"))
        if self.panel_depth > 0 and tag == "code" and "data-code-checkout" in attrs:
            self.code = True

    def handle_data(self, data):
        if self.code:
            self.command += data

    def handle_endtag(self, tag):
        if tag == "code":
            self.code = False
        if tag == "aside" and self.panel_depth > 0:
            self.panel_depth -= 1

def expected_urls(row, hosts=DEFAULT_HOSTS):
    repo = repository(row, hosts)
    host = row.get("host", hosts[0])
    forge = forge_kind(host)
    sha = row["commit"]
    subpath = "/" + row["path"] if "path" in row else ""

    if forge == "gitlab":
        root = f"{repo}/-"
        urls = {f"{root}/commit/{sha}", f"{root}/tree/{sha}{subpath}"}
        if "ref" in row:
            urls.add(f"{root}/tree/{row['ref']}")
        return urls

    if forge == "forgejo":
        urls = {f"{repo}/commit/{sha}", f"{repo}/src/commit/{sha}{subpath}"}
        if "ref" in row:
            urls.add(f"{repo}/src/{row['kind']}/{row['ref']}")
        return urls

    urls = {f"{repo}/commit/{sha}", f"{repo}/tree/{sha}{subpath}"}
    if "ref" in row:
        urls.add(f"{repo}/tree/{row['ref']}")
    return urls

def check_html(html, row, hosts=DEFAULT_HOSTS):
    panel = CodePanel()
    panel.feed(html)
    repo = repository(row, hosts)
    sha = row["commit"]
    if panel.pins != [sha]:
        raise ValueError(f"expected one source panel pinned to {sha}, found {panel.pins}")
    urls = expected_urls(row, hosts)
    if missing := urls - panel.links:
        raise ValueError(f"missing links {sorted(missing)}")
    commands = [
        f"git clone --filter=blob:none {repo}.git",
        "cd " + repo.split("/")[-1],
        f"git switch --detach {sha}",
    ]
    if row.get("submodules"):
        commands.append("git submodule update --init --recursive")
    if panel.command.strip().splitlines() != commands:
        raise ValueError("checkout commands differ from the recorded revision")

def check_tree(row, directory):
    target_dir = Path(directory)
    if not target_dir.is_dir():
        raise ValueError(f"checkout directory does not exist: {directory}")
    revision = row["commit"]
    objects = [(revision, "commit"), (revision + ":" + row.get("path", ""), "tree")]
    for name, kind in objects:
        result = subprocess.run(
            ["git", "-C", str(target_dir), "cat-file", "-t", name],
            text=True, capture_output=True, timeout=30,
        )
        if result.returncode or result.stdout.strip() != kind:
            raise ValueError(f"expected {name} to be a {kind} in {directory}")

def find_rendered_pages(site, slug, sections, commit=None):
    candidates = tuple(dict.fromkeys((slug.lower(), slug)))
    direct = []
    for section in sections:
        for name in candidates:
            page = site / section / name / "index.html"
            if page.is_file():
                direct.append(page)
    if direct:
        return direct
    nested = []
    candidate_set = set(candidates)
    for section in sections:
        section_dir = site / section
        if not section_dir.is_dir():
            continue
        for page in sorted(section_dir.rglob("index.html")):
            if page.parent != section_dir and page.parent.name in candidate_set:
                nested.append(page)
    if nested:
        return nested
    if commit:
        marker = f'data-code-commit="{commit}"'
        matched = []
        for section in sections:
            section_dir = site / section
            if not section_dir.is_dir():
                continue
            for page in sorted(section_dir.rglob("index.html")):
                if page.parent == section_dir:
                    continue
                if marker in page.read_text(encoding="utf-8", errors="ignore"):
                    matched.append(page)
        return matched
    return []

def normalize_repo_url(url):
    cleaned = url.strip().rstrip("/")
    if cleaned.endswith(".git"):
        cleaned = cleaned[:-4]
    return cleaned

def check(
    rows,
    *,
    content_dir=None,
    org_dir=None,
    no_source_check=False,
    sections=DEFAULT_SECTIONS,
    hosts=DEFAULT_HOSTS,
    site=None,
    remote=False,
    checkouts=None,
):
    names = None
    source_label = "source"
    if not no_source_check:
        names = Counter()
        labels = []
        if content_dir is not None:
            names.update(published_markdown(content_dir, sections))
            labels.append("Markdown")
        if org_dir is not None:
            names.update(published_org(org_dir))
            labels.append("Org")
        source_label = "/".join(labels) or "source"

    errors = []
    repos = defaultdict(dict)
    normalized_checkouts = {normalize_repo_url(url): Path(directory) for url, directory in (checkouts or {}).items()}
    seen = set()

    for slug, row in rows.items():
        try:
            validate(slug, row, hosts)
            if names is not None and names[slug] != 1:
                raise ValueError(f"found {names[slug]} published {source_label} entries, expected one")
            if site is not None:
                pages = find_rendered_pages(site, slug, sections, commit=row.get("commit"))
                if len(pages) != 1:
                    raise ValueError(f"expected one rendered page in {site}, found {len(pages)}")
                check_html(pages[0].read_text(encoding="utf-8"), row, hosts)
            repo = repository(row, hosts)
            if repo in normalized_checkouts:
                seen.add(repo)
                check_tree(row, normalized_checkouts[repo])
            if remote and ref_name(row):
                repos[repo][slug] = row
        except ValueError as error:
            errors.append(f"{slug} — {error}")

    for repo in sorted(normalized_checkouts.keys() - seen):
        errors.append(f"No entries for checkout {repo}")

    for repo, group in repos.items():
        try:
            refs = read_refs(repo, {ref_name(row) for row in group.values()})
        except ValueError as error:
            for slug in group:
                errors.append(f"{slug} — {error}")
            continue
        for slug, row in group.items():
            try:
                check_ref(row, refs)
            except ValueError as error:
                errors.append(f"{slug} — {error}")

    return errors

def build_parser():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--data", type=Path, default=Path("data/post_code.toml"),
        help="Path to post_code.toml (default: data/post_code.toml)",
    )
    parser.add_argument(
        "--content-dir", type=Path, default=None,
        help="Hugo Markdown content directory (default: content when --org-dir is not set)",
    )
    parser.add_argument(
        "--org-dir", type=Path, default=None,
        help="Optional Org-mode source directory (scans #+hugo_bundle and :EXPORT_* properties)",
    )
    parser.add_argument(
        "--no-source-check", action="store_true",
        help="Skip scanning content/Org source directories (useful when validating rendered HTML only)",
    )
    parser.add_argument(
        "--sections", default=",".join(DEFAULT_SECTIONS),
        help="Comma-separated content sections to scan (default: posts,snippets)",
    )
    parser.add_argument(
        "--hosts", default=",".join(DEFAULT_HOSTS),
        help="Comma-separated allowed forge hosts (default: github.com,gitlab.com,codeberg.org)",
    )
    parser.add_argument("--site", type=Path, help="Hugo rendered output directory (e.g. public)")
    parser.add_argument(
        "--checkout", nargs=2, action="append", metavar=("URL", "DIRECTORY"),
        help="Verify pinned commits and example subdirectories against a local Git checkout",
    )
    parser.add_argument(
        "--check-remote", action="store_true",
        help="Verify branch and tag references against remote Git repositories",
    )
    parser.add_argument(
        "--resolve", nargs=4, metavar=("SLUG", "OWNER/PROJECT", "KIND", "REF"),
        help="Resolve a remote branch or tag to a commit SHA and print a TOML table",
    )
    parser.add_argument(
        "--host", default=None,
        help="Forge host to use with --resolve (defaults to the first entry in --hosts)",
    )
    return parser

def main(argv=None):
    parser = build_parser()
    args = parser.parse_args(argv)

    hosts = parse_csv(args.hosts)
    if not hosts or any(not HOST_RE.fullmatch(h) for h in hosts):
        parser.error(f"invalid --hosts value: {args.hosts!r}")

    sections = parse_csv(args.sections)
    if not sections:
        parser.error("--sections must include at least one section name")

    resolve_host = args.host or hosts[0]
    if resolve_host not in hosts:
        parser.error(f"--host {resolve_host!r} must be one of: {', '.join(hosts)}")

    try:
        if args.resolve:
            slug, repo, kind, ref = args.resolve
            row = {"repository": repo, "kind": kind, "ref": ref, "host": resolve_host}
            name = ref_name(row)
            row["commit"] = resolve(read_refs(repository(row, hosts), {name}), name)
            validate(slug, row, hosts)
            print(f'["{slug}"]')
            for key, value in row.items():
                print(f'{key} = "{value}"')
            return 0

        if not args.data.is_file():
            raise ValueError(f"data file does not exist: {args.data}")
        with args.data.open("rb") as handle:
            rows = tomllib.load(handle)

        content_dir = args.content_dir
        if not args.no_source_check and content_dir is None and args.org_dir is None:
            content_dir = Path("content")

        errors = check(
            rows,
            content_dir=content_dir,
            org_dir=args.org_dir,
            no_source_check=args.no_source_check,
            sections=sections,
            hosts=hosts,
            site=args.site,
            remote=args.check_remote,
            checkouts=dict(args.checkout or []),
        )
    except (OSError, ValueError, tomllib.TOMLDecodeError, subprocess.SubprocessError) as error:
        print(f"Error: {error}", file=sys.stderr)
        return 1

    if errors:
        print("\n".join(errors), file=sys.stderr)
        return 1
    print(f"Checked source links for {len(rows)} articles")
    return 0

if __name__ == "__main__":
    sys.exit(main())
