// For server/vitest.sqljs.config.ts: Onboard's db module on sql.js, in Node, so the server's own tests check the adapter.
import { loadSqlite } from '../sqlite.ts';
import * as desktop from '../onboard-db.ts';

await loadSqlite();
export type { Db, Params } from '../onboard-db.ts';
export const { migrate, transaction, one, all, run, nowIso, readCopy } = desktop;
export const openDatabase = (_file: string) => desktop.openDatabase();
