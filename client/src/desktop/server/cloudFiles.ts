/**
 * A system's kept files (scans, pictures, certificates) in Firebase Storage for the desktop app, under
 * `keystone/apg/files/<part>/<name>`, where Keystone keeps its own (Keystone's storage.rules: members only; a PDF, Word
 * file or picture of at most 15 MB, which is what Onboard takes).
 *
 * The servers keep a file in two steps: they write the bytes, then record them in the database. Here a request's new
 * files wait in memory until the request is done, go up just before its database version is saved (so a saved version
 * never names a missing file), and are removed again if that save is refused. Files a request removes are deleted only
 * once its version is saved, so a version still open on another computer keeps its files.
 */
import { deleteObject, getBytes, ref, uploadBytes } from 'firebase/storage';
import { open } from '../cloud.ts';

const TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

export function contentType(name: string): string {
  return TYPES[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';
}

export class CloudFiles {
  /** Written by the request now running, not yet in Storage. */
  private readonly waiting = new Map<string, Uint8Array>();
  /** Sent up for the request now running, to remove if its save is refused. */
  private readonly sent = new Set<string>();
  /** Removed by the request now running, deleted once its version is saved. */
  private readonly removed = new Set<string>();
  /** Files read before; a kept file's name is never reused, so its bytes never change. */
  private readonly cache = new Map<string, Uint8Array>();
  /** Bytes handed over by `keep`. */
  private readonly kept = new Map<string, Uint8Array>();

  constructor(private readonly part: string) {}

  private ref(name: string) {
    // Names are made by the servers (a uuid and a known extension), never taken from a request.
    const safe = name.split('/').pop() ?? name;
    return ref(open().storage, `keystone/apg/files/${this.part}/${safe}`);
  }

  /** Bytes that come from elsewhere in Keystone and are only read here, never sent up. */
  keep(name: string, bytes: Uint8Array): void {
    this.kept.set(name, bytes);
  }

  write(name: string, bytes: Uint8Array): void {
    this.waiting.set(name, bytes);
    this.removed.delete(name);
  }

  remove(name: string): void {
    if (this.waiting.delete(name)) return;
    this.removed.add(name);
  }

  async read(name: string): Promise<Uint8Array> {
    const kept = this.waiting.get(name) ?? this.kept.get(name) ?? this.cache.get(name);
    if (kept) return kept;
    const bytes = new Uint8Array(await getBytes(this.ref(name)));
    if (this.cache.size > 200) this.cache.clear();
    this.cache.set(name, bytes);
    return bytes;
  }

  /** Whether the request now running wrote or removed a file. */
  changed(): boolean {
    return this.waiting.size > 0 || this.removed.size > 0;
  }

  /** Sends up the request's new files, before its version is saved. */
  async sendWaiting(): Promise<void> {
    for (const [name, bytes] of this.waiting) {
      await uploadBytes(this.ref(name), bytes, { contentType: contentType(name) });
      this.sent.add(name);
      this.cache.set(name, bytes);
    }
    this.waiting.clear();
  }

  /** Its version was saved: delete what it removed. A failed delete only leaves a file nothing names. */
  async saved(): Promise<void> {
    const gone = [...this.removed];
    this.sent.clear();
    this.removed.clear();
    await Promise.all(gone.map((name) => deleteObject(this.ref(name)).catch(() => undefined)));
  }

  /** Its save was refused (or it failed): forget its changes, and remove the files it sent up. */
  async refused(): Promise<void> {
    const sent = [...this.sent];
    this.waiting.clear();
    this.sent.clear();
    this.removed.clear();
    await Promise.all(sent.map((name) => deleteObject(this.ref(name)).catch(() => undefined)));
  }
}
