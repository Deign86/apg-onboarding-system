import { doc, runTransaction } from 'firebase/firestore';
import { todayIso } from '@apg/shared';
import type { Db as ServerDb } from '../../../../server/src/db/index.ts';
import { keystoneLists } from '../../../../server/src/keystoneLists.ts';
import { open } from '../cloud.ts';
import type { SqliteDb } from '../server/sqlite.ts';

/**
 * Shares Onboard's two short lists with Keystone (server/src/keystoneLists.ts): the roster under `isys_shared/roster`,
 * which every member reads, and what waits on HR under `isys_shared/onboard`, which only those who open Onboard do.
 * Worked out from each version this computer opens or saves. An older version never replaces a newer one's lists.
 */
export class KeystoneLists {
  private latest: { bytes: Uint8Array; version: number } | null = null;
  private busy = false;

  constructor(private readonly parts: { openCopy: (bytes: Uint8Array) => SqliteDb; uid: () => string }) {}

  version(bytes: Uint8Array, version: number): void {
    this.latest = { bytes, version };
    if (this.busy) return;
    this.busy = true;
    void (async () => {
      while (this.latest) {
        const next = this.latest;
        this.latest = null;
        try {
          await this.share(next.bytes, next.version);
        } catch (error) {
          console.error("Couldn't share the interns' names with Keystone", error);
        }
      }
      this.busy = false;
    })();
  }

  private async share(bytes: Uint8Array, version: number): Promise<void> {
    const db = this.parts.openCopy(bytes);
    let lists: ReturnType<typeof keystoneLists>;
    try {
      // SAFETY: the desktop build puts server/onboard-db.ts in place of the server's db module, whose Db is this SqliteDb.
      lists = keystoneLists(db as unknown as ServerDb);
    } finally {
      db.close();
    }
    const { roster, waiting, current } = lists;
    await this.put('roster', { interns: roster }, version);
    await this.put('onboard', { waiting, current }, version);
  }

  /** Written only when it says something new, or is from an earlier day (who is on OJT goes by the day). */
  private async put(id: string, lists: Record<string, unknown[]>, version: number): Promise<void> {
    const { db, company } = open();
    const at = doc(company, 'isys_shared', id);
    const on = todayIso();
    await runTransaction(db, async (tx) => {
      const was = await tx.get(at);
      if (was.exists()) {
        if (Number(was.get('version')) > version) return;
        const same = Object.entries(lists).every(([name, list]) => sameList(was.get(name), list));
        if (same && was.get('on') === on) return;
      }
      tx.set(at, { ...lists, version, on, uid: this.parts.uid() });
    });
  }
}

/** Firestore gives an object's fields back in its own order. */
function sameList(a: unknown, b: unknown): boolean {
  const sorted = (_key: string, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([x], [y]) => (x < y ? -1 : 1))) : value;
  return JSON.stringify(a, sorted) === JSON.stringify(b, sorted);
}
