import { Database } from 'bun:sqlite';
import { readFileSync } from 'node:fs';
import type { DB, Statement } from './types';
// Opens (or creates) the app's database file and applies any new migrations.
export function openDatabase(file: string): { sqlite: Database; db: DB } {
  const sqlite = new Database(file);
  sqlite.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
  sqlite.exec('CREATE TABLE IF NOT EXISTS local_migrations(name TEXT PRIMARY KEY)');
  for (const { tag } of JSON.parse(readFileSync('drizzle/meta/_journal.json', 'utf8')).entries)
    if (!sqlite.query('SELECT name FROM local_migrations WHERE name=?').get(tag))
      sqlite.transaction(() => {
        sqlite.exec(readFileSync(`drizzle/${tag}.sql`, 'utf8'));
        sqlite.query('INSERT INTO local_migrations VALUES(?)').run(tag);
      })();
  const now = Symbol();
  type Local = Statement & { [now]: () => unknown };
  const statement = (sql: string, values: unknown[] = []): Local => ({
    [now]: () => sqlite.query(sql).run(...(values as any[])),
    bind: (...args) => statement(sql, args),
    all: async <T>() => ({ results: sqlite.query(sql).all(...(values as any[])) as T[] }),
    first: async <T>() => (sqlite.query(sql).get(...(values as any[])) ?? null) as T | null,
    run: async () => sqlite.query(sql).run(...(values as any[])),
  });
  return {
    sqlite,
    db: {
      prepare: (sql) => statement(sql),
      // Never pauses midway, so shops checked at the same time can't mix their writes.
      batch: async (statements) => sqlite.transaction(() => statements.map((s) => (s as Local)[now]()))(),
    },
  };
}
