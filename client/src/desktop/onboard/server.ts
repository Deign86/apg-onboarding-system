import express from 'express';
import type { Request, RequestHandler } from 'express';
import { type AuthState, type HrUser, formatDateShort, getRequirement, officeDay } from '@apg/shared';
import { type AppContext, INTERN_ACTOR } from '../../../../server/src/context.ts';
import { HttpError, errorHandler, setUser } from '../../../../server/src/http.ts';
import { internOfLink, logActivity } from '../../../../server/src/records.ts';
import { adminRoutes } from '../../../../server/src/routes/admin.ts';
import { attendanceRoutes } from '../../../../server/src/routes/attendance.ts';
import { batchRoutes } from '../../../../server/src/routes/batches.ts';
import { bridgeRoutes } from '../../../../server/src/routes/bridge.ts';
import { certifyRoutes } from '../../../../server/src/routes/certify.ts';
import { exportRoutes } from '../../../../server/src/routes/export.ts';
import { internRoutes } from '../../../../server/src/routes/interns.ts';
import { notificationRoutes } from '../../../../server/src/routes/notifications.ts';
import { schoolRoutes } from '../../../../server/src/routes/schools.ts';
import { sheetImportRoutes } from '../../../../server/src/routes/sheetImport.ts';
import { submitRoutes } from '../../../../server/src/routes/submit.ts';
import { suspensionRoutes } from '../../../../server/src/routes/suspensions.ts';
import { systemRoutes } from '../../../../server/src/routes/system.ts';
import { SENT_AT } from '../../internLink.ts';
import type { Db } from '../server/database.ts';
import type { LocalRouter } from '../server/express.ts';
import { nowIso, one, run } from '../server/onboard-db.ts';
import type { FileStore } from './storage.ts';

/**
 * APG Onboard's server, as the desktop app runs it in the page (server/src/app.ts is the office version): the same
 * routes over the same database, with these differences.
 *
 * - **Who is signed in** is the Keystone account the app signed in with (desktop/cloud.ts), not an Onboard account.
 *   Each member gets an Onboard user row the first time they open Onboard, by email, so the activity log and "seen"
 *   notifications name them as before. Every member may do what an Onboard admin may: in Keystone, any member keeps
 *   the shared records, and accounts are made and removed in Keystone's User Accounts.
 * - **No HR accounts, passwords or sessions** here: those addresses answer that accounts are Keystone's.
 * - **No backups to a folder:** the records are in Keystone's Firebase, which keeps them.
 * - **APG Certify** answers at `http://certify.desktop` (desktop/systems.ts runs it in the same page).
 * - **Interns' links** open the intern link page on Keystone's Firebase Hosting, not this computer; what interns send
 *   there reaches these same submit routes through links.ts.
 */
export interface Member {
  email: string;
  name: string;
}

export const CERTIFY_ORIGIN = 'http://certify.desktop';
/** The bridge's key between the two systems in one page; nothing outside the page can call either. */
export const DESKTOP_BRIDGE_KEY = 'desktop-app';

const ACCOUNTS_ARE_KEYSTONES = "Accounts are Keystone's: the CEO adds and removes them in Keystone, under User Accounts.";

function signedInUser(db: Db, member: () => Member | null): RequestHandler {
  return (req, _res, next) => {
    const who = member();
    if (!who) return next(new HttpError(401, 'Sign in to continue.'));
    const email = who.email.trim() || `${who.name}@keystone`;
    let row = one<{ id: number; name: string; created_at: string; last_login_at: string | null }>(
      db,
      'SELECT id, name, created_at, last_login_at FROM users WHERE email = :email',
      { email },
    );
    if (!row) {
      const id = run(
        db,
        `INSERT INTO users (name, email, password_hash, role, active, created_at, last_login_at)
         VALUES (:name, :email, '!keystone', 'admin', 1, :now, :now)`,
        { name: who.name, email, now: nowIso() },
      ).lastInsertRowid;
      row = { id, name: who.name, created_at: nowIso(), last_login_at: nowIso() };
    } else if (row.name !== who.name) {
      run(db, 'UPDATE users SET name = :name WHERE id = :id', { name: who.name, id: row.id });
    }
    const user: HrUser = { id: row.id, name: who.name, email, role: 'admin', active: true, createdAt: row.created_at, lastLoginAt: row.last_login_at };
    setUser(req as unknown as Request, user);
    next();
  };
}

/** What the desktop app gives Onboard's server: its own database and file store in place of the office ones. */
export type DesktopContext = Omit<AppContext, 'db' | 'files'> & { db: Db; files: FileStore };

export function onboardServer(desktop: DesktopContext, member: () => Member | null, signOut: () => Promise<void>): LocalRouter {
  // SAFETY: vite.desktop.config.ts builds the routes with server/src/db and server/src/storage replaced by
  // server/onboard-db.ts and onboard/storage.ts, so the database and file store they are handed are the ones they use.
  const ctx = { ...desktop, sentAt: (req: Request) => req.get(SENT_AT) ?? null } as unknown as AppContext;
  const app = express();
  const api = express.Router();

  api.get('/health', (_req, res) => {
    res.json({ ok: true });
  });
  // What an intern sent and Onboard refused when their link was closed already, so their page cannot tell them (links.ts).
  // Only this page can ask: nothing an intern sends reaches any address but the submit routes.
  api.post('/link-refused', (req, res) => {
    const { token, kind, part, sentAt, reason } = req.body as Record<string, string>;
    const internId = internOfLink(ctx.db, token);
    const what = kind === 'file' || kind === 'photos' ? `the ${getRequirement(part)?.label ?? 'paper'}` : kind === 'review' ? 'a Google review' : 'their details';
    if (internId) logActivity(ctx.db, internId, INTERN_ACTOR, `Sent ${what}${sentAt ? ` on ${formatDateShort(officeDay(sentAt))}` : ''}, but it could not be taken in: ${reason} Their link is closed, so ask them to send it again`);
    res.json({ ok: true });
  });
  // An intern's link: what links.ts brings in from the intern link page, before anyone's sign-in, as on the office server.
  api.use(submitRoutes(ctx));
  // APG Certify, in the same page, with the bridge's key.
  api.use(bridgeRoutes(ctx, ctx.bridgeKey));

  api.get('/auth/state', (req, res, next) => {
    signedInUser(desktop.db, member)(req, res, (error?: unknown) => {
      if (error) return next(error);
      const state: AuthState = { setupRequired: false, user: (req as unknown as { user: HrUser }).user, sessionExpiresAt: null, demoAccount: null };
      res.json(state);
    });
  });
  api.post('/auth/logout', (_req, res, next) => {
    signOut().then(() => res.status(204).end(), next);
  });
  api.post('/auth/extend', (_req, res) => {
    res.json({ sessionExpiresAt: null });
  });
  for (const path of ['/auth/login', '/auth/setup', '/auth/password']) {
    api.post(path, (_req, _res, next) => next(new HttpError(400, ACCOUNTS_ARE_KEYSTONES)));
  }

  api.use(signedInUser(desktop.db, member));
  api.use('/users', (req, res, next) => {
    if (req.method === 'GET') return res.json([]);
    next(new HttpError(400, ACCOUNTS_ARE_KEYSTONES));
  });
  api.use('/backup', (_req, _res, next) => next(new HttpError(400, "Backups are Keystone's Firebase's here: the records are kept there, not on this computer.")));
  api.use(internRoutes(ctx));
  api.use(batchRoutes(ctx));
  api.use(suspensionRoutes(ctx));
  api.use(exportRoutes(ctx));
  api.use(certifyRoutes(ctx));
  api.use(adminRoutes(ctx));
  api.use(schoolRoutes(ctx));
  api.use(attendanceRoutes(ctx));
  api.use(sheetImportRoutes(ctx));
  api.use(systemRoutes(ctx));
  api.use(notificationRoutes(ctx));
  api.use((_req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });

  app.use('/api', api);
  app.use('/api', errorHandler);
  // SAFETY: vite.desktop.config.ts resolves 'express' to server/express.ts, whose express() is a LocalRouter.
  return app as unknown as LocalRouter;
}
