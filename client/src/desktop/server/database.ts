import { SqliteDb, type Params } from './sqlite.ts';

/**
 * What Onboard's and Certify's `db/index.ts` export, for the desktop app: the same helpers over SQLite in the page.
 * The desktop build puts these modules in place of the servers' own (vite.desktop.config.ts), so the servers' code
 * runs unchanged. `migrations` are the server's own numbered .sql files, read when the page is built.
 */
export type Db = SqliteDb;
export type { Params };

export function databaseModule(migrations: Record<string, string>, options: { checkForeignKeys: boolean }) {
  const ordered = Object.entries(migrations)
    .map(([file, text]) => ({ name: file.split('/').pop() ?? file, text }))
    .filter(({ name }) => /^\d+_.+\.sql$/.test(name))
    .sort((a, b) => a.name.localeCompare(b.name));

  function transaction<T>(db: Db, work: () => T): T {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function migrate(db: Db): void {
    const current = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
    const pending = ordered.filter(({ name }) => Number(name.split('_')[0]) > current);
    if (pending.length === 0) return;
    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      for (const { name, text } of pending) {
        const version = Number(name.split('_')[0]);
        transaction(db, () => {
          db.exec(text);
          if (options.checkForeignKeys) {
            const broken = db.prepare('PRAGMA foreign_key_check').all();
            if (broken.length) throw new Error(`Migration ${name} left ${broken.length} broken references`);
          }
          db.exec(`PRAGMA user_version = ${version}`);
        });
      }
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  /** A database from an SQLite file's bytes (or a new one), brought up to the latest migration. */
  function openDatabase(source?: Uint8Array | string): Db {
    const db = new SqliteDb(source instanceof Uint8Array ? source : undefined);
    db.exec('PRAGMA foreign_keys = ON;');
    migrate(db);
    return db;
  }

  function one<T>(db: Db, sqlText: string, params: Params = {}): T | undefined {
    return db.prepare(sqlText).get(params) as T | undefined;
  }

  function all<T>(db: Db, sqlText: string, params: Params = {}): T[] {
    return db.prepare(sqlText).all(params) as T[];
  }

  function run(db: Db, sqlText: string, params: Params = {}): { changes: number; lastInsertRowid: number } {
    return db.prepare(sqlText).run(params);
  }

  function nowIso(): string {
    return new Date().toISOString();
  }

  /** Opens another SQLite file's bytes to read (an attendance backup's database), in memory. */
  function readCopy<T>(bytes: Uint8Array, read: (db: Db) => T): T {
    const source = new SqliteDb(bytes);
    try {
      return read(source);
    } finally {
      source.close();
    }
  }

  return { openDatabase, migrate, transaction, one, all, run, nowIso, readCopy };
}
