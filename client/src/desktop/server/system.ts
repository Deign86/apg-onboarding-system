import { answer, toLocalRequest } from './host.ts';
import type { LocalRequest, Router } from './express.ts';
import type { CloudFiles } from './cloudFiles.ts';
import { RECORDS_CHANGED_EVENT } from '../../recordsChanged.ts';
import { type SavedDatabase, StaleVersion } from './savedDatabase.ts';
import type { SqliteDb } from './sqlite.ts';

/**
 * One of the office servers (Onboard, Certify) running in the desktop app's page, on Keystone's Firebase.
 *
 * Requests run one at a time, as the server's own database would take them. Each runs on the latest version this
 * computer knows of. A request that changed the database or its files is saved before its answer goes back: its files
 * go up, then the new version is written in one transaction. When another computer saved first, the newer version is
 * opened and the request runs again on it, so both changes are kept, as two people using one server would see. The
 * page only ever sees answers whose changes are saved.
 */
export interface SystemParts {
  /** The database, opened from a saved SQLite file (or new) and brought up to the latest migration. */
  openDatabase: (bytes?: Uint8Array) => SqliteDb;
  /** The server's routes, over that database (made again each time a version is opened). */
  routes: (db: SqliteDb) => Router;
  files: CloudFiles;
  saved: SavedDatabase;
  /** Who is signed in, for `savedBy`. */
  member: () => Promise<{ uid: string; name: string }>;
  /** Where the routes are mounted in the page's addresses, such as `/api`. */
  mount: string;
  /** Told of each version this page opens or saves, with a copy of its file (Onboard publishes its interns' links). */
  onVersion?: (bytes: Uint8Array, version: number) => void;
}

const TRIES = 5;

export class LocalSystem {
  private db: SqliteDb | null = null;
  private app: Router | null = null;
  private version = 0;
  private opened = false;
  /** The latest version Firestore has told this page of. */
  private latest = 0;
  private queue: Promise<unknown> = Promise.resolve();
  private stopWatching: (() => void) | null = null;

  constructor(private readonly parts: SystemParts) {}

  /** Opens the latest version and watches for newer ones. */
  async start(): Promise<void> {
    await this.load();
    this.stopWatching = this.parts.saved.watch(
      (version) => {
        this.latest = Math.max(this.latest, version);
        // Opened when the page is idle, so what the screens read next is current.
        if (version > this.version) {
          void this.exclusive(async () => {
            if (this.latest > this.version) await this.load();
          });
        }
      },
      (sentence) => console.error(sentence),
    );
  }

  stop(): void {
    this.stopWatching?.();
    this.db?.close();
    this.db = null;
  }

  private async load(): Promise<void> {
    const saved = await this.parts.saved.read();
    this.db?.close();
    this.db = this.parts.openDatabase(saved.bytes ?? undefined);
    this.app = this.parts.routes(this.db);
    const newer = this.opened && saved.version > this.version;
    this.opened = true;
    this.version = saved.version;
    this.latest = Math.max(this.latest, saved.version);
    this.parts.onVersion?.(this.db.export(), this.version);
    // Said here, whichever way the newer version was found: a request may open it before the watch does.
    if (newer) window.dispatchEvent(new Event(RECORDS_CHANGED_EVENT));
  }

  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Answers a page's request, as the server would. */
  async fetch(request: Request): Promise<Response> {
    const first = await toLocalRequest(request, this.parts.mount);
    return this.exclusive(() => this.run(first));
  }

  private async run(first: LocalRequest): Promise<Response> {
    const { files, saved } = this.parts;
    for (let tries = 0; tries < TRIES; tries++) {
      if (!this.db || !this.app || this.latest > this.version) await this.load();
      const db = this.db!;
      const changesBefore = db.totalChanges();
      const response = await answer(this.app!, copy(first), (name) => files.read(name));
      const changed = db.totalChanges() !== changesBefore || files.changed();
      if (!changed) return response;
      try {
        await files.sendWaiting();
        const who = await this.parts.member();
        const bytes = db.export();
        this.version = await saved.write(bytes, this.version, who.name, who.uid);
        this.latest = Math.max(this.latest, this.version);
        await files.saved();
        this.parts.onVersion?.(bytes, this.version);
        return response;
      } catch (error) {
        await files.refused();
        // What this request changed is thrown away with the database it changed: the next try opens the saved one.
        this.db = null;
        if (error instanceof StaleVersion) {
          this.latest = Math.max(this.latest, error.version);
          continue;
        }
        console.error(error);
        return Response.json({ error: notSaved(error) }, { status: 503 });
      }
    }
    this.db = null;
    return Response.json({ error: 'Others kept saving at the same moment, so this was not saved. Try again.' }, { status: 409 });
  }
}

/** The sentence for a save Firebase refused or never got; the code, not Firebase's own text, picks it. */
export function notSaved(error: unknown): string {
  const code = String((error as { code?: unknown })?.code ?? '');
  if (/unauthori[sz]ed|unauthenticated|permission-denied/.test(code)) {
    return "Keystone's Firebase refused this, so nothing was saved. Ask the CEO to check your account in Keystone's User Accounts.";
  }
  if (/unavailable|retry-limit-exceeded|network|deadline-exceeded/.test(code)) {
    return "Couldn't reach Keystone's Firebase, so nothing was saved. Check the internet connection and try again.";
  }
  return "Couldn't save to Keystone's Firebase, so nothing was changed. Try again.";
}

/** A fresh request for another try: the routes may change what they are given. */
function copy(request: LocalRequest): LocalRequest {
  return {
    ...request,
    params: {},
    query: structuredClone(request.query),
    headers: { ...request.headers },
    body: structuredClone(request.body),
    uploads: request.uploads.map((file) => ({ ...file })),
    file: undefined,
    files: undefined,
  };
}
