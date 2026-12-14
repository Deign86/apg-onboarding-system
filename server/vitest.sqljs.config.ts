import path from 'node:path';
import { defineConfig } from 'vitest/config';

// Onboard's server tests with the desktop app's SQLite (sql.js) in place of node:sqlite (client/src/desktop/server).
const replacement = path.resolve(__dirname, '../client/src/desktop/server/test/onboard-db.node.ts');
export default defineConfig({
  plugins: [
    {
      name: 'desktop-sqlite',
      enforce: 'pre',
      async resolveId(source, importer) {
        if (!importer || !/db\/index(\.ts)?$/.test(source)) return null;
        const resolved = path.resolve(path.dirname(importer), source.endsWith('.ts') ? source : `${source}.ts`);
        return resolved === path.resolve(__dirname, 'src/db/index.ts') ? replacement : null;
      },
    },
  ],
  test: {
    include: ['test/api.test.ts'],
    // Backups copy the database file on disk; the desktop app keeps no file and makes none (its records are in
    // Keystone's Firebase), so those three run only against node:sqlite.
    testNamePattern: /^(?!.*(downloads a backup|cancelled backup download|daily copies to a folder)).*$/,
    testTimeout: 30_000,
  },
});
