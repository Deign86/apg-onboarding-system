import { describe, expect, it } from 'vitest';
import {
  DAY_VIEW_KEY,
  displayName,
  groupByPerson,
  groupCount,
  groupId,
  isListedGroup,
  joinNames,
  loadDayView,
  matchesFilter,
  matchesSearch,
  progressFlag,
  progressMeta,
  saveDayView,
  stepTarget,
  swapChoices,
  tally,
  totalTarget,
} from '../../progress/utils/dayReport.ts';
import type { TaskRecord, TaskStatus } from '../../progress/types/index.ts';

// APG Daily Progress's Daily Report shows a day one intern at a time or as the whole grouped sheet. These check the
// arithmetic both views share: the groups, the figures, the search and filter, and where the counters write.

let n = 0;
const task = (person: string, text: string, extra: Partial<TaskRecord> = {}): TaskRecord => ({
  id: `t${++n}`,
  year: 2026,
  month: 12,
  day: 21,
  date: '2026-12-21',
  assignedPerson: person,
  task: text,
  time: '',
  listingsCount: 0,
  inquiriesCount: 0,
  status: 'Completed',
  details: [],
  ...extra,
});

const status = (s: TaskStatus) => ({ status: s });

describe('groupByPerson', () => {
  it('groups each intern on each day and puts the task that holds the counts first', () => {
    const tasks = [
      task('bea ', 'Checked attendance'),
      task('BEA', 'Look for listing and inquiries'),
      task('CARLO', 'Replied to inquiries'),
      task('BEA', 'Posting', { day: 22, date: '2026-12-22' }),
    ];
    const groups = groupByPerson(tasks);
    expect(groups.map((g) => `${g.day} ${g.person} ${g.tasks.length}`)).toEqual(['21 BEA 2', '21 CARLO 1', '22 BEA 1']);
    expect(groups[0].tasks[0].task).toBe('Look for listing and inquiries');
  });

  it('prefers a task that already has counts over a plain one', () => {
    const [group] = groupByPerson([task('PIA', 'Cleaned the boardroom'), task('PIA', 'Shot a video', { listingsCount: 2 })]);
    expect(group.tasks[0].task).toBe('Shot a video');
  });
});

describe('tally and labels', () => {
  const t = tally([
    task('BEA', 'a', { ...status('Completed'), listingsCount: 3 }),
    task('BEA', 'b', { ...status('In progress'), inquiriesCount: 2 }),
    task('BEA', 'c', status('Blocked')),
    task('BEA', 'd', { status: undefined as unknown as TaskStatus }),
  ]);

  it('counts statuses (a record with none is in progress) and adds up the counts', () => {
    expect(t).toEqual({ total: 4, done: 1, inProgress: 2, blocked: 1, listings: 3, inquiries: 2 });
  });

  it('says how far along an intern is and flags blocked before in progress', () => {
    expect(progressMeta(t)).toBe('1 of 4 done');
    expect(progressMeta(tally([task('A', 'x')]))).toBe('1 task · done');
    expect(progressMeta(tally([task('A', 'x'), task('A', 'y')]))).toBe('2 tasks · all done');
    expect(progressFlag(t)).toEqual({ text: '1 blocked', tone: 'blocked' });
    expect(progressFlag(tally([task('A', 'x', status('In progress'))]))).toEqual({ text: '1 in progress', tone: 'prog' });
    expect(progressFlag(tally([task('A', 'x')]))).toBeNull();
  });

  it('writes names as people read them', () => {
    expect(displayName('BEA')).toBe('Bea');
    expect(displayName("MA'AM JEAN")).toBe("Ma'am Jean");
    expect(displayName('JM')).toBe('JM');
    expect(joinNames(['Bea'])).toBe('Bea');
    expect(joinNames(['Bea', 'Carlo', 'Denise'])).toBe('Bea, Carlo and Denise');
  });
});

describe('search and filter', () => {
  const posting = task('DENISE', 'Posting', { time: '11:00 AM', details: ['[x] Quezon City, 70 sqm'], status: 'Blocked' });

  it('finds a name, a task, a time or a checklist line', () => {
    for (const q of ['denise', 'post', '11:00', 'quezon', '  ']) expect(matchesSearch(posting, q)).toBe(true);
    expect(matchesSearch(posting, 'carlo')).toBe(false);
  });

  it('keeps every status under All and only the one chosen otherwise', () => {
    expect(matchesFilter(posting, 'all')).toBe(true);
    expect(matchesFilter(posting, 'Blocked')).toBe(true);
    expect(matchesFilter(posting, 'In progress')).toBe(false);
  });
});

describe('the listings and inquiries counters', () => {
  it('show the whole day and add one on the task that holds the counts', () => {
    const [group] = groupByPerson([task('BEA', 'Look for listings', { listingsCount: 1 }), task('BEA', 'Posting', { listingsCount: 2 })]);
    expect(groupCount(group, 'listingsCount')).toBe(3);
    expect(stepTarget(group, 'listingsCount', 1)).toBe(group.tasks[0].id);
  });

  it('take one off the first task that has any, and nothing when none has', () => {
    const [group] = groupByPerson([task('BEA', 'Look for listings'), task('BEA', 'Posting', { inquiriesCount: 2 })]);
    expect(stepTarget(group, 'inquiriesCount', -1)).toBe(group.tasks[1].id);
    expect(stepTarget(group, 'listingsCount', -1)).toBeNull();
  });

  it('take a typed total on the task that holds the counts, less what the other tasks hold', () => {
    const [group] = groupByPerson([task('BEA', 'Look for listings'), task('BEA', 'Posting', { listingsCount: 2 })]);
    expect(totalTarget(group, 'listingsCount', 5)).toEqual({ id: group.tasks[0].id, value: 3 });
    expect(totalTarget(group, 'listingsCount', 1)).toEqual({ id: group.tasks[0].id, value: 0 });
    expect(totalTarget(group, 'listingsCount', Number.NaN)).toEqual({ id: group.tasks[0].id, value: 0 });
  });
});

describe('the remembered view', () => {
  it('starts on One intern, then keeps what this computer chose last', () => {
    const saved = new Map<string, string>();
    const store = { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v) };
    expect(loadDayView(store)).toBe('one');
    saveDayView('all', store);
    expect(saved.get(DAY_VIEW_KEY)).toBe('all');
    expect(loadDayView(store)).toBe('all');
    expect(loadDayView(null)).toBe('one');
  });
});

describe('who a group is', () => {
  it('is the employee number when a task has one, so a rename keeps them; else the name', () => {
    const [withNo] = groupByPerson([task('PIA', 'Posting'), task('PIA', 'Look for listings', { employeeNo: ' 904 ' })]);
    const [byName] = groupByPerson([task('GUEST', 'Posting')]);
    expect(groupId(withNo)).toBe('emp:904');
    expect(groupId(byName)).toBe('name:GUEST');
  });
});

describe('changing a day to another intern', () => {
  it("is for an intern the list names (their name follows the list); a typed name is renamed", () => {
    const listed = new Set(['104', '105']);
    const [andrea] = groupByPerson([task('ANDREA', 'Look for listings', { employeeNo: ' 104 ' })]);
    const [guest] = groupByPerson([task('GUEST', 'Posting')]);
    const [gone] = groupByPerson([task('OLD', 'Posting', { employeeNo: '77' })]);
    expect(isListedGroup(andrea, listed)).toBe(true);
    expect(isListedGroup(guest, listed)).toBe(false);
    expect(isListedGroup(gone, listed)).toBe(false);
  });

  it('offers the active interns not on that day yet', () => {
    const groups = groupByPerson([
      task('ANDREA', 'Look for listings'),
      task('CARLO', 'Look for listings'),
      task('JOSE', 'Posting', { day: 22, date: '2026-12-22' }),
    ]);
    const andrea = groups[0];
    expect(swapChoices(andrea, groups, ['ANDREA', 'CARLO', 'JOSE', 'MARIA'])).toEqual(['JOSE', 'MARIA']);
    expect(swapChoices(andrea, groups, ['ANDREA', 'CARLO'])).toEqual([]);
  });
});
