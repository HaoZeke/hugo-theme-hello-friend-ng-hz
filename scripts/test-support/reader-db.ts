// Exercise the D1 statements against SQLite, including changed row counts and binary parameters.
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { Database } from "../../services/reader-sync/server.ts";

export function readerStore() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../../services/reader-sync/schema.sql", import.meta.url), "utf8"));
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
  return { db, binding };
}
