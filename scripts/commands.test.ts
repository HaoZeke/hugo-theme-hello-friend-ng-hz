// The modules in scripts/lib that the commands share.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, readFileSync, readdirSync, statSync, symlinkSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { messageOf, runCommand, sectionsIn, siteFolder, wholeNumber } from "./lib/command.ts";
import { filesIn, replaceFile } from "./lib/files.ts";
import { decodeEntities, findPackage, loadParser } from "./lib/html.ts";
import { readText } from "./lib/response.ts";
import { folderWith } from "./test-support/folder.ts";

test("a script knows whether it is the command or only imported", (t) => {
  const command = JSON.stringify(new URL("lib/command.ts", import.meta.url).href);
  const folder = folderWith(t, {
    "command.mjs": `import { isCommand } from ${command};\nconsole.log(isCommand(import.meta.url));`,
    "importer.mjs": 'import "./command.mjs";',
  });
  symlinkSync("command.mjs", join(folder, "link.mjs"));
  const run = (...options: string[]) =>
    spawnSync(process.execPath, options, { cwd: folder, encoding: "utf8" }).stdout.trim();
  assert.equal(run("command.mjs"), "true");
  assert.equal(run("link.mjs"), "true");
  assert.equal(run("importer.mjs"), "false");
  assert.equal(run("--input-type=module", "--eval", 'await import("./command.mjs")'), "false");
});

test("a command shows its help, and says what is wrong with its options", async (t) => {
  const log = t.mock.method(console, "log", () => {});
  const error = t.mock.method(console, "error", () => {});
  const work = t.mock.fn(() => 3);

  assert.equal(await runCommand("Usage: …", () => undefined, work), 0);
  assert.deepEqual(log.mock.calls[0]?.arguments, ["Usage: …"]);
  const refuse = () => {
    throw new Error("No such option");
  };
  assert.equal(await runCommand("Usage: …", refuse, work), 1);
  assert.match(String(error.mock.calls[0]?.arguments[0]), /^No such option\nRun with --help/);
  assert.equal(work.mock.callCount(), 0);

  assert.equal(await runCommand("Usage: …", () => ({ depth: 2 }), work), 3);
  assert.deepEqual(work.mock.calls[0]?.arguments, [{ depth: 2 }]);
});

test("a command that works on a site needs its folder", (t) => {
  const site = folderWith(t);
  assert.equal(siteFolder([relative("", site)]), site);
  assert.equal(siteFolder([site, "--help"]), undefined);
  assert.throws(() => siteFolder([join(site, "missing")]), /^Error: Found no site in .*missing$/);
  assert.throws(() => siteFolder([site, "b"]), /^Error: Unexpected positional argument: b$/);
});

test("options have whole numbers within limits, and lists of sections", () => {
  assert.equal(wholeNumber("--pages", "20", 1, 20), 20);
  assert.equal(wholeNumber("--pages", "0", 0), 0);
  const refusal = /^Error: --pages must be a whole number between 1 and 20$/;
  for (const value of ["0", "21", "-1", "2.5", "1e1", "", "two"]) {
    assert.throws(() => wholeNumber("--pages", value, 1, 20), refusal, value);
  }
  assert.throws(() => wholeNumber("--wait", "99", 100), /of at least 100$/);
  assert.deepEqual(sectionsIn(" /posts/, snippets,,posts"), ["posts", "snippets"]);
});

test("the message of a request that took too long says so", () => {
  const cause = new DOMException("The operation was aborted due to timeout", "TimeoutError");
  const aborted = Object.assign(new Error("The operation was aborted", { cause }), { name: "AbortError" });
  assert.equal(messageOf(aborted), cause.message);
  assert.equal(messageOf(new Error("No answer", { cause })), "No answer");
  assert.equal(messageOf("No error"), "No error");
});

test("the files with an ending are found in every folder", (t) => {
  const site = folderWith(t, { "index.html": "", "posts/a/index.html": "", "..posts/b.html": "", "feed.xml": "" });
  symlinkSync("index.html", join(site, "link.html"));
  symlinkSync("posts", join(site, "again"));
  const names = (ending: string) => filesIn(site, ending).map((path) => path.slice(site.length + 1));
  assert.deepEqual(names(".html").sort(), ["..posts/b.html", "index.html", "posts/a/index.html"]);
  assert.deepEqual(names(".xml"), ["feed.xml"]);
  assert.deepEqual(filesIn(join(site, "missing"), ".html"), []);
});

test("a file is replaced in one step and keeps its permissions", (t) => {
  const folder = folderWith(t, { "page.html": "old", "folder/file": "" });
  const page = join(folder, "page.html");
  chmodSync(page, 0o600);
  replaceFile(page, "new");
  replaceFile(join(folder, "other.html"), "text");
  assert.equal(readFileSync(page, "utf8"), "new");
  assert.equal(statSync(page).mode & 0o777, 0o600);
  assert.throws(() => replaceFile(join(folder, "folder"), "text"));
  assert.deepEqual(readdirSync(folder).sort(), ["folder", "other.html", "page.html"]);
});

test("character references become characters", () => {
  assert.equal(decodeEntities("&lt;a&#62; &amp;amp; it&apos;s&nbsp;"), "<a> &amp; it's\u00A0");
  assert.equal(decodeEntities("&QUOT;&#x1F389;&quot;"), '"🎉"');
  assert.equal(decodeEntities("&unknown; &constructor; &amp"), "&unknown; &constructor; &amp");
  assert.equal(decodeEntities("&#0;&#xD800;&#x110000;&#99999999999;"), "\uFFFD".repeat(4));
  assert.equal(decodeEntities("a&#0;b", ""), "ab");
});

test("the HTML parser is found next to a script, in the folder of the site, and through NODE_PATH", async (t) => {
  const { parseFragment } = await loadParser();
  assert.equal(parseFragment("<p>text").childNodes[0]?.nodeName, "p");

  // A theme that is a part of a site has no packages of its own.
  const theme = folderWith(t, {
    "html.ts": readFileSync(new URL("lib/html.ts", import.meta.url), "utf8"),
    "script.ts": 'import { loadParser } from "./html.ts";\nconsole.log(typeof (await loadParser()).parse);',
  });
  const packages = fileURLToPath(new URL("../..", import.meta.resolve("parse5")));
  const site = folderWith(t);
  symlinkSync(packages, join(site, "node_modules"));
  const run = (cwd: string, NODE_PATH: string) => {
    const env = { ...process.env, NODE_PATH };
    return spawnSync(process.execPath, [join(theme, "script.ts")], { cwd, env, encoding: "utf8" });
  };
  assert.equal(run(site, "").stdout, "function\n");
  assert.equal(run(theme, packages).stdout, "function\n");
  assert.match(run(theme, "").stderr, /Missing `parse5` dependency/);
  assert.throws(() => findPackage("missing/file.js"), /^Error: Missing `missing` dependency\. Install it \(`npm i -D/);
  assert.throws(() => findPackage("@nobody/missing/file.js"), /^Error: Missing `@nobody\/missing` dependency/);
});

test("no more than the limit is read from an answer", async () => {
  let cancelled = false;
  const endless = new ReadableStream({
    pull: (controller) => controller.enqueue(new TextEncoder().encode("12345")),
    cancel: () => void (cancelled = true),
  });
  assert.deepEqual(await readText(new Response(endless), 12), { text: "123451234512", complete: false });
  assert.ok(cancelled);
  assert.deepEqual(await readText(new Response("é"), 2), { text: "é", complete: true });
  assert.deepEqual(await readText(new Response(null, { status: 204 }), 0), { text: "", complete: true });
});

test("an answer is read in the encoding that its server names, or else the page", async () => {
  const textOf = async (type: string, start: string, ...bytes: number[]): Promise<string> => {
    const body = Buffer.concat([Buffer.from(start), Buffer.from(bytes)]);
    return (await readText(new Response(body, { headers: { "Content-Type": type } }), 1000)).text.slice(start.length);
  };
  const old = '<META http-equiv="Content-Type" content="text/html; charset=windows-1251">';
  assert.equal(await textOf("text/html; charset=ISO-8859-1", "", 0xe9), "é");
  assert.equal(await textOf("text/html", "<meta charset=iso-8859-1>", 0xe9), "é");
  assert.equal(await textOf("text/html", old, 0xe9), "й");
  assert.equal(await textOf('text/html; charset="utf-8"', old, 0xc3, 0xa9), "é");
  assert.equal(await textOf("text/plain", old, 0xc3, 0xa9), "é");
  assert.equal(await textOf("text/html; charset=ice", "", 0xc3, 0xa9), "é");
});
