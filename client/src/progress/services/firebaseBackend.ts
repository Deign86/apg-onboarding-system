/**
 * The desktop app's records: in Keystone's Firebase project, so every computer with APG Intern Systems opens the same
 * ones, behind a Keystone account (desktop/cloud.ts).
 *
 * They are the records file the office server kept, in Firestore under `keystone/apg/isys_progress`:
 *
 *   head          { version, savedAt, savedBy, uid, parts }   the version saved last, by whom, in how many parts
 *   v{n}p{i}      { text }                                     part i of version n's records, as JSON text
 *
 * A document holds at most 1 MiB and a year of logs is more, so the text is cut into parts. A save writes the new
 * version's parts and moves `head` to them in one transaction, which refuses when `head` moved since this page opened
 * the records (another computer saved), unless the person chose to replace them. The old version's parts are removed
 * after. Keystone's firestore.rules let any member read and write these, and nobody else.
 *
 * The interns come from the ID register Keystone and the ID Maker keep (`keystone/apg/idreg`), as the attendance
 * tracker takes them: each intern card issued in the last six months, by its employee ID, name and first role.
 */
import { collection, doc, getDocFromServer, getDocsFromServer, query, runTransaction, where, writeBatch } from 'firebase/firestore';
import { open, sentence, signedIn, signIn, signOut, uid } from '../../desktop/cloud';
import { type Backend, ConflictError, type SavedRecords } from './backend';
import type { OnboardIntern } from './storage';

/** Characters in one part: at most 3 bytes each in UTF-8, so a part stays under Firestore's 1 MiB. */
const PART = 300_000;
/** How far back an intern card brings its intern in. An OJT is shorter. */
const RECENT_DAYS = 183;

const records = () => collection(open().company, 'isys_progress');
const head = () => doc(records(), 'head');
const part = (version: number, index: number) => doc(records(), `v${version}p${index}`);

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

/** Cuts the text into parts of at most PART characters, never between the two halves of a surrogate pair. */
export function cut(text: string, size = PART): string[] {
  const parts: string[] = [];
  let at = 0;
  while (at < text.length) {
    let end = Math.min(at + size, text.length);
    const last = text.charCodeAt(end - 1);
    if (end < text.length && last >= 0xd800 && last <= 0xdbff) end--;
    parts.push(text.slice(at, end));
    at = end;
  }
  return parts.length ? parts : [''];
}

/** One reading of the saved records. Null when a part was removed under it by a newer save. */
async function readOnce(): Promise<SavedRecords | null> {
  const saved = await getDocFromServer(head());
  if (!saved.exists()) return { version: 0, savedAt: null, savedBy: null, backup: null };
  const h = headOf(saved.data());
  const parts = await Promise.all(Array.from({ length: h.parts }, (_, i) => getDocFromServer(part(h.version, i))));
  if (parts.some((p) => !p.exists() || typeof p.get('text') !== 'string')) return null;
  const text = parts.map((p) => p.get('text') as string).join('');
  let backup: unknown;
  try {
    backup = JSON.parse(text);
  } catch {
    throw new Error('The saved records could not be read: they are not whole.');
  }
  return { version: h.version, savedAt: h.savedAt, savedBy: h.savedBy, backup };
}

async function read(): Promise<SavedRecords> {
  try {
    for (let tries = 0; tries < 3; tries++) {
      const saved = await readOnce();
      if (saved) return saved;
    }
  } catch (error) {
    throw new Error(sentence(error));
  }
  throw new Error('The records kept changing while they opened. Try again.');
}

let me = '';

async function write(backup: unknown, baseVersion: number, overwrite: boolean): Promise<number> {
  const parts = cut(JSON.stringify(backup));
  const savedBy = me || 'A member';
  let saved: { version: number; old: Head | null };
  try {
    saved = await runTransaction(open().db, async (tx) => {
      const was = await tx.get(head());
      const current = headOf(was.data());
      if (!overwrite && current.version !== baseVersion) throw new ConflictError(current.savedBy ?? undefined, current.savedAt ?? undefined);
      const next = current.version + 1;
      parts.forEach((t, i) => tx.set(part(next, i), { text: t }));
      tx.set(head(), { version: next, savedAt: new Date().toISOString(), savedBy, uid: uid(), parts: parts.length });
      return { version: next, old: was.exists() ? current : null };
    });
  } catch (error) {
    if (error instanceof ConflictError) throw error;
    throw new Error(sentence(error));
  }
  const { version, old } = saved;
  if (old) {
    // The old version's parts. A failure only leaves them behind; the next save's removal does not look for them.
    const batch = writeBatch(open().db);
    for (let i = 0; i < old.parts; i++) batch.delete(part(old.version, i));
    await batch.commit().catch(() => undefined);
  }
  return version;
}

/** The intern cards issued in the last six months, newest last. */
async function interns(): Promise<OnboardIntern[]> {
  const since = Date.now() - RECENT_DAYS * 24 * 60 * 60 * 1000;
  try {
    const cards = await getDocsFromServer(query(collection(open().company, 'idreg'), where('kind', '==', 'intern')));
    return cards.docs
      .map((card) => ({ id: card.id, name: card.get('name'), role: card.get('role1'), at: Date.parse(String(card.get('issuedAt') ?? '')) }))
      .filter((c) => typeof c.name === 'string' && c.name.trim() && Number.isFinite(c.at) && c.at >= since)
      .sort((a, b) => a.at - b.at)
      .map((c) => ({ employeeId: c.id, fullName: c.name as string, department: typeof c.role === 'string' ? c.role : '', status: 'Active' as const }));
  } catch (error) {
    throw new Error(sentence(error));
  }
}

export const firebaseBackend: Backend = {
  async signedIn() {
    const answer = await signedIn();
    me = answer.user ?? '';
    return answer;
  },
  async signIn(email, password) {
    me = await signIn(email, password);
    return me;
  },
  signOut,
  read,
  write,
  interns,
  words: {
    signIn: 'Sign in with your Keystone account.',
    internsFrom: 'the ID register',
    systems: '#/',
  },
};
