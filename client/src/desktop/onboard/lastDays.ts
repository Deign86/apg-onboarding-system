import { collection, deleteDoc, doc, getDocs, setDoc } from 'firebase/firestore';
import { EMPLOYEE_ID_PATTERN, normalizeEmployeeId } from '@apg/shared';
import { open } from '../cloud.ts';
import type { SqliteDb } from '../server/sqlite.ts';

/** Where Onboard shares interns' last days, named by their employee ID. */
const ENDED = 'internended';

/** Each intern's last day by employee ID, null while they have none. Nothing else about them: how it ended is Onboard's alone. */
export function lastDaysIn(db: Pick<SqliteDb, 'prepare'>): Map<string, string | null> {
  const rows = db.prepare("SELECT employee_id AS employeeId, last_day AS lastDay FROM interns WHERE employee_id != ''").all() as unknown as {
    employeeId: string;
    lastDay: string | null;
  }[];
  return new Map(rows.map((row) => [normalizeEmployeeId(row.employeeId), row.lastDay] as const).filter(([id]) => EMPLOYEE_ID_PATTERN.test(id)));
}

/**
 * What to share and what to take back. Only an intern Onboard still has, without a last day, is coming in again. One it no
 * longer has (the record was deleted, or the number corrected) keeps the day that was shared: taking it back would turn
 * the card of someone who left on again.
 */
export function lastDayChanges(shared: ReadonlyMap<string, string>, now: ReadonlyMap<string, string | null>): { share: [string, string][]; takeBack: string[] } {
  return {
    share: [...now].filter((entry): entry is [string, string] => entry[1] !== null && shared.get(entry[0]) !== entry[1]),
    takeBack: [...shared.keys()].filter((id) => now.get(id) === null),
  };
}

/**
 * Shares interns' last days (Keystone docs/adr/0083): after one, the attendance tracker turns the intern's card off, and
 * Keystone reminds the CEO of an account they still have. Worked out from each version this computer opens or saves, so
 * a last day HR changes or clears is changed or taken back, and one that did not get through goes with the next version.
 */
export class LastDays {
  private shared: Map<string, string> | null = null;
  private latest: Uint8Array | null = null;
  private busy = false;

  constructor(private readonly parts: { openCopy: (bytes: Uint8Array) => SqliteDb; uid: () => string }) {}

  version(bytes: Uint8Array): void {
    this.latest = bytes;
    if (this.busy) return;
    this.busy = true;
    void (async () => {
      while (this.latest) {
        const next = this.latest;
        this.latest = null;
        try {
          await this.share(next);
        } catch (error) {
          this.shared = null;
          console.error("Couldn't share the interns' last days", error);
        }
      }
      this.busy = false;
    })();
  }

  private async share(bytes: Uint8Array): Promise<void> {
    const list = collection(open().company, ENDED);
    this.shared ??= new Map((await getDocs(list)).docs.map((found) => [found.id, String(found.get('endedOn') ?? '')]));
    const db = this.parts.openCopy(bytes);
    let now: Map<string, string | null>;
    try {
      now = lastDaysIn(db);
    } finally {
      db.close();
    }
    const { share, takeBack } = lastDayChanges(this.shared, now);
    for (const [id, endedOn] of share) {
      await setDoc(doc(list, id), { id, endedOn, by: this.parts.uid(), at: new Date().toISOString() });
      this.shared.set(id, endedOn);
    }
    for (const id of takeBack) {
      await deleteDoc(doc(list, id));
      this.shared.delete(id);
    }
  }
}
