import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { deleteObject, getBytes, ref } from 'firebase/storage';
import { INBOX, type InboxItem, LINKS, type LinkDocument, REMEMBERED, TOKEN, inboxRoute, linkEmail, methodOf } from '../../internLink.ts';
import { open } from '../cloud.ts';
import type { FileReader, Router } from '../server/express.ts';
import { answer, toLocalRequest } from '../server/host.ts';
import type { SqliteDb } from '../server/sqlite.ts';

/**
 * Interns' links in the desktop app (internLink.ts has the layout). While Onboard is open, this computer:
 *
 * - **publishes** each open link's view, as Onboard's own `GET /submit/<token>` answers it, with the intern's email
 *   address, which the link page signs them in with, after every version it opens or saves; and removes the documents
 *   of links that closed (expired, turned off, archived intern) or whose intern has no email address to sign in with;
 * - **takes in** what interns sent on the link page: each request is claimed (so two computers never take it twice),
 *   run through Onboard's submit routes like any request in the page, and then removed with its files.
 *
 * A request Onboard refuses (a bad mobile number, a file of the wrong kind) is removed too, and the link document says
 * why, so the intern's page can tell them.
 */

/** A claim older than this is taken over: the computer that made it stopped before finishing. */
const CLAIM_MS = 5 * 60_000;

export interface LinkParts {
  /** A separate copy of a version's database, to compute views on without touching the one requests use. */
  openCopy: (bytes: Uint8Array) => SqliteDb;
  routes: (db: SqliteDb) => Router;
  readFile: FileReader;
  /** Runs a request as the page's own would run: one at a time, saved before it answers. */
  fetch: (request: Request) => Promise<Response>;
  /** Who is signed in, for the claim. */
  uid: () => string;
}

interface Active {
  token: string;
  expiresAt: string;
  email: string;
}

export class InternLinks {
  /** What was last published for each token (the email and the view's JSON), so only changes are written. */
  private published = new Map<string, string>();
  private listed = false;
  private latest: Uint8Array | null = null;
  private publishing: Promise<void> | null = null;
  private readonly inboxes = new Map<string, () => void>();
  private queue: Promise<void> = Promise.resolve();
  private readonly taking = new Set<string>();

  constructor(private readonly parts: LinkParts) {}

  /** A version was opened or saved: publish from it, after any publishing already under way. */
  version(bytes: Uint8Array): void {
    this.latest = bytes;
    if (this.publishing) return;
    this.publishing = (async () => {
      while (this.latest) {
        const next = this.latest;
        this.latest = null;
        try {
          await this.publish(next);
        } catch (error) {
          console.error("Couldn't publish the interns' links", error);
        }
      }
      this.publishing = null;
    })();
  }

  stop(): void {
    for (const stop of this.inboxes.values()) stop();
    this.inboxes.clear();
  }

  private async publish(bytes: Uint8Array): Promise<void> {
    const cloud = open();
    const links = collection(cloud.company, LINKS);
    if (!this.listed) {
      for (const found of (await getDocs(links)).docs) {
        const data = found.data() as Partial<LinkDocument>;
        this.published.set(found.id, `${data.email ?? ''}\n${data.view ?? ''}`);
      }
      this.listed = true;
    }
    const db = this.parts.openCopy(bytes);
    const views = new Map<string, { view: string; expiresAt: string; email: string }>();
    try {
      const active = db
        .prepare(
          `SELECT l.token AS token, l.expires_at AS expiresAt, i.email AS email FROM intern_links l JOIN interns i ON i.id = l.intern_id
           WHERE l.revoked_at IS NULL AND l.expires_at > :now AND i.archived_at IS NULL`,
        )
        .all({ now: new Date().toISOString() }) as unknown as Active[];
      const app = this.parts.routes(db);
      for (const link of active) {
        const email = linkEmail(link.email);
        if (!TOKEN.test(link.token) || !email) continue;
        const request = await toLocalRequest(new Request(`http://page.desktop/api/submit/${link.token}`), '');
        const response = await answer(app, request, this.parts.readFile);
        if (response.ok) views.set(link.token, { view: await response.text(), expiresAt: link.expiresAt, email });
      }
    } finally {
      db.close();
    }

    for (const [token, { view, expiresAt, email }] of views) {
      if (this.published.get(token) === `${email}\n${view}`) continue;
      await setDoc(
        doc(links, token),
        { view, email, expiresAt: Timestamp.fromDate(new Date(expiresAt)), updatedAt: serverTimestamp() },
        { merge: true },
      );
      this.published.set(token, `${email}\n${view}`);
    }
    for (const token of [...this.published.keys()]) {
      if (views.has(token)) continue;
      await deleteDoc(doc(links, token));
      this.published.delete(token);
    }
    this.watchInboxes([...views.keys()]);
  }

  /** Listens to the inbox of each open link, and stops listening to closed ones. */
  private watchInboxes(tokens: string[]): void {
    const cloud = open();
    for (const [token, stop] of this.inboxes) {
      if (tokens.includes(token)) continue;
      stop();
      this.inboxes.delete(token);
    }
    for (const token of tokens) {
      if (this.inboxes.has(token)) continue;
      const inbox = query(collection(cloud.company, LINKS, token, INBOX), orderBy('at'));
      this.inboxes.set(
        token,
        onSnapshot(
          inbox,
          (snapshot) => {
            for (const item of snapshot.docs) this.take(token, item.id);
          },
          (error) => console.error("Couldn't watch an intern link's inbox", error),
        ),
      );
    }
  }

  /** Takes one request in, after those before it. */
  private take(token: string, id: string): void {
    const key = `${token}/${id}`;
    if (this.taking.has(key)) return;
    this.taking.add(key);
    this.queue = this.queue
      .then(() => this.takeNow(token, id))
      .catch((error) => console.error("Couldn't take in an intern's request", error))
      .finally(() => this.taking.delete(key));
  }

  private async takeNow(token: string, id: string): Promise<void> {
    const cloud = open();
    const itemRef = doc(cloud.company, LINKS, token, INBOX, id);
    const linkRef = doc(cloud.company, LINKS, token);
    const claimed = await runTransaction(cloud.db, async (transaction) => {
      const found = await transaction.get(itemRef);
      if (!found.exists()) return null;
      const data = found.data() as InboxItem & { claimedAt?: Timestamp };
      if (data.claimedAt && Date.now() - data.claimedAt.toMillis() < CLAIM_MS) return null;
      transaction.update(itemRef, { claimedBy: this.parts.uid(), claimedAt: serverTimestamp() });
      return data;
    });
    if (!claimed) return;

    const route = inboxRoute(token, methodOf(claimed.kind), claimed.path) ;
    let refusal: string | null = null;
    if (!route || route.kind !== claimed.kind) {
      refusal = 'This request could not be read. Try again.';
    } else {
      const response = await this.parts.fetch(await requestFor(token, claimed));
      if (response.status === 503 || response.status === 409 || response.status === 504) {
        // Not saved this time (no connection, or others saving at once): leave it for the next try.
        await setDoc(itemRef, { claimedAt: null }, { merge: true });
        return;
      }
      if (!response.ok) refusal = ((await response.json().catch(() => null)) as { error?: string } | null)?.error ?? 'HR could not take this in.';
    }

    await runTransaction(cloud.db, async (transaction) => {
      const link = await transaction.get(linkRef);
      if (!link.exists()) return;
      const data = link.data() as LinkDocument;
      if (refusal) {
        const refused = Object.entries({ ...(data.refused ?? {}), [id]: refusal }).slice(-REMEMBERED);
        transaction.update(linkRef, { refused: Object.fromEntries(refused) });
      } else {
        transaction.update(linkRef, { received: [...(data.received ?? []).filter((seen) => seen !== id), id].slice(-REMEMBERED) });
      }
    });
    await deleteDoc(itemRef);
    await Promise.all(claimed.files.map((file) => deleteObject(ref(cloud.storage, file.path)).catch(() => undefined)));
  }
}

/** The request as the intern's page would have sent it to Onboard's own server. */
async function requestFor(token: string, item: InboxItem): Promise<Request> {
  const url = `http://page.desktop/api${item.path}`;
  const method = methodOf(item.kind);
  const body = (JSON.parse(item.body || '{}') ?? {}) as Record<string, unknown>;
  if (!item.files.length) {
    return new Request(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  }
  const cloud = open();
  const form = new FormData();
  for (const [name, value] of Object.entries(body)) if (typeof value === 'string') form.append(name, value);
  for (const file of item.files) {
    if (!file.path.startsWith(`keystone/apg/intake/${token}/`)) continue;
    const bytes = await getBytes(ref(cloud.storage, file.path));
    form.append(file.field, new File([bytes], file.name, { type: file.type }));
  }
  return new Request(url, { method, body: form });
}
