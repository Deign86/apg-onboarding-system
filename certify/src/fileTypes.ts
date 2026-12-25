import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { FileInfo } from '@apg/shared';
import { badRequest } from './http.ts';

// What a stored file may be and how it is named, apart from where its bytes are kept (storage.ts on the office
// computer; the desktop app keeps them in Firebase Storage).

const EXTENSIONS: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
};

/** The real file type from its first bytes; the browser's claimed type and the file name are not trusted. */
export function detectMimeType(buffer: Buffer): string | null {
  // As bytes, not as text: Tauri takes any file with a PDF's first word near its top for a PDF, and in the desktop app
  // this code is such a file, which the page then refuses to run.
  if ([0x25, 0x50, 0x44, 0x46, 0x2d].every((byte, i) => buffer[i] === byte)) return 'application/pdf';
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  return null;
}

export function cleanFileName(name: string): string {
  const base = path.basename(name.replace(/\\/g, '/'));
  const cleaned = base.replace(/[\u0000-\u001F\u007F<>:"/\\|?*]/g, '').trim();
  return (cleaned || 'file').slice(0, 140);
}

export interface FileRow {
  id: number;
  storage_name: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  uploaded_by: string;
  uploaded_at: string;
}

export function toFileInfo(row: FileRow): FileInfo {
  return {
    id: row.id,
    originalName: row.original_name,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    uploadedAt: row.uploaded_at,
    uploadedBy: row.uploaded_by,
  };
}

export interface PreparedFile {
  storageName: string;
  mimeType: string;
  name: string;
  size: number;
}

/** Checks the bytes are a file this place accepts, and names it: a new random name with the type's extension. */
export function checkFile(buffer: Buffer, originalName: string, accepts: 'pdf' | 'picture'): PreparedFile {
  if (buffer.length === 0) throw badRequest('That file is empty.');
  const mimeType = detectMimeType(buffer);
  const allowed = accepts === 'pdf' ? ['application/pdf'] : ['image/png', 'image/jpeg'];
  if (!mimeType || !allowed.includes(mimeType)) {
    throw badRequest(accepts === 'pdf' ? 'Only PDF files can be stored here.' : 'Upload a PNG or JPG picture.');
  }
  return { storageName: `${randomUUID()}${EXTENSIONS[mimeType]}`, mimeType, name: cleanFileName(originalName), size: buffer.length };
}
