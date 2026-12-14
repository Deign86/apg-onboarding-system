import initSqlJs, { type BindParams, type Database, type SqlJsStatic, type SqlValue } from 'sql.js';

/**
 * SQLite in the page (sql.js, SQLite compiled to WebAssembly), shaped like the part of node:sqlite's DatabaseSync that
 * Onboard's and Certify's servers use: exec, prepare(sql).get / all / run with named parameters written `:name` and
 * passed as `{ name }`, and close. So the servers' code runs in the desktop app unchanged, on a database held in
 * memory and saved to Firebase (records.ts).
 */

let sql: SqlJsStatic | null = null;

/** Loads SQLite once. `wasmUrl` is where the page serves sql-wasm.wasm; Node finds it by itself. */
export async function loadSqlite(wasmUrl?: string): Promise<SqlJsStatic> {
  sql ??= await initSqlJs(wasmUrl ? { locateFile: () => wasmUrl } : undefined);
  return sql;
}

function loaded(): SqlJsStatic {
  if (!sql) throw new Error('SQLite is not loaded yet (call loadSqlite first).');
  return sql;
}

export type Params = Record<string, SqlValue | boolean | bigint | undefined>;
type Row = Record<string, SqlValue>;

type Value = SqlValue | boolean | bigint | undefined;
type Args = Value[] | [Params];

function value(raw: Value, name: string): SqlValue {
  if (raw === undefined) throw new TypeError(`Provided value cannot be bound to SQLite parameter ${name}.`);
  return typeof raw === 'boolean' ? (raw ? 1 : 0) : typeof raw === 'bigint' ? Number(raw) : raw;
}

/**
 * node:sqlite takes `{ id: 1 }` for `:id`, or values in order for `?`; sql.js wants the prefix in the key. Booleans and
 * bigints become numbers.
 */
function bindable(args: Args): BindParams | undefined {
  if (args.length === 0) return undefined;
  const [first] = args;
  const named = args.length === 1 && first !== null && typeof first === 'object' && !(first instanceof Uint8Array);
  if (!named) return (args as Value[]).map((raw, index) => value(raw, String(index + 1)));
  const out: Record<string, SqlValue> = {};
  for (const [key, raw] of Object.entries(first as Params)) {
    const bound = value(raw, key);
    if (/^[:$@]/.test(key)) out[key] = bound;
    else {
      for (const prefix of [':', '$', '@']) out[prefix + key] = bound;
    }
  }
  return out;
}

class Statement {
  constructor(
    private readonly db: SqliteDb,
    private readonly sqlText: string,
  ) {}

  private each(args: Args, take: (row: Row) => boolean | void): void {
    const statement = this.db.raw.prepare(this.sqlText);
    try {
      const bound = bindable(args);
      if (bound) statement.bind(bound);
      while (statement.step()) {
        if (take(statement.getAsObject() as Row) === false) break;
      }
    } finally {
      statement.free();
    }
  }

  get(...args: Args): Row | undefined {
    let found: Row | undefined;
    this.each(args, (row) => {
      found = row;
      return false;
    });
    return found;
  }

  all(...args: Args): Row[] {
    const rows: Row[] = [];
    this.each(args, (row) => {
      rows.push(row);
    });
    return rows;
  }

  run(...args: Args): { changes: number; lastInsertRowid: number } {
    this.each(args, () => false);
    const changes = this.db.raw.getRowsModified();
    const last = this.db.raw.exec('SELECT last_insert_rowid() AS id')[0]?.values[0]?.[0];
    return { changes, lastInsertRowid: Number(last ?? 0) };
  }
}

export class SqliteDb {
  readonly raw: Database;

  constructor(bytes?: Uint8Array) {
    const SQL = loaded();
    this.raw = bytes && bytes.length ? new SQL.Database(bytes) : new SQL.Database();
  }

  exec(sqlText: string): void {
    this.raw.exec(sqlText);
  }

  prepare(sqlText: string): Statement {
    return new Statement(this, sqlText);
  }

  /** Rows changed since the database was opened or last exported (SQLite's total_changes()), so a request that changed
   *  nothing is not saved. */
  totalChanges(): number {
    return Number(this.raw.exec('SELECT total_changes()')[0]?.values[0]?.[0] ?? 0);
  }

  /** The whole database as an SQLite file. */
  export(): Uint8Array {
    // sql.js closes and reopens the database to export it, which resets foreign_keys; put it back as the servers expect.
    const bytes = this.raw.export();
    this.raw.exec('PRAGMA foreign_keys = ON;');
    return bytes;
  }

  close(): void {
    this.raw.close();
  }
}
