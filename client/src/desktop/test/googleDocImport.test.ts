import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { readDocxBlocks } from '../../progress/utils/docxBlocks.ts';
import {
  assignDates,
  collectNames,
  lastImport,
  matchName,
  planImport,
  readCounts,
  readDateLine,
  readDays,
  readStatus,
  readTasks,
  type DatedDay,
} from '../../progress/utils/googleDocImport.ts';
import type { InternProfile, TaskRecord } from '../../progress/types/index.ts';

// APG Daily Progress imports the office's "Daily Progress Report" Google Doc (one tab per day) from its Word download.
// These build a small Word file shaped like that download: each tab a section, the person cell merged down over the
// rows under it, each bullet its own paragraph.

const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const run = (text: string, struck = false) =>
  `<w:r><w:rPr>${struck ? '<w:strike w:val="1"/>' : ''}</w:rPr><w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
const p = (text: string) => `<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs></w:pPr>${run(text)}</w:p>`;
const bullet = (text: string, level = 0, struck = false) =>
  `<w:p><w:pPr><w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="3"/></w:numPr></w:pPr>${run(text, struck)}</w:p>`;
const endOfTab = `<w:p><w:pPr><w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:pPr></w:p>`;

type Cell = string | { body: string; merge?: 'restart' | 'continue'; span?: number };
const tc = (cell: Cell) => {
  const { body, merge, span } = typeof cell === 'string' ? { body: cell } : cell;
  const props = `${span ? `<w:gridSpan w:val="${span}"/>` : ''}${merge === 'restart' ? '<w:vMerge w:val="restart"/>' : merge ? '<w:vMerge/>' : ''}`;
  return `<w:tc><w:tcPr>${props}</w:tcPr>${body || '<w:p/>'}</w:tc>`;
};
const table = (rows: Cell[][]) => `<w:tbl>${rows.map((row) => `<w:tr>${row.map(tc).join('')}</w:tr>`).join('')}</w:tbl>`;

const individual = (rows: Cell[][]) =>
  p('INDIVIDUAL TASKS') +
  table([[{ body: '', span: 4 }], [p('ASSIGNED PERSON'), p('TASKS'), p('TIME'), p('STATUS')], ...rows]);
const group = (rows: Cell[][]) =>
  p('GROUP TASKS') + table([[p('ASSIGNED PERSONS'), '', p('TASKS'), p('TIME'), p('STATUS')], ...rows]);

const tab = (date: string, body: string) =>
  p('Daily Progress Report') + p(date) + table([[p('REMINDERS')]]) + body + p('Prepared By:') + p('Ma’am Jean') + endOfTab;

const docx = (body: string) =>
  zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types/>'),
    'word/document.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="w"><w:body>${body}</w:body></w:document>`,
    ),
  });

const profile = (employee_no: string, full_name: string, display_name: string, status: 'Active' | 'Completed' = 'Active'): InternProfile => ({
  employee_no,
  full_name,
  display_name,
  role: 'Intern',
  status,
});
const directory = [
  profile('122', 'Christopher Joseph Aureo', 'CHRISTOPHER'),
  profile('131', 'Raphael Cruz', 'RAPHAEL'),
  profile('132', 'Narciso Reyes', 'NARCISO', 'Completed'),
  profile('114', 'Noeme P. Diola', 'NOEME'),
  profile('140', 'Ana Santos', 'ANA S.'),
  profile('103', 'Lorraine Isabel Cabigan', 'LORRAINE'),
  profile('150', 'Jose Ramos Jr.', 'JOSE'),
  profile('151', 'Andrea M. Villanueva', 'ANDREA'),
  profile('141', 'Ana Reyes', 'ANA R.'),
];

const TODAY = '2026-12-20';

const file = docx(
  // The template: dated like the first real day.
  tab('September 1, 2026', individual([[p(''), bullet(''), p(''), p('Not started')]])) +
    tab(
      'September 1, 2026',
      individual([
        [{ body: p('NOEME'), merge: 'restart' }, bullet('Look for listing and inquiries'), p('2 Listings, 1 Inquiry'), p('Completed')],
        [{ body: '', merge: 'continue' }, p('Postings') + bullet('Bulacan, 1264 Marilao', 0, true) + bullet('Taguig, 41 BGC'), p(''), p('In progress')],
        ['', bullet('Onboarded Sir Andreii and Ma’am Claire') + bullet('In APG Post-It app', 1), p('9:00 AM'), p('Not started')],
        [p('RAPH'), bullet('Edited the FB album'), p('1'), p('Completed')],
        [p('CHRISTOPHER (CJ)'), bullet('Fixed the strip lights'), p(''), p('Completed')],
      ]) + group([[p('NOEME, RAPH & NARCI'), '', bullet('Cleaned the office'), p('1 listing'), p('Completed')]]),
    ) +
    tab('September 2, 2026', individual([[p('NOEME'), bullet('Posting'), p('3 inquiries'), p('In progress')]])) +
    // Copied from September 2 without changing the date.
    tab('September 2, 2026', individual([[p('NOEME'), bullet('Follow-ups'), p(''), p('Completed')]])) +
    tab('October 13,, 2026', individual([[p('NOEME'), bullet('Calls'), p(''), p('Completed')]])) +
    tab('December 22, 2026', individual([[p('NOEME'), bullet('Not yet'), p(''), p('Not started')]])),
);

const days = () => readDays(readDocxBlocks(file));

describe('Daily Progress: reading the Word download of the Daily Progress Report Google Doc', () => {
  it('finds each tab with its date line and its task tables', () => {
    const found = days();
    expect(found.map((d) => d.stated)).toEqual(['2026-09-01', '2026-09-01', '2026-09-02', '2026-09-02', '2026-10-13', '2026-12-22']);
    expect(found[1].rows.map((r) => [r.person, r.group])).toEqual([
      ['NOEME', false],
      ['NOEME', false],
      ['NOEME', false],
      ['RAPH', false],
      ['CHRISTOPHER (CJ)', false],
      ['NOEME, RAPH & NARCI', true],
    ]);
  });

  it('makes each bullet a task, with the bullets under a heading or a deeper bullet as its checklist', () => {
    const rows = days()[1].rows;
    expect(rows[1].tasks).toEqual([{ text: 'Postings', details: ['[x] Bulacan, 1264 Marilao', 'Taguig, 41 BGC'] }]);
    expect(rows[2].tasks).toEqual([{ text: 'Onboarded Sir Andreii and Ma’am Claire', details: ['In APG Post-It app'] }]);
  });

  it('makes the struck-through bullets after a task its ticked checklist, and a plain bullet after them a new task', () => {
    const para = (text: string, struck = false) => ({ kind: 'p' as const, text, list: true, level: 0, endsSection: false, struck });
    expect(
      readTasks([para('Posting'), para('Pasig, 100 Pinagbuhatan', true), para('*Makati, 100 Valenzuela', true), para('Washed the dishes')]),
    ).toEqual([
      { text: 'Posting', details: ['[x] Pasig, 100 Pinagbuhatan', '[x] Makati, 100 Valenzuela'] },
      { text: 'Washed the dishes', details: [] },
    ]);
  });

  it('reads a date line however it is typed', () => {
    expect(readDateLine('October 13,, 2026')).toBe('2026-10-13');
    expect(readDateLine('NOVEMBER 23,2026')).toBe('2026-11-23');
    expect(readDateLine('December 11, 2026.')).toBe('2026-12-11');
    expect(readDateLine('Sept 9 2026')).toBe('2026-09-09');
    expect(readDateLine('February 30, 2026')).toBeNull();
    expect(readDateLine('Prepared By:')).toBeNull();
  });

  it('says why a file is not a Word file', () => {
    expect(() => readDocxBlocks(strToU8('Daily Progress Report'))).toThrow(/Microsoft Word \(\.docx\)/);
    expect(() => readDocxBlocks(zipSync({ 'a.txt': strToU8('x') }))).toThrow(/Microsoft Word \(\.docx\)/);
  });
});

describe('Daily Progress: the dates the Google Doc import gives each tab', () => {
  it('leaves out the template, takes a repeated date as the next weekday, and holds back a day after today', () => {
    const dated = assignDates(days(), TODAY);
    expect(dated.map((d) => [d.date, d.include, d.note?.kind ?? null])).toEqual([
      [null, false, 'template'],
      ['2026-09-01', true, null],
      ['2026-09-02', true, null],
      ['2026-09-03', true, 'repeat'],
      ['2026-10-13', true, null],
      ['2026-12-22', false, 'future'],
    ]);
    expect(dated[5].note).toEqual({ kind: 'future', after: '2026-10-13' });
  });

  it('skips the weekend when it guesses', () => {
    const thursday = { tab: 1, stated: '2026-12-10', statedText: '', rows: [] };
    const friday = { ...thursday, tab: 2, stated: '2026-12-11' };
    const copy = { ...friday, tab: 3 };
    expect(assignDates([thursday, friday, copy], TODAY).map((d) => d.date)).toEqual(['2026-12-10', '2026-12-11', '2026-12-14']);
  });

  const dated = (...stated: (string | null)[]) =>
    assignDates(stated.map((date, i) => ({ tab: i + 1, stated: date, statedText: date ?? '', rows: [] })), TODAY);

  it('lets a tab dated too late move no other day', () => {
    // The June 25 tab says June 29, as the real June 29 tab does too.
    const days = dated('2026-06-24', '2026-06-29', '2026-06-26', '2026-06-29', '2026-06-30');
    expect(days.map((d) => d.date)).toEqual(['2026-06-24', '2026-06-25', '2026-06-26', '2026-06-29', '2026-06-30']);
    expect(days.map((d) => d.note?.kind ?? null)).toEqual([null, 'out-of-order', null, null, null]);
  });

  it('leaves out a copied tab with no day free for it, and keeps the days after it', () => {
    const days = dated('2026-12-08', '2026-12-09', '2026-12-09', '2026-12-10');
    expect(days.map((d) => [d.date, d.include])).toEqual([['2026-12-08', true], ['2026-12-09', true], [null, false], ['2026-12-10', true]]);
    expect(days[2].note).toEqual({ kind: 'repeat', guessed: null });
  });
});

describe('Daily Progress: matching the Google Doc names to interns', () => {
  it('matches a first name, a name with a nickname, a remembered alias and a near spelling', () => {
    expect(matchName('NOEME', directory, {})).toMatchObject({ kind: 'exact', profile: { employee_no: '114' } });
    expect(matchName('CHRISTOPHER (CJ)', directory, {})).toMatchObject({ kind: 'exact', profile: { employee_no: '122' } });
    expect(matchName('CJ', directory, { CJ: '122' })).toMatchObject({ kind: 'alias', profile: { employee_no: '122' } });
    expect(matchName('RAPH', directory, {})).toMatchObject({ kind: 'close', profile: { employee_no: '131' } });
    expect(matchName('NARCI', directory, {})).toMatchObject({ kind: 'close', profile: { employee_no: '132' } });
    expect(matchName('LORAINNE', directory, {})).toMatchObject({ kind: 'close', profile: { employee_no: '103' } });
  });

  it('asks when a name fits two interns or none', () => {
    expect(matchName('ANA', directory, {})).toMatchObject({ kind: 'ambiguous' });
    expect(matchName('ANA', directory, {}).candidates.map((c) => c.employee_no)).toEqual(['140', '141']);
    expect(matchName('PARANG DI NAMAN', directory, {})).toMatchObject({ kind: 'none', candidates: [] });
    expect(matchName('KIM', directory, {})).toMatchObject({ kind: 'none' });
  });

  it('does not take a different name for a near one', () => {
    expect(matchName('JOSEPH', directory, {})).toMatchObject({ kind: 'none' });
    expect(matchName('ANDREI', directory, {})).toMatchObject({ kind: 'none' });
    expect(matchName('NOEMI', directory, {})).toMatchObject({ kind: 'none' });
  });

  it('lists each name once, with the ones to look at first', () => {
    const names = collectNames(assignDates(days(), TODAY), directory, {});
    expect(names.map((n) => [n.name, n.match.kind])).toEqual([
      ['RAPH', 'close'],
      ['NARCI', 'close'],
      ['NOEME', 'exact'],
      ['CHRISTOPHER (CJ)', 'exact'],
    ]);
  });
});

describe('Daily Progress: what the Google Doc import adds', () => {
  let id = 0;
  const makeId = () => `t${(id += 1)}`;
  const plan = (existing: TaskRecord[] = [], change?: (dated: DatedDay[]) => void, choices = {}) => {
    const dated = assignDates(days(), TODAY);
    change?.(dated);
    const names = collectNames(dated, directory, {});
    return planImport({ days: dated, choices, names, directory, existing, makeId });
  };

  it('adds a row per task with its intern, counts from TIME and status', () => {
    const result = plan();
    const first = result.tasks.filter((t) => t.date === '2026-09-01');
    expect(first.map((t) => [t.assignedPerson, t.employeeNo, t.task, t.time, t.listingsCount, t.inquiriesCount, t.status])).toEqual([
      ['NOEME', '114', 'Look for listing and inquiries', '', 2, 1, 'Completed'],
      ['NOEME', '114', 'Postings', '', 0, 0, 'In progress'],
      ['NOEME', '114', 'Onboarded Sir Andreii and Ma’am Claire', '9:00 AM', 0, 0, 'In progress'],
      ['NOEME', '114', 'Cleaned the office', '1 listing', 0, 0, 'Completed'],
      ['RAPHAEL', '131', 'Edited the FB album', '1', 0, 0, 'Completed'],
      ['RAPHAEL', '131', 'Cleaned the office', '1 listing', 0, 0, 'Completed'],
      ['CHRISTOPHER', '122', 'Fixed the strip lights', '', 0, 0, 'Completed'],
      ['NARCISO', '132', 'Cleaned the office', '1 listing', 0, 0, 'Completed'],
    ]);
    expect(first[0]).toMatchObject({ year: 2026, month: 9, day: 1, date: '2026-09-01' });
    expect(first[1].details).toEqual(['[x] Bulacan, 1264 Marilao', 'Taguig, 41 BGC']);
    expect(result.unclearCounts).toBe(1);
    expect(result.listings).toBe(2);
    expect(result.inquiries).toBe(4);
    expect(result.days.map((d) => d.date)).toEqual(['2026-09-01', '2026-09-02', '2026-09-03', '2026-10-13']);
  });

  it('brings in the day of an intern who has only the task a day starts with, filling that one in', () => {
    const starter: TaskRecord = {
      id: 'typed', year: 2026, month: 9, day: 1, date: '2026-09-01', assignedPerson: 'NOEME', employeeNo: '114',
      task: 'Look for listing and inquiries', time: '', listingsCount: 3, inquiriesCount: 0, status: 'In progress', details: [],
    };
    const noeme = (existing: TaskRecord[], date = '2026-09-01') =>
      plan(existing).tasks.filter((t) => t.date === date && t.employeeNo === '114');
    const filled = noeme([starter]);
    expect(filled).toHaveLength(4);
    expect(filled.filter((t) => t.id === 'typed')).toMatchObject([{ listingsCount: 3, inquiriesCount: 1, status: 'Completed' }]);
    expect(noeme([starter, { ...starter, id: 'more', task: 'Called an owner' }])).toEqual([]);
    // September 2 has no such line in the doc: an untouched one stays beside the doc's, one with a count is their work.
    const second = { ...starter, day: 2, date: '2026-09-02' };
    expect(noeme([{ ...second, listingsCount: 0 }], '2026-09-02')).toHaveLength(1);
    expect(noeme([second], '2026-09-02')).toEqual([]);
  });

  it('leaves out a day whose only task is the starting one once the app says as much', () => {
    const only: DatedDay = {
      tab: 1, stated: '2026-09-01', statedText: '', date: '2026-09-01', include: true, note: null,
      rows: [{ person: 'NOEME', tasks: [{ text: 'Look for listing and inquiries', details: [] }], time: '2 listings', status: 'Completed', group: false }],
    };
    const again = (existing: TaskRecord[]) =>
      planImport({ days: [only], choices: {}, names: collectNames([only], directory, {}), directory, existing }).tasks;
    const first = again([]);
    expect(first).toHaveLength(1);
    expect(again(first)).toEqual([]);
    expect(again([{ ...first[0], listingsCount: 0 }])).toMatchObject([{ id: first[0].id, listingsCount: 2 }]);
  });

  it('gives an individual row with two names to both, and counts its listings once', () => {
    const shared: DatedDay = {
      tab: 1,
      stated: '2026-09-01',
      statedText: '',
      date: '2026-09-01',
      include: true,
      note: null,
      rows: [{ person: 'Noeme, Raphael', tasks: [{ text: 'Posted the units', details: [] }], time: '2 listings', status: 'Completed', group: false }],
    };
    const result = planImport({ days: [shared], choices: {}, names: collectNames([shared], directory, {}), directory, existing: [] });
    expect(result.tasks.map((t) => [t.assignedPerson, t.listingsCount])).toEqual([['NOEME', 2], ['RAPHAEL', 0]]);
  });

  it('ticks the checklist of a completed task', () => {
    const completed = plan([], (dated) => {
      dated[1].rows[1].status = 'Completed';
    }).tasks.find((t) => t.task === 'Postings');
    expect(completed?.details).toEqual(['[x] Bulacan, 1264 Marilao', '[x] Taguig, 41 BGC']);
  });

  it('leaves out an intern who already has tasks on that day', () => {
    const existing = [{ date: '2026-09-02', assignedPerson: 'NOEME', employeeNo: '114', task: 'Posting' } as TaskRecord];
    const result = plan(existing);
    expect(result.tasks.some((t) => t.date === '2026-09-02')).toBe(false);
    expect(result.alreadyLogged).toBe(1);
    expect(result.days.find((d) => d.date === '2026-09-02')?.alreadyLogged).toEqual(['NOEME']);
  });

  it('brings in a held-back day once HR dates it, and a day set to the same date as another only once per intern', () => {
    const result = plan([], (dated) => {
      dated[5].date = '2026-10-14';
      dated[5].include = true;
      dated[3].date = '2026-09-02';
    });
    expect(result.tasks.filter((t) => t.date === '2026-10-14').map((t) => t.task)).toEqual(['Not yet']);
    expect(result.tasks.filter((t) => t.date === '2026-09-02').map((t) => t.task)).toEqual(['Posting']);
    expect(result.alreadyLogged).toBe(1);
  });

  it('follows HR’s choice for a name: another intern, as written, or skipped', () => {
    const result = plan([], undefined, {
      RAPH: { kind: 'skip' },
      NARCI: { kind: 'as-written' },
      'CHRISTOPHER (CJ)': { kind: 'intern', employeeNo: '114' },
    });
    const people = new Set(result.tasks.map((t) => `${t.assignedPerson}/${t.employeeNo ?? ''}`));
    expect([...people].sort()).toEqual(['NARCI/', 'NOEME/114']);
    expect(result.skippedLines).toBe(2);
  });
});

describe('Daily Progress: reading TIME and STATUS', () => {
  it('reads listings and inquiries however they are written, and keeps other text as the time', () => {
    expect(readCounts('1 listing, 1 inquiry')).toMatchObject({ listings: 1, inquiries: 1, time: '' });
    expect(readCounts('1 Inquiiry & 2 Listings')).toMatchObject({ listings: 2, inquiries: 1, time: '' });
    expect(readCounts('10:00 AM - 2 listings')).toMatchObject({ listings: 2, time: '10:00 AM' });
    expect(readCounts('2 accounts; Nathan Chua and Clint Legazpi')).toMatchObject({ listings: 0, time: '2 accounts; Nathan Chua and Clint Legazpi' });
    expect(readCounts('3')).toMatchObject({ listings: 0, inquiries: 0, time: '3', unclear: true });
    expect(readCounts('-')).toMatchObject({ time: '', unclear: false });
  });

  it('reads Not started and a blank status as In progress', () => {
    expect(readStatus('Completed')).toBe('Completed');
    expect(readStatus('In Progress')).toBe('In progress');
    expect(readStatus('Not started')).toBe('In progress');
    expect(readStatus('')).toBe('In progress');
  });
});

describe('Daily Progress: undoing the last Google Doc import', () => {
  const row = (id: string, date: string) => ({ id, date }) as TaskRecord;

  it('finds the rows the last import added, and leaves typed rows and an earlier import alone', () => {
    const tasks = [
      row('task-1797760000000-0-abcde', '2026-12-18'),
      row('task-1797700000000-import1-aaaaa', '2026-09-01'),
      row('task-1797700000004-import2-bbbbb', '2026-09-02'),
      row('task-1797769000000-import1-ccccc', '2026-10-05'),
      row('task-1797769000003-import2-ddddd', '2026-09-03'),
      row('task-1797769000041-import3-eeeee', '2026-12-16'),
      row('task-1797769000050-fffff', '2026-12-16'),
    ];
    expect(lastImport(tasks)).toEqual({
      ids: ['task-1797769000041-import3-eeeee', 'task-1797769000003-import2-ddddd', 'task-1797769000000-import1-ccccc'],
      at: 1797769000041,
      first: '2026-09-03',
      last: '2026-12-16',
    });
  });

  it('finds the rows of a real import, and nothing when nothing was imported', () => {
    const dated = assignDates(readDays(readDocxBlocks(file)), TODAY);
    const { tasks } = planImport({ days: dated, choices: {}, names: collectNames(dated, directory, {}), directory, existing: [] });
    const typed = row('task-1797760000000-0-abcde', '2026-09-01');
    expect(lastImport([typed, ...tasks])?.ids.sort()).toEqual(tasks.map((t) => t.id).sort());
    expect(lastImport([typed])).toBeNull();
  });
});
