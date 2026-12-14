import express from 'express';
import type { RequestHandler } from 'express';
import type { AuthState, HrUser } from '@apg/shared';
import type { CertifyContext } from '../../../../certify/src/context.ts';
import { HttpError, errorHandler, setUser } from '../../../../certify/src/http.ts';
import { bridgeRoutes } from '../../../../certify/src/routes/bridge.ts';
import { certificateRoutes } from '../../../../certify/src/routes/certificates.ts';
import { settingsRoutes } from '../../../../certify/src/routes/settings.ts';
import { systemRoutes } from '../../../../certify/src/routes/system.ts';
import type { CertificateTemplates } from '../../../../certify/src/templates.ts';
import type { OnboardClient } from '../../../../certify/src/onboard.ts';
import type { Db } from '../server/database.ts';
import type { LocalRouter } from '../server/express.ts';
import type { Member } from '../onboard/server.ts';
import type { FileStore } from './storage.ts';

/**
 * APG Certify's server, as the desktop app runs it in the page (certify/src/app.ts is the office version): the same
 * routes over the same database, with these differences.
 *
 * - **Who is signed in** is the Keystone account the app signed in with, not an Onboard sign-in cookie. Every member
 *   may do what an HR admin may, as in Onboard here (onboard/server.ts).
 * - **No backups to a folder:** the records are in Keystone's Firebase, which keeps them.
 * - **APG Onboard** answers at `http://onboard.desktop` (desktop/systems.ts runs it in the same page).
 */
export const ONBOARD_ORIGIN = 'http://onboard.desktop';

/** What the desktop app gives Certify's server: its own database and file store in place of the office ones. */
export interface DesktopCertifyContext {
  db: Db;
  files: FileStore;
  templates: CertificateTemplates;
  onboard: OnboardClient;
  config: CertifyContext['config'];
}

const ACCOUNTS_ARE_KEYSTONES = "Accounts are Keystone's: the CEO adds and removes them in Keystone, under User Accounts.";

function signedIn(member: () => Member | null): RequestHandler {
  return (req, _res, next) => {
    const who = member();
    if (!who) return next(new HttpError(401, 'Sign in to continue.'));
    const user: HrUser = { id: 0, name: who.name, email: who.email, role: 'admin', active: true, createdAt: '', lastLoginAt: null };
    setUser(req, user);
    next();
  };
}

export function certifyServer(desktop: DesktopCertifyContext, member: () => Member | null, signOut: () => Promise<void>): LocalRouter {
  // SAFETY: vite.desktop.config.ts builds the routes with certify/src/db and certify/src/storage replaced by
  // server/certify-db.ts and certify/storage.ts, so the database and file store they are handed are the ones they use.
  const ctx = desktop as unknown as CertifyContext;
  const app = express();
  const api = express.Router();

  api.get('/health', (_req, res) => {
    res.json({ ok: true, app: 'certify' });
  });
  api.get('/auth/state', (req, res, next) => {
    signedIn(member)(req, res, (error?: unknown) => {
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
  // APG Onboard, in the same page, with the bridge's key.
  api.use(bridgeRoutes(ctx));

  api.use(signedIn(member));
  api.use('/backup', (_req, _res, next) => next(new HttpError(400, "Backups are Keystone's Firebase's here: the records are kept there, not on this computer.")));
  api.use(certificateRoutes(ctx));
  api.use(settingsRoutes(ctx));
  api.use(systemRoutes(ctx));
  api.use((_req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });

  app.use('/api', api);
  app.use('/api', errorHandler);
  // SAFETY: vite.desktop.config.ts resolves 'express' to server/express.ts, whose express() is a LocalRouter.
  return app as unknown as LocalRouter;
}
