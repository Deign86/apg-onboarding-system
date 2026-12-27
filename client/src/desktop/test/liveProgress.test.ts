import { afterEach, describe, expect, it } from 'vitest';
import {
  docId,
  type LiveDoc,
  mergeOther,
  Outbox,
  type OtherRecords,
  readDoc,
  sameOther,
  sameTask,
  savedBy,
} from '../../progress/services/live.ts';
import {
  clearRecentEdits,
  editLabel,
  noteRemoteEdits,
  recentEdits,
  SHOW_MS,
} from '../../progress/services/recentEdits.ts';
import {
  applyRemoteTasks,
  incrementTaskCountAtomic,
  loadInternDirectory,
  onRecordsChanged,
  onRowChanged,
  patchTaskRow,
  queryTasksByDate,
  queryTasksByMonth,
  type RowChange,
  upsertTaskRow,
  deleteTaskRow,
} from '../../progress/services/storage.ts';
import type { InternProfile, TaskRecord } from '../../progress/types/index.ts';

// APG Daily Progress in the desktop app saves each task on its own, so every computer shows the others' changes as they
// are made (progress/services/live.ts, liveSync.ts). These are the parts that do not need Firebase: what a change here
// saves, what a save from elsewhere does to this page's tasks, and how two computers' other records come together.

const task = (over: Partial<TaskRecord> = {}): TaskRecord => ({
  id: 'task-1',
  year: 2026,
  month: 12,
  day: 21,
  date: '2026-12-21',
  assignedPerson: 'ANA',
  employeeNo: '151',
  task: 'Posting',
  time: '',
  inquiriesCount: 0,
  listingsCount: 2,
  status: 'In progress',
  ...over,
});

const memory = () => {
  let text: string | null = null;
  return { read: () => text, write: (next: string | null) => (text = next), peek: () => text };
};

const doc = (data: Record<string, unknown>, id = 'task-1'): LiveDoc => ({ id, data: { id, ...data }, at: { seconds: 1, nanoseconds: 0 } });

describe('a change made here, waiting to be saved', () => {
  it('saves every field the first time a task is saved on its own, then only the fields that changed', () => {
    const box = new Outbox(memory());
    const t = task({ status: 'Completed' });
    box.add({ id: t.id, fields: ['status'] }, t, false);
    let { writes, done } = box.take(() => t);
    expect(writes).toEqual([{ id: 'task-1', whole: true, fields: expect.objectContaining({ status: 'Completed', task: 'Posting', employeeNo: '151', details: null }), counts: {} }]);
    done();
    expect(box.size).toBe(0);

    const later = { ...t, time: '9 AM - 5 PM' };
    box.add({ id: t.id, fields: ['time'] }, later, true);
    ({ writes } = box.take(() => later));
    expect(writes).toEqual([{ id: 'task-1', fields: { time: '9 AM - 5 PM' }, counts: {} }]);
  });

  it('saves a count raised or lowered by the buttons as a difference, so two people’s clicks add up', () => {
    const box = new Outbox(memory());
    const t = task({ listingsCount: 4 });
    box.add({ id: t.id, counts: { listingsCount: 1 } }, t, true);
    box.add({ id: t.id, counts: { listingsCount: 1 } }, t, true);
    box.add({ id: t.id, counts: { inquiriesCount: -1 } }, t, true);
    expect(box.take(() => t).writes).toEqual([{ id: 'task-1', fields: {}, counts: { listingsCount: 2, inquiriesCount: -1 } }]);
  });

  it('saves a count typed in as it is', () => {
    const box = new Outbox(memory());
    const t = task({ listingsCount: 7 });
    box.add({ id: t.id, counts: { listingsCount: 1 } }, t, true);
    box.add({ id: t.id, fields: ['listingsCount'] }, t, true);
    expect(box.take(() => t).writes).toEqual([{ id: 'task-1', fields: { listingsCount: 7 }, counts: {} }]);
  });

  it('saves a removed task as removed, and a new task with every field', () => {
    const box = new Outbox(memory());
    box.add({ id: 'gone', removed: true }, undefined, true);
    const added = task({ id: 'new' });
    box.add({ id: 'new', added: true }, added, false);
    expect(box.take((id) => (id === 'new' ? added : undefined)).writes).toEqual([
      { id: 'gone', removed: true, fields: {}, counts: {} },
      { id: 'new', whole: true, fields: expect.objectContaining({ assignedPerson: 'ANA' }), counts: {} },
    ]);
  });

  it('saves what a removed task said, and a task put back whole, whatever is heard of its removal meanwhile', () => {
    const box = new Outbox(memory());
    const was = task({ task: 'Called the owner', listingsCount: 3 });
    box.add({ id: was.id, removed: true, was }, undefined, true);
    const removal = box.take(() => undefined);
    expect(removal.writes).toEqual([{ id: was.id, removed: true, fields: expect.objectContaining({ task: 'Called the owner', listingsCount: 3 }), counts: {} }]);
    const at = (seconds: number) => ({ seconds, nanoseconds: 0 });
    expect(box.undid(was.id, null)).toBe(false);

    box.add({ id: was.id, added: true }, was, true, null);
    removal.done();
    // Its own removal, with no time yet and then with one. A later one is another person's.
    expect([box.undid(was.id, null), box.undid(was.id, at(5)), box.undid(was.id, at(5)), box.undid(was.id, at(6))]).toEqual([true, true, true, false]);
    const undo = box.take(() => was);
    expect(undo.writes).toEqual([{ id: was.id, whole: true, fields: expect.objectContaining({ task: 'Called the owner', listingsCount: 3 }), counts: {} }]);
    undo.done();
    expect(box.size).toBe(0);
  });

  it('keeps a change made while saving for the next save, and only that', () => {
    const box = new Outbox(memory());
    const t = task();
    box.add({ id: t.id, fields: ['task'] }, t, true);
    const { done } = box.take(() => t);
    box.add({ id: t.id, fields: ['time'] }, t, true);
    done();
    expect(box.take(() => t).writes).toEqual([{ id: 'task-1', fields: { time: '' }, counts: {} }]);
  });

  it('keeps what was not saved when the page closes, and puts it back the next time', () => {
    const kept = memory();
    const box = new Outbox(kept);
    const mine = task({ status: 'Completed', listingsCount: 3 });
    box.add({ id: mine.id, fields: ['status'] }, mine, true);
    box.add({ id: mine.id, counts: { listingsCount: 1 } }, mine, true);
    box.persistNow();
    expect(kept.peek()).not.toBeNull();

    // Reopened: another computer raised the count to 5 meanwhile.
    const reopened = new Outbox(kept);
    const saved = task({ listingsCount: 5 });
    expect(reopened.restore(() => saved)).toEqual({ put: [{ ...saved, status: 'Completed', listingsCount: 6 }], removed: [] });
  });

  it('forgets a change to a task removed on another computer', () => {
    const box = new Outbox(memory());
    box.add({ id: 'task-1', fields: ['task'] }, task(), true);
    box.drop('task-1');
    expect(box.size).toBe(0);
  });
});

describe('a task saved on another computer', () => {
  it('replaces this page’s task, or lays the fields it saved over it', () => {
    const mine = task();
    expect(readDoc(doc({ ...task({ status: 'Completed' }) }), undefined)).toEqual({ put: task({ status: 'Completed' }) });
    expect(readDoc(doc({ time: '1 PM - 5 PM' }), mine)).toEqual({ put: { ...mine, time: '1 PM - 5 PM' } });
  });

  it('takes a field saved as empty as gone', () => {
    const mine = task({ details: ['[x] 12 Main St'] });
    const read = readDoc(doc({ details: null, employeeNo: null }), mine);
    expect(read).toEqual({ put: { ...task(), employeeNo: undefined, details: undefined } });
    expect(read && 'put' in read && 'details' in read.put).toBe(false);
  });

  it('removes it when it was removed there, and ignores what makes no whole task', () => {
    expect(readDoc(doc({ removed: true }), task())).toEqual({ removed: true });
    expect(readDoc(doc({ status: 'Done?' }), task())).toBeNull();
    expect(readDoc(doc({ time: '9 AM' }), undefined)).toBeNull();
  });

  it('keeps the fields changed here and not saved yet, and raises the saved count by this page’s clicks', () => {
    const box = new Outbox(memory());
    const mine = task({ status: 'Blocked', listingsCount: 3 });
    box.add({ id: mine.id, fields: ['status'] }, mine, true);
    box.add({ id: mine.id, counts: { listingsCount: 1 } }, mine, true);
    const saved = task({ status: 'Completed', time: '8 AM', listingsCount: 10 });
    expect(box.keepMine(saved, mine)).toEqual({ ...saved, status: 'Blocked', listingsCount: 11 });
  });
});

describe("the tasks' ids in Firebase", () => {
  it('keeps an ordinary id, and makes one Firestore would refuse safe', () => {
    expect(docId('task-1734700000000-import12-ab3cd')).toBe('task-1734700000000-import12-ab3cd');
    expect(docId('a/b')).toBe('~a%2Fb');
    expect(docId('..')).toBe('~%2E%2E');
    expect(docId('__id__')).toBe('~__id__');
  });
});

describe('the other records, changed on two computers', () => {
  const intern = (employee_no: string, display_name: string, status: InternProfile['status'] = 'Active'): InternProfile => ({
    employee_no,
    full_name: display_name,
    display_name,
    role: '',
    status,
  });
  const records = (over: Partial<OtherRecords> = {}): OtherRecords => ({
    internDirectory: [intern('151', 'ANA'), intern('152', 'BEN')],
    employeeNumbers: {},
    schoolReportEdits: { '151::w1': 'Week one' },
    internTurnovers: {},
    historicalAliases: {},
    legacyInterns: [],
    ...over,
  });

  it('keeps each one’s change, and this computer’s where both changed the same thing', () => {
    const base = records();
    const mine = records({
      internDirectory: [intern('151', 'ANA', 'Completed'), intern('152', 'BEN')],
      schoolReportEdits: { '151::w1': 'Week one, mine', '151::w2': 'Week two' },
    });
    const theirs = records({
      internDirectory: [intern('151', 'ANA'), intern('152', 'BENJIE'), intern('153', 'CARLA')],
      schoolReportEdits: { '151::w1': 'Week one, theirs', '152::w1': 'Ben, week one' },
    });
    const merged = mergeOther(base, mine, theirs);
    expect(merged.internDirectory).toEqual([intern('151', 'ANA', 'Completed'), intern('152', 'BENJIE'), intern('153', 'CARLA')]);
    expect(merged.schoolReportEdits).toEqual({ '151::w1': 'Week one, mine', '151::w2': 'Week two', '152::w1': 'Ben, week one' });
  });

  it('are the same in whatever order the entries were added, and not when one says something else', () => {
    const one = records({ schoolReportEdits: { a: 'A', b: 'B' } });
    expect(sameOther(one, records({ schoolReportEdits: { b: 'B', a: 'A' } }))).toBe(true);
    expect(sameOther(one, records({ schoolReportEdits: { b: 'B', a: 'other' } }))).toBe(false);
    expect(sameOther(one, records({ schoolReportEdits: { a: 'A' } }))).toBe(false);
    // The interns are a list: their order is what the page shows.
    expect(sameOther(one, { ...one, internDirectory: [...one.internDirectory!].reverse() })).toBe(false);
  });

  it('removes what one removed and the other left as it was', () => {
    const base = records();
    const mine = records({ schoolReportEdits: {} });
    const theirs = records({ internDirectory: [intern('151', 'ANA')] });
    const merged = mergeOther(base, mine, theirs);
    expect(merged.schoolReportEdits).toEqual({});
    expect(merged.internDirectory).toEqual([intern('151', 'ANA')]);
  });
});

describe("the page's tasks tell what changed here", () => {
  it('names the fields a change touched, a count clicked as a difference, a new task and a removed one', () => {
    const changes: RowChange[] = [];
    const stop = onRowChanged((change) => changes.push(change));
    upsertTaskRow(task({ id: 'row-a' }), 0);
    patchTaskRow('row-a', { status: 'Completed', time: '9 AM' }, 0);
    patchTaskRow('row-a', { status: 'Completed' }, 0);
    incrementTaskCountAtomic('row-a', 'listingsCount', 1, 0);
    incrementTaskCountAtomic('row-a', 'inquiriesCount', -1, 0);
    deleteTaskRow('row-a', 0);
    stop();
    expect(changes).toEqual([
      { id: 'row-a', added: true },
      { id: 'row-a', fields: ['time', 'status'] },
      { id: 'row-a', counts: { listingsCount: 1 } },
      { id: 'row-a', removed: true, was: expect.objectContaining({ id: 'row-a', status: 'Completed', listingsCount: 3 }) },
    ]);
  });

  it('says nothing of tasks brought in from another computer', () => {
    const changes: RowChange[] = [];
    const stop = onRowChanged((change) => changes.push(change));
    applyRemoteTasks([task({ id: 'row-b' })], []);
    applyRemoteTasks([], ['row-b']);
    stop();
    expect(changes).toEqual([]);
  });
});

describe('who changed a task on another computer', () => {
  afterEach(() => clearRecentEdits());

  it('compares tasks as they show, the checklist as written', () => {
    expect(sameTask(task({ details: ['12 Main St', '4 Oak Ave'] }), task({ details: ['12 Main St', '4 Oak Ave'] }))).toBe(true);
    expect(sameTask(task(), task({ time: '9 AM' }))).toBe(false);
    expect(sameTask(task({ details: ['12 Main St'] }), task({ details: ['12 Main St', '4 Oak Ave'] }))).toBe(false);
  });

  it('names who saved it, or another computer when the save names nobody', () => {
    expect(savedBy(doc({ by: ' Ben (HR) ' }))).toBe('Ben (HR)');
    expect(savedBy(doc({ by: '' }))).toBe('Another computer');
    expect(savedBy(doc({}))).toBe('Another computer');
  });

  it('keeps each row a while, flashes it again on each change, and stays "added" while it is filled in', () => {
    noteRemoteEdits([{ id: 'row-a', by: 'Ben (HR)', added: true }], 1_000);
    const first = recentEdits().get('row-a');
    expect(first).toMatchObject({ by: 'Ben (HR)', at: 1_000, added: true });
    noteRemoteEdits([{ id: 'row-a', by: 'Ana (HR)' }], 31_000);
    const second = recentEdits().get('row-a');
    expect(second).toMatchObject({ by: 'Ana (HR)', at: 31_000, added: true });
    expect(second!.seq).toBeGreaterThan(first!.seq);
    // Another change, long after: the first row is forgotten, the new one kept.
    noteRemoteEdits([{ id: 'row-b', by: 'Ben (HR)' }], 31_000 + SHOW_MS);
    expect([...recentEdits().keys()]).toEqual(['row-b']);
    clearRecentEdits();
    expect(recentEdits().size).toBe(0);
  });

  it('says who and when, in words', () => {
    const edit = { by: 'Ben (HR)', at: 0, seq: 1, added: false };
    expect(editLabel(edit, 59_000)).toBe('Ben (HR) · just now');
    expect(editLabel(edit, 61_000)).toBe('Ben (HR) · 1 min ago');
    expect(editLabel({ ...edit, added: true }, 0)).toBe('Ben (HR) added this · just now');
  });
});

describe("a day's tasks keep their order", () => {
  it('keeps a changed task in its place, whether it changed here or on another computer', () => {
    // A changed task used to move to the end of its month and day, so every open page's rows reshuffled whenever anyone
    // saved one, this page's own saves coming back from Firebase included.
    const on4th = { year: 2031, month: 3, day: 4, date: '2031-03-04' };
    const ids = ['order-a', 'order-b', 'order-c'];
    ids.forEach((id) => upsertTaskRow(task({ ...on4th, id, task: id }), 0));
    const order = () => queryTasksByMonth(2031, 3).map((t) => t.id);
    expect(order()).toEqual(ids);

    patchTaskRow('order-a', { status: 'Completed' }, 0);
    upsertTaskRow(task({ ...on4th, id: 'order-b', task: 'order-b', time: '9 AM' }), 0);
    applyRemoteTasks([task({ ...on4th, id: 'order-a', task: 'order-a', status: 'Blocked' })], []);
    applyRemoteTasks([task({ ...on4th, id: 'order-c', task: 'order-c', listingsCount: 7 })], []);
    expect(order()).toEqual(ids);
    expect(queryTasksByDate('2031-03-04').map((t) => t.id)).toEqual(ids);

    // Moved to another day, it is found on that day instead.
    patchTaskRow('order-b', { day: 5, date: '2031-03-05' }, 0);
    expect(queryTasksByDate('2031-03-05').map((t) => t.id)).toEqual(['order-b']);
    expect(queryTasksByDate('2031-03-04').map((t) => t.id)).toEqual(['order-a', 'order-c']);
    ids.forEach((id) => deleteTaskRow(id, 0));
  });
});

describe('reading the records is no change to them', () => {
  it('reads an empty intern list again and again without asking for a save', () => {
    // An empty list used to note its one-time move again on every read, and each read asked for a save: the page saved
    // every 2.5 seconds, and a read while the screen drew updated the save status mid-render.
    const kept = new Map<string, string>();
    const localStorage = {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
      key: (i: number) => [...kept.keys()][i] ?? null,
      get length() {
        return kept.size;
      },
    };
    const global = globalThis as { window?: unknown };
    global.window = { localStorage };
    try {
      loadInternDirectory();
      expect(kept.get('apg_dpr_intern_directory_v1')).toBe('[]');
      let told = 0;
      const stop = onRecordsChanged(() => told++);
      loadInternDirectory();
      loadInternDirectory();
      stop();
      expect(told).toBe(0);
    } finally {
      delete global.window;
    }
  });
});
