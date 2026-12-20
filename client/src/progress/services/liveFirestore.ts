/**
 * The desktop app's tasks, each saved on its own in Keystone's Firebase (live.ts), beside the records as a whole:
 *
 *   keystone/apg/isys_progress_tasks/{task}   { id, the task's fields, or removed: true; at, by, uid }
 *
 * `at` is the time the server took the save, which Keystone's firestore.rules hold it to, so every computer orders saves
 * the same way, and the records as a whole say up to which time they hold them. A task is never removed from here: a
 * removed task is saved as removed, so every computer hears of it.
 */
import {
  collection,
  doc,
  type DocumentReference,
  type FirestoreError,
  increment,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { type LiveTasks, RefusedError } from './backend';
import { docId, type LiveDoc, type LiveWrite } from './live';

/** Saves in one batch: Firestore takes at most 500. */
const BATCH = 400;
/** How long the first answer may take before the records are saved whole instead. */
const FIRST_ANSWER_MS = 20_000;

export function liveTasksOn(
  company: () => DocumentReference,
  who: () => { by: string; uid: string },
  sentence: (error: unknown) => string,
): LiveTasks {
  const tasks = () => collection(company(), 'isys_progress_tasks');
  const head = () => doc(company(), 'isys_progress', 'head');

  return {
    listen(after, onDocs, onError) {
      const q = after ? query(tasks(), where('at', '>', new Timestamp(after.seconds, after.nanoseconds))) : query(tasks());
      return new Promise((resolve, reject) => {
        let answered = false;
        const timer = setTimeout(() => {
          if (answered) return;
          answered = true;
          stop();
          reject(new Error('The tasks saved on other computers did not come in time.'));
        }, FIRST_ANSWER_MS);
        const stop = onSnapshot(
          q,
          (snap) => {
            const docs: LiveDoc[] = [];
            for (const change of snap.docChanges()) {
              if (change.type === 'removed') continue;
              const saved = change.doc;
              // A task this computer is saving comes with its own save on top and no time yet (`at` null): what it
              // holds besides is what the server has.
              const at = saved.get('at');
              docs.push({
                id: saved.id,
                data: saved.data(),
                at: at instanceof Timestamp ? { seconds: at.seconds, nanoseconds: at.nanoseconds } : null,
              });
            }
            if (!answered) {
              // Only the server's answer says what was saved; a first answer from this page's memory is not it.
              if (snap.metadata.fromCache) return;
              answered = true;
              clearTimeout(timer);
              if (docs.length) onDocs(docs);
              resolve(stop);
              return;
            }
            if (docs.length) onDocs(docs);
          },
          (error: FirestoreError) => {
            if (!answered) {
              answered = true;
              clearTimeout(timer);
              reject(error.code === 'permission-denied' ? new RefusedError(sentence(error)) : new Error(sentence(error)));
              return;
            }
            onError(new Error(sentence(error)));
          },
        );
      });
    },

    async write(writes: LiveWrite[]) {
      const { by, uid } = who();
      for (let at = 0; at < writes.length; at += BATCH) {
        const batch = writeBatch(company().firestore);
        for (const w of writes.slice(at, at + BATCH)) {
          const ref = doc(tasks(), docId(w.id));
          const stamp = { id: w.id, at: serverTimestamp(), by, uid };
          if (w.removed) {
            batch.set(ref, { ...stamp, removed: true });
          } else if (w.whole) {
            batch.set(ref, { ...w.fields, ...stamp });
          } else {
            const counts = Object.fromEntries(Object.entries(w.counts).map(([field, delta]) => [field, increment(delta ?? 0)]));
            batch.set(ref, { ...w.fields, ...counts, ...stamp }, { merge: true });
          }
        }
        try {
          await batch.commit();
        } catch (error) {
          throw new Error(sentence(error));
        }
      }
    },

    watchVersion(onVersion) {
      return onSnapshot(
        head(),
        (saved) => {
          const version = saved.get('version');
          onVersion(typeof version === 'number' ? version : 0);
        },
        () => undefined,
      );
    },
  };
}
