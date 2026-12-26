import { Database } from 'bun:sqlite';
import { readFileSync } from 'node:fs';
import type { DB, Statement } from '../src/types';
// A fresh in-memory copy of the app's database, with every migration applied.
export function memoryDatabase(): { DB: DB } {
  const db = new Database(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  for (const { tag } of JSON.parse(readFileSync('drizzle/meta/_journal.json', 'utf8')).entries) db.exec(readFileSync(`drizzle/${tag}.sql`, 'utf8'));
  const statement = (sql: string, args: unknown[] = []): Statement => ({
    bind: (...v) => statement(sql, v),
    all: async <T>() => ({ results: db.query(sql).all(...(args as any[])) as T[] }),
    first: async <T>() => (db.query(sql).get(...(args as any[])) ?? null) as T | null,
    run: async () => db.query(sql).run(...(args as any[])),
  });
  return { DB: { prepare: (sql) => statement(sql), batch: async (all) => { for (const s of all) await s.run(); return []; } } };
}
