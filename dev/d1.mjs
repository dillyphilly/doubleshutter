// A stand-in for Cloudflare's D1 on Node's own SQLite, for the tests and the demo.
import { readdirSync, readFileSync } from "node:fs";

/** Creates the tables. */
export function migrate(sqlite) {
  const folder = new URL("../migrations/", import.meta.url);
  for (const file of readdirSync(folder).sort()) sqlite.exec(readFileSync(new URL(file, folder), "utf8"));
}

// The parts of D1's interface that the Worker uses.
export function d1(db) {
  const prepare = (sql) => {
    let args = [];
    const statement = {
      bind(...values) { args = values; return statement; },
      async first() { return db.prepare(sql).get(...args) ?? null; },
      async all() { return { results: db.prepare(sql).all(...args) }; },
      async run() { return db.prepare(sql).run(...args); },
    };
    return statement;
  };
  return {
    prepare,
    async batch(statements) {
      db.exec("BEGIN");
      try { for (const s of statements) await s.run(); db.exec("COMMIT"); } catch (e) { db.exec("ROLLBACK"); throw e; }
    },
  };
}
