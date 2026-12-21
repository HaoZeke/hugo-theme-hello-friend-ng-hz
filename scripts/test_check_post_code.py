import contextlib
import io
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import check_post_code  # noqa: E402

SAMPLE_SHA = "a" * 40
ALT_SHA = "b" * 40


def _render_panel(repo_url, sha, *, forge="github", ref=None, kind="branch", path=None, submodules=False):
    subpath = f"/{path}" if path else ""
    if forge == "gitlab":
        root = f"{repo_url}/-"
        commit_url = f"{root}/commit/{sha}"
        tree_url = f"{root}/tree/{sha}{subpath}"
        ref_url = f"{root}/tree/{ref}" if ref else None
    elif forge == "forgejo":
        commit_url = f"{repo_url}/commit/{sha}"
        tree_url = f"{repo_url}/src/commit/{sha}{subpath}"
        ref_url = f"{repo_url}/src/{kind}/{ref}" if ref else None
    else:
        commit_url = f"{repo_url}/commit/{sha}"
        tree_url = f"{repo_url}/tree/{sha}{subpath}"
        ref_url = f"{repo_url}/tree/{ref}" if ref else None

    cmds = [
        f"git clone --filter=blob:none {repo_url}.git",
        f"cd {repo_url.rsplit('/', 1)[-1]}",
        f"git switch --detach {sha}",
    ]
    if submodules:
        cmds.append("git submodule update --init --recursive")

    cmd_text = "\n".join(cmds)
    ref_link = f'<a href="{ref_url}">{ref}</a>' if ref_url else ""
    return (
        f'<aside class="post-code" data-code-commit="{sha}">'
        f'<a href="{tree_url}">Source code</a>'
        f"{ref_link}"
        f'<a href="{commit_url}">commit</a>'
        f'<pre><code data-code-checkout>{cmd_text}</code></pre>'
        "</aside>"
    )


class TestCheckPostCode(unittest.TestCase):
    def test_safe_path_and_forge_kind(self) -> None:
        self.assertTrue(check_post_code.safe_path("examples/demo-1"))
        self.assertFalse(check_post_code.safe_path(""))
        self.assertFalse(check_post_code.safe_path("../escape"))
        self.assertFalse(check_post_code.safe_path("dir/file..name"))
        self.assertFalse(check_post_code.safe_path("refs/heads/foo.lock"))
        self.assertFalse(check_post_code.safe_path("trailing."))

        self.assertEqual(check_post_code.forge_kind("github.com"), "github")
        self.assertEqual(check_post_code.forge_kind("gitlab.com"), "gitlab")
        self.assertEqual(check_post_code.forge_kind("gitlab.example.org"), "gitlab")
        self.assertEqual(check_post_code.forge_kind("codeberg.org"), "forgejo")
        self.assertEqual(check_post_code.forge_kind("git.forgejo.example"), "forgejo")
        self.assertEqual(check_post_code.forge_kind("gitea.example.net"), "forgejo")

    def test_repository_and_ref_name(self) -> None:
        self.assertEqual(
            check_post_code.repository({"repository": "owner/repo"}),
            "https://github.com/owner/repo",
        )
        self.assertEqual(
            check_post_code.repository({"host": "gitlab.com", "repository": "org/sub/repo"}),
            "https://gitlab.com/org/sub/repo",
        )
        with self.assertRaises(ValueError):
            check_post_code.repository({"host": "github.com", "repository": "org/sub/repo"})
        with self.assertRaises(ValueError):
            check_post_code.repository({"host": "github.com", "repository": "owner/repo.git"})
        with self.assertRaises(ValueError):
            check_post_code.repository({"host": "evil.example", "repository": "owner/repo"})

        self.assertEqual(check_post_code.ref_name({"kind": "branch", "ref": "main"}), "refs/heads/main")
        self.assertEqual(check_post_code.ref_name({"kind": "tag", "ref": "v1.2.3"}), "refs/tags/v1.2.3")
        self.assertIsNone(check_post_code.ref_name({"kind": "commit"}))
        with self.assertRaises(ValueError):
            check_post_code.ref_name({"kind": "commit", "ref": "main"})
        with self.assertRaises(ValueError):
            check_post_code.ref_name({"kind": "branch", "ref": ""})

    def test_validate_row_contracts(self) -> None:
        valid = {
            "repository": "owner/repo",
            "kind": "tag",
            "ref": "v1.0.0",
            "commit": SAMPLE_SHA,
            "path": "examples/fortran",
            "submodules": True,
        }
        check_post_code.validate("my-post", valid)

        with self.assertRaises(ValueError):
            check_post_code.validate("bad slug!", valid)
        with self.assertRaises(ValueError):
            check_post_code.validate("my-post", {**valid, "extra": "nope"})
        with self.assertRaises(ValueError):
            check_post_code.validate("my-post", {**valid, "submodules": "yes"})
        with self.assertRaises(ValueError):
            check_post_code.validate("my-post", {**valid, "commit": "not-a-sha"})
        with self.assertRaises(ValueError):
            check_post_code.validate("my-post", {**valid, "path": "../bad"})
        with self.assertRaises(ValueError):
            check_post_code.validate("my-post", {**valid, "note": "   "})

    def test_parse_front_matter_formats(self) -> None:
        draft, slug = check_post_code.parse_front_matter(
            '+++\ntitle = "Hello"\ndraft = true\nslug = "custom-toml"\n+++\nBody\n',
            Path("a.md"),
        )
        self.assertTrue(draft)
        self.assertEqual(slug, "custom-toml")

        draft, slug = check_post_code.parse_front_matter(
            '---\ntitle: "Hi"\ndraft: yes # inline comment\nslug: "yaml\\u002dslug"\n---\nBody\n',
            Path("b.md"),
        )
        self.assertTrue(draft)
        self.assertEqual(slug, "yaml-slug")

        draft, slug = check_post_code.parse_front_matter(
            "---\ndraft: false\nslug: 'it''s-ok'\n...\nBody\n",
            Path("c.md"),
        )
        self.assertFalse(draft)
        self.assertEqual(slug, "it's-ok")

        draft, slug = check_post_code.parse_front_matter(
            '{"title": "JSON", "draft": false, "slug": "json-slug"}\nBody\n',
            Path("d.md"),
        )
        self.assertFalse(draft)
        self.assertEqual(slug, "json-slug")

        with self.assertRaises(ValueError):
            check_post_code.parse_front_matter("+++\ntitle = 'unterminated'\n", Path("bad.md"))
        with self.assertRaises(ValueError):
            check_post_code.parse_front_matter("---\ntitle: unterminated\n", Path("bad2.md"))
        with self.assertRaises(ValueError):
            check_post_code.parse_front_matter("{not json}\n", Path("bad3.md"))

    def test_published_markdown_and_org(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            content = root / "content"
            (content / "posts" / "bundle-one").mkdir(parents=True)
            (content / "posts" / "_index.md").write_text("---\ntitle: Posts\n---\n", encoding="utf-8")
            (content / "posts" / "single-post.md").write_text("---\ndraft: false\n---\n", encoding="utf-8")
            (content / "posts" / "single-post.fr.md").write_text("---\ndraft: false\n---\n", encoding="utf-8")
            (content / "posts" / "draft-post.md").write_text("---\ndraft: true\n---\n", encoding="utf-8")
            (content / "posts" / "bundle-one" / "index.md").write_text("+++\ndraft = false\n+++\n", encoding="utf-8")
            (content / "posts" / "bundle-one" / "index.fr.md").write_text("+++\ndraft = false\n+++\n", encoding="utf-8")
            (content / "posts" / "bundle-one" / "helper.md").write_text("+++\ndraft = false\n+++\n", encoding="utf-8")

            md_counts = check_post_code.published_markdown(content, sections=("posts",))
            self.assertEqual(dict(md_counts), {"single-post": 1, "bundle-one": 1})

            org_dir = root / "content-org"
            org_dir.mkdir()
            (org_dir / "file-post.org").write_text(
                "#+hugo_draft: false\n#+hugo_bundle: org-bundle\n* Intro\n",
                encoding="utf-8",
            )
            (org_dir / "all-posts.org").write_text(
                "* TODO Draft item\n:PROPERTIES:\n:EXPORT_FILE_NAME: ignored\n:END:\n"
                "* DONE Ready item\n:PROPERTIES:\n:EXPORT_FILE_NAME: org-ready.md\n:END:\n",
                encoding="utf-8",
            )
            org_counts = check_post_code.published_org(org_dir)
            self.assertEqual(dict(org_counts), {"org-bundle": 1, "org-ready": 1})

    def test_expected_urls_and_check_html_across_forges(self) -> None:
        cases = [
            ("github.com", "github", "owner/repo"),
            ("gitlab.com", "gitlab", "group/sub/repo"),
            ("codeberg.org", "forgejo", "owner/repo"),
        ]
        for host, forge, repo in cases:
            row = {
                "host": host,
                "repository": repo,
                "kind": "tag",
                "ref": "v2.0",
                "commit": SAMPLE_SHA,
                "path": "src/demo",
                "submodules": forge == "gitlab",
            }
            html = _render_panel(
                f"https://{host}/{repo}",
                SAMPLE_SHA,
                forge=forge,
                ref="v2.0",
                kind="tag",
                path="src/demo",
                submodules=row["submodules"],
            )
            check_post_code.check_html(html, row)

            with self.assertRaises(ValueError):
                check_post_code.check_html(html.replace(SAMPLE_SHA, ALT_SHA, 1), row)
            with self.assertRaises(ValueError):
                check_post_code.check_html(html.replace("git switch --detach", "git checkout"), row)

    def test_check_end_to_end_with_local_checkout_and_cli(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            repo_dir = root / "checkout"
            repo_dir.mkdir()
            env = {
                **os.environ,
                "GIT_AUTHOR_NAME": "Test",
                "GIT_AUTHOR_EMAIL": "test@example.com",
                "GIT_COMMITTER_NAME": "Test",
                "GIT_COMMITTER_EMAIL": "test@example.com",
            }
            subprocess.run(["git", "init", "-q", str(repo_dir)], check=True, env=env)
            (repo_dir / "examples" / "demo").mkdir(parents=True)
            (repo_dir / "examples" / "demo" / "main.py").write_text("print('ok')\n", encoding="utf-8")
            subprocess.run(["git", "-C", str(repo_dir), "add", "."], check=True, env=env)
            subprocess.run(
                ["git", "-C", str(repo_dir), "-c", "commit.gpgsign=false", "commit", "-q", "-m", "init"],
                check=True,
                env=env,
            )
            sha = subprocess.check_output(
                ["git", "-C", str(repo_dir), "rev-parse", "HEAD"],
                text=True,
                env=env,
            ).strip()

            content = root / "content"
            (content / "posts").mkdir(parents=True)
            (content / "posts" / "demo-post.md").write_text("---\ndraft: false\n---\n", encoding="utf-8")

            site = root / "public"
            (site / "posts" / "2026" / "demo-post").mkdir(parents=True)
            row = {
                "repository": "owner/demo",
                "kind": "branch",
                "ref": "main",
                "commit": sha,
                "path": "examples/demo",
            }
            html = _render_panel("https://github.com/owner/demo", sha, ref="main", path="examples/demo")
            (site / "posts" / "2026" / "demo-post" / "index.html").write_text(html, encoding="utf-8")

            data_file = root / "post_code.toml"
            data_file.write_text(
                f'["demo-post"]\n'
                f'repository = "owner/demo"\n'
                f'kind = "branch"\n'
                f'ref = "main"\n'
                f'commit = "{sha}"\n'
                f'path = "examples/demo"\n',
                encoding="utf-8",
            )

            errors = check_post_code.check(
                {"demo-post": row},
                content_dir=content,
                site=site,
                checkouts={"https://github.com/owner/demo.git/": repo_dir},
            )
            self.assertEqual(errors, [])

            # Unused checkout must be reported.
            extra_errors = check_post_code.check(
                {"demo-post": row},
                content_dir=content,
                site=site,
                checkouts={
                    "https://github.com/owner/demo": repo_dir,
                    "https://github.com/owner/unused": repo_dir,
                },
            )
            self.assertEqual(len(extra_errors), 1)
            self.assertIn("unused", extra_errors[0])

            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                rc = check_post_code.main([
                    "--data", str(data_file),
                    "--content-dir", str(content),
                    "--site", str(site),
                    "--checkout", "https://github.com/owner/demo", str(repo_dir),
                ])
            self.assertEqual(rc, 0)
            self.assertIn("Checked source links for 1 articles", out.getvalue())

            # Fallback discovery by data-code-commit works even when output slug differs.
            renamed = site / "posts" / "2026" / "custom-url"
            renamed.mkdir(parents=True)
            (renamed / "index.html").write_text(html, encoding="utf-8")
            (site / "posts" / "2026" / "demo-post" / "index.html").unlink()
            found = check_post_code.find_rendered_pages(site, "demo-post", ("posts",), commit=sha)
            self.assertEqual(found, [renamed / "index.html"])

    def test_resolve_and_check_ref_annotated_tags(self) -> None:
        refs = {
            "refs/tags/v1.0": ALT_SHA,
            "refs/tags/v1.0^{}": SAMPLE_SHA,
        }
        self.assertEqual(check_post_code.resolve(refs, "refs/tags/v1.0"), SAMPLE_SHA)
        check_post_code.check_ref({"kind": "tag", "ref": "v1.0", "commit": SAMPLE_SHA}, refs)
        with self.assertRaises(ValueError):
            check_post_code.check_ref({"kind": "tag", "ref": "v1.0", "commit": ALT_SHA}, refs)


if __name__ == "__main__":
    unittest.main()
