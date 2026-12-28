// A Pages Function can pass its D1 binding here. A row contains an opaque address, a revision and ciphertext.
interface Result {
  meta: { changes: number };
}
interface Statement {
  bind(...values: (string | number | ArrayBuffer)[]): {
    first<T>(): Promise<T | null>;
    run(): Promise<Result>;
  };
}
export interface Database {
  prepare(sql: string): Statement;
}

const LIMIT = 1024 * 1024;
const ACTIVE_DAYS = 180;
const NEVER_CACHE = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
  "Content-Type": "application/octet-stream",
};

function reply(status: number, revision?: string, body: ArrayBuffer | null = null): Response {
  const headers = new Headers(NEVER_CACHE);
  if (revision) headers.set("ETag", revision);
  return new Response(body, { status, headers });
}

async function address(access: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(access));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Bound the bytes read even when a streaming request has no Content-Length. */
async function readBody(request: Request): Promise<ArrayBuffer | null> {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.byteLength;
    if (size > LIMIT) {
      await reader.cancel();
      return null;
    }
    chunks.push(part.value);
  }
  if (!size || size % 4096) return null;
  const contents = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    contents.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return contents.buffer;
}

export async function readingData(request: Request, db: Database, capacity = 256): Promise<Response> {
  const { method, headers } = request;
  const url = new URL(request.url);
  const origin = headers.get("Origin");
  const site = headers.get("Sec-Fetch-Site");
  if (url.search || (origin && origin !== url.origin) || (site && site !== "same-origin")) return reply(403);
  if (!["GET", "POST", "PUT", "DELETE"].includes(method)) return reply(405);
  const token = /^Bearer ([\w-]{43})$/.exec(headers.get("Authorization") ?? "")?.[1];
  if (!token) return reply(401);
  const id = await address(token);
  const now = Math.floor(Date.now() / 1000);
  const until = now + ACTIVE_DAYS * 86400;
  const match = headers.get("If-Match");

  if (method === "GET") {
    const known = headers.get("If-None-Match") ?? "";
    const current = await db.prepare(
      "SELECT revision, CASE WHEN revision != ? THEN content END AS content, expires FROM reading WHERE id = ? AND expires > ?",
    ).bind(known, id, now).first<{ revision: string; content: number[] | null; expires: number }>();
    if (!current) return reply(404);
    // A daily reader need not write a fresh expiry on every poll.
    if (current.expires < until - 86400) {
      await db.prepare("UPDATE reading SET expires = ? WHERE id = ? AND revision = ?").bind(until, id, current.revision).run();
    }
    if (current.content === null) return reply(304, current.revision);
    return reply(200, current.revision, new Uint8Array(current.content).buffer);
  }

  if (method !== "POST" && !match) return reply(428);
  if (method === "DELETE") {
    const result = await db.prepare("DELETE FROM reading WHERE id = ? AND revision = ?").bind(id, match!).run();
    return reply(result.meta.changes ? 204 : 412);
  }
  if (headers.get("Content-Type") !== "application/octet-stream") return reply(415);
  if (Number(headers.get("Content-Length")) > LIMIT) return reply(413);
  const body = await readBody(request);
  if (!body) return reply(413);

  const revision = '"' + crypto.randomUUID() + '"';
  if (method === "POST") {
    await db.prepare("DELETE FROM reading WHERE expires <= ?").bind(now).run();
    const result = await db.prepare(
      "INSERT OR IGNORE INTO reading(id, revision, content, expires) SELECT ?, ?, ?, ? WHERE (SELECT count(*) FROM reading) < ?",
    ).bind(id, revision, body, until, capacity).run();
    return result.meta.changes ? reply(201, revision) : reply(409);
  }

  // Only the exact revision that the client merged can be replaced. PUT never recreates a removed shelf.
  const result = await db.prepare(
    "UPDATE reading SET revision = ?, content = ?, expires = ? WHERE id = ? AND revision = ? AND expires > ?",
  ).bind(revision, body, until, id, match!, now).run();
  return result.meta.changes ? reply(204, revision) : reply(412);
}
