import { type DocumentData, collection, onSnapshot } from 'firebase/firestore';
import { excusedFrom, setExcused } from '../excused.ts';
import { open } from './cloud.ts';

let hearing = false;

/**
 * Listens for the days HR excused (excused.ts): Keystone writes one entry as an excuse letter is approved, under
 * `excused`. Which intern an account is for comes from Keystone's members, where the CEO says so by ID card.
 */
export function hearExcusedDays(): void {
  if (hearing) return;
  hearing = true;
  let rows: DocumentData[] = [];
  let internOf: ReadonlyMap<string, string> = new Map();
  const tell = () => setExcused(rows.map((row) => excusedFrom(row, internOf)).filter((entry) => entry !== null));
  // Without the rule for the list, or offline, the screens only say nothing of it.
  const quiet = (error: unknown) => console.warn("Couldn't hear the excused days", error);
  const { company } = open();
  onSnapshot(
    collection(company, 'excused'),
    (found) => {
      rows = found.docs.map((entry) => entry.data());
      tell();
    },
    quiet,
  );
  onSnapshot(
    collection(company, 'members'),
    (found) => {
      internOf = new Map(
        found.docs.flatMap((entry) => {
          const id: unknown = entry.get('internId');
          return typeof id === 'string' && id ? [[entry.id, id.toUpperCase()] as const] : [];
        }),
      );
      tell();
    },
    quiet,
  );
}
