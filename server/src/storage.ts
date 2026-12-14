import fs from 'node:fs';
import path from 'node:path';
import type { FileKind } from '@apg/shared';
import { type Db, nowIso, one, run } from './db/index.ts';
import { checkFile, type FileRow } from './fileTypes.ts';

export { cleanFileName, detectMimeType, toFileInfo, type FileRow } from './fileTypes.ts';

export class FileStore {
  readonly dir: string;
  constructor(dataDir: string) {
    this.dir = path.join(dataDir, 'uploads');
    fs.mkdirSync(this.dir, { recursive: true });
  }

  pathFor(storageName: string): string {
    // Storage names are generated here (uuid + known extension), never taken from a request.
    return path.join(this.dir, path.basename(storageName));
  }

  /** Checks the file type and writes the bytes to disk. Call `insert` afterwards inside the database change. */
  prepare(buffer: Buffer, originalName: string, kind: FileKind): { storageName: string; mimeType: string; name: string } {
    const checked = checkFile(buffer, originalName, kind);
    fs.writeFileSync(this.pathFor(checked.storageName), buffer, { flag: 'wx' });
    return checked;
  }

  insert(
    db: Db,
    internId: number | null,
    file: { storageName: string; mimeType: string; name: string; size: number },
    uploadedBy: string,
  ): number {
    return run(
      db,
      `INSERT INTO files (intern_id, storage_name, original_name, mime_type, size_bytes, uploaded_by, uploaded_at)
       VALUES (:intern, :storage, :name, :mime, :size, :by, :at)`,
      {
        intern: internId,
        storage: file.storageName,
        name: file.name,
        mime: file.mimeType,
        size: file.size,
        by: uploadedBy,
        at: nowIso(),
      },
    ).lastInsertRowid;
  }

  /** Removes a file row and its bytes. */
  remove(db: Db, fileId: number): void {
    const row = one<FileRow>(db, 'SELECT * FROM files WHERE id = :id', { id: fileId });
    if (!row) return;
    run(db, 'DELETE FROM files WHERE id = :id', { id: fileId });
    this.unlink(row.storage_name);
  }

  unlink(storageName: string): void {
    try {
      fs.unlinkSync(this.pathFor(storageName));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.error(error);
    }
  }

  get(db: Db, fileId: number): FileRow | undefined {
    return one<FileRow>(db, 'SELECT * FROM files WHERE id = :id', { id: fileId });
  }
}
