import fs from 'node:fs';
import path from 'node:path';
import { HttpError } from './http.ts';

/**
 * The Daily Progress Report's records: one JSON file (records.json) in the data folder, the same backup format the app
 * always exported ({ schemaVersion: 1, module: 'apg-daily-progress-report', data }). This replaces the Google Drive
 * file of the drive-sync branch: the same one file with a version, kept on this computer beside Onboard's data.
 *
 * Every save names the version it started from. A save from an older version is refused with who saved last and when,
 * so two people never save over each other without being asked; the page then lets them choose.
 */

export interface RecordsInfo {
  /** 0 before the first save. */
  version: number;
  savedAt: string | null;
  savedBy: string | null;
}

export interface Records extends RecordsInfo {
  /** The backup object, or null while there are no records yet. */
  backup: unknown;
}

const FILE = 'records.json';
const MODULE = 'apg-daily-progress-report';

/** The checks the app's own backup reader makes on the outside, so a broken save never replaces good records. */
export function checkBackup(value: unknown): void {
  const backup = value as { schemaVersion?: unknown; module?: unknown; data?: { tasks?: unknown } } | null;
  if (!backup || typeof backup !== 'object' || backup.schemaVersion !== 1 || backup.module !== MODULE) {
    throw new HttpError(400, 'That is not a Daily Progress Report backup.');
  }
  if (!backup.data || typeof backup.data !== 'object' || !Array.isArray(backup.data.tasks)) {
    throw new HttpError(400, 'The records have no task list.');
  }
}

export class RecordsStore {
  private readonly file: string;

  constructor(dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.file = path.join(dataDir, FILE);
  }

  read(): Records {
    let text: string;
    try {
      text = fs.readFileSync(this.file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { version: 0, savedAt: null, savedBy: null, backup: null };
      throw error;
    }
    return JSON.parse(text) as Records;
  }

  info(): RecordsInfo {
    const { version, savedAt, savedBy } = this.read();
    return { version, savedAt, savedBy };
  }

  /**
   * Saves the records if nobody saved since baseVersion, or regardless with overwrite (the person chose to replace what
   * another computer saved). Written to a side file first and moved over the old one, so a crash mid-write keeps the
   * last good records.
   */
  write(backup: unknown, baseVersion: number, savedBy: string, overwrite: boolean, now = new Date()): RecordsInfo {
    checkBackup(backup);
    const current = this.info();
    if (!overwrite && current.version !== baseVersion) {
      throw new HttpError(409, 'The records were changed by someone else since this page opened them.', { ...current });
    }
    const next: Records = { version: current.version + 1, savedAt: now.toISOString(), savedBy, backup };
    const temp = `${this.file}.saving`;
    fs.writeFileSync(temp, JSON.stringify(next));
    fs.renameSync(temp, this.file);
    return { version: next.version, savedAt: next.savedAt, savedBy };
  }
}
