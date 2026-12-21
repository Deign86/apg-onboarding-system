/**
 * The tasks another computer changed a moment ago, and who changed them, so the day's list can point them out
 * (a row flashes and says "Ben · just now"). Only live sessions note them (services/liveSync.ts); this page's own
 * changes are never among them.
 */

export interface RecentEdit {
  /** Who saved it, as their save names them. */
  by: string;
  /** When it came in, by this computer's clock (ms). */
  at: number;
  /** Raised by each change that comes in for the task, so the row flashes again. */
  seq: number;
  added: boolean;
}

/** How long a row says who changed it. */
export const SHOW_MS = 2 * 60_000;

let edits: ReadonlyMap<string, RecentEdit> = new Map();
let seq = 0;
let expiry: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function publish(next: Map<string, RecentEdit>): void {
  edits = next;
  listeners.forEach((listener) => listener());
}

function prune(now: number): Map<string, RecentEdit> {
  const kept = new Map<string, RecentEdit>();
  for (const [id, edit] of edits) if (now - edit.at < SHOW_MS) kept.set(id, edit);
  return kept;
}

/** Forgets each edit once it is too old to show, one timer for the oldest. */
function scheduleExpiry(): void {
  if (expiry) clearTimeout(expiry);
  expiry = null;
  if (!edits.size) return;
  const oldest = Math.min(...[...edits.values()].map((edit) => edit.at));
  expiry = setTimeout(() => {
    expiry = null;
    publish(prune(Date.now()));
    scheduleExpiry();
  }, Math.max(0, oldest + SHOW_MS - Date.now()) + 50);
}

/** Tasks another computer just added or changed. */
export function noteRemoteEdits(list: { id: string; by: string; added?: boolean }[], now = Date.now()): void {
  if (!list.length) return;
  const next = prune(now);
  for (const { id, by, added } of list) {
    // A task added a moment ago stays "added" while it is still being filled in.
    next.set(id, { by, at: now, seq: ++seq, added: Boolean(added) || Boolean(next.get(id)?.added) });
  }
  publish(next);
  scheduleExpiry();
}

export function recentEdits(): ReadonlyMap<string, RecentEdit> {
  return edits;
}

export function onRecentEdits(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** On sign out, or when the session ends. */
export function clearRecentEdits(): void {
  if (expiry) clearTimeout(expiry);
  expiry = null;
  if (edits.size) publish(new Map());
}

/** "Ben · just now", "Ben added this · 1 min ago". */
export function editLabel(edit: RecentEdit, now: number): string {
  const minutes = Math.floor(Math.max(0, now - edit.at) / 60_000);
  const when = minutes < 1 ? 'just now' : `${minutes} min ago`;
  return `${edit.by}${edit.added ? ' added this' : ''} · ${when}`;
}
