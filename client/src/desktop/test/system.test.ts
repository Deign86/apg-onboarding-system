import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { CloudFiles } from '../server/cloudFiles.ts';
import { databaseModule } from '../server/database.ts';
import express from '../server/express.ts';
import { type SavedDatabase, StaleVersion } from '../server/savedDatabase.ts';
import { loadSqlite } from '../server/sqlite.ts';
import { onRecordsChanged } from '../../recordsChanged.ts';
import { LocalSystem, notSaved } from '../server/system.ts';

const { openDatabase, all, run } = databaseModule({ '001_notes.sql': 'CREATE TABLE notes (id INTEGER PRIMARY KEY, text TEXT NOT NULL);' }, { checkForeignKeys: true });

beforeAll(async () => {
  vi.stubGlobal('window', new EventTarget());
  await loadSqlite();
});

/** Keystone's Firebase, as far as a system sees it: versions of one file, and another computer that can save first. */
class FakeSaved {
  version = 0;
  bytes: Uint8Array | null = null;
  writes = 0;
  /** Set to save this (another computer's version) just before the next write, which is then refused. */
  otherComputer: ((bytes: Uint8Array | null) => Uint8Array) | null = null;

  async read() {
    return { version: this.version, savedAt: null, savedBy: null, bytes: this.bytes };
  }

  async write(bytes: Uint8Array, base: number) {
    if (this.otherComputer) {
      this.bytes = this.otherComputer(this.bytes);
      this.version += 1;
      this.otherComputer = null;
    }
    if (base !== this.version) throw new StaleVersion(this.version);
    this.writes += 1;
    this.bytes = bytes;
    this.version += 1;
    return this.version;
  }

  told: ((version: number) => void) | null = null;

  watch(newer: (version: number) => void) {
    this.told = newer;
    return () => undefined;
  }
}

/** Firebase Storage, as far as a system sees it: files a request sends up, and whether a save keeps or drops them. */
function fakeFiles(failUpload = false) {
  const waiting = new Map<string, Uint8Array>();
  const sent = new Set<string>();
  const kept = new Set<string>();
  return {
    kept,
    write: (name: string, bytes: Uint8Array) => waiting.set(name, bytes),
    changed: () => waiting.size > 0,
    read: async () => new Uint8Array(),
    sendWaiting: async () => {
      for (const name of waiting.keys()) {
        kept.add(name);
        sent.add(name);
        if (failUpload) throw Object.assign(new Error('Firebase Storage: User does not have permission'), { code: 'storage/unauthorized' });
      }
      waiting.clear();
    },
    saved: async () => sent.clear(),
    refused: async () => {
      for (const name of sent) kept.delete(name);
      sent.clear();
      waiting.clear();
    },
  };
}

function system(saved: FakeSaved, files = fakeFiles()) {
  const notes = new LocalSystem({
    mount: '',
    openDatabase: (bytes) => openDatabase(bytes),
    routes: (db) => {
      const app = express();
      app.get('/api/notes', (_req, res) => {
        res.json(all(db, 'SELECT text FROM notes ORDER BY id').map((row) => (row as { text: string }).text));
      });
      app.post('/api/notes', (req, res) => {
        run(db, 'INSERT INTO notes (text) VALUES (:text)', { text: (req.body as { text: string }).text });
        if ((req.body as { file?: boolean }).file) files.write('scan.pdf', new Uint8Array([1]));
        res.status(201).json({ ok: true });
      });
      return app;
    },
    // SAFETY: the fakes answer every method LocalSystem calls on these.
    files: files as unknown as CloudFiles,
    saved: saved as unknown as SavedDatabase,
    member: async () => ({ uid: 'u1', name: 'Ana Cruz' }),
  });
  return { notes, files };
}

const add = (text: string, file = false) =>
  new Request('http://localhost/api/notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, file }) });
const list = () => new Request('http://localhost/api/notes');

describe('a system in the page', () => {
  it('saves a request that changed the records, and not one that only read them', async () => {
    const saved = new FakeSaved();
    const { notes } = system(saved);
    await notes.start();
    expect((await notes.fetch(list())).status).toBe(200);
    expect(saved.writes).toBe(0);
    expect((await notes.fetch(add('first'))).status).toBe(201);
    expect(saved.writes).toBe(1);
    expect(await (await notes.fetch(list())).json()).toEqual(['first']);
  });

  it('runs a request again on the newer version when another computer saved first, so both changes are kept', async () => {
    const saved = new FakeSaved();
    const { notes } = system(saved);
    await notes.start();
    await notes.fetch(add('mine before'));
    saved.otherComputer = (bytes) => {
      const db = openDatabase(bytes ?? undefined);
      run(db, 'INSERT INTO notes (text) VALUES (:text)', { text: 'theirs' });
      return db.export();
    };
    expect((await notes.fetch(add('mine after'))).status).toBe(201);
    expect(await (await notes.fetch(list())).json()).toEqual(['mine before', 'theirs', 'mine after']);
  });

  it('tells the screens when a newer version is opened, by the watch or by a request, and not of their own saves', async () => {
    const saved = new FakeSaved();
    const { notes } = system(saved);
    const theirs = (bytes: Uint8Array | null) => {
      const db = openDatabase(bytes ?? undefined);
      run(db, 'INSERT INTO notes (text) VALUES (:text)', { text: 'theirs' });
      return db.export();
    };
    let told = 0;
    const stop = onRecordsChanged(() => (told += 1));
    await notes.start();
    await notes.fetch(add('mine'));
    expect(told).toBe(0);
    // Another computer saves, and this one hears of it.
    saved.bytes = theirs(saved.bytes);
    saved.version += 1;
    saved.told!(saved.version);
    expect(await (await notes.fetch(list())).json()).toEqual(['mine', 'theirs']);
    expect(told).toBe(1);
    // It saves first while this one is saving, which finds out from the refusal.
    saved.otherComputer = theirs;
    await notes.fetch(add('mine again'));
    expect(told).toBe(2);
    stop();
    window.dispatchEvent(new Event('apg:hours-came-in'));
    expect(told).toBe(2);
  });

  it("says plainly what went wrong when Firebase refuses, keeps nothing, and removes the files it sent", async () => {
    const saved = new FakeSaved();
    const files = fakeFiles(true);
    const { notes } = system(saved, files);
    await notes.start();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const response = await notes.fetch(add('with a scan', true));
    expect(response.status).toBe(503);
    expect((await response.json()).error).toBe(notSaved({ code: 'storage/unauthorized' }));
    expect(files.kept.size).toBe(0);
    expect(saved.writes).toBe(0);
    expect(await (await notes.fetch(list())).json()).toEqual([]);
  });

  it('names the cause in plain words, never in Firebase’s own', () => {
    expect(notSaved({ code: 'permission-denied' })).toContain("Keystone's Firebase refused this");
    expect(notSaved({ code: 'unavailable' })).toContain("Couldn't reach Keystone's Firebase");
    expect(notSaved(new Error('x'))).toBe("Couldn't save to Keystone's Firebase, so nothing was changed. Try again.");
  });
});
