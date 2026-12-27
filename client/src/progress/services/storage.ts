import { InternProfile, InternStatus, InternTurnoverDocument, TaskRecord, TaskStatus } from '../types';
import {
  findInternProfile,
  formatInternApgId,
  formatTitleCaseName,
  getFirstName,
  getHistoricalAliases,
  isLegacyOrBelow90EmployeeNo,
  parseInternApgId,
  setHistoricalAliases,
} from '../data/internDirectory';
import { mergeRoster } from './roster';

export const STORAGE_KEYS = {
  TASKS: 'apg_dpr_tasks_v1',
  TASK_DELTAS: 'apg_dpr_task_deltas_v2',
  TASK_DELETED_IDS: 'apg_dpr_task_deleted_ids_v2',
  INTERN_DIRECTORY: 'apg_dpr_intern_directory_v1',
  INTERN_ROSTER: 'apg_dpr_intern_roster_v1',
  ARCHIVED_INTERNS: 'apg_dpr_archived_interns_v1',
  EMPLOYEE_NUMBERS: 'apg_dpr_employee_numbers_v1',
  SCHOOL_REPORT_EDITS: 'apg_dpr_school_report_edits_v1',
  SCHOOL_REPORT_BY_EMP_PREFIX: 'apg_dpr_school_report_emp_',
  INTERN_TURNOVERS: 'apg_dpr_intern_turnovers_v1',
  TURNOVER_BY_EMP_PREFIX: 'apg_dpr_turnover_emp_',
  MIGRATIONS: 'apg_dpr_migrations_v1',
} as const;

/** No records live in the code: employee numbers come from the intern directory kept with the records. */
export const DEFAULT_EMPLOYEE_NUMBERS: Record<string, string> = {};

const LEGACY_KEYS = {
  TASKS: 'apg_plain_tasks_v3',
  INTERN_ROSTER: 'apg_intern_roster_v3',
  ARCHIVED_INTERNS: 'apg_archived_interns_v1',
  SCHOOL_REPORT_EDITS: 'apg_school_report_edits_v1',
  INTERN_TURNOVERS: 'apg_intern_turnovers_v1',
} as const;

export const LEGACY_MIGRATION_KEYS = {
  completedChecklistsSynced: 'apg_completed_checklists_synced_v1',
  clearedPrefilledListingTime: 'apg_cleared_prefilled_listing_time_v1',
  mergedMarAug2026: 'apg_merged_mar_aug_2026_v1',
  removedMaamJeanCris: 'apg_removed_maam_jean_cris_v1',
  syncedApbackup20261125: 'apg_synced_apbackup_20261125_v1',
  indexedRowStoreMigratedV2: 'apg_indexed_row_store_v2',
  syncedNov2026GoogleDocV1: 'apg_synced_nov2026_gdoc_v1',
  cleanedLegacyCompletedFromActiveV1: 'apg_cleaned_legacy_completed_from_active_v1',
} as const;

export type MigrationFlagKey = keyof typeof LEGACY_MIGRATION_KEYS;

export interface DprModuleBackupData {
  tasks: TaskRecord[];
  internDirectory?: InternProfile[];
  internRoster: string[];
  archivedInterns: string[];
  employeeNumbers?: Record<string, string>;
  schoolReportEdits: Record<string, string>;
  internTurnovers: Record<string, InternTurnoverDocument>;
  /** Old first names and nicknames → employee number, kept for reference. */
  historicalAliases?: Record<string, string>;
  /** Interns from before the employee-number directory, kept for reference. */
  legacyInterns?: InternProfile[];
  /**
   * In the desktop app, where each task is also saved on its own (live.ts): the time of the last task saved that way
   * these records already hold. Tasks saved later are read on top of them.
   */
  liveMark?: LiveMark;
}

/** A time Firestore stamped, exactly: seconds and nanoseconds. */
export interface LiveMark {
  seconds: number;
  nanoseconds: number;
}

export interface DprModuleBackup {
  schemaVersion: 1;
  module: 'apg-daily-progress-report';
  exportedAt: string;
  data: DprModuleBackupData;
}

export interface DprDatabaseAdapter {
  upsertTaskRow?: (task: TaskRecord) => void | Promise<void>;
  patchTaskRow?: (taskId: string, patch: Partial<TaskRecord>) => void | Promise<void>;
  incrementTaskCount?: (
    taskId: string,
    field: 'listingsCount' | 'inquiriesCount',
    delta: number
  ) => void | Promise<void>;
  deleteTaskRow?: (taskId: string) => void | Promise<void>;
  saveInternSchoolReportEdit?: (
    employeeNo: string,
    entryKey: string,
    value: string
  ) => void | Promise<void>;
  saveInternTurnoverDraft?: (
    employeeNo: string,
    doc: InternTurnoverDocument
  ) => void | Promise<void>;
  saveInternProfile?: (profile: InternProfile) => void | Promise<void>;
}

let activeDatabaseAdapter: DprDatabaseAdapter | null = null;

export function registerDatabaseAdapter(adapter: DprDatabaseAdapter | null): void {
  activeDatabaseAdapter = adapter;
}

function getSafeStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function readJson<T>(key: string): T | null {
  const store = getSafeStorage();
  if (!store) return null;
  try {
    const raw = store.getItem(key);
    if (raw === null) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

const changeListeners = new Set<() => void>();
let quiet = 0;

/** Called after every save of the module's records, so they can be saved to the server. */
export function onRecordsChanged(listener: () => void): () => void {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

function notifyRecordsChanged(): void {
  if (quiet > 0) return;
  changeListeners.forEach((listener) => listener());
}

/** Runs `fn` without telling anyone the records changed: for what was read from elsewhere, which needs no saving. */
function quietly<T>(fn: () => T): T {
  quiet++;
  try {
    return fn();
  } finally {
    quiet--;
  }
}

/** One task as it was changed on this computer: which of its fields, by how much a count went up or down, or removed. */
export interface RowChange {
  id: string;
  /** Added: every field is new. */
  added?: boolean;
  removed?: boolean;
  /** A removed task as it was. */
  was?: TaskRecord;
  fields?: (keyof TaskRecord)[];
  /** A count raised or lowered by a button, as a difference, so two people's clicks add up. */
  counts?: Partial<Record<'listingsCount' | 'inquiriesCount', number>>;
}

const rowListeners = new Set<(change: RowChange) => void>();

/** Called for each task changed on this computer (not for tasks read from elsewhere), as it changes. */
export function onRowChanged(listener: (change: RowChange) => void): () => void {
  rowListeners.add(listener);
  return () => {
    rowListeners.delete(listener);
  };
}

function emitRow(change: RowChange): void {
  if (quiet > 0) return;
  // Saved again as it was: nothing changed.
  if (!change.added && !change.removed && !change.counts && change.fields?.length === 0) return;
  rowListeners.forEach((listener) => listener(change));
}

const TASK_FIELDS: (keyof TaskRecord)[] = [
  'year', 'month', 'day', 'date', 'assignedPerson', 'employeeNo', 'task', 'time',
  'inquiriesCount', 'listingsCount', 'status', 'details',
];

/** The fields that differ between two versions of a task; all of them for a task that was not there. */
function changedFields(before: TaskRecord | undefined, after: TaskRecord): RowChange {
  if (!before) return { id: after.id, added: true };
  const fields = TASK_FIELDS.filter((key) =>
    key === 'details'
      ? JSON.stringify(before.details ?? []) !== JSON.stringify(after.details ?? [])
      : before[key] !== after[key],
  );
  return { id: after.id, fields };
}

const remoteListeners = new Set<() => void>();

/** Called after records saved on another computer were brought in, so the page can show them. */
export function onRemoteChanges(listener: () => void): () => void {
  remoteListeners.add(listener);
  return () => {
    remoteListeners.delete(listener);
  };
}

export function notifyRemoteChanges(): void {
  remoteListeners.forEach((listener) => listener());
}

function writeJson<T>(key: string, value: T): boolean {
  notifyRecordsChanged();
  const store = getSafeStorage();
  if (!store) return false;
  try {
    store.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function readWithLegacyMigration<T>(
  namespacedKey: string,
  legacyKey: string,
  validator: (value: unknown) => value is T
): { value: T | null; fromStorage: boolean } {
  const current = readJson<unknown>(namespacedKey);
  if (current !== null && validator(current)) {
    return { value: current, fromStorage: true };
  }

  const legacy = readJson<unknown>(legacyKey);
  if (legacy !== null && validator(legacy)) {
    writeJson(namespacedKey, legacy);
    return { value: legacy, fromStorage: true };
  }

  return { value: null, fromStorage: false };
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((item) => typeof item === 'string');
}

function isStringRecord(v: unknown): v is Record<string, string> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  return Object.values(v as Record<string, unknown>).every((val) => typeof val === 'string');
}

function isTurnoverRecordMap(v: unknown): v is Record<string, InternTurnoverDocument> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  return Object.values(v as Record<string, unknown>).every(
    (doc) =>
      Boolean(doc) &&
      typeof doc === 'object' &&
      typeof (doc as InternTurnoverDocument).internKey === 'string' &&
      Array.isArray((doc as InternTurnoverDocument).rows)
  );
}

const VALID_STATUSES: ReadonlySet<string> = new Set<TaskStatus>([
  'In progress',
  'Blocked',
  'Completed',
]);

function isTaskRecord(item: unknown): item is TaskRecord {
  return (
    Boolean(item) &&
    typeof item === 'object' &&
    typeof (item as TaskRecord).id === 'string' &&
    typeof (item as TaskRecord).date === 'string' &&
    typeof (item as TaskRecord).assignedPerson === 'string' &&
    typeof (item as TaskRecord).task === 'string' &&
    VALID_STATUSES.has((item as TaskRecord).status)
  );
}

function isTaskRecordArray(v: unknown): v is TaskRecord[] {
  if (!Array.isArray(v)) return false;
  return v.every(isTaskRecord);
}

function isTaskRecordMap(v: unknown): v is Record<string, TaskRecord> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  return Object.values(v as Record<string, unknown>).every(isTaskRecord);
}

function loadMigrationFlags(): Partial<Record<MigrationFlagKey, boolean>> {
  const parsed = readJson<unknown>(STORAGE_KEYS.MIGRATIONS);
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    return parsed as Partial<Record<MigrationFlagKey, boolean>>;
  }
  return {};
}

export function hasMigrationFlag(flag: MigrationFlagKey): boolean {
  const flags = loadMigrationFlags();
  if (flags[flag]) return true;

  const store = getSafeStorage();
  if (!store) return false;
  try {
    const legacyVal = store.getItem(LEGACY_MIGRATION_KEYS[flag]);
    if (legacyVal) {
      markMigrationFlag(flag);
      return true;
    }
  } catch {
  }
  return false;
}

/**
 * Notes that this browser ran a one-time change. The notes are this browser's bookkeeping, never part of the
 * records, so writing one is no change to save; and one already noted is not written again.
 */
export function markMigrationFlag(flag: MigrationFlagKey): void {
  const flags = loadMigrationFlags();
  if (flags[flag]) return;
  flags[flag] = true;
  quietly(() => writeJson(STORAGE_KEYS.MIGRATIONS, flags));
}

const pendingDebouncedJobs = new Map<string, { timer: ReturnType<typeof setTimeout>; fn: () => void }>();

export function scheduleDebouncedWrite(key: string, fn: () => void, delayMs = 600): void {
  const existing = pendingDebouncedJobs.get(key);
  if (existing) {
    clearTimeout(existing.timer);
  }
  const timer = setTimeout(() => {
    pendingDebouncedJobs.delete(key);
    fn();
  }, delayMs);
  pendingDebouncedJobs.set(key, { timer, fn });
}

export function flushPendingWrites(): void {
  if (pendingDebouncedJobs.size === 0) return;
  const jobs = Array.from(pendingDebouncedJobs.values());
  pendingDebouncedJobs.clear();
  for (const job of jobs) {
    clearTimeout(job.timer);
    try {
      job.fn();
    } catch {
    }
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', flushPendingWrites);
  window.addEventListener('pagehide', flushPendingWrites);
}

let empNoByDisplay: Record<string, string> = {};
let legacyInterns: InternProfile[] = [];

function rememberDirectory(directory: InternProfile[]): void {
  empNoByDisplay = Object.fromEntries(
    directory.map((p) => [p.display_name.trim().toUpperCase(), p.employee_no.trim()])
  );
}

class IndexedTaskRepository {
  private initialized = false;
  private tasksById = new Map<string, TaskRecord>();
  private deltaRowsById: Record<string, TaskRecord> = {};
  private deletedIds = new Set<string>();
  private monthIndex = new Map<string, Set<string>>();
  private dateIndex = new Map<string, Set<string>>();
  private empNoIndex = new Map<string, Set<string>>();
  private personIndex = new Map<string, Set<string>>();

  private getMonthKey(year: number, month: number): string {
    return `${year}-${String(month).padStart(2, '0')}`;
  }

  private normalizeTask(t: TaskRecord): TaskRecord {
    const cleanPerson = t.assignedPerson.trim().toUpperCase();
    const resolvedEmpNo =
      (t.employeeNo && !t.employeeNo.trim().toUpperCase().startsWith('LEGACY-')
        ? t.employeeNo.trim()
        : '') ||
      empNoByDisplay[cleanPerson] ||
      t.employeeNo;
    if (resolvedEmpNo && t.employeeNo !== resolvedEmpNo) {
      return { ...t, assignedPerson: cleanPerson, employeeNo: resolvedEmpNo };
    }
    return t;
  }

  private indexTask(task: TaskRecord): void {
    const mKey = this.getMonthKey(task.year, task.month);
    if (!this.monthIndex.has(mKey)) this.monthIndex.set(mKey, new Set());
    this.monthIndex.get(mKey)!.add(task.id);

    const dKey = task.date;
    if (!this.dateIndex.has(dKey)) this.dateIndex.set(dKey, new Set());
    this.dateIndex.get(dKey)!.add(task.id);

    const pKey = task.assignedPerson.trim().toUpperCase();
    if (pKey) {
      if (!this.personIndex.has(pKey)) this.personIndex.set(pKey, new Set());
      this.personIndex.get(pKey)!.add(task.id);
    }

    const eKey = (task.employeeNo || empNoByDisplay[pKey] || '').trim().toUpperCase();
    if (eKey) {
      if (!this.empNoIndex.has(eKey)) this.empNoIndex.set(eKey, new Set());
      this.empNoIndex.get(eKey)!.add(task.id);
    }
  }

  /** What the indexes find a task by: its month, its day, its person and their employee number. */
  private indexKeys(task: TaskRecord): string {
    const pKey = task.assignedPerson.trim().toUpperCase();
    const eKey = (task.employeeNo || empNoByDisplay[pKey] || '').trim().toUpperCase();
    return `${this.getMonthKey(task.year, task.month)}|${task.date}|${pKey}|${eKey}`;
  }

  /**
   * Indexes a task saved again. One still found by the same keys keeps its place, so a day's tasks keep their order
   * when one changes, here or on another computer. Moving it to the end each time made the rows on every open page
   * reshuffle whenever anyone saved a task, the page's own saves coming back from Firebase included.
   */
  private reindexTask(prev: TaskRecord | undefined, next: TaskRecord): void {
    if (prev && this.indexKeys(prev) === this.indexKeys(next)) return;
    if (prev) this.unindexTask(prev);
    this.indexTask(next);
  }

  private unindexTask(task: TaskRecord): void {
    const mKey = this.getMonthKey(task.year, task.month);
    this.monthIndex.get(mKey)?.delete(task.id);

    this.dateIndex.get(task.date)?.delete(task.id);

    const pKey = task.assignedPerson.trim().toUpperCase();
    if (pKey) this.personIndex.get(pKey)?.delete(task.id);

    const eKey = (task.employeeNo || empNoByDisplay[pKey] || '').trim().toUpperCase();
    if (eKey) this.empNoIndex.get(eKey)?.delete(task.id);
  }

  public ensureInitialized(fallback: TaskRecord[] = []): void {
    if (this.initialized) return;
    this.initialized = true;

    const checkAllDetails = (details?: string[]): string[] | undefined => {
      if (!details || details.length === 0) return details;
      return details.map((d) =>
        d.startsWith('[x] ') || d.startsWith('[X] ') ? d : `[x] ${d}`
      );
    };

    const sanitizeInitialRow = (t: TaskRecord): TaskRecord | null => {
      const person = t.assignedPerson.trim().toUpperCase();
      if (person === "MA'AM JEAN" || person === 'MAAM JEAN' || person === 'CRIS') {
        return null;
      }
      let next = this.normalizeTask(t);
      if (next.status === 'Completed' && next.details && next.details.length > 0) {
        const anyChecked = next.details.some(
          (d) => d.startsWith('[x] ') || d.startsWith('[X] ')
        );
        if (!anyChecked) {
          next = { ...next, details: checkAllDetails(next.details) };
        }
      }
      const lower = next.task.toLowerCase();
      const isDefaultListing =
        /\blook(?:ing)?\s+for\b/.test(lower) &&
        (lower.includes('listing') || lower.includes('inquir'));
      if (isDefaultListing && (next.time || '').trim() === '9:00 AM - 5:00 PM') {
        next = { ...next, time: '' };
      }
      return next;
    };

    const storedDeltas = readJson<unknown>(STORAGE_KEYS.TASK_DELTAS);
    const storedDeleted = readJson<unknown>(STORAGE_KEYS.TASK_DELETED_IDS);
    const hasDeltaStore = isTaskRecordMap(storedDeltas) || isStringArray(storedDeleted);
    const needsNov2026GdocSync = !hasMigrationFlag('syncedNov2026GoogleDocV1');

    if (hasDeltaStore) {
      this.deltaRowsById = isTaskRecordMap(storedDeltas) ? { ...storedDeltas } : {};
      this.deletedIds = new Set(isStringArray(storedDeleted) ? storedDeleted : []);

      if (needsNov2026GdocSync) {
        markMigrationFlag('syncedNov2026GoogleDocV1');
      }

      for (const raw of fallback) {
        if (this.deletedIds.has(raw.id)) continue;
        const clean = sanitizeInitialRow(raw);
        if (!clean) continue;
        this.tasksById.set(clean.id, clean);
        this.indexTask(clean);
      }

      for (const [id, deltaTask] of Object.entries(this.deltaRowsById)) {
        if (this.deletedIds.has(id)) continue;
        const clean = sanitizeInitialRow(deltaTask);
        if (!clean) continue;
        const prev = this.tasksById.get(id);
        this.tasksById.set(id, clean);
        this.deltaRowsById[id] = clean;
        this.reindexTask(prev, clean);
      }

      if (needsNov2026GdocSync) {
        this.persistDeltasNow();
      }
      return;
    }

    const { value: legacyTasks, fromStorage } = readWithLegacyMigration<TaskRecord[]>(
      STORAGE_KEYS.TASKS,
      LEGACY_KEYS.TASKS,
      isTaskRecordArray
    );

    const baselineById = new Map<string, TaskRecord>();
    for (const raw of fallback) {
      const clean = sanitizeInitialRow(raw);
      if (clean) baselineById.set(clean.id, clean);
    }

    if (fromStorage && legacyTasks) {
      const seenInLegacy = new Set<string>();
      for (const raw of legacyTasks) {
        const clean = sanitizeInitialRow(raw);
        if (!clean) continue;
        seenInLegacy.add(clean.id);
        this.tasksById.set(clean.id, clean);
        this.indexTask(clean);

        const base = baselineById.get(clean.id);
        if (
          !base ||
          base.task !== clean.task ||
          base.status !== clean.status ||
          base.time !== clean.time ||
          base.listingsCount !== clean.listingsCount ||
          base.inquiriesCount !== clean.inquiriesCount ||
          base.assignedPerson !== clean.assignedPerson ||
          JSON.stringify(base.details || []) !== JSON.stringify(clean.details || [])
        ) {
          this.deltaRowsById[clean.id] = clean;
        }
      }

      for (const [id, baseTask] of baselineById.entries()) {
        if (!seenInLegacy.has(id)) {
          if (
            (baseTask.date < '2026-09-01' && !hasMigrationFlag('mergedMarAug2026')) ||
            (baseTask.date >= '2026-11-03' && needsNov2026GdocSync)
          ) {
            this.tasksById.set(id, baseTask);
            this.indexTask(baseTask);
          } else {
            this.deletedIds.add(id);
          }
        }
      }

      markMigrationFlag('completedChecklistsSynced');
      markMigrationFlag('clearedPrefilledListingTime');
      markMigrationFlag('mergedMarAug2026');
      markMigrationFlag('removedMaamJeanCris');
      markMigrationFlag('indexedRowStoreMigratedV2');
      markMigrationFlag('syncedNov2026GoogleDocV1');
      this.persistDeltasNow();
    } else {
      for (const clean of baselineById.values()) {
        this.tasksById.set(clean.id, clean);
        this.indexTask(clean);
      }
      markMigrationFlag('completedChecklistsSynced');
      markMigrationFlag('clearedPrefilledListingTime');
      markMigrationFlag('mergedMarAug2026');
      markMigrationFlag('removedMaamJeanCris');
      markMigrationFlag('indexedRowStoreMigratedV2');
      markMigrationFlag('syncedNov2026GoogleDocV1');
    }
  }

  private persistDeltasNow(): void {
    writeJson(STORAGE_KEYS.TASK_DELTAS, this.deltaRowsById);
    writeJson(STORAGE_KEYS.TASK_DELETED_IDS, Array.from(this.deletedIds));
  }

  private scheduleDeltaPersist(debounceMs = 550): void {
    if (debounceMs <= 0) {
      this.persistDeltasNow();
    } else {
      scheduleDebouncedWrite('apg_dpr_task_deltas_flush', () => this.persistDeltasNow(), debounceMs);
    }
  }

  public getTaskById(taskId: string): TaskRecord | undefined {
    this.ensureInitialized();
    return this.tasksById.get(taskId);
  }

  public getAllTasks(): TaskRecord[] {
    this.ensureInitialized();
    return Array.from(this.tasksById.values());
  }

  public queryByMonth(year: number, month: number): TaskRecord[] {
    this.ensureInitialized();
    const ids = this.monthIndex.get(this.getMonthKey(year, month));
    if (!ids || ids.size === 0) return [];
    const results: TaskRecord[] = [];
    for (const id of ids) {
      const t = this.tasksById.get(id);
      if (t) results.push(t);
    }
    return results;
  }

  public queryByDate(dateIso: string): TaskRecord[] {
    this.ensureInitialized();
    const ids = this.dateIndex.get(dateIso);
    if (!ids || ids.size === 0) return [];
    const results: TaskRecord[] = [];
    for (const id of ids) {
      const t = this.tasksById.get(id);
      if (t) results.push(t);
    }
    return results;
  }

  public queryByDateRange(startDateIso: string, endDateIso: string): TaskRecord[] {
    this.ensureInitialized();
    if (!startDateIso || !endDateIso || startDateIso > endDateIso) return [];
    const results: TaskRecord[] = [];
    for (const [dateKey, ids] of this.dateIndex.entries()) {
      if (dateKey >= startDateIso && dateKey <= endDateIso) {
        for (const id of ids) {
          const t = this.tasksById.get(id);
          if (t) results.push(t);
        }
      }
    }
    return results;
  }

  public queryByIntern(employeeNo?: string, displayName?: string): TaskRecord[] {
    this.ensureInitialized();
    const empKey = (employeeNo || '').trim().toUpperCase();
    const dispKey = (displayName || '').trim().toUpperCase();
    const matchedIds = new Set<string>();

    if (empKey && !empKey.startsWith('LEGACY-')) {
      const byEmp = this.empNoIndex.get(empKey);
      if (byEmp) byEmp.forEach((id) => matchedIds.add(id));
    }
    if (dispKey) {
      const byDisp = this.personIndex.get(dispKey);
      if (byDisp) byDisp.forEach((id) => matchedIds.add(id));
    }

    const results: TaskRecord[] = [];
    for (const id of matchedIds) {
      const t = this.tasksById.get(id);
      if (t) results.push(t);
    }
    return results.sort((a, b) => a.date.localeCompare(b.date));
  }

  public queryByInternDateRange(
    employeeNo: string | undefined,
    displayName: string | undefined,
    startDateIso: string,
    endDateIso: string
  ): TaskRecord[] {
    return this.queryByIntern(employeeNo, displayName).filter(
      (t) => t.date >= startDateIso && t.date <= endDateIso
    );
  }

  public getAvailableYears(currentCalendarYear: number): number[] {
    this.ensureInitialized();
    const maxBaseYear = Math.max(2025, currentCalendarYear);
    const yearSet = new Set<number>();
    for (let y = 2025; y <= maxBaseYear; y++) {
      yearSet.add(y);
    }
    for (const mKey of this.monthIndex.keys()) {
      const yr = parseInt(mKey.slice(0, 4), 10);
      if (!Number.isNaN(yr) && yr >= 2025) {
        yearSet.add(yr);
      }
    }
    return Array.from(yearSet).sort((a, b) => b - a);
  }

  public upsertRow(task: TaskRecord, debounceMs = 550): TaskRecord {
    this.ensureInitialized();
    const normalized = this.normalizeTask(task);
    const prev = this.tasksById.get(normalized.id);

    this.deletedIds.delete(normalized.id);
    this.tasksById.set(normalized.id, normalized);
    this.deltaRowsById[normalized.id] = normalized;
    this.reindexTask(prev, normalized);
    emitRow(changedFields(prev, normalized));

    this.scheduleDeltaPersist(debounceMs);
    if (activeDatabaseAdapter?.upsertTaskRow) {
      scheduleDebouncedWrite(
        `adapter_upsert_${normalized.id}`,
        () => {
          void activeDatabaseAdapter?.upsertTaskRow?.(normalized);
        },
        debounceMs
      );
    }
    return normalized;
  }

  public patchRow(taskId: string, patch: Partial<TaskRecord>, debounceMs = 550): TaskRecord | null {
    this.ensureInitialized();
    const existing = this.tasksById.get(taskId);
    if (!existing) return null;

    const updated = this.normalizeTask({ ...existing, ...patch, id: taskId });
    this.tasksById.set(taskId, updated);
    this.deltaRowsById[taskId] = updated;
    this.reindexTask(existing, updated);
    emitRow(changedFields(existing, updated));

    this.scheduleDeltaPersist(debounceMs);
    if (activeDatabaseAdapter?.patchTaskRow) {
      scheduleDebouncedWrite(
        `adapter_patch_${taskId}`,
        () => {
          void activeDatabaseAdapter?.patchTaskRow?.(taskId, patch);
        },
        debounceMs
      );
    }
    return updated;
  }

  public incrementCountAtomic(
    taskId: string,
    field: 'listingsCount' | 'inquiriesCount',
    delta: number,
    debounceMs = 450
  ): TaskRecord | null {
    this.ensureInitialized();
    const existing = this.tasksById.get(taskId);
    if (!existing) return null;

    const currentVal = existing[field] || 0;
    const nextVal = Math.max(0, currentVal + delta);
    const updated: TaskRecord = { ...existing, [field]: nextVal };

    this.tasksById.set(taskId, updated);
    this.deltaRowsById[taskId] = updated;
    if (nextVal !== currentVal) emitRow({ id: taskId, counts: { [field]: nextVal - currentVal } });

    this.scheduleDeltaPersist(debounceMs);
    if (activeDatabaseAdapter?.incrementTaskCount) {
      void activeDatabaseAdapter.incrementTaskCount(taskId, field, delta);
    }
    return updated;
  }

  public deleteRow(taskId: string, debounceMs = 200): boolean {
    this.ensureInitialized();
    const existing = this.tasksById.get(taskId);
    if (!existing) return false;

    this.unindexTask(existing);
    this.tasksById.delete(taskId);
    delete this.deltaRowsById[taskId];
    this.deletedIds.add(taskId);
    emitRow({ id: taskId, removed: true, was: existing });

    this.scheduleDeltaPersist(debounceMs);
    if (activeDatabaseAdapter?.deleteTaskRow) {
      void activeDatabaseAdapter.deleteTaskRow(taskId);
    }
    return true;
  }

  public batchUpsertRows(tasks: TaskRecord[], debounceMs = 250): TaskRecord[] {
    this.ensureInitialized();
    const results: TaskRecord[] = [];
    for (const t of tasks) {
      const normalized = this.normalizeTask(t);
      const prev = this.tasksById.get(normalized.id);

      this.deletedIds.delete(normalized.id);
      this.tasksById.set(normalized.id, normalized);
      this.deltaRowsById[normalized.id] = normalized;
      this.reindexTask(prev, normalized);
      emitRow(changedFields(prev, normalized));
      results.push(normalized);
    }
    this.scheduleDeltaPersist(debounceMs);
    return results;
  }

  public batchDeleteRows(taskIds: string[], debounceMs = 200): void {
    this.ensureInitialized();
    for (const id of taskIds) {
      const existing = this.tasksById.get(id);
      if (!existing) continue;
      this.unindexTask(existing);
      this.tasksById.delete(id);
      delete this.deltaRowsById[id];
      this.deletedIds.add(id);
      emitRow({ id, removed: true, was: existing });
    }
    this.scheduleDeltaPersist(debounceMs);
  }

  /**
   * Tasks saved on another computer: put in, or taken out. Kept in memory only, and told to no one as a change made
   * here, since they need no saving.
   */
  public applyRemote(put: TaskRecord[], removed: string[]): void {
    this.ensureInitialized();
    for (const task of put) {
      const normalized = this.normalizeTask(task);
      const prev = this.tasksById.get(normalized.id);
      this.tasksById.set(normalized.id, normalized);
      this.reindexTask(prev, normalized);
    }
    for (const id of removed) {
      const existing = this.tasksById.get(id);
      if (!existing) continue;
      this.unindexTask(existing);
      this.tasksById.delete(id);
    }
  }

  public replaceAllTasks(tasks: TaskRecord[]): void {
    this.initialized = true;
    this.tasksById.clear();
    this.monthIndex.clear();
    this.dateIndex.clear();
    this.empNoIndex.clear();
    this.personIndex.clear();
    this.deltaRowsById = {};
    this.deletedIds.clear();

    for (const t of tasks) {
      const normalized = this.normalizeTask(t);
      this.tasksById.set(normalized.id, normalized);
      this.deltaRowsById[normalized.id] = normalized;
      this.indexTask(normalized);
    }
    this.scheduleDeltaPersist(600);
  }

  public clear(): void {
    this.initialized = false;
    this.tasksById.clear();
    this.monthIndex.clear();
    this.dateIndex.clear();
    this.empNoIndex.clear();
    this.personIndex.clear();
    this.deltaRowsById = {};
    this.deletedIds.clear();
  }
}

export const taskRepository = new IndexedTaskRepository();

export function loadTasks(fallback: TaskRecord[] = []): {
  tasks: TaskRecord[];
  wasLoadedFromStorage: boolean;
} {
  taskRepository.ensureInitialized(fallback);
  return {
    tasks: taskRepository.getAllTasks(),
    wasLoadedFromStorage: true,
  };
}

export function queryTasksByMonth(year: number, month: number): TaskRecord[] {
  return taskRepository.queryByMonth(year, month);
}

export function queryTasksByDate(dateIso: string): TaskRecord[] {
  return taskRepository.queryByDate(dateIso);
}

export function queryTasksByDateRange(startDateIso: string, endDateIso: string): TaskRecord[] {
  return taskRepository.queryByDateRange(startDateIso, endDateIso);
}

export function queryTasksByInternHistory(
  employeeNo?: string,
  displayName?: string
): TaskRecord[] {
  return taskRepository.queryByIntern(employeeNo, displayName);
}

export function queryTasksByInternDateRange(
  employeeNo: string | undefined,
  displayName: string | undefined,
  startDateIso: string,
  endDateIso: string
): TaskRecord[] {
  return taskRepository.queryByInternDateRange(employeeNo, displayName, startDateIso, endDateIso);
}

export function getAvailableTaskYears(currentCalendarYear = new Date().getFullYear()): number[] {
  return taskRepository.getAvailableYears(currentCalendarYear);
}

export function upsertTaskRow(task: TaskRecord, debounceMs = 550): TaskRecord {
  return taskRepository.upsertRow(task, debounceMs);
}

export function patchTaskRow(
  taskId: string,
  patch: Partial<TaskRecord>,
  debounceMs = 550
): TaskRecord | null {
  return taskRepository.patchRow(taskId, patch, debounceMs);
}

export function incrementTaskCountAtomic(
  taskId: string,
  field: 'listingsCount' | 'inquiriesCount',
  delta: number,
  debounceMs = 450
): TaskRecord | null {
  return taskRepository.incrementCountAtomic(taskId, field, delta, debounceMs);
}

export function deleteTaskRow(taskId: string, debounceMs = 200): boolean {
  return taskRepository.deleteRow(taskId, debounceMs);
}

export function batchUpsertTaskRows(tasks: TaskRecord[], debounceMs = 250): TaskRecord[] {
  return taskRepository.batchUpsertRows(tasks, debounceMs);
}

export function batchDeleteTaskRows(taskIds: string[], debounceMs = 200): void {
  taskRepository.batchDeleteRows(taskIds, debounceMs);
}

/** Tasks saved on another computer, into this page's records (TaskRepository.applyRemote). */
export function applyRemoteTasks(put: TaskRecord[], removed: string[]): void {
  taskRepository.applyRemote(put, removed);
}

export function getTaskById(taskId: string): TaskRecord | undefined {
  return taskRepository.getTaskById(taskId);
}

export function saveTasks(tasks: TaskRecord[]): boolean {
  taskRepository.replaceAllTasks(tasks);
  return true;
}

export function loadInternRoster(fallback: string[]): string[] {
  const { value } = readWithLegacyMigration<string[]>(
    STORAGE_KEYS.INTERN_ROSTER,
    LEGACY_KEYS.INTERN_ROSTER,
    isStringArray
  );
  return value && value.length > 0 ? value : fallback;
}

export function saveInternRoster(roster: string[]): boolean {
  return writeJson(STORAGE_KEYS.INTERN_ROSTER, roster);
}

export function loadArchivedInterns(): string[] {
  const { value } = readWithLegacyMigration<string[]>(
    STORAGE_KEYS.ARCHIVED_INTERNS,
    LEGACY_KEYS.ARCHIVED_INTERNS,
    isStringArray
  );
  return value ?? [];
}

export function saveArchivedInterns(archived: string[]): boolean {
  return writeJson(STORAGE_KEYS.ARCHIVED_INTERNS, archived);
}

const VALID_INTERN_STATUSES: ReadonlySet<string> = new Set<InternStatus>(['Active', 'Completed']);

function isInternProfileArray(v: unknown): v is InternProfile[] {
  if (!Array.isArray(v)) return false;
  return v.every(
    (item) =>
      Boolean(item) &&
      typeof item === 'object' &&
      typeof (item as InternProfile).employee_no === 'string' &&
      typeof (item as InternProfile).full_name === 'string' &&
      typeof (item as InternProfile).display_name === 'string' &&
      typeof (item as InternProfile).role === 'string' &&
      VALID_INTERN_STATUSES.has((item as InternProfile).status)
  );
}

export function loadInternDirectory(historicalDisplayNames: string[] = []): InternProfile[] {
  const needsApbackupMigration = !hasMigrationFlag('syncedApbackup20261125');
  const stored = readJson<unknown>(STORAGE_KEYS.INTERN_DIRECTORY);

  let directory: InternProfile[];
  let upgradedLegacyIds = false;

  if (!needsApbackupMigration && isInternProfileArray(stored) && stored.length > 0) {
    directory = stored.map((p) => {
      const cleanDisp = p.display_name.trim().toUpperCase();
      const resolvedFull = p.full_name.trim() || formatTitleCaseName(p.display_name);
      return {
        ...p,
        employee_no: p.employee_no.trim(),
        display_name: cleanDisp,
        full_name: resolvedFull,
        role: p.role.trim() || 'Intern',
      };
    });
  } else {
    const baseByDisplay = new Map<string, InternProfile>();
    const baseByEmpNo = new Map<string, InternProfile>();

    if (isInternProfileArray(stored)) {
      stored.forEach((custom) => {
        const cleanDisp = custom.display_name.trim().toUpperCase();
        const cleanEmp = custom.employee_no.trim().toUpperCase();
        if (
          cleanDisp &&
          cleanDisp !== "MA'AM JEAN" &&
          cleanDisp !== 'MAAM JEAN' &&
          cleanDisp !== 'CRIS' &&
          cleanDisp !== 'GROUP TASK' &&
          !baseByDisplay.has(cleanDisp) &&
          !baseByEmpNo.has(cleanEmp)
        ) {
          const entry: InternProfile = {
            employee_no: custom.employee_no.trim(),
            full_name: custom.full_name.trim() || formatTitleCaseName(cleanDisp),
            display_name: cleanDisp,
            role: custom.role.trim() || 'Intern',
            status: custom.status,
            source: custom.source || 'custom',
            ...(custom.archived_by ? { archived_by: custom.archived_by } : {}),
          };
          baseByDisplay.set(cleanDisp, entry);
          baseByEmpNo.set(cleanEmp, entry);
        }
      });
    }

    directory = Array.from(baseByDisplay.values());
    if (needsApbackupMigration) markMigrationFlag('syncedApbackup20261125');
  }

  const needsCompletedCleanup = !hasMigrationFlag('cleanedLegacyCompletedFromActiveV1');

  for (let i = 0; i < directory.length; i++) {
    const empUpper = directory[i].employee_no.trim().toUpperCase();
    const isPreloadedCompleted = directory[i].source === 'legacy';

    if (needsCompletedCleanup && isPreloadedCompleted && directory[i].status !== 'Completed') {
      directory[i] = {
        ...directory[i],
        status: 'Completed',
      };
      upgradedLegacyIds = true;
    }

    const { year, empNo, formattedId } = parseInternApgId(directory[i]);
    const targetDisplay =
      directory[i].display_name.trim().toUpperCase() ||
      getFirstName(directory[i].full_name);
    if (
      directory[i].user_id !== formattedId ||
      directory[i].employee_no !== empNo ||
      directory[i].display_name !== targetDisplay
    ) {
      directory[i] = {
        ...directory[i],
        display_name: targetDisplay,
        employee_no: empNo,
        user_id: formatInternApgId(year, empNo),
      };
      upgradedLegacyIds = true;
    }
  }

  const beforeCount = directory.length;
  directory = directory.filter((p) => !isLegacyOrBelow90EmployeeNo(p));
  const removedLegacyEntries = directory.length !== beforeCount;

  let changed =
    needsApbackupMigration ||
    !isInternProfileArray(stored) ||
    upgradedLegacyIds ||
    removedLegacyEntries;

  if (!hasMigrationFlag('cleanedLegacyCompletedFromActiveV1')) {
    markMigrationFlag('cleanedLegacyCompletedFromActiveV1');
    changed = true;
  }

  if (changed) {
    saveInternDirectory(directory);
  }

  rememberDirectory(directory);
  return directory;
}

export function saveInternDirectory(directory: InternProfile[], debounceMs = 0): boolean {
  rememberDirectory(directory);
  const persist = () => {
    writeJson(STORAGE_KEYS.INTERN_DIRECTORY, directory);
    const activeNames = directory
      .filter((p) => p.status === 'Active')
      .map((p) => p.display_name.trim().toUpperCase())
      .sort((a, b) => a.localeCompare(b));
    const completedNames = directory
      .filter((p) => p.status === 'Completed')
      .map((p) => p.display_name.trim().toUpperCase())
      .sort((a, b) => a.localeCompare(b));
    const empMap: Record<string, string> = {};
    directory.forEach((p) => {
      empMap[p.display_name.trim().toUpperCase()] = p.employee_no.trim();
    });

    writeJson(STORAGE_KEYS.INTERN_ROSTER, activeNames);
    writeJson(STORAGE_KEYS.ARCHIVED_INTERNS, completedNames);
    writeJson(STORAGE_KEYS.EMPLOYEE_NUMBERS, empMap);
  };

  if (debounceMs > 0) {
    scheduleDebouncedWrite('apg_dpr_intern_directory_save', persist, debounceMs);
    return true;
  }
  persist();
  return true;
}

export function getNextEmployeeNumber(currentMap: Record<string, string>): string {
  let maxNum = 126;
  for (const val of Object.values(currentMap)) {
    if (val.trim().toUpperCase().startsWith('LEGACY-')) continue;
    const parsed = parseInt(val.replace(/\D/g, ''), 10);
    if (!Number.isNaN(parsed) && parsed > maxNum && parsed < 10000) {
      maxNum = parsed;
    }
  }
  return String(maxNum + 1);
}

export function loadEmployeeNumbers(knownInterns: string[] = []): Record<string, string> {
  const dir = loadInternDirectory(knownInterns);
  const merged: Record<string, string> = { ...DEFAULT_EMPLOYEE_NUMBERS };
  dir.forEach((p) => {
    merged[p.display_name.trim().toUpperCase()] = p.employee_no.trim();
  });
  return merged;
}

export function saveEmployeeNumbers(map: Record<string, string>): boolean {
  return writeJson(STORAGE_KEYS.EMPLOYEE_NUMBERS, map);
}

export function loadSchoolReportEdits(): Record<string, string> {
  const { value } = readWithLegacyMigration<Record<string, string>>(
    STORAGE_KEYS.SCHOOL_REPORT_EDITS,
    LEGACY_KEYS.SCHOOL_REPORT_EDITS,
    isStringRecord
  );
  return value ?? {};
}

export function saveSchoolReportEdits(edits: Record<string, string>, debounceMs = 0): boolean {
  if (debounceMs > 0) {
    scheduleDebouncedWrite(
      'apg_dpr_school_report_all',
      () => {
        writeJson(STORAGE_KEYS.SCHOOL_REPORT_EDITS, edits);
      },
      debounceMs
    );
    return true;
  }
  return writeJson(STORAGE_KEYS.SCHOOL_REPORT_EDITS, edits);
}

export function loadInternSchoolReportEdits(
  employeeNo: string,
  displayName?: string
): Record<string, string> {
  const cleanEmp = (employeeNo || '').trim().toUpperCase();
  const cleanDisp = (displayName || '').trim().toUpperCase();
  const perInternKey = cleanEmp ? `${STORAGE_KEYS.SCHOOL_REPORT_BY_EMP_PREFIX}${cleanEmp}` : '';
  const perInternStored = perInternKey ? readJson<unknown>(perInternKey) : null;

  const globalMap = loadSchoolReportEdits();
  const scoped: Record<string, string> = {};

  for (const [k, val] of Object.entries(globalMap)) {
    if (
      (cleanEmp && k.startsWith(`${cleanEmp}::`)) ||
      (cleanDisp && k.startsWith(`${cleanDisp}::`))
    ) {
      scoped[k] = val;
    }
  }

  if (isStringRecord(perInternStored)) {
    Object.assign(scoped, perInternStored);
  }
  return scoped;
}

export function saveInternSchoolReportEditAtomic(
  employeeNo: string,
  entryKey: string,
  value: string | null,
  debounceMs = 600
): void {
  const cleanEmp = (employeeNo || 'UNKNOWN').trim().toUpperCase();
  const perInternKey = `${STORAGE_KEYS.SCHOOL_REPORT_BY_EMP_PREFIX}${cleanEmp}`;

  scheduleDebouncedWrite(
    `school_report_${cleanEmp}_${entryKey}`,
    () => {
      const currentInternEdits = readJson<unknown>(perInternKey);
      const internMap: Record<string, string> = isStringRecord(currentInternEdits)
        ? { ...currentInternEdits }
        : {};
      const globalMap = loadSchoolReportEdits();

      if (value === null) {
        delete internMap[entryKey];
        delete globalMap[entryKey];
      } else {
        internMap[entryKey] = value;
        globalMap[entryKey] = value;
      }

      writeJson(perInternKey, internMap);
      writeJson(STORAGE_KEYS.SCHOOL_REPORT_EDITS, globalMap);

      if (value !== null && activeDatabaseAdapter?.saveInternSchoolReportEdit) {
        void activeDatabaseAdapter.saveInternSchoolReportEdit(cleanEmp, entryKey, value);
      }
    },
    debounceMs
  );
}

export function loadInternTurnovers(): Record<string, InternTurnoverDocument> {
  const { value } = readWithLegacyMigration<Record<string, InternTurnoverDocument>>(
    STORAGE_KEYS.INTERN_TURNOVERS,
    LEGACY_KEYS.INTERN_TURNOVERS,
    isTurnoverRecordMap
  );
  const map: Record<string, InternTurnoverDocument> = value ? { ...value } : {};

  const store = getSafeStorage();
  if (store) {
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (k && k.startsWith(STORAGE_KEYS.TURNOVER_BY_EMP_PREFIX)) {
        const doc = readJson<InternTurnoverDocument>(k);
        if (doc && typeof doc.internKey === 'string' && Array.isArray(doc.rows)) {
          map[doc.internKey.trim().toUpperCase()] = doc;
          if (doc.employeeNo) {
            map[doc.employeeNo.trim().toUpperCase()] = doc;
          }
        }
      }
    }
  }

  return map;
}

export function saveInternTurnovers(
  turnovers: Record<string, InternTurnoverDocument>
): boolean {
  return writeJson(STORAGE_KEYS.INTERN_TURNOVERS, turnovers);
}

export function saveInternTurnoverAtomic(
  doc: InternTurnoverDocument,
  internDirectory: InternProfile[] = loadInternDirectory()
): boolean {
  const profile = findInternProfile(internDirectory, doc.employeeNo || doc.internKey);
  const cleanEmp = (doc.employeeNo || profile?.employee_no || doc.internKey)
    .trim()
    .toUpperCase();
  const cleanKey = (profile?.display_name || doc.internKey).trim().toUpperCase();
  const normalizedDoc: InternTurnoverDocument = {
    ...doc,
    internKey: cleanKey,
    employeeNo: cleanEmp,
  };

  const perInternOk = writeJson(
    `${STORAGE_KEYS.TURNOVER_BY_EMP_PREFIX}${cleanEmp}`,
    normalizedDoc
  );

  const globalMap = loadInternTurnovers();
  globalMap[cleanKey] = normalizedDoc;
  globalMap[cleanEmp] = normalizedDoc;
  const globalOk = writeJson(STORAGE_KEYS.INTERN_TURNOVERS, globalMap);

  if (activeDatabaseAdapter?.saveInternTurnoverDraft) {
    void activeDatabaseAdapter.saveInternTurnoverDraft(cleanEmp, normalizedDoc);
  }

  return perInternOk || globalOk;
}

export function exportModuleBackup(
  overrides?: Partial<DprModuleBackupData>
): DprModuleBackup {
  flushPendingWrites();
  const dir = overrides?.internDirectory ?? loadInternDirectory();
  return {
    schemaVersion: 1,
    module: 'apg-daily-progress-report',
    exportedAt: new Date().toISOString(),
    data: {
      tasks: overrides?.tasks ?? loadTasks().tasks,
      internDirectory: dir,
      internRoster:
        overrides?.internRoster ??
        dir.filter((p) => p.status === 'Active').map((p) => p.display_name),
      archivedInterns:
        overrides?.archivedInterns ??
        dir.filter((p) => p.status === 'Completed').map((p) => p.display_name),
      employeeNumbers: overrides?.employeeNumbers ?? loadEmployeeNumbers(),
      schoolReportEdits: overrides?.schoolReportEdits ?? loadSchoolReportEdits(),
      internTurnovers: overrides?.internTurnovers ?? loadInternTurnovers(),
      historicalAliases: overrides?.historicalAliases ?? getHistoricalAliases(),
      legacyInterns: overrides?.legacyInterns ?? legacyInterns.map((p) => ({ ...p })),
      ...(overrides?.liveMark ? { liveMark: overrides.liveMark } : {}),
    },
  };
}

export function serializeModuleBackup(overrides?: Partial<DprModuleBackupData>): string {
  return JSON.stringify(exportModuleBackup(overrides), null, 2);
}

export function downloadModuleBackupJson(
  overrides?: Partial<DprModuleBackupData>,
  filename?: string
): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const json = serializeModuleBackup(overrides);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const stamp = new Date().toISOString().slice(0, 10);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename || `apg_dpr_backup_${stamp}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function parseModuleBackupJson(rawJson: string): DprModuleBackup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Invalid JSON backup file.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Backup payload must be a JSON object.');
  }

  const candidate = parsed as Partial<DprModuleBackup>;
  if (candidate.module !== 'apg-daily-progress-report') {
    throw new Error('Backup file does not belong to the Daily Progress Report module.');
  }
  if (candidate.schemaVersion !== 1 || !candidate.data || typeof candidate.data !== 'object') {
    throw new Error('Unsupported or malformed backup schema version.');
  }

  const data = candidate.data as Partial<DprModuleBackupData>;
  if (!isTaskRecordArray(data.tasks)) {
    throw new Error('Backup tasks array is missing or invalid.');
  }
  if (!isStringArray(data.internRoster)) {
    throw new Error('Backup intern roster is missing or invalid.');
  }

  return {
    schemaVersion: 1,
    module: 'apg-daily-progress-report',
    exportedAt: typeof candidate.exportedAt === 'string' ? candidate.exportedAt : new Date().toISOString(),
    data: {
      tasks: data.tasks,
      ...(isInternProfileArray(data.internDirectory)
        ? { internDirectory: data.internDirectory }
        : {}),
      internRoster: data.internRoster,
      archivedInterns: isStringArray(data.archivedInterns) ? data.archivedInterns : [],
      employeeNumbers: isStringRecord(data.employeeNumbers) ? { ...data.employeeNumbers } : {},
      schoolReportEdits: isStringRecord(data.schoolReportEdits) ? data.schoolReportEdits : {},
      internTurnovers: isTurnoverRecordMap(data.internTurnovers) ? data.internTurnovers : {},
      historicalAliases: isStringRecord(data.historicalAliases) ? data.historicalAliases : {},
      legacyInterns: isInternProfileArray(data.legacyInterns) ? data.legacyInterns : [],
      ...(isLiveMark(data.liveMark) ? { liveMark: { seconds: data.liveMark.seconds, nanoseconds: data.liveMark.nanoseconds } } : {}),
    },
  };
}

function isLiveMark(v: unknown): v is LiveMark {
  const mark = v as Partial<LiveMark> | null;
  return Boolean(mark) && typeof mark === 'object' && Number.isInteger(mark!.seconds) && Number.isInteger(mark!.nanoseconds);
}

export function restoreModuleBackup(backup: DprModuleBackup): DprModuleBackupData {
  // A backup is complete and already migrated: nothing built in may be merged into it later.
  (Object.keys(LEGACY_MIGRATION_KEYS) as MigrationFlagKey[]).forEach(markMigrationFlag);
  saveTasks(backup.data.tasks);
  if (backup.data.internDirectory && isInternProfileArray(backup.data.internDirectory)) {
    saveInternDirectory(backup.data.internDirectory);
  } else {
    saveInternRoster(backup.data.internRoster);
    saveArchivedInterns(backup.data.archivedInterns);
    if (backup.data.employeeNumbers) {
      saveEmployeeNumbers(backup.data.employeeNumbers);
    }
  }
  saveSchoolReportEdits(backup.data.schoolReportEdits);
  saveInternTurnovers(backup.data.internTurnovers);
  setHistoricalAliases(backup.data.historicalAliases ?? {});
  legacyInterns = (backup.data.legacyInterns ?? []).map((p) => ({ ...p }));
  return backup.data;
}

/**
 * Opens the records kept on the server. Their tasks become the baseline; with keepLocalChanges,
 * the changes this browser made and has not yet saved there stay on top of them.
 */
export function openRecords(backup: DprModuleBackup, keepLocalChanges: boolean): void {
  // Reading the records is no change to them: nothing here is to be saved again.
  quietly(() => openRecordsNow(backup, keepLocalChanges));
}

function openRecordsNow(backup: DprModuleBackup, keepLocalChanges: boolean): void {
  flushPendingWrites();
  if (!keepLocalChanges) {
    clearModuleStorage();
    (Object.keys(LEGACY_MIGRATION_KEYS) as MigrationFlagKey[]).forEach(markMigrationFlag);
    if (backup.data.internDirectory && isInternProfileArray(backup.data.internDirectory)) {
      saveInternDirectory(backup.data.internDirectory);
    } else {
      saveInternRoster(backup.data.internRoster);
      saveArchivedInterns(backup.data.archivedInterns);
      if (backup.data.employeeNumbers) saveEmployeeNumbers(backup.data.employeeNumbers);
    }
    saveSchoolReportEdits(backup.data.schoolReportEdits);
    saveInternTurnovers(backup.data.internTurnovers);
  }
  setHistoricalAliases(backup.data.historicalAliases ?? {});
  legacyInterns = (backup.data.legacyInterns ?? []).map((p) => ({ ...p }));
  taskRepository.clear();
  taskRepository.ensureInitialized(backup.data.tasks);
  loadInternDirectory();
}

export function clearModuleStorage(): void {
  flushPendingWrites();
  taskRepository.clear();
  const store = getSafeStorage();
  if (!store) return;
  const keysToRemove: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (k && k.startsWith('apg_dpr_')) {
      keysToRemove.push(k);
    }
  }
  keysToRemove.forEach((key) => {
    try {
      store.removeItem(key);
    } catch {
    }
  });
}

export const storageService = {
  STORAGE_KEYS,
  DEFAULT_EMPLOYEE_NUMBERS,
  registerDatabaseAdapter,
  scheduleDebouncedWrite,
  flushPendingWrites,
  hasMigrationFlag,
  markMigrationFlag,
  loadTasks,
  saveTasks,
  queryTasksByMonth,
  queryTasksByDate,
  queryTasksByDateRange,
  queryTasksByInternHistory,
  queryTasksByInternDateRange,
  getAvailableTaskYears,
  upsertTaskRow,
  patchTaskRow,
  incrementTaskCountAtomic,
  deleteTaskRow,
  batchUpsertTaskRows,
  batchDeleteTaskRows,
  loadInternDirectory,
  saveInternDirectory,
  loadInternRoster,
  saveInternRoster,
  loadArchivedInterns,
  saveArchivedInterns,
  loadEmployeeNumbers,
  saveEmployeeNumbers,
  getNextEmployeeNumber,
  loadSchoolReportEdits,
  saveSchoolReportEdits,
  loadInternSchoolReportEdits,
  saveInternSchoolReportEditAtomic,
  loadInternTurnovers,
  saveInternTurnovers,
  saveInternTurnoverAtomic,
  exportModuleBackup,
  serializeModuleBackup,
  downloadModuleBackupJson,
  parseModuleBackupJson,
  restoreModuleBackup,
  clearModuleStorage,
};

/** An intern as APG Onboard lists them for the daily report (Onboard's GET /api/bridge/roster, through this app's server). */
export interface OnboardIntern {
  employeeId: string;
  fullName: string;
  department: string;
  status: InternStatus;
}

/**
 * Brings APG Onboard's interns into the intern directory (roster.ts › mergeRoster): new interns on OJT are added, names
 * and roles follow Onboard, and an intern who finished or was archived in Onboard is archived here. Names logged on past
 * days stay as they were. Returns how many interns were added or changed.
 */
export function mergeOnboardInterns(roster: OnboardIntern[]): number {
  const { directory, changed } = mergeRoster(loadInternDirectory(), roster);
  if (changed) saveInternDirectory(directory);
  return changed;
}
