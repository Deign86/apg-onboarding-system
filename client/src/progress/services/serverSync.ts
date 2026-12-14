/**
 * Keeps the Daily Progress Report's records on this app's server (progress/), beside APG Onboard's records, and signs
 * in with the same HR account as Onboard and Certify.
 *
 * This is the drive-sync branch's design with the server in place of Google Drive: one records file with a version,
 * every change saved a few seconds later, and a save that never overwrites what another computer saved since (the
 * person chooses instead). Changes not yet saved survive a closed page: this browser keeps them and saves them the next
 * time, unless the server's records changed meanwhile, which again asks.
 *
 * The interns come from APG Onboard: each time the records open, Onboard's interns are brought into the intern
 * directory by employee ID. Without Onboard's answer the page still opens, and names are typed as before.
 */
import { DprModuleBackup, exportModuleBackup, mergeOnboardInterns, OnboardIntern, onRecordsChanged, openRecords, parseModuleBackupJson } from './storage';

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
  /** The signed-in HR account's name. */
  user: string;
  /** What happened to APG Onboard's interns when the records opened. */
  interns: { kind: 'none' } | { kind: 'merged'; count: number; changed: number } | { kind: 'unavailable'; error: string };
}

interface Memo {
  version: number;
  unsaved: boolean;
}

interface ServerRecords {
  version: number;
  savedAt: string | null;
  savedBy: string | null;
  backup: unknown;
}

const MEMO_KEY = 'apg_progress_sync_v1';
const SAVE_DELAY_MS = 2500;

let state: SyncState = { phase: { kind: 'checking' }, save: { kind: 'saved' }, user: '', interns: { kind: 'none' } };
const listeners = new Set<() => void>();
let memo: Memo | null = null;
let lastSaved = '';
let pending: ServerRecords | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let saving: Promise<void> | null = null;
let saveAgain = false;
let unsubscribe: (() => void) | null = null;

function set(patch: Partial<SyncState>): void {
  state = { ...state, ...patch };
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

/** A request the server answered with an error, with what it said. */
export class ServerError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body: Record<string, unknown>,
  ) {
    super(message);
  }
}

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...init,
      credentials: 'same-origin',
      headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers as Record<string, string> | undefined) },
    });
  } catch {
    throw new ServerError(0, "Can't reach the Daily Progress server. Check that this computer is on the office network.", {});
  }
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) throw new ServerError(response.status, typeof body.error === 'string' ? body.error : `The server answered with an error (${response.status}).`, body);
  return body as T;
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
    // A full browser store only loses the memo; the server still has the records.
  }
}

const recordsData = (): string => JSON.stringify(exportModuleBackup().data);
const savedAtNow = (): string => new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const message = (error: unknown): string => (error instanceof Error ? error.message : 'Something went wrong.');
const signedOut = (error: unknown): boolean => error instanceof ServerError && error.status === 401;

/** On page load: if this browser is signed in (to Onboard, Certify or here), open the records. */
export async function start(): Promise<void> {
  try {
    const auth = await api<{ setupRequired: boolean; user: { name: string } | null }>('/auth/state');
    if (!auth.user) {
      set({ phase: { kind: 'signed-out', setupRequired: auth.setupRequired } });
      return;
    }
    set({ user: auth.user.name });
    await openFromServer();
  } catch (error) {
    set({ phase: { kind: 'failed', error: message(error) } });
  }
}

/** Signs in with the HR account (the same as APG Onboard's) and opens the records. */
export async function signInAndOpen(email: string, password: string): Promise<void> {
  set({ phase: { kind: 'opening' } });
  try {
    const result = await api<{ user: { name: string } }>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
    set({ user: result.user?.name ?? '' });
    await openFromServer();
  } catch (error) {
    set({ phase: { kind: 'signed-out', error: message(error) } });
  }
}

export async function signOut(): Promise<void> {
  if (hasUnsavedChanges()) await saveNow();
  await api('/auth/logout', { method: 'POST', body: '{}' }).catch(() => undefined);
  window.location.reload();
}

async function openFromServer(): Promise<void> {
  set({ phase: { kind: 'opening' } });
  try {
    const records = await api<ServerRecords>('/records');
    if (!records.backup) {
      set({ phase: { kind: 'first-run' } });
      return;
    }
    const kept = readMemo();
    if (kept?.unsaved) {
      if (kept.version === records.version) {
        await load(records, true);
      } else {
        pending = records;
        set({ phase: { kind: 'choose', savedBy: records.savedBy ?? undefined, savedAt: records.savedAt ?? undefined } });
      }
      return;
    }
    await load(records, false);
  } catch (error) {
    if (signedOut(error)) set({ phase: { kind: 'signed-out' } });
    else set({ phase: { kind: 'failed', error: message(error) } });
  }
}

function readBackup(value: unknown): DprModuleBackup {
  try {
    return parseModuleBackupJson(JSON.stringify(value));
  } catch (error) {
    throw new Error(`The records on the server could not be read: ${message(error)}`);
  }
}

async function load(records: ServerRecords, keepLocalChanges: boolean): Promise<void> {
  const backup = readBackup(records.backup);
  openRecords(backup, keepLocalChanges);
  lastSaved = keepLocalChanges ? JSON.stringify(backup.data) : recordsData();
  writeMemo({ version: records.version, unsaved: keepLocalChanges });
  await bringInInterns();
  ready();
  if (keepLocalChanges || recordsData() !== lastSaved) void saveNow();
}

/** APG Onboard's interns, into the intern directory. A failure only means names are typed. */
async function bringInInterns(): Promise<void> {
  try {
    const roster = await api<OnboardIntern[]>('/interns');
    const changed = mergeOnboardInterns(roster);
    set({ interns: { kind: 'merged', count: roster.length, changed } });
  } catch (error) {
    set({ interns: { kind: 'unavailable', error: message(error) } });
  }
}

function ready(): void {
  unsubscribe?.();
  unsubscribe = onRecordsChanged(changed);
  set({ phase: { kind: 'ready' }, save: { kind: 'saved' } });
}

/** First run, when the server has no records: start from a backup file's text, or from nothing. */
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
    const saved = await api<{ version: number }>('/records', { method: 'PUT', body: JSON.stringify({ baseVersion: 0, backup }) });
    openRecords(backup, false);
    lastSaved = recordsData();
    writeMemo({ version: saved.version, unsaved: false });
    await bringInInterns();
    ready();
    if (recordsData() !== lastSaved) void saveNow();
  } catch (error) {
    if (error instanceof ServerError && error.status === 409) {
      // Someone else started the records meanwhile: open theirs.
      await openFromServer();
      return;
    }
    set({ phase: { kind: 'failed', error: message(error) } });
  }
}

/** When this browser has unsaved changes and the server's records changed too: keep the server's, or this browser's. */
export async function choose(keep: 'server' | 'mine'): Promise<void> {
  if (!pending) return;
  const records = pending;
  pending = null;
  set({ phase: { kind: 'opening' } });
  try {
    await load(records, keep === 'mine');
  } catch (error) {
    set({ phase: { kind: 'failed', error: message(error) } });
  }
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
      const saved = await api<{ version: number }>('/records', {
        method: 'PUT',
        body: JSON.stringify({ baseVersion: memo.version, backup, overwrite }),
      });
      lastSaved = JSON.stringify(backup.data);
      writeMemo({ version: saved.version, unsaved: recordsData() !== lastSaved });
      set({ save: { kind: 'saved', at: savedAtNow() } });
    } catch (error) {
      if (error instanceof ServerError && error.status === 409) {
        const { savedBy, savedAt } = error.body as { savedBy?: string; savedAt?: string };
        set({ save: { kind: 'conflict', savedBy, savedAt } });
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
    await api('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
    set({ save: { kind: 'waiting' } });
    await saveNow();
  } catch (error) {
    set({ save: { kind: 'failed', error: message(error) } });
  }
}

/** After a conflict: drop this browser's unsaved changes and open what the server has. */
export function reloadFromServer(): void {
  if (memo) writeMemo({ ...memo, unsaved: false });
  window.location.reload();
}

/** Whether the page holds changes the server does not have yet. */
export function hasUnsavedChanges(): boolean {
  return Boolean(memo?.unsaved) && state.phase.kind === 'ready';
}
