/**
 * Keeps the Daily Progress Report's records where its backend keeps them (backend.ts): the office server for the web
 * version, Keystone's Firebase for the desktop app.
 *
 * This is the drive-sync branch's design: one records file with a version, every change saved a few seconds later, and
 * a save that never overwrites what another computer saved since (the person chooses instead). Changes not yet saved
 * survive a closed page: this browser keeps them and saves them the next time, unless the saved records changed
 * meanwhile, which again asks.
 *
 * In the desktop app the records are kept live instead (liveSync.ts): each task is saved on its own as it changes, every
 * other computer's changes come in as they are made, and nobody is asked whose to keep. Until Keystone allows the tasks
 * saved one by one, the records are saved whole there too.
 *
 * The interns come from the backend too: when the records open, and each time their list changes after that, they are
 * brought into the intern directory by employee ID. Without its answer the page still opens, and names are typed as before.
 */
import { type Backend, ConflictError, type SavedRecords, SignedOutError } from './backend';
import { setNotSaved } from '../../stage';
import { changesBetween, otherOf } from './live';
import { type Leftover, type LiveSession, openLive } from './liveSync';
import {
  DprModuleBackup,
  exportModuleBackup,
  type LiveMark,
  mergeOnboardInterns,
  notifyRemoteChanges,
  onRecordsChanged,
  type OnboardIntern,
  openRecords,
  parseModuleBackupJson,
} from './storage';

export type Phase =
  | { kind: 'checking' }
  | { kind: 'signed-out'; error?: string; setupRequired?: boolean }
  | { kind: 'opening' }
  | { kind: 'first-run'; error?: string }
  | { kind: 'choose'; savedBy?: string; savedAt?: string }
  | { kind: 'ready' }
  | { kind: 'failed'; error: string };

export type SaveState =
  | { kind: 'saved'; at?: string }
  | { kind: 'waiting' }
  | { kind: 'saving' }
  | { kind: 'sign-in' }
  | { kind: 'conflict'; savedBy?: string; savedAt?: string }
  | { kind: 'failed'; error: string };

export interface SyncState {
  phase: Phase;
  save: SaveState;
  /** The signed-in person's name. */
  user: string;
  /** What happened to the backend's interns when the records opened. */
  interns: { kind: 'none' } | { kind: 'merged'; count: number; changed: number } | { kind: 'unavailable'; error: string };
  /** Whether other computers' changes come in as they are made (liveSync.ts). */
  live: boolean;
  /** No internet, or Keystone out of reach: what is changed here is kept in this browser until it is back. */
  offline: boolean;
}

interface Memo {
  version: number;
  unsaved: boolean;
}

const MEMO_KEY = 'apg_progress_sync_v1';
const SAVE_DELAY_MS = 2500;

let state: SyncState = { phase: { kind: 'checking' }, save: { kind: 'saved' }, user: '', interns: { kind: 'none' }, live: false, offline: false };
const listeners = new Set<() => void>();
let memo: Memo | null = null;
let lastSaved = '';
let pending: SavedRecords | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let saving: Promise<void> | null = null;
let saveAgain = false;
let unsubscribe: (() => void) | null = null;
let backend: Backend;
let live: LiveSession | null = null;
let stopInterns: (() => void) | null = null;
/** Up to when the records saved whole hold the tasks saved on their own (liveSync.ts), said again in each such save. */
let wholeMark: LiveMark | undefined;

/** Names where the records are kept. Called once, before the page shows. */
export function useBackend(chosen: Backend): void {
  backend = chosen;
}

export function words(): Backend['words'] {
  return backend.words;
}

function set(patch: Partial<SyncState>): void {
  state = { ...state, ...patch };
  state.offline = outOfReach();
  setNotSaved(state.save.kind === 'failed' || state.save.kind === 'conflict' || state.save.kind === 'sign-in');
  listeners.forEach((l) => l());
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getState(): SyncState {
  return state;
}

function readMemo(): Memo | null {
  try {
    const raw = window.localStorage.getItem(MEMO_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Memo>;
    if (typeof parsed.version !== 'number') return null;
    return { version: parsed.version, unsaved: parsed.unsaved === true };
  } catch {
    return null;
  }
}

function writeMemo(next: Memo): void {
  memo = next;
  try {
    window.localStorage.setItem(MEMO_KEY, JSON.stringify(next));
  } catch {
    // A full browser store only loses the memo; the records are still saved.
  }
}

const recordsData = (): string => JSON.stringify(exportModuleBackup().data);
const savedAtNow = (): string => new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const message = (error: unknown): string => (error instanceof Error ? error.message : 'Something went wrong.');
const signedOut = (error: unknown): boolean => error instanceof SignedOutError;

/** How long the server is not heard before the page says so: a connection made again at once is not worth a word. */
const UNHEARD_MS = 2_000;
let unheard = false;
let unheardTimer: ReturnType<typeof setTimeout> | undefined;

/** The office server may be this very computer, which needs no internet: there, only once a save did not go through. */
function outOfReach(): boolean {
  return unheard || (navigator.onLine === false && (state.live || state.save.kind === 'failed'));
}

function tellReach(): void {
  const before = state.offline;
  if (outOfReach() === before) return;
  set({});
  // What could not be saved without it goes now.
  if (before && state.save.kind === 'failed') void saveNow();
}

/** Told by the live listener, which knows of a connection that is up but leads nowhere. */
function heardServer(heard: boolean): void {
  clearTimeout(unheardTimer);
  if (heard) {
    unheard = false;
    tellReach();
  } else {
    unheardTimer = setTimeout(() => {
      unheard = true;
      tellReach();
    }, UNHEARD_MS);
  }
}

let watchesNetwork = false;

function watchNetwork(): void {
  if (watchesNetwork) return;
  watchesNetwork = true;
  window.addEventListener('online', tellReach);
  window.addEventListener('offline', tellReach);
  tellReach();
}

let started: Promise<void> | null = null;

/**
 * If this computer is signed in already, open the records. Once: the page the systems share opens them ahead of their
 * screen (desktop/stage.tsx), which then finds them open. What failed is tried again.
 */
export function start(): Promise<void> {
  watchNetwork();
  if (!started || state.phase.kind === 'failed') started = openNow();
  return started;
}

async function openNow(): Promise<void> {
  if (state.phase.kind === 'failed') set({ phase: { kind: 'opening' } });
  try {
    const auth = await backend.signedIn();
    if (auth.user === null) {
      set({ phase: { kind: 'signed-out', setupRequired: auth.setupRequired, error: auth.error } });
      return;
    }
    set({ user: auth.user });
    await openSaved();
  } catch (error) {
    set({ phase: { kind: 'failed', error: message(error) } });
  }
}

/** Signs in and opens the records. */
export async function signInAndOpen(email: string, password: string): Promise<void> {
  set({ phase: { kind: 'opening' } });
  try {
    set({ user: await backend.signIn(email, password) });
    await openSaved();
  } catch (error) {
    set({ phase: { kind: 'signed-out', error: message(error) } });
  }
}

export async function signOut(): Promise<void> {
  if (hasUnsavedChanges()) await saveNow();
  live?.stop();
  live = null;
  stopInterns?.();
  stopInterns = null;
  await backend.signOut();
  window.location.reload();
}

/** With `keepMine`, this browser's changes not saved yet stay, whatever was saved since. */
async function openSaved(keepMine = false): Promise<void> {
  set({ phase: { kind: 'opening' } });
  try {
    const records = await backend.read();
    if (!records.backup) {
      set({ phase: { kind: 'first-run' } });
      return;
    }
    const kept = readMemo();
    const unsaved = kept?.unsaved === true;
    if (unsaved && kept?.version !== records.version && !keepMine) {
      pending = records;
      set({ phase: { kind: 'choose', savedBy: records.savedBy ?? undefined, savedAt: records.savedAt ?? undefined } });
      return;
    }
    if (backend.live && (await openLiveRecords(records, unsaved))) return;
    await load(records, unsaved);
  } catch (error) {
    if (signedOut(error)) set({ phase: { kind: 'signed-out' } });
    else set({ phase: { kind: 'failed', error: message(error) } });
  }
}

/**
 * Opens the records live. Answers false when the backend refused the tasks saved one by one: they are then saved whole.
 * With `unsaved`, the changes this browser kept from when it saved them whole go out one by one too: saved whole, a task
 * somebody saved on its own meanwhile would take its place.
 */
async function openLiveRecords(records: SavedRecords, unsaved: boolean): Promise<boolean> {
  const session = await openLive(
    {
      live: backend.live!,
      read: () => backend.read(),
      write: (backup, baseVersion, overwrite) => backend.write(backup, baseVersion, overwrite),
      readBackup,
      saveState: (save) => set({ save }),
      reach: heardServer,
      version: (version) => writeMemo({ version, unsaved: false }),
    },
    records,
    unsaved ? leftover(records) : undefined,
  );
  if (!session) return false;
  live = session;
  lastSaved = recordsData();
  await bringInInterns();
  set({ phase: { kind: 'ready' }, live: true });
  hearInterns();
  return true;
}

/** What this browser changed in the records and never saved, from the time it saved them whole. */
function leftover(records: SavedRecords): Leftover {
  const saved = readBackup(records.backup);
  openRecords(saved, true);
  const { data } = exportModuleBackup();
  return { tasks: changesBetween(saved.data.tasks, data.tasks), base: otherOf(saved.data), mine: otherOf(data) };
}

function readBackup(value: unknown): DprModuleBackup {
  try {
    return parseModuleBackupJson(JSON.stringify(value));
  } catch (error) {
    throw new Error(`The saved records could not be read: ${message(error)}`);
  }
}

async function load(records: SavedRecords, keepLocalChanges: boolean): Promise<void> {
  const backup = readBackup(records.backup);
  wholeMark = backup.data.liveMark;
  openRecords(backup, keepLocalChanges);
  lastSaved = keepLocalChanges ? JSON.stringify(backup.data) : recordsData();
  writeMemo({ version: records.version, unsaved: keepLocalChanges });
  await bringInInterns();
  ready();
  if (keepLocalChanges || recordsData() !== lastSaved) void saveNow();
}

let toldToday = '';

/** How many interns are in today, for Keystone's Home (Backend.shareToday); said once each time it changes. */
export function shareToday(date: string, present: number, of: number): void {
  const now = `${date} ${present} ${of}`;
  if (now === toldToday || state.phase.kind !== 'ready') return;
  toldToday = now;
  void backend.shareToday?.(date, present, of);
}

/** The backend's interns, into the intern directory. A failure only means names are typed. */
async function bringInInterns(): Promise<void> {
  try {
    takeInInterns(await backend.interns());
  } catch (error) {
    set({ interns: { kind: 'unavailable', error: message(error) } });
  }
}

/** Answers how many interns were added or changed. */
function takeInInterns(roster: OnboardIntern[]): number {
  const changed = mergeOnboardInterns(roster);
  // The roster also lists past interns, so they are archived here too; the count is the ones still on OJT.
  set({ interns: { kind: 'merged', count: roster.filter((intern) => intern.status === 'Active').length, changed } });
  return changed;
}

/** An intern added or changed in Onboard while the page is open shows on it too. */
function hearInterns(): void {
  stopInterns?.();
  stopInterns = backend.watchInterns?.((roster) => {
    if (state.phase.kind === 'ready' && takeInInterns(roster)) notifyRemoteChanges();
  }) ?? null;
}

function ready(): void {
  unsubscribe?.();
  unsubscribe = onRecordsChanged(changed);
  set({ phase: { kind: 'ready' }, save: { kind: 'saved' } });
  hearInterns();
}

/** First run, when nothing was saved yet: start from a backup file's text, or from nothing. */
export async function startRecords(backupText: string | null): Promise<void> {
  let backup: DprModuleBackup;
  try {
    backup = parseModuleBackupJson(
      backupText ?? JSON.stringify({ schemaVersion: 1, module: 'apg-daily-progress-report', data: { tasks: [], internRoster: [] } }),
    );
  } catch (error) {
    set({ phase: { kind: 'first-run', error: message(error) } });
    return;
  }
  set({ phase: { kind: 'opening' } });
  try {
    const version = await backend.write(backup, 0, false);
    openRecords(backup, false);
    lastSaved = recordsData();
    writeMemo({ version, unsaved: false });
    await bringInInterns();
    ready();
    if (recordsData() !== lastSaved) void saveNow();
  } catch (error) {
    if (error instanceof ConflictError) {
      // Someone else started the records meanwhile: open theirs.
      await openSaved();
      return;
    }
    set({ phase: { kind: 'failed', error: message(error) } });
  }
}

/** When this browser has unsaved changes and the saved records changed too: keep the saved ones, or this browser's. */
export async function choose(keep: 'saved' | 'mine'): Promise<void> {
  if (!pending) return;
  const { version } = pending;
  pending = null;
  if (keep === 'saved') writeMemo({ version, unsaved: false });
  await openSaved(keep === 'mine');
}

export function retryOpen(): void {
  void start();
}

function changed(): void {
  if (!memo) return;
  if (!memo.unsaved) writeMemo({ ...memo, unsaved: true });
  if (state.save.kind === 'conflict' || state.save.kind === 'sign-in') return;
  if (state.save.kind !== 'saving') set({ save: { kind: 'waiting' } });
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void saveNow();
  }, SAVE_DELAY_MS);
}

/** Saves the records now. With overwrite, replaces what another computer saved since. */
export async function saveNow(overwrite = false): Promise<void> {
  if (live) return live.saveNow();
  if (saving) {
    saveAgain = true;
    return saving;
  }
  saving = (async () => {
    if (!memo) return;
    const data = recordsData();
    if (data === lastSaved) {
      writeMemo({ ...memo, unsaved: false });
      set({ save: { kind: 'saved', at: state.save.kind === 'saved' ? state.save.at : undefined } });
      return;
    }
    set({ save: { kind: 'saving' } });
    try {
      const backup = exportModuleBackup();
      const saved = JSON.stringify(backup.data);
      if (wholeMark) backup.data.liveMark = wholeMark;
      const version = await backend.write(backup, memo.version, overwrite);
      lastSaved = saved;
      writeMemo({ version, unsaved: recordsData() !== lastSaved });
      set({ save: { kind: 'saved', at: savedAtNow() } });
    } catch (error) {
      if (error instanceof ConflictError) {
        set({ save: { kind: 'conflict', savedBy: error.savedBy, savedAt: error.savedAt } });
      } else if (signedOut(error)) {
        set({ save: { kind: 'sign-in' } });
      } else {
        set({ save: { kind: 'failed', error: message(error) } });
      }
    }
  })();
  try {
    await saving;
  } finally {
    saving = null;
  }
  if (saveAgain) {
    saveAgain = false;
    if (state.save.kind !== 'conflict' && state.save.kind !== 'sign-in') await saveNow();
  }
}

/** After the sign-in ran out: sign in again and save what is waiting. */
export async function signInAgain(email: string, password: string): Promise<void> {
  try {
    await backend.signIn(email, password);
    set({ save: { kind: 'waiting' } });
    await saveNow();
  } catch (error) {
    set({ save: { kind: 'failed', error: message(error) } });
  }
}

/** After a conflict: drop this browser's unsaved changes and open what was saved. */
export function reloadSaved(): void {
  if (memo) writeMemo({ ...memo, unsaved: false });
  window.location.reload();
}

/** Whether the page holds changes not saved yet. */
export function hasUnsavedChanges(): boolean {
  if (live) return live.hasUnsavedChanges() && state.phase.kind === 'ready';
  return Boolean(memo?.unsaved) && state.phase.kind === 'ready';
}
