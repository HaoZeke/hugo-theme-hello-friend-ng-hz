// Writes the articles of a built site in Markdown: each beside its page, and all of them in one file.

import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isCommand, messageOf, runCommand, siteFolder } from "./lib/command.ts";
import { filesIn, replaceFile } from "./lib/files.ts";
import { loadParser } from "./lib/html.ts";
import { type Copy, agentSkillsBundle, copyOf, fullText, metadataOf, siteBaseUrl } from "./lib/markdown-copy.ts";

const USAGE = `Usage: node scripts/write-markdown.ts [publicDir]

Write the articles of a built Hugo site in Markdown. Each page that links to a copy of
itself gets one beside it, so that posts/ice/index.html has posts/ice/index.md (and
posts/ice/metadata.json when it links to FAIR Signposting JSON-LD metadata). Beside
llms.txt, llms-full.txt has the text of all of them, and .well-known/agent-skills/
publishes v0.2.0 SKILL.md files and their SHA-256 discovery manifest at the site root.

Run this before the commands that check the site or mark its sentences.

Options:
  -h, --help  Show this help message`;

const INDEX = "llms.txt";
const FULL_TEXT = "llms-full.txt";
const SKILLS_INDEX = join(".well-known", "agent-skills", "index.json");

function metadataPathOf(htmlPath: string): string {
  return htmlPath.endsWith("/index.html")
    ? htmlPath.replace(/\/index\.html$/, "/metadata.json")
    : htmlPath.replace(/\.html$/, ".metadata.json");
}

async function writeCopies(site: string): Promise<number> {
  const parser = await loadParser();
  const listed = new Map<string, Copy[]>(); // By the folder of the index.
  let written = 0;
  for (const path of filesIn(site, ".html")) {
    const html = readFileSync(path, "utf8");
    if (!html.includes("text/markdown")) continue;
    try {
      const copy = copyOf(html, parser);
      if (!copy) continue;
      replaceFile(path.replace(/\.html$/, ".md"), copy.text);
      const metadata = metadataOf(html, parser);
      if (metadata) replaceFile(metadataPathOf(path), metadata);
      written += 1;
      const folder = indexAbove(dirname(path), site);
      if (folder) listed.set(folder, [...(listed.get(folder) ?? []), copy]);
    } catch (error) {
      throw new Error(`Failed to copy ${path}: ${messageOf(error)}`, { cause: error });
    }
  }
  if (!written) {
    console.error(`No page in ${site} links to a copy. Set markdownCopy = true in [params] and build the site again.`);
    return 1;
  }
  for (const [folder, copies] of listed) {
    const indexText = readFileSync(join(folder, INDEX), "utf8");
    const archiveText = fullText(indexText, copies);
    replaceFile(join(folder, FULL_TEXT), archiveText);
    if (folder === site) {
      const bundle = agentSkillsBundle(indexText, archiveText, siteBaseUrl(indexText, copies), INDEX, FULL_TEXT);
      for (const skill of bundle.skills) {
        const skillPath = join(site, skill.relPath);
        mkdirSync(dirname(skillPath), { recursive: true });
        replaceFile(skillPath, skill.content);
      }
      const skillsPath = join(site, SKILLS_INDEX);
      mkdirSync(dirname(skillsPath), { recursive: true });
      replaceFile(skillsPath, bundle.indexJson);
    }
  }
  console.log(`Wrote ${written} articles in Markdown`);
  return 0;
}

/** The nearest folder with an index. In a site with several languages, each of them can have its own. */
function indexAbove(folder: string, site: string): string | undefined {
  if (existsSync(join(folder, INDEX))) return folder;
  return folder === site ? undefined : indexAbove(dirname(folder), site);
}

export function run(argv = process.argv.slice(2)): Promise<number> {
  return runCommand(USAGE, () => siteFolder(argv), writeCopies);
}

if (isCommand(import.meta.url)) process.exitCode = await run();
