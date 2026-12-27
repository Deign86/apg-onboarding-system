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
import { INBOX, type InboxItem, LINKS, type LinkDocument, REMEMBERED, SENT_AT, TOKEN, inboxRoute, intakePath, linkEmail, methodOf } from '../../internLink.ts';
import { open } from '../cloud.ts';
import type { FileReader, Router } from '../server/express.ts';
import { answer, toLocalRequest } from '../server/host.ts';
import type { SqliteDb } from '../server/sqlite.ts';

/**
 * Interns' links in the desktop app (internLink.ts has the layout). While Onboard is open, this computer:
 *
 * - **publishes** each open link's view, as Onboard's own `GET /submit/<token>` answers it, with the intern's email
 *   address, which the link page signs them in with, after every version it opens or saves; and removes the documents
 *   of links that closed (expired, turned off, replaced, archived intern) or whose intern has no email address to sign in with;
 * - **takes in** what interns sent on the link page: each request is claimed (so two computers never take it twice),
 *   run through Onboard's submit routes like any request in the page, and then removed with its files. What was sent
 *   just before a link closed is taken in too, whenever Onboard is next open: each request says when it was sent, and
 *   Onboard refuses what was sent after.
 *
 * A request Onboard refuses (a bad mobile number, a file of the wrong kind) is removed too, and the link document says
 * why, so the intern's page can tell them.
 */

/** A claim older than this is taken over: the computer that made it stopped before finishing. */
const CLAIM_MS = 5 * 60_000;

/** How long after a request could not be taken in it is tried again, those after it on the same link waiting for it. */
const AGAIN_MS = 20_000;
/** How often a request is waited for before the ones after it go first. */
const WAITS = 3;

/** How long after a link closed its inbox is still looked in. */
const CLOSED_FOR_MS = 60 * 24 * 60 * 60_000;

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
  /** Closed links with nothing left in their inbox. */
  private readonly emptied = new Set<string>();
  /** Links on which a request could not be taken in, with the timer that tries again. */
  private readonly held = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly waited = new Map<string, number>();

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
    for (const timer of this.held.values()) clearTimeout(timer);
    this.held.clear();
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
    const closed = new Set<string>();
    /** Every link this version knows. One replaced before replaced links were kept is not among them. */
    const known = new Set<string>();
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
      const since = new Date(Date.now() - CLOSED_FOR_MS).toISOString();
      const every = db.prepare('SELECT token, expires_at AS expiresAt FROM intern_links UNION ALL SELECT token, expires_at FROM replaced_links').all();
      for (const { token, expiresAt } of every as unknown as Omit<Active, 'email'>[]) {
        if (!TOKEN.test(token)) continue;
        known.add(token);
        if (expiresAt > since && !views.has(token)) closed.add(token);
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
      // Of an unknown link, what waits stays where it is: nobody can say whose it is, and it is not to be thrown away.
      if (known.has(token)) closed.add(token);
      await deleteDoc(doc(links, token));
      this.published.delete(token);
    }
    // Open again (an intern back from the archive): it may close again with something in it.
    for (const token of views.keys()) this.emptied.delete(token);
    // Something was saved, so what could not be before may be now.
    const held = [...this.held.keys()];
    for (const token of held) this.letGo(token);
    this.watchInboxes([...views.keys()]);
    // Once their documents are gone, so nothing more can come in.
    await this.emptyClosed([...closed]);
    for (const token of held) if (!closed.has(token)) await this.release(token);
  }

  /** Takes in what interns sent before their link closed. An inbox outlives its link's document. */
  private async emptyClosed(tokens: string[]): Promise<void> {
    const cloud = open();
    await Promise.all(
      tokens.map(async (token) => {
        if (this.emptied.has(token)) return;
        const waiting = await getDocs(query(collection(cloud.company, LINKS, token, INBOX), orderBy('at')));
        if (waiting.empty) this.emptied.add(token);
        for (const item of waiting.docs) this.take(token, item.id);
      }),
    );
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
      .then(async () => {
        // In the order they were sent: a correction must not be followed by what it corrects.
        if (this.held.has(token)) return;
        if (!(await this.takeNow(token, id))) this.hold(token, id);
      })
      .catch((error) => {
        console.error("Couldn't take in an intern's request", error);
        this.hold(token, id);
      })
      .finally(() => this.taking.delete(key));
  }

  private hold(token: string, id: string): void {
    const waited = (this.waited.get(id) ?? 0) + 1;
    this.waited.set(id, waited);
    if (waited > WAITS || this.held.has(token)) return;
    this.held.set(token, setTimeout(() => void this.release(token), AGAIN_MS));
  }

  private letGo(token: string): void {
    clearTimeout(this.held.get(token));
    this.held.delete(token);
  }

  /** Takes what waits on a link again, from the first. */
  private async release(token: string): Promise<void> {
    this.letGo(token);
    try {
      for (const item of (await getDocs(query(collection(open().company, LINKS, token, INBOX), orderBy('at')))).docs) this.take(token, item.id);
    } catch (error) {
      console.error("Couldn't look in an intern link's inbox", error);
      this.held.set(token, setTimeout(() => void this.release(token), AGAIN_MS));
    }
  }

  /** Answers false when the request is still there to be taken in, here or by the computer that claimed it. */
  private async takeNow(token: string, id: string): Promise<boolean> {
    const cloud = open();
    const itemRef = doc(cloud.company, LINKS, token, INBOX, id);
    const linkRef = doc(cloud.company, LINKS, token);
    const claimed = await runTransaction(cloud.db, async (transaction) => {
      const found = await transaction.get(itemRef);
      if (!found.exists()) return 'gone';
      const data = found.data() as InboxItem & { claimedAt?: Timestamp };
      if (data.claimedAt && Date.now() - data.claimedAt.toMillis() < CLAIM_MS) return 'claimed';
      transaction.update(itemRef, { claimedBy: this.parts.uid(), claimedAt: serverTimestamp() });
      return data;
    });
    if (claimed === 'gone') return true;
    if (claimed === 'claimed') return false;

    const route = inboxRoute(token, methodOf(claimed.kind), claimed.path) ;
    let refusal: string | null = null;
    if (!route || route.kind !== claimed.kind) {
      refusal = 'This request could not be read. Try again.';
    } else {
      const request = await requestFor(token, claimed);
      const response = request ? await this.parts.fetch(request) : Response.json({ error: 'The file did not arrive whole.' }, { status: 400 });
      if (response.status === 503 || response.status === 409 || response.status === 504) {
        // Not saved this time (no connection, or others saving at once): leave it for the next try.
        await setDoc(itemRef, { claimedAt: null }, { merge: true });
        return false;
      }
      if (!response.ok) refusal = ((await response.json().catch(() => null)) as { error?: string } | null)?.error ?? 'HR could not take this in.';
    }

    const told = await runTransaction(cloud.db, async (transaction) => {
      const link = await transaction.get(linkRef);
      if (!link.exists()) return false;
      const data = link.data() as LinkDocument;
      if (refusal) {
        const refused = Object.entries({ ...(data.refused ?? {}), [id]: refusal }).slice(-REMEMBERED);
        transaction.update(linkRef, { refused: Object.fromEntries(refused) });
      } else {
        transaction.update(linkRef, { received: [...(data.received ?? []).filter((seen) => seen !== id), id].slice(-REMEMBERED) });
      }
      return true;
    });
    if (refusal && !told) {
      // The intern's page is closed and cannot say so: HR hears of it, on the record, before it is gone.
      const body = JSON.stringify({ token, kind: claimed.kind, part: route?.part ?? '', sentAt: sentAtOf(claimed) ?? '', reason: refusal });
      const noted = await this.parts.fetch(new Request('http://page.desktop/api/link-refused', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }));
      if (!noted.ok) {
        await setDoc(itemRef, { claimedAt: null }, { merge: true });
        return false;
      }
    }
    await deleteDoc(itemRef);
    await Promise.all(ownFiles(token, claimed).map((file) => deleteObject(ref(cloud.storage, file.path)).catch(() => undefined)));
    return true;
  }
}

/** The files a request came with. The intern's page names them, so only those waiting for this link count. */
const ownFiles = (token: string, item: InboxItem) => item.files.filter((file) => file.path.startsWith(intakePath(token, '')) && !file.path.includes('..'));

const sentAtOf = (item: InboxItem): string | null => (item.at ? new Date(item.at.toMillis()).toISOString() : null);

/** The request as the intern's page would have sent it to Onboard's own server. Null when its file is not there. */
async function requestFor(token: string, item: InboxItem): Promise<Request | null> {
  const url = `http://page.desktop/api${item.path}`;
  const method = methodOf(item.kind);
  const body = (JSON.parse(item.body || '{}') ?? {}) as Record<string, unknown>;
  const sentAt = sentAtOf(item);
  const sent: Record<string, string> = sentAt ? { [SENT_AT]: sentAt } : {};
  if (!item.files.length) {
    return new Request(url, { method, headers: { 'Content-Type': 'application/json', ...sent }, body: JSON.stringify(body) });
  }
  const cloud = open();
  const form = new FormData();
  for (const [name, value] of Object.entries(body)) if (typeof value === 'string') form.append(name, value);
  for (const file of ownFiles(token, item)) {
    const bytes = await getBytes(ref(cloud.storage, file.path)).catch((error: unknown) => {
      if ((error as { code?: unknown }).code === 'storage/object-not-found') return null;
      throw error;
    });
    if (!bytes) return null;
    form.append(file.field, new File([bytes], file.name, { type: file.type }));
  }
  return new Request(url, { method, headers: sent, body: form });
}
