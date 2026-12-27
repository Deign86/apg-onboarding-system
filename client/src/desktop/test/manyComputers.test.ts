import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { build } from 'vite';
import type { Backend, SavedRecords } from '../../progress/services/backend.ts';
import type { LiveDoc, LiveWrite } from '../../progress/services/live.ts';
import type * as storageModule from '../../progress/services/storage.ts';
import type * as syncModule from '../../progress/services/sync.ts';
import type { InternProfile, TaskRecord } from '../../progress/types/index.ts';

// APG Daily Progress open on several computers at once: each runs the page's real saving and listening
// (progress/services/sync.ts and what it uses) in a window of its own, against one made-up Firebase.

type Page = Pick<typeof storageModule, 'loadTasks' | 'upsertTaskRow' | 'incrementTaskCountAtomic' | 'patchTaskRow' | 'deleteTaskRow' | 'loadInternDirectory' | 'loadSchoolReportEdits' | 'saveInternSchoolReportEditAtomic'> &
  Pick<typeof syncModule, 'useBackend' | 'start' | 'getState' | 'saveNow' | 'choose'> & {
    ConflictError: new (savedBy?: string) => Error;
    RefusedError: new (message: string) => Error;
  };

/** The page's own files under one name, built once and then run by each computer. */
const ENTRY = 'the-page.js';
let code = '';
const windows: Record<number, unknown> = {};

beforeAll(async () => {
  Reflect.set(globalThis, 'apgWindows', windows);
  const built = await build({
    root: fileURLToPath(new URL('../../..', import.meta.url)),
    configFile: false,
    logLevel: 'silent',
    plugins: [
      {
        name: 'page',
        resolveId: (id) => (id.endsWith(ENTRY) ? `\0${ENTRY}` : null),
        load: (id) =>
          id === `\0${ENTRY}`
            ? `export * from '/src/progress/services/sync.ts'; export * from '/src/progress/services/storage.ts'; export { ConflictError, RefusedError } from '/src/progress/services/backend.ts';`
            : null,
      },
    ],
    build: { write: false, minify: false, target: 'esnext', lib: { entry: ENTRY, formats: ['es'], fileName: 'page' } },
  });
  const [output] = Array.isArray(built) ? built : [built];
  if (!('output' in output)) throw new Error('The page was not built.');
  code = output.output[0].code;
}, 60_000);

afterAll(() => void Reflect.deleteProperty(globalThis, 'apgWindows'));

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

const task = (id: string, over: Partial<TaskRecord> = {}): TaskRecord => ({
  id, year: 2027, month: 1, day: 4, date: '2027-01-04', assignedPerson: 'ANA', employeeNo: '130', task: id, time: '',
  inquiriesCount: 0, listingsCount: 0, status: 'In progress', ...over,
});

const intern = (no: string, name: string): InternProfile => ({
  employee_no: no, user_id: `APG-2026-${no}`, full_name: name, display_name: name.split(' ')[0].toUpperCase(), role: 'IT', status: 'Active', source: 'custom',
});

/** What goes wrong for one computer, which a test may change as it goes. */
interface Trouble {
  /** The error listening ends in, asked each time it starts. */
  listen?: (page: Page) => Error | null;
  listenDelay?: () => number;
  saveDelay?: () => number;
  /** Whether the server refuses a save, asked for each. */
  refuse?: (writes: LiveWrite[]) => boolean;
  /** Set by the backend: ends the listening that is on, as Firestore does. */
  cut?: () => void;
  cutVersion?: () => void;
  /** Set by the backend: says whether the server is being heard. */
  reach?: (heard: boolean) => void;
  /** Set for each computer: what its page does as it closes. */
  leave?: () => void;
}

/** What a task is after a save, as Firestore works it out: counts are added to what is there. */
function after(before: Record<string, unknown>, write: LiveWrite, by: string): Record<string, unknown> {
  const data: Record<string, unknown> = { ...(write.whole || write.removed ? {} : before), ...write.fields, id: write.id, by };
  for (const [field, delta] of Object.entries(write.counts)) data[field] = Number(before[field] ?? 0) + (delta ?? 0);
  return write.removed ? { ...data, removed: true } : data;
}

/** Keystone's Firebase, as far as the page sees it: the records whole, and each task on its own. */
class Cloud {
  version = 1;
  text: string;
  wholeSaves = 0;
  tasks = new Map<string, LiveDoc>();
  private seconds = 1_000;
  private readonly tellers = new Set<(id: string) => void>();
  private readonly versionHearers = new Set<(version: number) => void>();
  roster: { employeeId: string; fullName: string; department: string; status: 'Active' | 'Completed' }[] = [];
  private readonly rosterHearers = new Set<() => void>();

  constructor(tasks: TaskRecord[]) {
    this.text = JSON.stringify({
      schemaVersion: 1,
      module: 'apg-daily-progress-report',
      exportedAt: '',
      data: {
        tasks, internDirectory: [intern('130', 'Ana Cruz'), intern('131', 'Ben Reyes')], internRoster: [], archivedInterns: [], schoolReportEdits: {},
        internTurnovers: {}, liveMark: { seconds: 1_000, nanoseconds: 0 },
      },
    });
  }

  setRoster(roster: Cloud['roster']): void {
    this.roster = roster;
    for (const hear of this.rosterHearers) hear();
  }

  /** A task saved by another computer, whatever is open here. */
  save(write: LiveWrite, by: string): void {
    this.seconds += 1;
    this.tasks.set(write.id, { id: write.id, data: after(this.tasks.get(write.id)?.data ?? {}, write, by), at: { seconds: this.seconds, nanoseconds: 0 } });
    for (const tell of this.tellers) setTimeout(() => tell(write.id), 10);
  }

  /** The records saved whole by an app from before the tasks were saved on their own: they do not say up to when they hold them. */
  saveWithoutMark(): void {
    const backup = JSON.parse(this.text);
    delete backup.data.liveMark;
    this.text = JSON.stringify(backup);
    this.version += 1;
    for (const hear of this.versionHearers) setTimeout(() => hear(this.version), 10);
  }

  backend(who: string, page: Page, trouble: Trouble): Backend {
    /** This computer's saves on their way. As in Firestore, it hears of them at once, and with no time yet. */
    const sending: LiveWrite[] = [];
    const own = new Set<(id: string) => void>();
    const seen = (id: string): LiveDoc | null => {
      const doc = this.tasks.get(id);
      const mine = sending.filter((write) => write.id === id);
      if (!doc && !mine.length) return null;
      return structuredClone({ id, data: mine.reduce((data, write) => after(data, write, who), doc?.data ?? {}), at: mine.length ? null : doc!.at });
    };
    const read = async (): Promise<SavedRecords> => ({ version: this.version, savedAt: null, savedBy: null, backup: JSON.parse(this.text) });
    return {
      signedIn: async () => ({ user: who }),
      signIn: async () => who,
      signOut: async () => undefined,
      read,
      write: async (backup, base, overwrite) => {
        const text = JSON.stringify(backup);
        await sleep(20);
        if (!overwrite && base !== this.version) throw new page.ConflictError('someone');
        this.text = text;
        this.version += 1;
        this.wholeSaves += 1;
        for (const hear of this.versionHearers) setTimeout(() => hear(this.version), 10);
        return this.version;
      },
      interns: async () => this.roster,
      watchInterns: (onInterns) => {
        const hear = () => onInterns(this.roster);
        this.rosterHearers.add(hear);
        return () => void this.rosterHearers.delete(hear);
      },
      words: { signIn: '', internsFrom: 'APG Onboard', systems: '/' },
      live: {
        listen: async (from, onDocs, onError, onReach) => {
          trouble.reach = onReach;
          await sleep(trouble.listenDelay?.() ?? 5);
          const error = trouble.listen?.(page);
          if (error) throw error;
          const newer = (doc: LiveDoc | null): doc is LiveDoc => doc !== null && (!from || !doc.at || doc.at.seconds > from.seconds);
          const tell = (id: string) => {
            const doc = seen(id);
            if (this.tellers.has(tell) && newer(doc)) onDocs([doc]);
          };
          onDocs([...this.tasks.keys()].map(seen).filter(newer));
          this.tellers.add(tell);
          own.add(tell);
          trouble.cut = () => {
            this.tellers.delete(tell);
            own.delete(tell);
            onError(new Error('The connection was lost.'));
          };
          return () => {
            this.tellers.delete(tell);
            own.delete(tell);
          };
        },
        write: async (writes) => {
          sending.push(...writes);
          for (const write of writes) for (const tell of own) setTimeout(() => tell(write.id), 0);
          await sleep(trouble.saveDelay?.() ?? 5);
          if (trouble.refuse?.(writes)) {
            for (const write of writes) sending.splice(sending.indexOf(write), 1);
            for (const write of writes) for (const tell of own) setTimeout(() => tell(write.id), 10);
            throw new Error('Refused.');
          }
          for (const write of writes) {
            sending.splice(sending.indexOf(write), 1);
            this.save(write, who);
          }
        },
        watchVersion: (onVersion, onError) => {
          this.versionHearers.add(onVersion);
          setTimeout(() => this.versionHearers.has(onVersion) && onVersion(this.version), 10);
          trouble.cutVersion = () => {
            this.versionHearers.delete(onVersion);
            onError(new Error('The connection was lost.'));
          };
          return () => void this.versionHearers.delete(onVersion);
        },
      },
    };
  }
}

let computers = 0;

/** `kept` is what its browser holds, for a page opened again. */
async function computer(cloud: Cloud, who: string, trouble: Trouble = {}, kept = new Map<string, string>()): Promise<Page> {
  const n = ++computers;
  const heard: Record<string, (() => void)[]> = {};
  trouble.leave = () => heard.pagehide?.forEach((hear) => hear());
  windows[n] = {
    localStorage: {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
      key: (i: number) => [...kept.keys()][i] ?? null,
      get length() {
        return kept.size;
      },
    },
    addEventListener: (event: string, hear: () => void) => void (heard[event] ??= []).push(hear),
    removeEventListener: () => undefined,
    setTimeout,
    clearTimeout,
  };
  const page: Page = await import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(`const window = globalThis.apgWindows[${n}];\n${code}`).toString('base64')}`);
  page.useBackend(cloud.backend(who, page, trouble));
  await page.start();
  return page;
}

const names = (page: Page) => page.loadTasks().tasks.map((t) => t.task).sort();
const listings = (page: Page) => page.loadTasks().tasks[0]?.listingsCount;

describe.concurrent('several computers with Daily Progress open', () => {
  it('stop saving once both have each other’s new school report entries', async () => {
    const cloud = new Cloud([task('one')]);
    const [ana, ben, idle] = [await computer(cloud, 'Ana'), await computer(cloud, 'Ben'), await computer(cloud, 'Idle')];
    ana.saveInternSchoolReportEditAtomic('130', '130::2027-01-04', 'Ana, in her words', 0);
    await sleep(200);
    ben.saveInternSchoolReportEditAtomic('131', '131::2027-01-04', 'Ben, in his', 0);
    await sleep(9_000);
    const saves = cloud.wholeSaves;
    // Taking the order of the entries for a difference, they saved over each other every 2.5 seconds from here on.
    await sleep(6_000);
    expect(cloud.wholeSaves).toBe(saves);
    expect(saves).toBeLessThanOrEqual(3);
    for (const page of [ana, ben, idle]) {
      expect(page.loadSchoolReportEdits()).toEqual({ '130::2027-01-04': 'Ana, in her words', '131::2027-01-04': 'Ben, in his' });
      expect(page.getState().save.kind).toBe('saved');
    }
  }, 40_000);

  it('keep a school report entry made the moment before the page closes, for the next time it opens', async () => {
    const kept = new Map<string, string>();
    const trouble: Trouble = {};
    const ana = await computer(new Cloud([task('one')]), 'Ana', trouble, kept);
    ana.saveInternSchoolReportEditAtomic('130', '130::2027-01-04', 'Ana, in her words', 0);
    trouble.leave!();
    // The records as they were, for nothing of it had been sent yet.
    const again = await computer(new Cloud([task('one')]), 'Ana', {}, new Map(kept));
    expect(again.loadSchoolReportEdits()).toEqual({ '130::2027-01-04': 'Ana, in her words' });
  }, 20_000);

  it('say so when Keystone is out of reach though the Wi-Fi is on, but not for a moment’s break', async () => {
    const trouble: Trouble = {};
    const ana = await computer(new Cloud([task('one')]), 'Ana', trouble);
    expect(ana.getState()).toMatchObject({ live: true, offline: false });
    trouble.reach!(false);
    await sleep(500);
    trouble.reach!(true);
    await sleep(2_500);
    expect(ana.getState().offline).toBe(false);
    trouble.reach!(false);
    await sleep(2_500);
    expect(ana.getState().offline).toBe(true);
    trouble.reach!(true);
    expect(ana.getState().offline).toBe(false);
  }, 20_000);

  it('do not open on old tasks when the newer ones do not come: the page says so, and opens live when tried again', async () => {
    const cloud = new Cloud([task('old', { task: 'Old task' })]);
    const ana = await computer(cloud, 'Ana');
    ana.patchTaskRow('old', { task: 'Old task, edited by Ana' }, 0);
    await sleep(1_000);
    let slow = true;
    const ben = await computer(cloud, 'Ben', { listen: () => (slow ? new Error('They did not come in time.') : null) });
    expect(ben.getState().phase).toEqual({ kind: 'failed', error: 'They did not come in time.' });

    slow = false;
    await ben.start();
    expect(ben.getState()).toMatchObject({ phase: { kind: 'ready' }, live: true });
    expect(names(ben)).toEqual(['Old task, edited by Ana']);
    ben.patchTaskRow('old', { task: 'Edited by Ben' }, 0);
    await sleep(1_000);
    expect(names(ana)).toEqual(['Edited by Ben']);
  }, 20_000);

  it('still save the records whole where Keystone has no rule for single tasks', async () => {
    const cloud = new Cloud([task('one')]);
    const ana = await computer(cloud, 'Ana', { listen: (page) => new page.RefusedError('No rule yet.') });
    expect(ana.getState()).toMatchObject({ phase: { kind: 'ready' }, live: false });
    ana.upsertTaskRow(task('two'), 0);
    await sleep(3_500);
    expect(JSON.parse(cloud.text).data.tasks).toHaveLength(2);
    // The time up to which it holds the single tasks is kept, or the next computer to open would read every one of them.
    expect(JSON.parse(cloud.text).data.liveMark).toEqual({ seconds: 1_000, nanoseconds: 0 });
  }, 20_000);

  it('show an intern added in Onboard while they are open', async () => {
    const cloud = new Cloud([task('one')]);
    const [ana, ben] = [await computer(cloud, 'Ana'), await computer(cloud, 'Ben')];
    expect(ben.loadInternDirectory().map((p) => p.display_name)).not.toContain('NINA');
    cloud.setRoster([{ employeeId: 'APG-2027-152', fullName: 'Nina Lopez', department: 'IT', status: 'Active' }]);
    await sleep(50);
    for (const page of [ana, ben]) expect(page.loadInternDirectory().map((p) => p.display_name)).toContain('NINA');
    await sleep(9_000);
    const saves = cloud.wholeSaves;
    await sleep(4_000);
    expect(cloud.wholeSaves).toBe(saves);
    for (const page of [ana, ben]) expect(page.loadInternDirectory().filter((p) => p.display_name === 'NINA')).toHaveLength(1);
  }, 40_000);

  it('take a removal back everywhere, even one still being saved, and keep what a removed task said', async () => {
    const cloud = new Cloud([task('one', { task: 'Called the owner', listingsCount: 3 })]);
    let delay = 5;
    const [ana, ben] = [await computer(cloud, 'Ana', { saveDelay: () => delay }), await computer(cloud, 'Ben')];
    const was = ana.loadTasks().tasks[0];
    ana.deleteTaskRow('one', 0);
    await sleep(1_000);
    expect(names(ben)).toEqual([]);
    expect(cloud.tasks.get('one')?.data).toMatchObject({ removed: true, task: 'Called the owner', listingsCount: 3 });
    ana.upsertTaskRow(was, 0);
    await sleep(1_000);
    expect(names(ben)).toEqual(['Called the owner']);
    expect(cloud.tasks.get('one')?.data).not.toHaveProperty('removed');

    delay = 400;
    ana.deleteTaskRow('one', 0);
    await sleep(900);
    ana.upsertTaskRow(was, 0);
    await sleep(2_500);
    expect(names(ana)).toEqual(['Called the owner']);
    expect(names(ben)).toEqual(['Called the owner']);
  }, 20_000);

  it('count each click once, also one made while the click before is being saved', async () => {
    const cloud = new Cloud([task('one', { listingsCount: 3 })]);
    const [ana, ben] = [await computer(cloud, 'Ana', { saveDelay: () => 600 }), await computer(cloud, 'Ben')];
    ben.patchTaskRow('one', { time: '9:00' }, 0);
    await sleep(1_000);
    const shown: (number | undefined)[] = [];
    const look = setInterval(() => shown.push(listings(ana)), 20);
    ana.incrementTaskCountAtomic('one', 'listingsCount', 1, 0);
    await sleep(1_000);
    ana.incrementTaskCountAtomic('one', 'listingsCount', 1, 0);
    await sleep(2_500);
    clearInterval(look);
    expect(cloud.tasks.get('one')?.data.listingsCount).toBe(5);
    expect([listings(ana), listings(ben)]).toEqual([5, 5]);
    // Never a number nobody clicked to on the way there.
    expect([...new Set(shown)]).toEqual([4, 5]);
  }, 20_000);

  it('stay on the newer tasks when they cannot be read again, and catch up by themselves', async () => {
    const cloud = new Cloud([task('one', { task: 'Old text' })]);
    let broken = false;
    const [ana, ben] = [await computer(cloud, 'Ana', { listen: () => (broken ? new Error('They did not come in time.') : null) }), await computer(cloud, 'Ben')];
    ben.patchTaskRow('one', { task: 'What Ben wrote' }, 0);
    await sleep(1_000);
    expect(names(ana)).toEqual(['What Ben wrote']);

    broken = true;
    cloud.saveWithoutMark();
    await sleep(500);
    expect(names(ana)).toEqual(['What Ben wrote']);
    expect(ana.getState().save).toEqual({ kind: 'failed', error: 'They did not come in time.' });
    // Changes go both ways meanwhile, each only its own field.
    ana.patchTaskRow('one', { status: 'Completed' }, 0);
    ben.patchTaskRow('one', { time: '10:00' }, 0);
    await sleep(1_500);
    for (const page of [ana, ben]) expect(page.loadTasks().tasks[0]).toMatchObject({ task: 'What Ben wrote', status: 'Completed', time: '10:00' });

    broken = false;
    await sleep(16_000);
    expect(ana.getState().save.kind).toBe('saved');
    expect(ana.loadTasks().tasks[0]).toMatchObject({ task: 'What Ben wrote', status: 'Completed', time: '10:00' });
  }, 30_000);

  it('keep a school report entry typed while the records are read again', async () => {
    const cloud = new Cloud([task('one')]);
    let slow = 5;
    const ana = await computer(cloud, 'Ana', { listenDelay: () => slow });
    slow = 800;
    cloud.saveWithoutMark();
    await sleep(300);
    ana.saveInternSchoolReportEditAtomic('130', '130::2027-01-04', 'Typed meanwhile', 0);
    await sleep(5_000);
    expect(ana.loadSchoolReportEdits()).toEqual({ '130::2027-01-04': 'Typed meanwhile' });
    expect(JSON.parse(cloud.text).data.schoolReportEdits).toEqual({ '130::2027-01-04': 'Typed meanwhile' });
  }, 20_000);

  it('say when others\u2019 changes stop coming in, whatever is changed here, and listen again by themselves', async () => {
    const cloud = new Cloud([task('one')]);
    const trouble: Trouble = {};
    const [ana, ben] = [await computer(cloud, 'Ana', trouble), await computer(cloud, 'Ben')];
    ben.patchTaskRow('one', { listingsCount: 2 }, 0);
    await sleep(1_000);
    trouble.cut?.();
    ana.patchTaskRow('one', { status: 'Completed' }, 0);
    ben.patchTaskRow('one', { time: '10:00' }, 0);
    await sleep(2_000);
    expect(ana.getState().save).toMatchObject({ kind: 'failed', error: expect.stringMatching(/stopped coming in/) });
    await sleep(14_500);
    expect(ana.getState().save.kind).toBe('saved');
    expect(ana.loadTasks().tasks[0]).toMatchObject({ status: 'Completed', time: '10:00' });
  }, 30_000);

  it('also hear of the other records again, after listening for them ended', async () => {
    const cloud = new Cloud([task('one')]);
    const trouble: Trouble = {};
    const [ana, ben] = [await computer(cloud, 'Ana', trouble), await computer(cloud, 'Ben')];
    trouble.cutVersion?.();
    ben.saveInternSchoolReportEditAtomic('131', '131::2027-01-04', 'Ben, in his', 0);
    await sleep(4_000);
    expect(ana.getState().save.kind).toBe('failed');
    await sleep(13_000);
    expect(ana.getState().save.kind).toBe('saved');
    expect(ana.loadSchoolReportEdits()).toEqual({ '131::2027-01-04': 'Ben, in his' });
  }, 30_000);

  it('keep a removal the server refused, to save again', async () => {
    const cloud = new Cloud([task('one')]);
    let refuse = false;
    const ana = await computer(cloud, 'Ana', { refuse: () => refuse });
    ana.patchTaskRow('one', { time: '9:00' }, 0);
    await sleep(1_000);
    refuse = true;
    ana.deleteTaskRow('one', 0);
    await sleep(1_000);
    expect(ana.getState().save).toMatchObject({ kind: 'failed' });
    expect(names(ana)).toEqual([]);
    refuse = false;
    await ana.saveNow();
    await sleep(50);
    expect(cloud.tasks.get('one')?.data.removed).toBe(true);
    expect(ana.getState().save.kind).toBe('saved');
  }, 20_000);

  it('settle a large import part by part, when a later part is refused', async () => {
    const cloud = new Cloud([task('a', { listingsCount: 3 })]);
    let saves = 0;
    let refuse = false;
    const ana = await computer(cloud, 'Ana', { refuse: () => refuse && ++saves === 2 });
    ana.patchTaskRow('a', { time: '9:00' }, 0);
    await sleep(1_000);
    refuse = true;
    ana.incrementTaskCountAtomic('a', 'listingsCount', 1, 0);
    for (let n = 0; n < 500; n++) ana.upsertTaskRow(task(`import-${n}`, { day: 5, date: '2027-01-05' }), 0);
    await sleep(1_500);
    expect(ana.getState().save.kind).toBe('failed');
    cloud.save({ id: 'import-5', fields: { status: 'Completed' }, counts: {} }, 'Ben');
    await sleep(100);
    await ana.saveNow();
    await sleep(100);
    expect(cloud.tasks.size).toBe(501);
    expect(cloud.tasks.get('a')?.data.listingsCount).toBe(4);
    expect(cloud.tasks.get('import-5')?.data.status).toBe('Completed');
  }, 20_000);

  it('keep both changes to a task never saved on its own before, once one has heard of the other', async () => {
    const cloud = new Cloud([task('one')]);
    const ana = await computer(cloud, 'Ana');
    cloud.save({ id: 'one', whole: true, fields: { ...task('one'), time: '9:00' }, counts: {} }, 'Ben');
    ana.patchTaskRow('one', { status: 'Completed' }, 0);
    await sleep(1_500);
    expect(cloud.tasks.get('one')?.data).toMatchObject({ time: '9:00', status: 'Completed' });
    expect(ana.loadTasks().tasks[0]).toMatchObject({ time: '9:00', status: 'Completed' });
  }, 20_000);

  it('do not undo later changes with a copy left from when both saved the same', async () => {
    const cloud = new Cloud([task('one')]);
    const nina = { employeeId: 'APG-2027-152', fullName: 'Nina Lopez', department: 'IT', status: 'Active' as const };
    const kept = [new Map<string, string>(), new Map<string, string>()];
    const pages = [await computer(cloud, 'Ana', {}, kept[0]), await computer(cloud, 'Ben', {}, kept[1])];
    cloud.setRoster([nina]);
    await sleep(9_000);
    for (const page of pages) expect(page.loadInternDirectory().map((p) => p.display_name)).toContain('NINA');
    for (const browser of kept) expect(browser.has('apg-progress-live-unsaved')).toBe(false);
  }, 20_000);

  it('leave a task removed by someone else removed, when the computer that added it opens again', async () => {
    const cloud = new Cloud([]);
    const kept = new Map<string, string>();
    const first = await computer(cloud, 'Ana', {}, kept);
    first.upsertTaskRow(task('new'), 0);
    await sleep(500);
    // The server has it, and Ana's browser closed before it heard so.
    const outbox = JSON.stringify({ new: { removed: false, whole: true, fields: [], counts: {}, task: task('new') } });
    await sleep(1_000);
    const ben = await computer(cloud, 'Ben');
    ben.deleteTaskRow('new', 0);
    await sleep(1_000);
    kept.set('apg-progress-live-outbox', outbox);
    // Nobody saved the records whole since: they would hold the removal, and it is not told again.
    cloud.text = cloud.text.replace(/"liveMark":\{"seconds":\d+/, '"liveMark":{"seconds":1000');
    const again = await computer(cloud, 'Ana', {}, kept);
    await sleep(1_500);
    for (const page of [again, ben]) expect(names(page)).toEqual([]);
    expect(cloud.tasks.get('new')?.data.removed).toBe(true);
  }, 20_000);

  /** A browser with changes never saved, from when the page saved the records whole; the tasks were each saved since. */
  async function leftBehind(cloud: Cloud): Promise<Map<string, string>> {
    const kept = new Map<string, string>();
    const ana = await computer(cloud, 'Ana', { listen: (page) => new page.RefusedError('No rule yet.') }, kept);
    ana.patchTaskRow('x', { status: 'Completed' }, 0);
    ana.deleteTaskRow('y', 0);
    ana.upsertTaskRow(task('z'), 0);
    ana.saveInternSchoolReportEditAtomic('130', '130::2027-01-04', 'Ana, in her words', 0);
    await sleep(100);
    cloud.save({ id: 'x', whole: true, fields: { ...task('x'), time: '10:00' }, counts: {} }, 'Ben');
    cloud.save({ id: 'y', whole: true, fields: { ...task('y') }, counts: {} }, 'Ben');
    return new Map(kept);
  }

  it('save what a browser kept from before, task by task, and are live at once', async () => {
    const cloud = new Cloud([task('x'), task('y')]);
    const kept = await leftBehind(cloud);
    // The page that was left never got to save it.
    cloud.version = JSON.parse(kept.get('apg_progress_sync_v1')!).version;
    const [again, ben] = [await computer(cloud, 'Ana', {}, kept), await computer(cloud, 'Ben')];
    expect(again.getState()).toMatchObject({ phase: { kind: 'ready' }, live: true });
    await sleep(5_000);
    for (const page of [again, ben]) {
      expect(names(page)).toEqual(['x', 'z']);
      expect(page.loadTasks().tasks.find((t) => t.id === 'x')).toMatchObject({ status: 'Completed', time: '10:00' });
      expect(page.loadSchoolReportEdits()).toEqual({ '130::2027-01-04': 'Ana, in her words' });
    }
    expect(again.getState().save.kind).toBe('saved');
  }, 20_000);

  it('are live after the choice between what was saved and what a browser kept, either way', async () => {
    for (const keep of ['saved', 'mine'] as const) {
      const cloud = new Cloud([task('x'), task('y')]);
      const kept = await leftBehind(cloud);
      cloud.version = 7;
      const again = await computer(cloud, 'Ana', {}, kept);
      expect(again.getState().phase.kind).toBe('choose');
      await again.choose(keep);
      expect(again.getState()).toMatchObject({ phase: { kind: 'ready' }, live: true });
      expect(names(again)).toEqual(keep === 'saved' ? ['x', 'y'] : ['x', 'z']);
      expect(again.loadTasks().tasks[0]).toMatchObject({ time: '10:00', status: keep === 'saved' ? 'In progress' : 'Completed' });
    }
  }, 20_000);
});
