import { databaseModule } from './database.ts';

// Onboard's server (server/src/db/index.ts) in the desktop app: the same exports, over SQLite in the page.
export type { Db, Params } from './database.ts';
const migrations = import.meta.glob('../../../../server/src/db/migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
export const { openDatabase, migrate, transaction, one, all, run, nowIso, readCopy } = databaseModule(migrations, { checkForeignKeys: true });
