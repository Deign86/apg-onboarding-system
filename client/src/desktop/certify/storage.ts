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

  /** Signatures from Keystone's Company Details, by the id Certify's settings name them with: never stored here. */
  private readonly fromKeystone = new Map<number, FileRow>();

  /** Takes in one of Keystone's signature pictures (a data: URL) and answers its id: negative, so never a stored file's. */
  takeSignature(image: string): number | null {
    const [, type, data] = /^data:(image\/(?:png|jpeg));base64,(.+)$/.exec(image) ?? [];
    if (!type) return null;
    let hash = 5381;
    for (let i = 0; i < data.length; i++) hash = (Math.imul(hash, 33) ^ data.charCodeAt(i)) >>> 0;
    const id = -(hash || 1);
    if (!this.fromKeystone.has(id)) {
      const bytes = new Uint8Array(Buffer.from(data, 'base64'));
      const name = `keystone-signature${id}.${type === 'image/png' ? 'png' : 'jpg'}`;
      this.cloud.keep(name, bytes);
      this.fromKeystone.set(id, { id, storage_name: name, original_name: name, mime_type: type, size_bytes: bytes.length, uploaded_by: 'Keystone', uploaded_at: '' } as FileRow);
    }
    return id;
  }

  get(db: Db, fileId: number | null | undefined): FileRow | undefined {
    if (fileId && fileId < 0) return this.fromKeystone.get(fileId);
    return fileId ? one<FileRow>(db, 'SELECT * FROM files WHERE id = :id', { id: fileId }) : undefined;
  }
}
