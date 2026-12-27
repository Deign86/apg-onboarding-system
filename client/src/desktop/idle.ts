/**
 * When these pages sign out by themselves inside Keystone (keystoneSession.ts): after as long unused as Keystone itself
 * allows, asking "Still there?" for the last minute, as its own screens do (Keystone docs/adr/0012).
 */
export const IDLE_MS = 10 * 60 * 1000;
export const WARN_BEFORE_MS = 60_000;
const NOTE_EVERY_MS = 30_000;

export interface IdleParts {
  now: () => number;
  /** When Keystone or these pages were last used in any tab of this browser, as noted. */
  noted: () => number;
  note: (at: number) => void;
  /** The question is up, with this long left; or, with null, down. */
  ask: (left: number | null) => void;
  signOut: () => void;
}

export interface Idle {
  /** The page was used. While the question is up only an answer counts: a key or a press, not the mouse passing over. */
  used: (answers: boolean) => void;
  /** Looks at the clock: a timer stops while the computer sleeps, so time is read, never counted. */
  look: () => void;
}

export function watchIdle(parts: IdleParts): Idle {
  let last = 0;
  let noted = 0;
  let asking = false;
  let over = false;
  /** How long until it signs out. A time still to come is no use of it: the clock was put back, or the note is spoiled. */
  const timeLeft = (now: number): number => {
    if (last > now) last = now;
    const elsewhere = parts.noted();
    const used = Math.max(last, elsewhere <= now ? elsewhere : 0);
    // Nothing says when it was last used, as the page opens: nothing to go by, so it stays.
    return used > 0 ? IDLE_MS - (now - used) : IDLE_MS;
  };
  const end = (): void => {
    if (over) return;
    over = true;
    parts.signOut();
  };
  const used = (answers: boolean): void => {
    if (over || (asking && !answers)) return;
    const now = parts.now();
    // The first touch as the computer wakes, or a page opened the next day, comes too late to count.
    if (timeLeft(now) <= 0) return end();
    last = now;
    if (noted <= now && now - noted < NOTE_EVERY_MS) return;
    noted = now;
    parts.note(now);
  };
  used(true);
  return {
    used,
    look: () => {
      if (over) return;
      const now = parts.now();
      const left = timeLeft(now);
      // Use is noted now and then. Before anything is asked, the last of it is, or another tab would sign out early by it.
      if (left <= WARN_BEFORE_MS + NOTE_EVERY_MS && last > noted && last > parts.noted()) {
        noted = last;
        parts.note(last);
      }
      if (left <= 0) return end();
      const ask = left <= WARN_BEFORE_MS;
      if (ask || asking) parts.ask(ask ? left : null);
      asking = ask;
    },
  };
}
