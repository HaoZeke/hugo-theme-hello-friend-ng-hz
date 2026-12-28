import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import { Changed, Gone, newCode, openCode, remote, seal, unseal } from "../assets/js/lib/reader/sync-wire.ts";
import { key, merge, type Journal } from "../assets/js/lib/reader/sync-state.ts";
import { readingData, type Database } from "../services/reader-sync/server.ts";

const endpoint = new URL("https://example.org/api/reading");
const location = key("geometry", "place");
const annotation = key("geometry", "note", "uuid");
const original: Journal = new Map([[location, [1, "desktop", "Euclid, book III, proposition 11"]]]);

function memory() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../services/reader-sync/schema.sql", import.meta.url), "utf8"));
  const binding: Database = {
    prepare(sql) {
      return {
        bind(...values) {
          const args = values.map((v) => v instanceof ArrayBuffer ? new Uint8Array(v) : v);
          return {
            async first<T>() {
              return (db.prepare(sql).get(...args) as T | undefined) ?? null;
            },
            async run() {
              return { meta: { changes: Number(db.prepare(sql).run(...args).changes) } };
            },
          };
        },
      };
    },
  };
  const calls: Request[] = [];
  const serve: typeof fetch = async (address, options) => {
    const request = new Request(address, options);
    calls.push(request);
    const result = await readingData(request, binding, 2);
    assert.equal(result.headers.get("Cache-Control"), "private, no-store");
    assert.equal(result.headers.get("Set-Cookie"), null);
    return result;
  };
  return { db, serve, calls };
}

test("the pairing code never travels and a stored row has no title, note or place", async (t) => {
  const { db, serve, calls } = memory();
  t.after(() => db.close());
  const code = newCode();
  const pair = await openCode(code);
  assert.notEqual(code, pair.credential);
  assert.equal(pair.key.extractable, false);
  assert.deepEqual(await unseal(await openCode(code), await seal(pair, original)), original);
  for (const bad of ["", code + "=", code.slice(1), "not a code"]) await assert.rejects(openCode(bad));
  const stored = remote(endpoint, pair, serve);
  const data: Journal = new Map(original).set(annotation, [2, "tablet", "Compare circumscribed circles"]);
  await stored.create(data);
  const row = db.prepare("SELECT * FROM reading").get()!;
  assert.deepEqual(Object.keys(row), ["id", "revision", "content", "expires"]);
  assert.notEqual(row.id, pair.credential);
  const cipher = Uint8Array.from(row.content as Uint8Array);
  assert.equal(cipher.byteLength, 4096);
  const seen = JSON.stringify([row.id, row.revision, calls[0]!.url, [...calls[0]!.headers]]) + new TextDecoder().decode(cipher);
  for (const value of [code, "geometry", "Euclid", "proposition", "circumscribed", "desktop", "tablet"]) {
    assert.ok(!seen.includes(value));
  }
  assert.notDeepEqual(await seal(pair, data), cipher.buffer);
  await assert.rejects(unseal(await openCode(newCode()), cipher.buffer));
  cipher[99] = cipher[99]! ^ 1;
  await assert.rejects(unseal(pair, cipher.buffer));
  await assert.rejects(seal(pair, new Map([[annotation, [1, "m", "z".repeat(1024 * 1024)]]])), RangeError);
  assert.equal(calls[0]!.credentials, "omit");
  assert.equal(calls[0]!.referrerPolicy, "no-referrer");
  assert.equal(calls[0]!.redirect, "error");
});

test("stale writes and stale deletes keep the newer revision, and a removed copy stays removed", async (t) => {
  const { db, serve } = memory();
  t.after(() => db.close());
  const code = newCode();
  const one = remote(endpoint, await openCode(code), serve);
  const two = remote(endpoint, await openCode(code), serve);
  const first = await one.create(original);
  await assert.rejects(one.create(new Map()));
  assert.deepEqual(await two.load(), { revision: first, journal: original });
  assert.equal(await two.load(first), null);
  const withNote: Journal = new Map(original).set(annotation, [23, "desk", "Check equation 8."]);
  const further: Journal = new Map([[location, [25, "phone", "p. 82"]]]);
  const second = await one.save({ journal: withNote, revision: first });
  await assert.rejects(two.save({ journal: further, revision: first }), Changed);
  await assert.rejects(two.remove(first), Changed);
  const current = (await two.load(first))!;
  assert.equal(current.revision, second);
  const final = await two.save({ journal: merge(further, current.journal), revision: second });
  assert.deepEqual((await one.load())!.journal, new Map(further).set(annotation, withNote.get(annotation)!));
  await one.remove(final);
  await assert.rejects(two.load(), Gone);
  await assert.rejects(two.save({ revision: final, journal: further }), Changed);
  assert.equal(db.prepare("SELECT count(*) AS n FROM reading").get()?.n, 0);
});

test("only a bounded record on the site can be created, and an expired record cannot be read", async (t) => {
  const { db, serve } = memory();
  t.after(() => db.close());
  const pair = await openCode(newCode());
  const headers = { Authorization: "Bearer " + pair.credential, "Content-Type": "application/octet-stream" };
  assert.equal((await serve(endpoint)).status, 401);
  assert.equal((await serve(endpoint, { headers: { ...headers, Origin: "https://another.example" } })).status, 403);
  assert.equal((await serve(endpoint, { headers, method: "PUT" })).status, 428);
  assert.equal((await serve(endpoint, { headers, method: "POST", body: new Uint8Array(3) })).status, 413);
  assert.equal((await serve(endpoint, { headers, method: "POST", body: new Uint8Array(1_048_577) })).status, 413);
  const stored = remote(endpoint, pair, serve);
  const old = await stored.create(original);
  await remote(endpoint, await openCode(newCode()), serve).create(original);
  const extra = remote(endpoint, await openCode(newCode()), serve);
  await assert.rejects(extra.create(original));
  db.exec("UPDATE reading SET expires = 1");
  await assert.rejects(stored.load(old), Gone);
  await assert.rejects(stored.save({ revision: old, journal: original }), Changed);
  await extra.create(original);
  assert.equal(db.prepare("SELECT count(*) AS n FROM reading").get()?.n, 1);
});
