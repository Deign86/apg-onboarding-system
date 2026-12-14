/**
 * A system's database as Keystone's Firebase keeps it for the desktop app, under `keystone/apg/<collection>`:
 *
 *   head          { version, savedAt, savedBy, uid, parts }   the version saved last, by whom, in how many parts
 *   v{n}p{i}      { data }                                     part i of version n: the SQLite file, gzipped, as bytes
 *
 * One document holds at most 1 MiB, so the file is cut into parts. A save writes the new version's parts and moves
 * `head` in one transaction, refused when `head` moved since the version this computer has (another computer saved):
 * system.ts then opens the newer version and runs the request again on it. The old version's parts are removed after.
 * Keystone's firestore.rules let any member read and write these, and nobody else.
 */
import { gunzipSync, gzipSync } from 'fflate';
import { Bytes, collection, doc, getDocFromServer, onSnapshot, runTransaction, writeBatch } from 'firebase/firestore';
import { open, sentence } from '../cloud.ts';

/** Bytes in one part, under Firestore's 1 MiB for a document. */
const PART = 900_000;

export interface Saved {
  version: number;
  savedAt: string | null;
  savedBy: string | null;
  /** The SQLite file, or null before the first save. */
  bytes: Uint8Array | null;
}

/** Another computer saved since the version this one has. */
export class StaleVersion extends Error {
  constructor(readonly version: number) {
    super('Another computer saved first.');
  }
}

interface Head {
  version: number;
  savedAt: string | null;
  savedBy: string | null;
  parts: number;
}

function headOf(data: Record<string, unknown> | undefined): Head {
  const number = (value: unknown) => (typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0);
  const words = (value: unknown) => (typeof value === 'string' && value ? value : null);
  return { version: number(data?.version), savedAt: words(data?.savedAt), savedBy: words(data?.savedBy), parts: number(data?.parts) };
}

export class SavedDatabase {
  constructor(private readonly collectionName: string) {}

  private records() {
    return collection(open().company, this.collectionName);
  }

  private head() {
    return doc(this.records(), 'head');
  }

  private part(version: number, index: number) {
    return doc(this.records(), `v${version}p${index}`);
  }

  /** One reading of the latest version. Null when a part was removed under it by a newer save. */
  private async readOnce(): Promise<Saved | null> {
    const saved = await getDocFromServer(this.head());
    if (!saved.exists()) return { version: 0, savedAt: null, savedBy: null, bytes: null };
    const h = headOf(saved.data());
    const parts = await Promise.all(Array.from({ length: h.parts }, (_, i) => getDocFromServer(this.part(h.version, i))));
    if (parts.some((p) => !p.exists() || !(p.get('data') instanceof Bytes))) return null;
    const chunks = parts.map((p) => (p.get('data') as Bytes).toUint8Array());
    const zipped = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
    let at = 0;
    for (const chunk of chunks) {
      zipped.set(chunk, at);
      at += chunk.length;
    }
    let bytes: Uint8Array;
    try {
      bytes = gunzipSync(zipped);
    } catch {
      throw new Error('The saved records could not be read: they are not whole.');
    }
    return { version: h.version, savedAt: h.savedAt, savedBy: h.savedBy, bytes };
  }

  /** The latest version. */
  async read(): Promise<Saved> {
    try {
      for (let tries = 0; tries < 3; tries++) {
        const saved = await this.readOnce();
        if (saved) return saved;
      }
    } catch (error) {
      throw new Error(sentence(error));
    }
    throw new Error('The records kept changing while they opened. Try again.');
  }

  /** Saves `bytes` as the version after `baseVersion`, or throws StaleVersion when another computer saved since. */
  async write(bytes: Uint8Array, baseVersion: number, savedBy: string, uid: string): Promise<number> {
    const zipped = gzipSync(bytes, { level: 6 });
    const chunks: Uint8Array[] = [];
    for (let at = 0; at < zipped.length; at += PART) chunks.push(zipped.subarray(at, at + PART));
    let saved: { version: number; old: Head | null };
    try {
      saved = await runTransaction(open().db, async (tx) => {
        const was = await tx.get(this.head());
        const current = headOf(was.data());
        if (current.version !== baseVersion) throw new StaleVersion(current.version);
        const next = current.version + 1;
        chunks.forEach((chunk, i) => tx.set(this.part(next, i), { data: Bytes.fromUint8Array(chunk) }));
        tx.set(this.head(), { version: next, savedAt: new Date().toISOString(), savedBy, uid, parts: chunks.length });
        return { version: next, old: was.exists() ? current : null };
      });
    } catch (error) {
      if (error instanceof StaleVersion) throw error;
      throw new Error(sentence(error));
    }
    if (saved.old) {
      // The old version's parts. A failure only leaves them behind; nothing reads them again.
      const batch = writeBatch(open().db);
      for (let i = 0; i < saved.old.parts; i++) batch.delete(this.part(saved.old.version, i));
      await batch.commit().catch(() => undefined);
    }
    return saved.version;
  }

  /** Calls `newer` with each version another computer saves (and the first one seen). Returns the way to stop. */
  watch(newer: (version: number, savedBy: string | null) => void, failed: (sentence: string) => void): () => void {
    return onSnapshot(
      this.head(),
      (snapshot) => {
        const h = headOf(snapshot.data());
        newer(h.version, h.savedBy);
      },
      (error) => failed(sentence(error)),
    );
  }
}
