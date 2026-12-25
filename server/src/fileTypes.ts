import path from 'node:path';
import { ACCEPTED_MIME_TYPES, ACCEPT_DESCRIPTION, type FileKind, type FileInfo } from '@apg/shared';
import { badRequest } from './http.ts';

// What a kept file may be, and its name and record, apart from where its bytes are kept: on this computer's disk
// (storage.ts) or, in the desktop app, in Firebase Storage (client/src/desktop/onboard/storage.ts).

export const EXTENSIONS: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
};

/** Works out the real file type from its first bytes; the browser's claimed type and the file name are not trusted. */
export function detectMimeType(buffer: Buffer, originalName: string): string | null {
  const ext = path.extname(originalName).toLowerCase();
  // As bytes, not as text: Tauri takes any file with a PDF's first word near its top for a PDF, and in the desktop app
  // this code is such a file, which the page then refuses to run.
  if ([0x25, 0x50, 0x44, 0x46, 0x2d].every((byte, i) => buffer[i] === byte)) return 'application/pdf';
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP') {
    return 'image/webp';
  }
  if (
    ext === '.docx' &&
    buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) &&
    buffer.includes(Buffer.from('word/'))
  ) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (ext === '.doc' && buffer.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))) {
    return 'application/msword';
  }
  return null;
}

export function cleanFileName(name: string): string {
  const base = path.basename(name.replace(/\\/g, '/'));
  const cleaned = base.replace(/[\u0000-\u001F\u007F<>:"/\\|?*]/g, '').trim();
  return (cleaned || 'file').slice(0, 140);
}

export interface FileRow {
  id: number;
  intern_id: number | null;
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

/** Checks a file's type and name before it is kept; returns the name to keep it under and its real type. */
export function checkFile(buffer: Buffer, originalName: string, kind: FileKind): { storageName: string; mimeType: string; name: string } {
  if (buffer.length === 0) throw badRequest('That file is empty.');
  const name = cleanFileName(originalName);
  const mimeType = detectMimeType(buffer, name);
  if (!mimeType || !ACCEPTED_MIME_TYPES[kind].includes(mimeType)) {
    throw badRequest(`This item accepts ${ACCEPT_DESCRIPTION[kind]} files only.`);
  }
  return { storageName: `${crypto.randomUUID()}${EXTENSIONS[mimeType]}`, mimeType, name };
}
