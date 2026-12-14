import fs from 'node:fs';
import path from 'node:path';
import { type Db, nowIso, one, run } from './db/index.ts';
import { checkFile, type FileRow, type PreparedFile } from './fileTypes.ts';

export { cleanFileName, detectMimeType, toFileInfo, type FileRow, type PreparedFile } from './fileTypes.ts';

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

  /** A stored file's bytes. */
  read(storageName: string): Promise<Buffer> {
    return fs.promises.readFile(this.pathFor(storageName));
  }

  /** Checks the type and writes the bytes. Call `insert` afterwards inside the database change. */
  prepare(buffer: Buffer, originalName: string, accepts: 'pdf' | 'picture'): PreparedFile {
    const file = checkFile(buffer, originalName, accepts);
    fs.writeFileSync(this.pathFor(file.storageName), buffer, { flag: 'wx' });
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

  /** Removes a file row and its bytes. */
  remove(db: Db, fileId: number): void {
    const row = this.get(db, fileId);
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

  get(db: Db, fileId: number | null | undefined): FileRow | undefined {
    return fileId ? one<FileRow>(db, 'SELECT * FROM files WHERE id = :id', { id: fileId }) : undefined;
  }
}
