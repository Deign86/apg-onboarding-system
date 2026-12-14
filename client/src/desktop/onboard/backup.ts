import type { BackupStatus } from '@apg/shared';
import { badRequest } from '../../../../server/src/http.ts';

// Onboard's server/src/backup.ts in the desktop app (vite.desktop.config.ts puts this module in its place). The records
// are in Keystone's Firebase, not in a folder on this computer, so there is no backup folder to copy them to; the
// desktop app answers /backup itself (onboard/server.ts) and these are never reached through it.
export const BACKUP_PREFIX = 'APG-records-backup-';

const NONE: BackupStatus = { folder: '', keep: 0, lastAt: null, lastFile: null, lastSize: null, lastError: null };
const notHere = () => badRequest("The records are kept in Keystone's Firebase here, not in a folder on this computer.");

export const backupStatus = (): BackupStatus => NONE;
export const backupDue = (): boolean => false;
export const backupFileName = (date = new Date()): string => `${BACKUP_PREFIX}${date.toISOString().slice(0, 10)}.zip`;
export function checkBackupFolder(): string {
  throw notHere();
}
export function saveBackupSettings(): BackupStatus {
  throw notHere();
}
export async function writeBackup(): Promise<{ files: number; missing: number }> {
  throw notHere();
}
export async function runFolderBackup(): Promise<BackupStatus> {
  throw notHere();
}
/** No copy on this computer before a sheet import: an empty name says none was saved. */
export async function backupBeforeImport(): Promise<string> {
  return '';
}
