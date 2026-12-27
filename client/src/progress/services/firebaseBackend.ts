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
 * Each task is also saved on its own as it changes, so every computer shows the others' changes straight away
 * (liveFirestore.ts, live.ts); the records as a whole are then saved when the other records change, and now and then.
 *
 * The interns come from APG Onboard: the short list it shares (`isys_shared/roster`), so nobody needs Onboard's own
 * records for their names. How many are in today is shared back for Keystone's Home (`isys_shared/progress`).
 */
import { collection, doc, getDocFromServer, onSnapshot, runTransaction, setDoc, writeBatch } from 'firebase/firestore';
import { todayIso } from '@apg/shared';
import { opensOnboard } from '../../access';
import { open, sentence, signedIn, signIn, signOut, uid } from '../../desktop/cloud';
import { hearExcusedDays } from '../../desktop/excusedDays';
import { type Backend, ConflictError, type SavedRecords } from './backend';
import { liveTasksOn } from './liveFirestore';
import { rosterFrom, sharedRoster } from './roster';
import type { OnboardIntern } from './storage';

/** Characters in one part: at most 3 bytes each in UTF-8, so a part stays under Firestore's 1 MiB. */
const PART = 300_000;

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

/**
 * APG Onboard's interns with an APG employee ID, from the short list Onboard shares with every member (Keystone
 * docs/adr/0088): Daily Progress opens nothing of Onboard's own, which not every member may. Until Onboard has shared
 * one, a member who opens Onboard asks it in this page, as before.
 */
async function interns(): Promise<OnboardIntern[]> {
  const shared = await getDocFromServer(doc(open().company, 'isys_shared', 'roster')).catch(() => null);
  const rows: unknown = shared?.get('interns');
  if (Array.isArray(rows)) return sharedRoster(rows, todayIso());
  if (!opensOnboard()) throw new Error('APG Onboard has not shared its list of interns yet. It does the next time HR opens it.');
  let answer: Response;
  try {
    const { askOnboard } = await import('../../desktop/systems');
    answer = await askOnboard('/roster');
  } catch (error) {
    throw new Error(sentence(error));
  }
  return rosterFrom(answer);
}

export const firebaseBackend: Backend = {
  async signedIn() {
    const answer = await signedIn();
    me = answer.user ?? '';
    if (answer.user) hearExcusedDays();
    return answer;
  },
  async signIn(email, password) {
    me = await signIn(email, password);
    hearExcusedDays();
    return me;
  },
  signOut,
  read,
  write,
  interns,
  watchInterns(onInterns) {
    let stop = () => {};
    let again: ReturnType<typeof setTimeout> | undefined;
    const listen = () => {
      stop = onSnapshot(
        doc(open().company, 'isys_shared', 'roster'),
        (shared) => {
          const rows: unknown = shared.get('interns');
          if (Array.isArray(rows)) onInterns(sharedRoster(rows, todayIso()));
        },
        // The list there is stays, and a minute later it is asked for again.
        () => void (again = setTimeout(listen, 60_000)),
      );
    };
    listen();
    return () => {
      clearTimeout(again);
      stop();
    };
  },
  async shareToday(date, present, of) {
    // Keystone's Home says it; without the rule for it, Home only leaves it out.
    await setDoc(doc(open().company, 'isys_shared', 'progress'), { date, present, of, uid: uid() }).catch(() => undefined);
  },
  live: liveTasksOn(
    () => open().company,
    () => ({ by: me || 'A member', uid: uid() }),
    sentence,
  ),
  words: {
    signIn: 'Sign in with your Keystone account.',
    internsFrom: 'APG Onboard',
    systems: '/',
  },
};
