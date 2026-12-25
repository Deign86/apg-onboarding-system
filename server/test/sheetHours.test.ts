import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { type InternRecord, addDaysIso, todayIso } from '@apg/shared';
import { createApp, createContext } from '../src/app.ts';
import { hashPassword } from '../src/auth.ts';
import { loadConfig } from '../src/config.ts';
import type { AppContext } from '../src/context.ts';
import { DEMO_EMAIL, DEMO_NAME, DEMO_PASSWORD } from '../src/demo.ts';

// Hours that follow the INTERN DTR sheet, and the last day, apart from being Completed. Made-up interns only.

let ctx: AppContext;
let dataDir: string;
let hr: ReturnType<typeof request.agent>;
let next = 200;

const totalChanges = () => (ctx.db.prepare('SELECT total_changes() AS n').get() as { n: number }).n;
const activity = (id: number) => (ctx.db.prepare('SELECT action FROM activity WHERE intern_id = ? ORDER BY id').all(id) as { action: string }[]).map((row) => row.action);
const record = async (id: number) => (await hr.get(`/api/interns/${id}`)).body as InternRecord;
const change = async (id: number, body: object) => {
  const answer = await hr.patch(`/api/interns/${id}`).send(body);
  expect(answer.status).toBe(200);
  return answer.body as InternRecord;
};
const row = (employeeId: string, hours: number, more = {}) => ({ id: employeeId, hours, days: hours, required: 400, upTo: '2026-12-01', tab: 'Tab', problem: '', ...more });
const send = async (...hours: object[]) => {
  const answer = await hr.post('/api/hours/sheet').send({ hours });
  expect(answer.status).toBe(200);
  return (answer.body as { changed: number }).changed;
};

async function add(profile: object = {}): Promise<{ id: number; employeeId: string }> {
  const employeeId = `APG-2026-${(next += 1)}`;
  const answer = await hr.post('/api/interns').send({ firstName: 'Sample', lastName: `Intern ${'abcdefghijklmnopqrstuvwxyz'[next % 26]}`, employeeId, requiredHours: 400, ...profile });
  expect(answer.status).toBe(201);
  return { id: (answer.body as InternRecord).id, employeeId };
}

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apg-sheet-hours-'));
  ctx = await createContext(loadConfig({ APG_DATA_DIR: dataDir }));
  ctx.db.prepare('INSERT INTO users (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)').run(DEMO_NAME, DEMO_EMAIL, await hashPassword(DEMO_PASSWORD), new Date().toISOString());
  hr = request.agent(createApp(ctx));
  expect((await hr.post('/api/auth/login').send({ email: DEMO_EMAIL, password: DEMO_PASSWORD })).status).toBe(200);
  // Completed waits for the Google reviews, which api.test.ts covers.
  expect((await hr.put('/api/settings').send({ reviewsRequired: false })).status).toBe(200);
});

afterAll(() => {
  ctx.db.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("the sheet's hours", () => {
  it('are used as they are, higher, lower or past the required hours, and saved once', async () => {
    const { id, employeeId } = await add({ completedHours: 390 });
    expect(await send(row(employeeId, 445))).toBe(1);
    expect(await record(id)).toMatchObject({ hoursSource: 'sheet', hoursAsOf: '2026-12-01', internshipStatus: 'finished', lastDay: null, profile: { completedHours: 445, requiredHours: 400 } });
    const before = totalChanges();
    expect(await send(row(employeeId, 445))).toBe(0);
    expect(totalChanges()).toBe(before);
    expect(await send(row(employeeId, 437))).toBe(1);
    expect((await record(id)).profile.completedHours).toBe(437);
    expect(activity(id).slice(-2)).toEqual(['Set hours rendered to 445h 00m (was 390h 00m), up to Dec 1, 2026', 'Set hours rendered to 437h 00m (was 445h 00m), up to Dec 1, 2026']);
    // A usual day's hours are not worth a line each.
    await send(row(employeeId, 445, { upTo: '2026-12-02' }));
    expect(activity(id)).toHaveLength(activity(id).filter((line) => !line.includes('to 445h 00m (was 437h 00m)')).length);
  });

  it('are left out when the tab has a problem or was cleared, and for someone not here', async () => {
    const { id, employeeId } = await add({ completedHours: 50 });
    expect(await send(row(employeeId, 0), row('APG-2026-999', 8), { id: 'nonsense' })).toBe(0);
    expect(await send(row(employeeId, 80, { problem: 'two-tabs' }))).toBe(0);
    expect((await record(id)).profile.completedHours).toBe(50);
  });

  it('wait while HR has set them by hand, until HR lets them follow it again', async () => {
    const { id, employeeId } = await add();
    await send(row(employeeId, 100));
    expect(await change(id, { completedHours: 120 })).toMatchObject({ hoursSource: 'hand', profile: { completedHours: 120 } });
    expect(await send(row(employeeId, 108))).toBe(0);
    const answer = await hr.post(`/api/interns/${id}/hours/follow`).send({ hours: row(employeeId, 108) });
    expect(answer.body).toMatchObject({ hoursSource: 'sheet', profile: { completedHours: 108 } });
  });

  it('typed where nothing follows the sheet stay open to it', async () => {
    const { id, employeeId } = await add();
    expect(await change(id, { completedHours: 20 })).toMatchObject({ hoursSource: '' });
    expect(await send(row(employeeId, 24, { upTo: todayIso() }))).toBe(1);
    expect((await record(id)).profile.completedHours).toBe(24);
  });

  it('typed before they followed the sheet are not replaced by an older sheet, until HR says so', async () => {
    const { id, employeeId } = await add();
    await change(id, { completedHours: 120, hoursAsOf: todayIso() });
    const older = row(employeeId, 100, { upTo: addDaysIso(todayIso(), -7) });
    expect(await send(older)).toBe(0);
    expect(await record(id)).toMatchObject({ hoursSource: '', hoursAsOf: todayIso(), profile: { completedHours: 120 } });
    expect((await hr.post(`/api/interns/${id}/hours/follow`).send({ hours: older })).body).toMatchObject({ hoursSource: 'sheet', profile: { completedHours: 100 } });
  });

  it('typed while the sheet is shared stay as typed, though they never followed it', async () => {
    const { id, employeeId } = await add();
    expect(await send(row(employeeId, 0, { problem: 'two-tabs' }))).toBe(0);
    expect(await change(id, { completedHours: 120, sheetShared: true })).toMatchObject({ hoursSource: 'hand' });
    expect(await send(row(employeeId, 60, { upTo: todayIso() }))).toBe(0);
    expect((await record(id)).profile.completedHours).toBe(120);
  });
});

describe('the last day', () => {
  it('is not set by reaching the hours, nor by being Completed, and hours keep coming in', async () => {
    const { id, employeeId } = await add();
    await send(row(employeeId, 400));
    expect((await record(id)).lastDay).toBeNull();
    const completed = await change(id, { outcome: 'completed', lastDay: null });
    expect(completed).toMatchObject({ internshipStatus: 'completed', lastDay: null, archived: false });
    expect(await send(row(employeeId, 456))).toBe(1);
    expect((await record(id)).profile.completedHours).toBe(456);
  });

  it('may be ahead, and stops the hours once it has passed', async () => {
    const { id, employeeId } = await add();
    await change(id, { outcome: 'completed', lastDay: addDaysIso(todayIso(), 3) });
    expect(await send(row(employeeId, 408))).toBe(1);
    await change(id, { lastDay: addDaysIso(todayIso(), -1) });
    expect(await send(row(employeeId, 416, { upTo: todayIso() }))).toBe(0);
  });

  it("still lets that day's own hours in, after it has passed and the record has moved", async () => {
    const { id, employeeId } = await add();
    await send(row(employeeId, 400, { upTo: addDaysIso(todayIso(), -1) }));
    await change(id, { outcome: 'completed', lastDay: todayIso(), archived: true });
    expect(await send(row(employeeId, 408, { upTo: todayIso() }))).toBe(1);
    expect(await record(id)).toMatchObject({ archived: true, hoursAsOf: todayIso(), profile: { completedHours: 408 } });
    // Days after it are not theirs, and hours that never followed the sheet are left alone.
    await change(id, { lastDay: addDaysIso(todayIso(), -1) });
    expect(await send(row(employeeId, 416, { upTo: todayIso() }))).toBe(0);
    const typed = await add({ completedHours: 400 });
    await change(typed.id, { outcome: 'completed', archived: true });
    expect(await send(row(typed.employeeId, 380, { upTo: todayIso() }))).toBe(0);
  });

  it('is not taken from hours for one who ended before last days were kept', async () => {
    const { id, employeeId } = await add();
    await change(id, { outcome: 'incomplete' });
    ctx.db.prepare('UPDATE interns SET last_day = NULL WHERE id = ?').run(id);
    expect(await send(row(employeeId, 33))).toBe(0);
    expect(await change(id, { lastDay: '2026-12-01' })).toMatchObject({ lastDay: '2026-12-01', archived: false });
  });

  it('is left alone when a past intern from before is only corrected', async () => {
    const { id } = await add();
    ctx.db.prepare("UPDATE interns SET outcome = 'completed', archived_at = '2026-06-01T00:00:00.000Z' WHERE id = ?").run(id);
    expect((await change(id, { phone: '0917 000 0000' })).lastDay).toBeNull();
  });

  it('is put back with the rest when archiving is undone', async () => {
    const { id } = await add();
    await change(id, { outcome: 'completed', lastDay: null });
    expect((await change(id, { archived: true })).lastDay).toBe(todayIso());
    expect(await change(id, { outcome: 'completed', archived: false, lastDay: null })).toMatchObject({ archived: false, lastDay: null });
  });

  it('is today for one marked Terminated or moved to Past interns, and goes with how it ended', async () => {
    const terminated = await add();
    expect((await change(terminated.id, { outcome: 'terminated' })).lastDay).toBe(todayIso());
    expect((await change(terminated.id, { outcome: '' })).lastDay).toBeNull();
    const done = await add();
    await change(done.id, { outcome: 'completed' });
    expect((await change(done.id, { archived: true })).lastDay).toBe(todayIso());
    expect(await change(done.id, { outcome: '', archived: false, lastDay: null })).toMatchObject({ lastDay: null, archived: false });
    // Archived without the internship having ended: nothing is said of a last day.
    const other = await add();
    expect((await change(other.id, { archived: true })).lastDay).toBeNull();
  });

  it('is refused when it cannot be right', async () => {
    const { id } = await add({ startDate: '2026-11-02' });
    for (const lastDay of ['soon', '2026-11-01', addDaysIso(todayIso(), 400)]) {
      expect((await hr.patch(`/api/interns/${id}`).send({ lastDay })).body).toMatchObject({ field: 'lastDay' });
    }
    expect((await record(id)).lastDay).toBeNull();
    // Nothing else in the same request is saved either.
    const before = totalChanges();
    expect((await hr.patch(`/api/interns/${id}`).send({ outcome: 'completed', archived: true, lastDay: '2026-11-01' })).status).toBe(400);
    expect(totalChanges()).toBe(before);
    expect(await record(id)).toMatchObject({ archived: false, lastDay: null, profile: { outcome: '' } });
  });
});
