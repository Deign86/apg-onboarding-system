import fs from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { ProgressIntern } from '@apg/shared';
// APG Onboard, started for real: Daily Progress reaches it over HTTP exactly as it does on the office computer.
import { createApp as createOnboardApp, createContext as createOnboardContext } from '../../server/src/app.ts';
import { loadConfig as loadOnboardConfig } from '../../server/src/config.ts';
import type { AppContext as OnboardContext } from '../../server/src/context.ts';
import { createApp, createContext, type ProgressContext } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';

const KEY = 'test-bridge-key-0123456789abcdef';

let onboard: OnboardContext;
let onboardServer: Server;
let ctx: ProgressContext;
let app: ReturnType<typeof createApp>;
let dataDir: string;
let hrOnboard: ReturnType<typeof request.agent>;
/** The same HR account signed in through Daily Progress. */
let hr: ReturnType<typeof request.agent>;

const backup = (tasks: unknown[] = []) => ({ schemaVersion: 1, module: 'apg-daily-progress-report', exportedAt: '2026-12-14T02:00:00.000Z', data: { tasks, internRoster: [], archivedInterns: [], schoolReportEdits: {}, internTurnovers: {} } });
const task = { id: 't1', year: 2026, month: 11, day: 14, date: '2026-12-14', assignedPerson: 'ANA', employeeNo: '140', task: 'Listing', time: '9:00 AM', inquiriesCount: 2, listingsCount: 5, status: 'In progress' };

function startOnboard(bridgeKey: string) {
  return createOnboardContext(loadOnboardConfig({ APG_DATA_DIR: path.join(dataDir, 'onboard'), APG_BRIDGE_KEY: bridgeKey }));
}

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apg-progress-test-'));
  onboard = await startOnboard(KEY);
  onboardServer = createOnboardApp(onboard).listen(0, '127.0.0.1');
  await new Promise((resolve) => onboardServer.once('listening', resolve));
  const onboardUrl = `http://127.0.0.1:${(onboardServer.address() as AddressInfo).port}`;
  ctx = createContext(loadConfig({ APG_PROGRESS_DATA_DIR: path.join(dataDir, 'progress'), APG_ONBOARD_URL: onboardUrl, APG_BRIDGE_KEY: KEY }));
  app = createApp(ctx);
  hrOnboard = request.agent(onboardServer);
  hr = request.agent(app);
});

afterAll(async () => {
  await new Promise((resolve) => onboardServer.close(resolve));
  onboard.db.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('signing in through APG Onboard', () => {
  it('opens nothing before an HR sign-in, then signs in with the Onboard account', async () => {
    expect((await hrOnboard.post('/api/auth/setup').send({ name: 'Test HR', email: 'hr@example.test', password: 'correct-horse-1' })).status).toBe(201);
    expect((await request(app).get('/api/records')).status).toBe(401);
    expect((await request(app).get('/api/interns')).status).toBe(401);
    expect((await hr.post('/api/auth/login').send({ email: 'hr@example.test', password: 'nope-nope' })).status).toBe(401);
    const signedIn = await hr.post('/api/auth/login').send({ email: 'hr@example.test', password: 'correct-horse-1' });
    expect(signedIn.status).toBe(200);
    expect((await hr.get('/api/auth/state')).body.user).toMatchObject({ name: 'Test HR' });
  });
});

describe('the records', () => {
  it('starts with none, then keeps each save with its version, who saved it and when', async () => {
    expect((await hr.get('/api/records')).body).toEqual({ version: 0, savedAt: null, savedBy: null, backup: null });
    const first = await hr.put('/api/records').send({ baseVersion: 0, backup: backup([task]) });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ version: 1, savedBy: 'Test HR' });
    const read = (await hr.get('/api/records')).body;
    expect(read).toMatchObject({ version: 1, savedBy: 'Test HR' });
    expect(read.backup.data.tasks).toEqual([task]);
    expect(fs.existsSync(path.join(dataDir, 'progress', 'records.json'))).toBe(true);
  });

  it('refuses a save from an older version, saying who saved since, unless the person chose to replace it', async () => {
    const stale = await hr.put('/api/records').send({ baseVersion: 0, backup: backup() });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ version: 1, savedBy: 'Test HR' });
    expect((await hr.get('/api/records')).body.backup.data.tasks).toHaveLength(1);
    const replaced = await hr.put('/api/records').send({ baseVersion: 0, backup: backup(), overwrite: true });
    expect(replaced.body.version).toBe(2);
    expect((await hr.get('/api/records')).body.backup.data.tasks).toHaveLength(0);
  });

  it('never saves something that is not a Daily Progress Report backup', async () => {
    for (const bad of [null, { schemaVersion: 1, module: 'other', data: { tasks: [] } }, { schemaVersion: 1, module: 'apg-daily-progress-report', data: {} }]) {
      expect((await hr.put('/api/records').send({ baseVersion: 2, backup: bad })).status).toBe(400);
    }
    expect((await hr.put('/api/records').send({ backup: backup() })).status).toBe(400);
    expect((await hr.get('/api/records')).body.version).toBe(2);
  });

  it('blocks a save sent from another site', async () => {
    expect((await hr.put('/api/records').set('Origin', 'http://evil.example').send({ baseVersion: 2, backup: backup() })).status).toBe(403);
  });
});

describe('the interns, from APG Onboard', () => {
  it("lists Onboard's interns with an employee ID, as the daily report logs them", async () => {
    const made = await hrOnboard.post('/api/interns').send({ firstName: 'Ana', lastName: 'Reyes', employeeId: 'APG-2026-140' });
    expect(made.status).toBe(201);
    await hrOnboard.post('/api/interns').send({ firstName: 'No', lastName: 'Number' });
    const interns = (await hr.get('/api/interns')).body as ProgressIntern[];
    expect(interns).toEqual([{ employeeId: 'APG-2026-140', fullName: 'Ana Reyes', department: expect.any(String), status: 'Active' }]);
  });

  it('says so when Onboard refuses the app key, so the page can go on with typed names', async () => {
    const wrong = createApp(createContext(loadConfig({ APG_PROGRESS_DATA_DIR: path.join(dataDir, 'progress'), APG_ONBOARD_URL: ctx.config.onboardUrl, APG_BRIDGE_KEY: 'another-key-0123456789abcdef' })));
    const agent = request.agent(wrong);
    expect((await agent.post('/api/auth/login').send({ email: 'hr@example.test', password: 'correct-horse-1' })).status).toBe(200);
    const refused = await agent.get('/api/interns');
    expect(refused.status).toBe(502);
    expect(refused.body.error).toContain('app key');
  });
});
