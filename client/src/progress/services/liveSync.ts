/**
 * The records kept live (live.ts): each task saved on its own a moment after it changes, every other computer's saves
 * brought in as they come, and the records as a whole saved only when the other records change (interns, school report
 * edits, turnovers) and now and then, so a computer that opens them reads few tasks on top. Nothing asks whose changes
 * to keep: two computers' changes to different tasks, or to different fields of one task, are both kept, and where both
 * changed the same field the later one stays.
 *
 * sync.ts opens this instead of saving the records whole when the backend has live tasks and their rule is there.
 */
import { ConflictError, type LiveTasks, type SavedRecords } from './backend';
import {
  compareMarks,
  latest,
  type LiveDoc,
  mergeOther,
  Outbox,
  type OtherRecords,
  otherOf,
  readDoc,
  sameOther,
  sameTask,
  savedBy,
} from './live';
import { clearRecentEdits, noteRemoteEdits } from './recentEdits';
import {
  applyRemoteTasks,
  type DprModuleBackup,
  exportModuleBackup,
  getTaskById,
  type LiveMark,
  notifyRemoteChanges,
  onRecordsChanged,
  onRowChanged,
  openRecords,
} from './storage';
import type { TaskRecord } from '../types';

/** How long after a change its task is saved. */
const TASK_DELAY_MS = 700;
/** How long after a change to the other records they are saved. */
const OTHER_DELAY_MS = 2500;
/** How many tasks saved on their own a computer may read on top when it opens before it saves the records whole. */
const FOLD_AT = 300;

const OUTBOX_KEY = 'apg-progress-live-outbox';
const UNSAVED_KEY = 'apg-progress-live-unsaved';

export type LiveSaveState = { kind: 'saved'; at?: string } | { kind: 'waiting' } | { kind: 'saving' } | { kind: 'failed'; error: string };

export interface LiveHost {
  live: LiveTasks;
  read(): Promise<SavedRecords>;
  write(backup: DprModuleBackup, baseVersion: number, overwrite: boolean): Promise<number>;
  readBackup(value: unknown): DprModuleBackup;
  /** The save state to show. */
  saveState(state: LiveSaveState): void;
  /** The records' version, kept for the next time they open. */
  version(version: number): void;
}

export interface LiveSession {
  saveNow(): Promise<void>;
  hasUnsavedChanges(): boolean;
  stop(): void;
}

const store = (key: string) => ({
  read: () => {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  write: (text: string | null) => {
    try {
      if (text === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, text);
    } catch {
      // A full store only loses what would have been saved after the page closed.
    }
  },
});

const savedAtNow = (): string => new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const message = (error: unknown): string => (error instanceof Error ? error.message : 'Something went wrong.');
const taskIdOf = (doc: LiveDoc): string => (typeof doc.data.id === 'string' ? doc.data.id : doc.id);

/**
 * Opens the records live from `records`, as read. Answers null when the tasks saved one by one may not be read (no rule
 * for them yet): the records are then saved whole, as before. Throws when they could not be read.
 */
export async function openLive(host: LiveHost, records: SavedRecords): Promise<LiveSession | null> {
  const outbox = new Outbox(store(OUTBOX_KEY));
  const unsaved = store(UNSAVED_KEY);
  /** Every task saved on its own read since `listenMark`, by task. */
  let docs = new Map<string, LiveDoc>();
  /** Tasks this computer saved on its own, so their next save need not give every field. */
  const written = new Set<string>();
  let opened = false;
  let stopListening: (() => void) | null = null;
  let listenMark: LiveMark | null = null;

  let version = records.version;
  let seenVersion = records.version;
  let lastOther: OtherRecords;

  let taskTimer: ReturnType<typeof setTimeout> | null = null;
  let flushing: Promise<void> | null = null;
  let flushAgain = false;
  let taskError: string | null = null;

  let otherTimer: ReturnType<typeof setTimeout> | null = null;
  let otherDirty = false;
  let otherError: string | null = null;
  /** Saves and readings of the records as a whole, one at a time. */
  let wholeQueue: Promise<unknown> = Promise.resolve();
  let wholeBusy = false;
  let stopped = false;

  let shown = '';
  const showState = (): void => {
    let next: LiveSaveState;
    if (taskError || otherError) next = { kind: 'failed', error: (taskError ?? otherError)! };
    else if (flushing || wholeBusy) next = { kind: 'saving' };
    else if (outbox.size > 0 || otherDirty || taskTimer) next = { kind: 'waiting' };
    else next = { kind: 'saved', at: savedAtNow() };
    // Thousands of changes at once (an import) tell the page once.
    const key = JSON.stringify(next);
    if (key === shown) return;
    shown = key;
    host.saveState(next);
  };

  /**
   * Lays these saved tasks over this page's, keeping this page's changes not saved yet. Says whether any came in, and
   * which tasks another computer added or changed so it shows: not this page's own saves coming back, which have no
   * time yet (`at`) or change nothing here.
   */
  const overlay = (list: LiveDoc[]): { applied: boolean; edits: { id: string; by: string; added: boolean }[] } => {
    const put: TaskRecord[] = [];
    const removed: string[] = [];
    const edits: { id: string; by: string; added: boolean }[] = [];
    for (const doc of list) {
      const id = taskIdOf(doc);
      const mine = getTaskById(id);
      const read = readDoc(doc, mine);
      if (!read) continue;
      if ('removed' in read) {
        outbox.drop(id);
        if (mine) removed.push(id);
      } else {
        const task = outbox.keepMine(read.put, mine);
        put.push(task);
        if (doc.at && (!mine || !sameTask(mine, task))) edits.push({ id, by: savedBy(doc), added: !mine });
      }
    }
    if (!put.length && !removed.length) return { applied: false, edits };
    applyRemoteTasks(put, removed);
    return { applied: true, edits };
  };

  const received = (list: LiveDoc[]): void => {
    for (const doc of list) docs.set(taskIdOf(doc), doc);
    if (!opened) return;
    const { applied, edits } = overlay(list);
    noteRemoteEdits(edits);
    if (applied) notifyRemoteChanges();
  };

  const listen = async (mark: LiveMark | null): Promise<void> => {
    stopListening?.();
    docs = new Map();
    listenMark = mark;
    stopListening = await host.live.listen(mark, received, (error) => {
      taskError = `Changes from other computers stopped coming in: ${message(error)}`;
      showState();
    });
  };

  // ---- Opening ----

  const backup = host.readBackup(records.backup);
  try {
    await listen(backup.data.liveMark ?? null);
  } catch {
    // Refused (no rule for them yet) or no answer: this time the records are saved whole, as before.
    return null;
  }

  lastOther = otherOf(backup.data);
  const kept = readUnsaved();
  let data = backup.data;
  if (kept) data = { ...data, ...mergeOther(kept.base, kept.mine, lastOther) };
  openRecords({ ...backup, data }, false);
  overlay([...docs.values()]);
  clearRecentEdits();
  const restored = outbox.restore(getTaskById);
  applyRemoteTasks(restored.put, restored.removed);
  opened = true;
  host.version(version);

  const stopRows = onRowChanged((change) => {
    outbox.add(change, getTaskById(change.id), docs.has(change.id) || written.has(change.id));
    scheduleTasks();
  });
  const stopRecords = onRecordsChanged(() => scheduleOther());
  const keepOnClose = () => outbox.persistNow();
  window.addEventListener('pagehide', keepOnClose);
  const stopVersion = host.live.watchVersion((next) => {
    seenVersion = next;
    if (next !== version && !wholeBusy) void enqueueWhole(reloadWhole);
  });

  if (outbox.size) scheduleTasks();
  if (kept) {
    otherDirty = true;
    scheduleOther();
  } else if (countSinceMark() >= FOLD_AT) {
    void enqueueWhole(() => saveWhole(true));
  }
  showState();

  // ---- Tasks, each on its own ----

  function scheduleTasks(): void {
    taskError = null;
    if (taskTimer) clearTimeout(taskTimer);
    taskTimer = setTimeout(() => {
      taskTimer = null;
      void flushTasks();
    }, TASK_DELAY_MS);
    showState();
  }

  async function flushTasks(): Promise<void> {
    if (flushing) {
      flushAgain = true;
      return flushing;
    }
    const { writes, done } = outbox.take(getTaskById);
    if (!writes.length) {
      done();
      showState();
      return;
    }
    flushing = (async () => {
      showState();
      try {
        await host.live.write(writes);
        writes.forEach((w) => (w.removed ? written.delete(w.id) : written.add(w.id)));
        done();
        taskError = null;
      } catch (error) {
        taskError = message(error);
      }
    })();
    try {
      await flushing;
    } finally {
      flushing = null;
    }
    if (flushAgain && !stopped) {
      flushAgain = false;
      await flushTasks();
      return;
    }
    showState();
  }

  // ---- The records as a whole ----

  function countSinceMark(): number {
    return [...docs.values()].filter((d) => d.at).length;
  }

  function readUnsaved(): { base: OtherRecords; mine: OtherRecords } | null {
    try {
      const raw = unsaved.read();
      const parsed = raw ? (JSON.parse(raw) as { base?: OtherRecords; mine?: OtherRecords }) : null;
      return parsed?.base && parsed.mine ? { base: parsed.base, mine: parsed.mine } : null;
    } catch {
      return null;
    }
  }

  function scheduleOther(): void {
    if (otherTimer) clearTimeout(otherTimer);
    otherTimer = setTimeout(() => {
      otherTimer = null;
      void enqueueWhole(() => saveWhole(false));
    }, OTHER_DELAY_MS);
  }

  function enqueueWhole(job: () => Promise<void>): Promise<void> {
    const next = wholeQueue.then(async () => {
      if (stopped) return;
      wholeBusy = true;
      try {
        await job();
      } finally {
        wholeBusy = false;
      }
      // Another computer saved them while this one was busy.
      if (seenVersion !== version && !stopped) await reloadWhole();
      showState();
    });
    wholeQueue = next.catch(() => undefined);
    return next;
  }

  /**
   * Saves the records as a whole when the other records changed here (or, with `fold`, anyway): every task as this page
   * has it, with the time of the last task saved on its own that it holds.
   */
  async function saveWhole(fold: boolean): Promise<void> {
    for (let tries = 0; tries < 3; tries++) {
      const whole = exportModuleBackup();
      const mine = otherOf(whole.data);
      otherDirty = !sameOther(mine, lastOther);
      if (!otherDirty && !fold) return;
      if (otherDirty) unsaved.write(JSON.stringify({ base: lastOther, mine }));
      const mark = latest([listenMark, ...[...docs.values()].map((d) => d.at)]);
      if (mark) whole.data.liveMark = mark;
      showState();
      try {
        version = await host.write(whole, version, false);
        host.version(version);
        lastOther = mine;
        otherDirty = false;
        otherError = null;
        unsaved.write(null);
        return;
      } catch (error) {
        if (!(error instanceof ConflictError)) {
          otherError = message(error);
          return;
        }
        // Saved elsewhere meanwhile: bring that in, with this page's changes on top, and save again.
        await reloadWhole();
      }
    }
  }

  /** The records as another computer saved them, with this page's changes not saved yet on top. */
  async function reloadWhole(): Promise<void> {
    let records: SavedRecords;
    try {
      records = await host.read();
    } catch (error) {
      otherError = message(error);
      return;
    }
    if (records.version === version) {
      seenVersion = version;
      return;
    }
    const theirs = host.readBackup(records.backup);
    const theirOther = otherOf(theirs.data);
    const mine = otherOf(exportModuleBackup().data);
    const merged = mergeOther(lastOther, mine, theirOther);
    const mark = theirs.data.liveMark ?? null;
    // Saved by a computer that read fewer tasks on top: read them again from its time.
    if (listenMark && (!mark || compareMarks(mark, listenMark) < 0)) {
      try {
        opened = false;
        await listen(mark);
      } catch (error) {
        otherError = message(error);
      } finally {
        opened = true;
      }
    }
    openRecords({ ...theirs, data: { ...theirs.data, ...merged } }, false);
    overlay([...docs.values()].filter((d) => !mark || !d.at || compareMarks(d.at, mark) > 0));
    const mineNow = outbox.restore(getTaskById);
    applyRemoteTasks(mineNow.put, mineNow.removed);
    version = records.version;
    seenVersion = Math.max(seenVersion, version);
    host.version(version);
    lastOther = theirOther;
    otherDirty = !sameOther(merged, theirOther);
    otherError = null;
    notifyRemoteChanges();
    if (otherDirty) scheduleOther();
  }

  return {
    async saveNow() {
      if (taskTimer) {
        clearTimeout(taskTimer);
        taskTimer = null;
      }
      if (otherTimer) {
        clearTimeout(otherTimer);
        otherTimer = null;
      }
      if (taskError?.startsWith('Changes from other computers')) {
        try {
          await listen(listenMark);
          taskError = null;
        } catch (error) {
          taskError = `Changes from other computers stopped coming in: ${message(error)}`;
        }
      }
      await flushTasks();
      await enqueueWhole(() => saveWhole(false));
      showState();
    },
    hasUnsavedChanges() {
      return outbox.size > 0 || otherDirty || Boolean(taskTimer) || Boolean(otherTimer);
    },
    stop() {
      stopped = true;
      clearRecentEdits();
      stopRows();
      stopRecords();
      stopVersion();
      stopListening?.();
      window.removeEventListener('pagehide', keepOnClose);
      outbox.persistNow();
      if (taskTimer) clearTimeout(taskTimer);
      if (otherTimer) clearTimeout(otherTimer);
    },
  };
}
