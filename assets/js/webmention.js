// Using modern ES Modules import syntax is also an option,
// but require is fine for a simple script.
const fs = require("fs/promises");
const path = require("path");
const https = require("https");

const DATA_DIR = path.resolve(
  process.env.WEBMENTIONS_DIR ||
    path.join(__dirname, "..", "..", "data", "webmentions"),
);
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_RESPONSE_BYTES = 10 * 1024 * 1024;
const SAFE_SLUG_RE = /^[A-Za-z0-9._-]+$/;

/**
 * Fetches recent webmentions from the webmention.io API.
 * @param {string} domain Target domain.
 * @param {string} token webmention.io API token.
 * @returns {Promise<Array<object>>} A promise that resolves to an array of webmention objects.
 */
async function fetchWebmentions(domain, token) {
  const since = new Date();
  since.setDate(since.getDate() - 3); // Fetch mentions from the last 3 days

  const url = new URL("https://webmention.io/api/mentions.jf2");
  url.searchParams.set("domain", domain);
  url.searchParams.set("token", token);
  url.searchParams.set("since", since.toISOString());
  url.searchParams.set("per-page", "999");

  console.log(`Fetching webmentions since ${since.toISOString()}...`);

  const responseBody = await new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: REQUEST_TIMEOUT_MS }, (res) => {
      const chunks = [];
      let bytes = 0;
      res.on("data", (chunk) => {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        bytes += buf.length;
        if (bytes > MAX_RESPONSE_BYTES) {
          req.destroy(new Error("webmention.io response exceeded size limit"));
          return;
        }
        chunks.push(buf);
      });
      res.on("end", () => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          reject(new Error(`webmention.io returned HTTP ${res.statusCode}`));
          return;
        }
        resolve(Buffer.concat(chunks).toString("utf8"));
      });
    });
    req.on("timeout", () => {
      req.destroy(new Error("webmention.io request timed out"));
    });
    req.on("error", reject);
  });

  const response = JSON.parse(responseBody);
  if (!Array.isArray(response.children)) {
    throw new Error(
      "Invalid webmention.io response: missing 'children' array.",
    );
  }
  return response.children;
}

/**
 * Saves a webmention to a JSON file corresponding to the post slug.
 * @param {object} webmention The webmention object.
 * @param {string} domain Allowed target hostname.
 */
async function saveWebmention(webmention, domain) {
  const targetUrl = webmention["wm-target"];
  if (typeof targetUrl !== "string" || !targetUrl) return;

  let parsed;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return;
  if (parsed.hostname.toLowerCase() !== domain.toLowerCase()) return;

  let decodedPath;
  try {
    decodedPath = decodeURIComponent(parsed.pathname);
  } catch {
    return;
  }
  if (decodedPath.includes("\0") || decodedPath.split("/").includes("..")) return;

  // Create a slug from the URL path
  const slug = decodedPath.replace(/\/$/, "").replace(/\//g, "--");
  if (!slug || slug === "." || slug === ".." || !SAFE_SLUG_RE.test(slug)) return;

  const filename = path.resolve(DATA_DIR, `${slug}.json`);
  if (!filename.startsWith(DATA_DIR + path.sep)) return;

  // Read existing mentions or start with an empty array
  let entries = [];
  try {
    const content = await fs.readFile(filename, "utf-8");
    entries = JSON.parse(content);
  } catch (error) {
    if (error.code !== "ENOENT") throw error; // Ignore "file not found"
  }

  // Add new mention and remove any old version of it
  const updatedEntries = entries
    .filter((wm) => wm["wm-id"] !== webmention["wm-id"])
    .concat(webmention);

  // Sort by ID to keep the file consistent
  updatedEntries.sort((a, b) => a["wm-id"] - b["wm-id"]);

  await fs.writeFile(filename, JSON.stringify(updatedEntries, null, 2));
  console.log(`Saved/updated webmention ${webmention["wm-id"]} for ${slug}`);
}

/**
 * Main execution function.
 */
async function main() {
  const token = process.env.WEBMENTIONS_TOKEN;
  const domain = process.env.WEBMENTIONS_DOMAIN;
  if (!token || !domain) {
    console.warn(
      "WEBMENTIONS_TOKEN and WEBMENTIONS_DOMAIN environment variables must be set. Skipping fetch.",
    );
    return;
  }

  try {
    const webmentions = await fetchWebmentions(domain, token);
    if (webmentions.length === 0) {
      console.log("No new webmentions found.");
      return;
    }

    console.log(`Processing ${webmentions.length} new webmentions...`);
    await fs.mkdir(DATA_DIR, { recursive: true });

    for (const webmention of webmentions) {
      await saveWebmention(webmention, domain);
    }
    console.log("Webmention processing complete.");
  } catch (error) {
    const message = String(error && error.message ? error.message : error).replaceAll(token, "[REDACTED]");
    console.error("An error occurred:", message);
    process.exit(1);
  }
}

// Entry point
main();
