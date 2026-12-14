import { Buffer } from 'buffer';
import { checkFile, type FileRow, type PreparedFile } from '../../../../certify/src/fileTypes.ts';
import type { Db } from '../server/database.ts';
import { CloudFiles } from '../server/cloudFiles.ts';
import { nowIso, one, run } from '../server/certify-db.ts';

// Certify's certify/src/storage.ts in the desktop app: the same FileStore, with the bytes in Firebase Storage
// (cloudFiles.ts) instead of data/certify/uploads. vite.desktop.config.ts puts this module in its place.
export { cleanFileName, detectMimeType, toFileInfo, type FileRow, type PreparedFile } from '../../../../certify/src/fileTypes.ts';

export class FileStore {
  readonly cloud = new CloudFiles('isys-certify');

  /** The name res.sendFile is given: the file's own name, read from Storage (express.ts › sendFile). */
  pathFor(storageName: string): string {
    return storageName;
  }

  async read(storageName: string): Promise<Buffer> {
    return Buffer.from(await this.cloud.read(storageName));
  }

  prepare(buffer: Buffer, originalName: string, accepts: 'pdf' | 'picture'): PreparedFile {
    const file = checkFile(buffer, originalName, accepts);
    this.cloud.write(file.storageName, new Uint8Array(buffer));
    return file;
  }

  insert(db: Db, file: PreparedFile, uploadedBy: string, uploadedAt = nowIso()): number {
    return run(
      db,
      `INSERT INTO files (storage_name, original_name, mime_type, size_bytes, uploaded_by, uploaded_at)
       VALUES (:storage, :name, :mime, :size, :by, :at)`,
      { storage: file.storageName, name: file.name, mime: file.mimeType, size: file.size, by: uploadedBy, at: uploadedAt },
    ).lastInsertRowid;
  }

  remove(db: Db, fileId: number): void {
    const row = this.get(db, fileId);
    if (!row) return;
    run(db, 'DELETE FROM files WHERE id = :id', { id: fileId });
    this.unlink(row.storage_name);
  }

  unlink(storageName: string): void {
    this.cloud.remove(storageName);
  }

  get(db: Db, fileId: number | null | undefined): FileRow | undefined {
    return fileId ? one<FileRow>(db, 'SELECT * FROM files WHERE id = :id', { id: fileId }) : undefined;
  }
}
