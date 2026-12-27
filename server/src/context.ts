import type { Request } from 'express';
import multer from 'multer';
import { MAX_UPLOAD_BYTES } from '@apg/shared';
import type { ServerConfig } from './config.ts';
import type { Db } from './db/index.ts';
import type { FileStore } from './storage.ts';

export interface AppContext {
  db: Db;
  files: FileStore;
  config: ServerConfig;
  /** The app key APG Certify must send on the bridge. */
  bridgeKey: string;
  /**
   * When a request on an intern's link was sent, if that was not just now (an ISO time). Only the desktop app says so, of
   * what waited in Keystone's Firebase, by its server's clock: sent before the link closed, it is still taken in. Absent
   * on the office server, where nothing a request says of itself opens a closed link.
   */
  sentAt?: (req: Request) => string | null;
}

/** One file per request, held in memory until its type is checked, then written to data/uploads. */
export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 5, fieldSize: 1024 },
  // Keeps names like "Peñaflor CV.pdf" intact (multer 2 supports this; its type definitions do not list it yet).
  defParamCharset: 'utf8',
} as multer.Options);

export const INTERN_ACTOR = 'Intern (submission link)';
