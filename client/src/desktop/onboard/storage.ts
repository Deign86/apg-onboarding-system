import type { FileKind } from '@apg/shared';
import type { Db } from '../server/database.ts';
import { checkFile, type FileRow } from '../../../../server/src/fileTypes.ts';
import { CloudFiles } from '../server/cloudFiles.ts';
import { nowIso, one, run } from '../server/onboard-db.ts';

// Onboard's server/src/storage.ts in the desktop app: the same FileStore, with the bytes in Firebase Storage
// (cloudFiles.ts) instead of data/uploads. vite.desktop.config.ts puts this module in its place.
export { cleanFileName, detectMimeType, toFileInfo, type FileRow } from '../../../../server/src/fileTypes.ts';

export class FileStore {
  readonly cloud = new CloudFiles('isys-onboard');

  /** The name res.sendFile is given: the file's own name, read from Storage (express.ts › sendFile). */
  pathFor(storageName: string): string {
    return storageName;
  }

  prepare(buffer: Buffer, originalName: string, kind: FileKind): { storageName: string; mimeType: string; name: string } {
    const checked = checkFile(buffer, originalName, kind);
    this.cloud.write(checked.storageName, new Uint8Array(buffer));
    return checked;
  }

  insert(db: Db, internId: number | null, file: { storageName: string; mimeType: string; name: string; size: number }, uploadedBy: string): number {
    return run(
      db,
      `INSERT INTO files (intern_id, storage_name, original_name, mime_type, size_bytes, uploaded_by, uploaded_at)
       VALUES (:intern, :storage, :name, :mime, :size, :by, :at)`,
      { intern: internId, storage: file.storageName, name: file.name, mime: file.mimeType, size: file.size, by: uploadedBy, at: nowIso() },
    ).lastInsertRowid;
  }

  remove(db: Db, fileId: number): void {
    const row = one<FileRow>(db, 'SELECT * FROM files WHERE id = :id', { id: fileId });
    if (!row) return;
    run(db, 'DELETE FROM files WHERE id = :id', { id: fileId });
    this.unlink(row.storage_name);
  }

  unlink(storageName: string): void {
    this.cloud.remove(storageName);
  }

  get(db: Db, fileId: number): FileRow | undefined {
    return one<FileRow>(db, 'SELECT * FROM files WHERE id = :id', { id: fileId });
  }
}
