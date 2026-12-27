/**
 * Each task saved on its own, so every computer with the desktop app shows the others' changes as they are made
 * (docs/DESKTOP.md › How it works). What is here does not touch Firebase: it turns tasks into what is saved and back, keeps the
 * changes made on this computer until they are saved, and brings two computers' other records together. sync.ts runs
 * it; the backend saves and listens (firebaseBackend.ts).
 *
 * The records as a whole stay where they were, saved now and then with the time of the last task they hold (`liveMark`).
 * A task saved after that time is read on top of them.
 */
import type { DprModuleBackupData, LiveMark, RowChange } from './storage';
import type { InternProfile, TaskRecord, TaskStatus } from '../types';

/** A task as saved on its own: the task's fields, or `removed`; who saved it, and when the server took it (`at`). */
export interface LiveDoc {
  id: string;
  data: Record<string, unknown>;
  /** Null while the server has not taken it yet. */
  at: LiveMark | null;
}

/** One save of one task: every field (`whole`), the fields named, the counts' differences, or that it was removed (with the fields it had). */
export interface LiveWrite {
  id: string;
  removed?: boolean;
  /** Every field of the task, replacing what was saved for it. */
  whole?: boolean;
  fields: Partial<Record<keyof TaskRecord, unknown>>;
  counts: Partial<Record<CountField, number>>;
}

type CountField = 'listingsCount' | 'inquiriesCount';

const STATUSES: ReadonlySet<string> = new Set<TaskStatus>(['In progress', 'Blocked', 'Completed']);

export const TASK_FIELDS: (keyof TaskRecord)[] = [
  'year', 'month', 'day', 'date', 'assignedPerson', 'employeeNo', 'task', 'time',
  'inquiriesCount', 'listingsCount', 'status', 'details',
];

/** Whether two tasks show the same: every field the same (the checklist compared as written). */
export function sameTask(a: TaskRecord, b: TaskRecord): boolean {
  return TASK_FIELDS.every((key) =>
    key === 'details' ? JSON.stringify(a.details ?? null) === JSON.stringify(b.details ?? null) : a[key] === b[key],
  );
}

/** Who saved a task, as its save names them. */
export function savedBy(doc: LiveDoc): string {
  const by = doc.data.by;
  return typeof by === 'string' && by.trim() ? by.trim() : 'Another computer';
}

/** A task's id as a Firestore document id: as it is, unless it has a slash or is one of the names Firestore keeps. */
export function docId(taskId: string): string {
  const safe = !taskId.includes('/') && taskId !== '.' && taskId !== '..' && !/^__.*__$/.test(taskId) && !taskId.startsWith('~');
  return safe ? taskId : `~${encodeURIComponent(taskId).replace(/\./g, '%2E')}`;
}

export function compareMarks(a: LiveMark, b: LiveMark): number {
  return a.seconds !== b.seconds ? a.seconds - b.seconds : a.nanoseconds - b.nanoseconds;
}

/** The later of the marks; null when there is none. */
export function latest(marks: Iterable<LiveMark | null>): LiveMark | null {
  let best: LiveMark | null = null;
  for (const mark of marks) if (mark && (!best || compareMarks(mark, best) > 0)) best = mark;
  return best;
}

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Whether a value read back is a whole task. */
function isTask(t: Partial<TaskRecord>): t is TaskRecord {
  return (
    typeof t.id === 'string' &&
    Number.isInteger(t.year) && Number.isInteger(t.month) && Number.isInteger(t.day) &&
    typeof t.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.date) &&
    typeof t.assignedPerson === 'string' &&
    (t.employeeNo === undefined || typeof t.employeeNo === 'string') &&
    typeof t.task === 'string' && typeof t.time === 'string' &&
    isCount(t.inquiriesCount) && isCount(t.listingsCount) &&
    typeof t.status === 'string' && STATUSES.has(t.status) &&
    (t.details === undefined || (Array.isArray(t.details) && t.details.every((d) => typeof d === 'string')))
  );
}

/**
 * What a saved task makes of the one this page has: the task as saved, laid over this page's (so a save of some fields
 * only still makes a whole task), or removed. Null when it makes no whole task.
 */
export function readDoc(doc: LiveDoc, existing: TaskRecord | undefined): { put: TaskRecord } | { removed: true } | null {
  const data = doc.data;
  if (data.removed === true) return { removed: true };
  const taskId = typeof data.id === 'string' ? data.id : doc.id;
  const next: Partial<TaskRecord> = { ...(existing ?? {}), id: taskId };
  for (const key of TASK_FIELDS) {
    if (!(key in data)) continue;
    const value = data[key];
    if (value === null || value === undefined) delete next[key];
    else (next as Record<string, unknown>)[key] = value;
  }
  if (isCount(next.listingsCount)) next.listingsCount = Math.max(0, next.listingsCount);
  if (isCount(next.inquiriesCount)) next.inquiriesCount = Math.max(0, next.inquiriesCount);
  return isTask(next) ? { put: next } : null;
}

/** A change made here and not saved yet, with the task as it was then, so it is not lost when the page closes. */
interface Pending {
  removed: boolean;
  /**
   * Put back after it was removed: when that removal was saved, or `own` while this computer's own removal has no time
   * yet. Heard of again, it is the one undone; a later removal is another person's, and holds.
   */
  undoes?: LiveMark | 'own';
  /** Every field: the task is new, or was not saved on its own before. */
  whole: boolean;
  /** New here, or put back: every field goes, whatever is heard of it. */
  fresh?: boolean;
  fields: (keyof TaskRecord)[];
  counts: Partial<Record<CountField, number>>;
  task?: TaskRecord;
  /** Raised by each change, so a save only clears what it saved. */
  seq: number;
  /**
   * While a save of it is on its way: what changed since. The task as the backend tells it holds that save already, so
   * only this is laid on top, and only this is left to save after it.
   */
  since?: { whole: boolean; fields: (keyof TaskRecord)[]; counts: Partial<Record<CountField, number>> };
}

/** Adds a change to those not saved yet: a field typed over gives its value, a count raised gives the difference. */
function collect(into: { fields: (keyof TaskRecord)[]; counts: Partial<Record<CountField, number>> }, change: RowChange): void {
  for (const field of change.fields ?? []) if (!into.fields.includes(field)) into.fields.push(field);
  for (const [field, delta] of Object.entries(change.counts ?? {}) as [CountField, number][]) {
    if (!into.fields.includes(field)) into.counts[field] = (into.counts[field] ?? 0) + delta;
  }
  for (const field of into.fields) delete into.counts[field as CountField];
}

/** What changed between two versions of the tasks, as changes to save one by one. */
export function changesBetween(before: readonly TaskRecord[], after: readonly TaskRecord[]): { change: RowChange; task?: TaskRecord }[] {
  const was = new Map(before.map((t) => [t.id, t]));
  const out: { change: RowChange; task?: TaskRecord }[] = [];
  for (const task of after) {
    const old = was.get(task.id);
    was.delete(task.id);
    if (!old) {
      out.push({ change: { id: task.id, added: true }, task });
      continue;
    }
    const fields = TASK_FIELDS.filter((key) => !sameTask({ ...old, [key]: task[key] }, old));
    if (!fields.length) continue;
    const counts: RowChange['counts'] = {};
    for (const key of ['listingsCount', 'inquiriesCount'] as const) if (fields.includes(key)) counts[key] = task[key] - old[key];
    out.push({ change: { id: task.id, fields: fields.filter((key) => !(key in counts)), counts }, task });
  }
  for (const gone of was.values()) out.push({ change: { id: gone.id, removed: true, was: gone } });
  return out;
}

export interface OutboxStore {
  read(): string | null;
  write(text: string | null): void;
}

/**
 * The tasks changed on this computer and not saved yet. Kept in this browser, so changes made before the page closed
 * are saved the next time it opens.
 */
export class Outbox {
  private pending = new Map<string, Pending>();
  private seq = 0;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly store: OutboxStore) {
    try {
      const raw = store.read();
      const saved = raw ? (JSON.parse(raw) as Record<string, Pending>) : {};
      for (const [id, entry] of Object.entries(saved)) {
        if (entry && typeof entry === 'object') this.pending.set(id, { ...entry, fields: entry.fields ?? [], counts: entry.counts ?? {}, seq: 0 });
      }
    } catch {
      // A store that cannot be read only loses what it held.
    }
  }

  get size(): number {
    return this.pending.size;
  }

  ids(): string[] {
    return [...this.pending.keys()];
  }

  /**
   * A change made here. `task` is the task after it (none when removed); `savedOnItsOwn` says whether the task was ever
   * saved on its own, since a first save gives every field, so what is saved is always a whole task. `removal` is when
   * the task was last removed, for one put back: null when this computer's removal has no time yet.
   */
  add(change: RowChange, task: TaskRecord | undefined, savedOnItsOwn: boolean, removal?: LiveMark | null): void {
    const was = this.pending.get(change.id);
    const entry: Pending = was
      ? { ...was, fields: [...was.fields], counts: { ...was.counts }, since: was.since && { ...was.since, fields: [...was.since.fields], counts: { ...was.since.counts } } }
      : { removed: false, whole: false, fields: [], counts: {}, seq: 0 };
    entry.seq = ++this.seq;
    if (change.removed) {
      entry.removed = true;
      entry.whole = false;
      entry.fields = [];
      entry.counts = {};
      delete entry.undoes;
      delete entry.fresh;
      if (entry.since) entry.since = { whole: true, fields: [], counts: {} };
      entry.task = change.was;
    } else {
      const back = entry.removed || change.added === true;
      if (back || !savedOnItsOwn) entry.whole = true;
      if (back) entry.fresh = true;
      if (back && removal !== undefined) entry.undoes = removal ?? 'own';
      entry.removed = false;
      collect(entry, change);
      if (entry.since) {
        if (back) entry.since.whole = true;
        collect(entry.since, change);
      }
      entry.task = task;
    }
    this.pending.set(change.id, entry);
    this.persistSoon();
  }

  /** Forgets a change not saved yet: the task was removed on another computer, and removed it stays. */
  drop(id: string): void {
    if (this.pending.delete(id)) this.persistSoon();
  }

  /** Whether a removal heard of, saved at `at` (null: this computer's own, not taken yet), is one undone here since. */
  undid(id: string, at: LiveMark | null): boolean {
    const entry = this.pending.get(id);
    if (!entry?.undoes) return false;
    if (!at) return true;
    if (entry.undoes === 'own') {
      entry.undoes = at;
      this.persistSoon();
      return true;
    }
    return compareMarks(at, entry.undoes) <= 0;
  }

  /** Somebody else saved this task on its own meanwhile: of a change to it only what changed goes, or theirs would be lost. */
  savedElsewhere(id: string): void {
    const entry = this.pending.get(id);
    if (entry?.whole && !entry.fresh) entry.whole = false;
  }

  /** Whether a task was removed here and that is not saved yet. */
  removes(id: string): boolean {
    return this.pending.get(id)?.removed === true;
  }

  /** Whether a field of a task was changed here and not saved yet. */
  holds(id: string): Pending | undefined {
    return this.pending.get(id);
  }

  /**
   * A task saved elsewhere, with this page's changes not saved yet laid on top: the fields changed here keep this page's
   * value, and a count raised here is raised on what was saved.
   */
  keepMine(saved: TaskRecord, mine: TaskRecord | undefined): TaskRecord {
    const entry = this.pending.get(saved.id);
    if (!entry || entry.removed) return saved;
    // The task as it was changed here: as the records open, this page's is still the one saved.
    const source = entry.task ?? mine;
    if (!source) return saved;
    const left = entry.since && !entry.since.whole ? entry.since : entry;
    if (left.whole) return { ...source, ...pickCounts(saved, left.counts) };
    const next: TaskRecord = { ...saved };
    for (const field of left.fields) (next as unknown as Record<string, unknown>)[field] = source[field];
    for (const [field, delta] of Object.entries(left.counts) as [CountField, number][]) next[field] = Math.max(0, saved[field] + delta);
    return next;
  }

  /** The saves to make now, from the tasks as they are now: `done` clears them once saved, `failed` keeps them to save again. At most `limit`; `more` when some are left. */
  take(current: (id: string) => TaskRecord | undefined, limit = Infinity): { writes: LiveWrite[]; more: boolean; done: () => void; failed: () => void } {
    const taken = new Map<string, number>();
    const writes: LiveWrite[] = [];
    let more = false;
    for (const [id, entry] of this.pending) {
      if (writes.length >= limit) {
        more = true;
        break;
      }
      taken.set(id, entry.seq);
      entry.since = { whole: false, fields: [], counts: {} };
      if (entry.removed) {
        writes.push({ id, removed: true, fields: entry.task ? everyField(entry.task) : {}, counts: {} });
        continue;
      }
      const task = current(id) ?? entry.task;
      if (!task) continue;
      if (entry.whole) {
        writes.push({ id, whole: true, fields: everyField(task), counts: {} });
        continue;
      }
      const fields: LiveWrite['fields'] = {};
      for (const key of entry.fields) fields[key] = task[key] ?? null;
      writes.push({ id, fields, counts: { ...entry.counts } });
    }
    return {
      writes,
      more,
      done: () => {
        for (const [id, seq] of taken) {
          const entry = this.pending.get(id);
          if (!entry) continue;
          if (entry.seq === seq) {
            this.pending.delete(id);
            continue;
          }
          // Changed again while it was being saved: only that is left, or a count raised twice would go out as three.
          const { since } = entry;
          delete entry.since;
          if (entry.removed || !since || since.whole) continue;
          Object.assign(entry, since);
          delete entry.undoes;
          delete entry.fresh;
        }
        this.persistSoon();
      },
      failed: () => {
        for (const id of taken.keys()) delete this.pending.get(id)?.since;
      },
    };
  }

  /** The changes not saved yet, for this page's tasks: put in, or taken out. Not those in `laid`, which have them (keepMine). */
  restore(current: (id: string) => TaskRecord | undefined, laid?: ReadonlySet<string>): { put: TaskRecord[]; removed: string[] } {
    const put: TaskRecord[] = [];
    const removed: string[] = [];
    for (const [id, entry] of this.pending) {
      if (entry.removed) {
        removed.push(id);
        continue;
      }
      const now = current(id);
      if (!entry.task || laid?.has(id)) continue;
      if (entry.whole || !now) {
        put.push(now ? { ...entry.task, ...pickCounts(now, entry.counts, entry.task) } : entry.task);
        continue;
      }
      const next: TaskRecord = { ...now };
      for (const field of entry.fields) (next as unknown as Record<string, unknown>)[field] = entry.task[field];
      for (const [field, delta] of Object.entries(entry.counts) as [CountField, number][]) next[field] = Math.max(0, now[field] + delta);
      put.push(next);
    }
    return { put, removed };
  }

  /** Kept in the browser a moment after the last change, not at each one: an import changes thousands at once. */
  private persistSoon(): void {
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => this.persistNow(), 400);
  }

  /** Kept in the browser now: when the page closes. */
  persistNow(): void {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    const out: Record<string, Pending> = {};
    // A save on its way when the page closes may not have arrived: all of it is saved again.
    for (const [id, { since: _since, ...entry }] of this.pending) out[id] = entry;
    this.store.write(this.pending.size ? JSON.stringify(out) : null);
  }
}

const everyField = (task: TaskRecord): LiveWrite['fields'] => Object.fromEntries(TASK_FIELDS.map((key) => [key, task[key] ?? null]));

/** Counts raised here, on the counts saved elsewhere. Without differences, the counts of `fallback` (this page's). */
function pickCounts(saved: TaskRecord, counts: Partial<Record<CountField, number>>, fallback?: TaskRecord): Partial<TaskRecord> {
  const out: Partial<TaskRecord> = {};
  for (const [field, delta] of Object.entries(counts) as [CountField, number][]) out[field] = Math.max(0, saved[field] + delta);
  if (fallback) {
    if (!('listingsCount' in counts)) out.listingsCount = fallback.listingsCount;
    if (!('inquiriesCount' in counts)) out.inquiriesCount = fallback.inquiriesCount;
  }
  return out;
}

/** The records other than tasks: the interns, school report edits, turnovers and the names kept for reference. */
export type OtherRecords = Omit<DprModuleBackupData, 'tasks' | 'liveMark' | 'internRoster' | 'archivedInterns'>;

export function otherOf(data: DprModuleBackupData): OtherRecords {
  return {
    internDirectory: data.internDirectory,
    employeeNumbers: data.employeeNumbers,
    schoolReportEdits: data.schoolReportEdits,
    internTurnovers: data.internTurnovers,
    historicalAliases: data.historicalAliases,
    legacyInterns: data.legacyInterns,
  };
}

/** As JSON with the keys of every object in order: two computers add the same entries in a different order. */
const inOrder = (value: unknown): string | undefined =>
  JSON.stringify(value, (_key, part: unknown) =>
    part && typeof part === 'object' && !Array.isArray(part)
      ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : part,
  );

const same = (a: unknown, b: unknown): boolean => inOrder(a) === inOrder(b);

/** Three versions of a map: what both computers started from, this one's and the other's. Each entry as either changed it. */
function mergeMaps<T>(base: Record<string, T>, mine: Record<string, T>, theirs: Record<string, T>): Record<string, T> {
  const out: Record<string, T> = {};
  const keys = new Set([...Object.keys(base), ...Object.keys(mine), ...Object.keys(theirs)]);
  for (const key of keys) {
    const b = base[key];
    const m = mine[key];
    const t = theirs[key];
    // Changed here, or not changed there: this computer's. Otherwise the other's.
    const pick = !same(m, b) ? m : t;
    if (pick !== undefined) out[key] = pick;
  }
  return out;
}

const byEmployeeNo = (list: InternProfile[] | undefined): Record<string, InternProfile> =>
  Object.fromEntries((list ?? []).map((p) => [p.employee_no.trim().toUpperCase(), p]));

/** A list of interns, by employee number, as either computer changed each; in the other computer's order, then new ones. */
function mergeInterns(base?: InternProfile[], mine?: InternProfile[], theirs?: InternProfile[]): InternProfile[] | undefined {
  if (!mine && !theirs) return undefined;
  const merged = mergeMaps(byEmployeeNo(base), byEmployeeNo(mine), byEmployeeNo(theirs));
  const order = [...(theirs ?? []), ...(mine ?? [])].map((p) => p.employee_no.trim().toUpperCase());
  const seen = new Set<string>();
  const out: InternProfile[] = [];
  for (const key of order) {
    if (seen.has(key) || !merged[key]) continue;
    seen.add(key);
    out.push(merged[key]);
  }
  return out;
}

/**
 * The other records, when this computer changed them since `base` and another computer saved `theirs` meanwhile: each
 * intern, school report edit, turnover and name as whichever computer changed it; this computer's where both did.
 */
export function mergeOther(base: OtherRecords, mine: OtherRecords, theirs: OtherRecords): OtherRecords {
  return {
    internDirectory: mergeInterns(base.internDirectory, mine.internDirectory, theirs.internDirectory),
    employeeNumbers: mergeMaps(base.employeeNumbers ?? {}, mine.employeeNumbers ?? {}, theirs.employeeNumbers ?? {}),
    schoolReportEdits: mergeMaps(base.schoolReportEdits, mine.schoolReportEdits, theirs.schoolReportEdits),
    internTurnovers: mergeMaps(base.internTurnovers, mine.internTurnovers, theirs.internTurnovers),
    historicalAliases: mergeMaps(base.historicalAliases ?? {}, mine.historicalAliases ?? {}, theirs.historicalAliases ?? {}),
    legacyInterns: mergeInterns(base.legacyInterns, mine.legacyInterns, theirs.legacyInterns),
  };
}

/**
 * Whether two computers' other records say the same, in whatever order their entries were added. Taking the order for a
 * difference made two computers save over each other without end.
 */
export function sameOther(a: OtherRecords, b: OtherRecords): boolean {
  return same(a, b);
}
