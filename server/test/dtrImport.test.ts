import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { DtrImportReport, InternRecord } from '@apg/shared';
import { createApp, createContext } from '../src/app.ts';
import { hashPassword } from '../src/auth.ts';
import { loadConfig } from '../src/config.ts';
import type { AppContext } from '../src/context.ts';
import { DEMO_EMAIL, DEMO_NAME, DEMO_PASSWORD } from '../src/demo.ts';
import { type Cell, buildXlsx } from './xlsx.ts';

// Made-up interns only. The real DTR sheet never goes into tests.

const serial = (iso: string) => (Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) - Date.UTC(1899, 11, 30)) / 86_400_000;
const HEADER: Cell[] = ['Column 1', 'TIME IN MORNING', 'OUT LUNCH', 'TIME IN AFTERNOON', 'TIME OUT', 'TOTAL HOURS'];

/** One intern's tab: the headers, then one row per day, with TOTAL HOURS: and COMPLETED HOURS: beside the first two. */
function dtrTab(name: string, required: number | null, days: [string, number][]): { name: string; rows: Cell[][] } {
  const completed = days.reduce((sum, [, hours]) => sum + hours, 0);
  const rows: Cell[][] = [HEADER];
  const all: [string, number][] = days.length >= 2 ? days : [...days, ['2026-11-30', 0]];
  all.forEach(([date, hours], index) => {
    const summary: Cell[] = index === 0 && required !== null ? [null, 'TOTAL HOURS: ', null, required] : index === 1 ? [null, 'COMPLETED HOURS:', null, completed] : [];
    rows.push([serial(date), null, null, null, null, hours, ...summary]);
  });
  rows.push([null, null, null, null, 'TOTAL HOURS', completed]);
  return { name, rows };
}
const days = (count: number, hours = 8, firstDay = 2): [string, number][] =>
  Array.from({ length: count }, (_value, index) => [`2026-11-${String(firstDay + index).padStart(2, '0')}`, hours]);

const DTR_TABS = [
  dtrTab('Rosa P. Ramon', 300, days(3)),
  dtrTab('Ana Cruz ', 200, days(8)),
  dtrTab('Ben Diaz', 486, days(15, 8, 14)),
  dtrTab('Lito Reyes', 16, days(3)),
  dtrTab('Carlo Santos', 300, days(2)),
  dtrTab('Carlo M. Santos', 300, days(1)),
  dtrTab('Mia Lopez', 300, days(1)),
  dtrTab('Mia L. Lopez', 300, [['2026-11-02', 0]]),
  dtrTab('Nobody Known', 300, days(2)),
  dtrTab('COPY OF TEMPLATE', null, [['2026-11-02', 0]]),
];

let ctx: AppContext;
let dataDir: string;
let admin: ReturnType<typeof request.agent>;
let staff: ReturnType<typeof request.agent>;
let sheet: Buffer;
const ids: Record<string, number> = {};

const snapshot = () => JSON.stringify(ctx.db.prepare('SELECT * FROM interns ORDER BY id').all());
const activityCount = () => (ctx.db.prepare('SELECT COUNT(*) AS n FROM activity').get() as { n: number }).n;
const record = async (id: number) => (await admin.get(`/api/interns/${id}`)).body as InternRecord;
const findTab = (report: DtrImportReport, tab: string) => report.rows.find((row) => row.tab.trim() === tab)!;

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apg-dtr-test-'));
  ctx = await createContext(loadConfig({ APG_DATA_DIR: dataDir }));
  const app = createApp(ctx);
  ctx.db
    .prepare('INSERT INTO users (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)')
    .run(DEMO_NAME, DEMO_EMAIL, await hashPassword(DEMO_PASSWORD), new Date().toISOString());
  admin = request.agent(app);
  expect((await admin.post('/api/auth/login').send({ email: DEMO_EMAIL, password: DEMO_PASSWORD })).status).toBe(200);
  expect((await admin.post('/api/users').send({ name: 'Staff Member', email: 'staff@example.test', password: 'staff-pass-123' })).status).toBe(201);
  staff = request.agent(app);
  expect((await staff.post('/api/auth/login').send({ email: 'staff@example.test', password: 'staff-pass-123' })).status).toBe(200);

  const add = async (key: string, body: Record<string, unknown>) => {
    const response = await admin.post('/api/interns').send(body);
    expect(response.status).toBe(201);
    ids[key] = response.body.id;
  };
  await add('rosa', { firstName: 'Rosa', lastName: 'Ramos' });
  await add('ana', { firstName: 'Ana', lastName: 'Cruz', requiredHours: 200, completedHours: 50 });
  await add('ben', { firstName: 'Ben', lastName: 'Diaz', requiredHours: 300, completedHours: 100 });
  await add('lito', { firstName: 'Lito', lastName: 'Reyes', requiredHours: 16 });
  await add('carlo', { firstName: 'Carlo', lastName: 'Santos' });
  await add('mia', { firstName: 'Mia', lastName: 'Lopez' });
  ctx.db.prepare("UPDATE interns SET hours_as_of = '2026-01-10' WHERE id = ?").run(ids.ana);
  ctx.db.prepare("UPDATE interns SET hours_as_of = '2026-12-01' WHERE id = ?").run(ids.ben);
  expect((await admin.patch(`/api/interns/${ids.lito}`).send({ archived: true })).status).toBe(200);
  sheet = await buildXlsx(DTR_TABS);
});

afterAll(() => {
  ctx.db.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('importing the INTERN DTR sheet', () => {
  it('is for admins only, and needs the DTR sheet as .xlsx', async () => {
    expect((await staff.post('/api/import/dtr/preview').attach('sheet', sheet, 'DTR.xlsx')).status).toBe(403);
    expect((await staff.post('/api/import/dtr').attach('sheet', sheet, 'DTR.xlsx')).status).toBe(403);
    const none = await admin.post('/api/import/dtr/preview');
    expect(none.status).toBe(400);
    expect(none.body.error).toContain('INTERN DTR sheet');
    const wrong = await admin.post('/api/import/dtr/preview').attach('sheet', Buffer.from('DATE,HOURS\n'), 'dtr.csv');
    expect(wrong.status).toBe(400);
    expect(wrong.body.error).toContain('Microsoft Excel');
    // The HR intern sheet (one tab per batch) is not a DTR sheet.
    const batches = await buildXlsx([{ name: 'BATCH 7', rows: [['NAME', 'SCHOOL'], ['Ana Cruz', 'PUP']] }]);
    const notDtr = await admin.post('/api/import/dtr/preview').attach('sheet', batches, 'INTERNS.xlsx');
    expect(notDtr.status).toBe(400);
    expect(notDtr.body.error).toContain('No intern tabs');
  });

  it('previews without saving anything', async () => {
    const before = snapshot();
    const activity = activityCount();
    const response = await admin.post('/api/import/dtr/preview').attach('sheet', sheet, 'DTR.xlsx');
    expect(response.status).toBe(200);
    const report = response.body as DtrImportReport;
    expect(snapshot()).toBe(before);
    expect(activityCount()).toBe(activity);
    expect(fs.existsSync(path.join(dataDir, 'backups'))).toBe(false);

    expect(report).toMatchObject({ applied: false, backup: null, asOf: '2026-11-28', totals: { update: 4, same: 1, review: 4 } });
    expect(report.skippedTabs).toEqual([{ name: 'COPY OF TEMPLATE', reason: 'A template' }]);

    // A spelling a letter off: matched, shown as close, and both the required hours and the hours filled in.
    expect(findTab(report, 'Rosa P. Ramon')).toMatchObject({
      status: 'update',
      internId: ids.rosa,
      existingName: 'Rosa Ramos',
      matchedBy: 'similar',
      hours: 24,
      days: 3,
      fills: ['Required hours: 300', 'Hours rendered: 24, as of Nov 28, 2026'],
    });
    // Older hours here: the sheet's newer, larger total replaces them.
    expect(findTab(report, 'Ana Cruz')).toMatchObject({ status: 'update', matchedBy: 'name', fills: ['Hours rendered: 64, as of Nov 28, 2026 (was 50)'] });
    // Hours here newer than the sheet: kept, and the required hours here are kept too.
    expect(findTab(report, 'Ben Diaz')).toMatchObject({
      status: 'same',
      fills: [],
      differences: [
        'Required hours: 486 in the sheet, 300 here.',
        'Hours rendered: 120 in the sheet, as of Nov 28, 2026, 100 here as of Dec 1, 2026. The hours here are newer, so they are kept.',
      ],
    });
    // In the archive, and more hours than required: counted as the required hours.
    expect(findTab(report, 'Lito Reyes')).toMatchObject({
      status: 'update',
      archived: true,
      fills: ['Hours rendered: 16, as of Nov 28, 2026'],
      problems: ['The day rows add up to 24 hours, more than the 16 required: counted as 16.'],
    });
    // Two tabs with hours for one intern: neither is imported.
    expect(findTab(report, 'Carlo Santos')).toMatchObject({ status: 'review', internId: null, problems: ['The tab "Carlo M. Santos" is for the same intern. Keep one tab and import again.'] });
    expect(findTab(report, 'Carlo M. Santos')).toMatchObject({ status: 'review', problems: ['The tab "Carlo Santos" is for the same intern. Keep one tab and import again.'] });
    // Two tabs, only one with hours: that one is used.
    expect(findTab(report, 'Mia Lopez')).toMatchObject({ status: 'update', internId: ids.mia, fills: ['Required hours: 300', 'Hours rendered: 8, as of Nov 28, 2026'] });
    expect(findTab(report, 'Mia L. Lopez')).toMatchObject({
      status: 'review',
      problems: ['The tab "Mia Lopez" is for the same intern and has the hours, so this one is left out.'],
    });
    expect(findTab(report, 'Nobody Known')).toMatchObject({ status: 'review', internId: null });
    expect(findTab(report, 'Nobody Known').problems[0]).toContain('No intern here has this name');
  });

  it('imports after a backup: hours with the day they were counted to, the rest left as it is', async () => {
    const response = await admin.post('/api/import/dtr').attach('sheet', sheet, 'DTR.xlsx');
    expect(response.status).toBe(200);
    const report = response.body as DtrImportReport;
    expect(report).toMatchObject({ applied: true, totals: { update: 4, same: 1, review: 4 } });
    expect(report.backup).toBeTruthy();

    const hours = async (id: number) => {
      const intern = await record(id);
      return { requiredHours: intern.profile.requiredHours, completedHours: intern.profile.completedHours, hoursAsOf: intern.hoursAsOf };
    };
    expect(await hours(ids.rosa)).toEqual({ requiredHours: 300, completedHours: 24, hoursAsOf: '2026-11-28' });
    expect(await hours(ids.ana)).toEqual({ requiredHours: 200, completedHours: 64, hoursAsOf: '2026-11-28' });
    expect(await hours(ids.ben)).toEqual({ requiredHours: 300, completedHours: 100, hoursAsOf: '2026-12-01' });
    expect(await hours(ids.lito)).toEqual({ requiredHours: 16, completedHours: 16, hoursAsOf: '2026-11-28' });
    expect(await hours(ids.carlo)).toEqual({ requiredHours: 0, completedHours: 0, hoursAsOf: null });
    expect(await hours(ids.mia)).toEqual({ requiredHours: 300, completedHours: 8, hoursAsOf: '2026-11-28' });

    const log = ctx.db.prepare('SELECT intern_id, action FROM activity ORDER BY id').all() as { intern_id: number | null; action: string }[];
    expect(log).toContainEqual({ intern_id: ids.ana, action: 'Filled in from the INTERN DTR sheet (tab "Ana Cruz"): Hours rendered: 64, as of Nov 28, 2026 (was 50)' });
    expect(log).toContainEqual({ intern_id: null, action: 'Imported the INTERN DTR sheet: 4 updated, 1 already up to date, 4 left for a look' });
    expect(log.some((entry) => entry.intern_id === ids.ben && entry.action.includes('DTR'))).toBe(false);
  });

  it('changes nothing when the same sheet is imported again', async () => {
    const before = snapshot();
    const report = (await admin.post('/api/import/dtr').attach('sheet', sheet, 'DTR.xlsx')).body as DtrImportReport;
    expect(report.totals).toEqual({ update: 0, same: 5, review: 4 });
    expect(snapshot()).toBe(before);
  });
});
