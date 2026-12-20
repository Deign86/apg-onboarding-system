import { describe, expect, it } from 'vitest';
import { docId, type LiveDoc, mergeOther, Outbox, type OtherRecords, readDoc } from '../../progress/services/live.ts';
import {
  applyRemoteTasks,
  incrementTaskCountAtomic,
  onRowChanged,
  patchTaskRow,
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

  it('keeps a change made while saving for the next save', () => {
    const box = new Outbox(memory());
    const t = task();
    box.add({ id: t.id, fields: ['task'] }, t, true);
    const { done } = box.take(() => t);
    box.add({ id: t.id, fields: ['time'] }, t, true);
    done();
    expect(box.take(() => t).writes).toEqual([{ id: 'task-1', fields: { task: 'Posting', time: '' }, counts: {} }]);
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
      { id: 'row-a', removed: true },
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
