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
import { deleteObject, getBytes, ref, type StorageReference, uploadBytesResumable } from 'firebase/storage';
import { SENDING_EVENT } from '../../sending.ts';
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

/** How long an upload may stand still before it is given up; Firebase itself would wait for ever. */
const STILL_MS = 45_000;
/** Up to this size Firebase sends a file in one piece and says nothing until it is up, so it is given longer. */
const ONE_PIECE = 256 * 1024;
const ONE_PIECE_MS = 180_000;

/**
 * Sends one file up, and gives up once nothing of it has gone for a while: every other request waits behind it
 * (system.ts). A slow upload that still moves goes on.
 */
function send(to: StorageReference, bytes: Uint8Array, contentType: string, moved: (sent: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const upload = uploadBytesResumable(to, bytes, { contentType });
    let at = 0;
    let furthest = 0;
    let timer: ReturnType<typeof setTimeout>;
    const watch = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        // The code Firebase gives for the same, which system.ts words.
        reject(Object.assign(new Error('The upload stood still.'), { code: 'storage/retry-limit-exceeded' }));
        upload.cancel();
      }, bytes.length > ONE_PIECE ? STILL_MS : ONE_PIECE_MS);
    };
    watch();
    upload.on(
      'state_changed',
      ({ bytesTransferred }) => {
        if (bytesTransferred === at) return;
        // After a break it goes back to the start of the piece it was in, and sends that again: it is moving all the same.
        at = bytesTransferred;
        watch();
        if (at <= furthest) return;
        furthest = at;
        moved(furthest);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
      () => {
        clearTimeout(timer);
        resolve();
      },
    );
  });
}

/** Tells the page how much of the files has gone, or that none is going (components/Sending.tsx). */
const tell = (part: number | null) => window.dispatchEvent(new CustomEvent(SENDING_EVENT, { detail: part }));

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
    if (!this.waiting.size) return;
    const total = [...this.waiting.values()].reduce((sum, bytes) => sum + bytes.length, 0) || 1;
    let gone = 0;
    tell(0);
    try {
      for (const [name, bytes] of this.waiting) {
        // Before it is up: one given up at the last moment may be there all the same.
        this.sent.add(name);
        await send(this.ref(name), bytes, contentType(name), (sent) => tell((gone + sent) / total));
        gone += bytes.length;
        this.cache.set(name, bytes);
      }
    } finally {
      tell(null);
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
    for (const name of sent) this.cache.delete(name);
    // Not waited for: without internet Firebase tries for minutes, and the person's answer would wait with it.
    void Promise.all(sent.map((name) => deleteObject(this.ref(name)).catch(() => undefined)));
  }
}
