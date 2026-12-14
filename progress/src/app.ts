import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import { authRoutes, requireHr } from './auth.ts';
import type { ProgressConfig } from './config.ts';
import { currentUser, errorHandler, handle, HttpError, sameOriginWrites } from './http.ts';
import { OnboardClient } from './onboard.ts';
import { RecordsStore } from './records.ts';

export interface ProgressContext {
  records: RecordsStore;
  onboard: OnboardClient;
  config: ProgressConfig;
}

export function createContext(config: ProgressConfig): ProgressContext {
  return {
    records: new RecordsStore(config.dataDir),
    onboard: new OnboardClient(config.onboardUrl, config.bridgeKey),
    config,
  };
}

export function createApp(ctx: ProgressContext): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', false);

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          upgradeInsecureRequests: null,
          imgSrc: ["'self'", 'data:', 'blob:'],
          // The app's own typefaces (as it always loaded them).
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
        },
      },
      strictTransportSecurity: ctx.config.secureCookies,
      crossOriginEmbedderPolicy: false,
    }),
  );

  const api = express.Router();
  // A year of daily logs is a few MB of JSON; the whole records file is saved at once.
  api.use(express.json({ limit: '50mb' }));
  api.use(sameOriginWrites);
  api.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  api.get('/health', (_req, res) => {
    res.json({ ok: true, app: 'progress' });
  });
  api.use(authRoutes(ctx.onboard));

  // Everything below needs an HR sign-in (checked with APG Onboard).
  api.use(requireHr(ctx.onboard));

  api.get(
    '/records',
    handle((_req, res) => {
      res.json(ctx.records.read());
    }),
  );

  api.put(
    '/records',
    handle((req, res) => {
      const body = (req.body ?? {}) as { backup?: unknown; baseVersion?: unknown; overwrite?: unknown };
      if (typeof body.baseVersion !== 'number' || !Number.isInteger(body.baseVersion) || body.baseVersion < 0) {
        throw new HttpError(400, 'Say which version of the records this save started from.');
      }
      res.json(ctx.records.write(body.backup, body.baseVersion, currentUser(req).name, body.overwrite === true));
    }),
  );

  // The interns HR keeps in APG Onboard. Without Onboard's answer the page still works: each name is typed.
  api.get(
    '/interns',
    handle(async (_req, res) => {
      res.json(await ctx.onboard.roster());
    }),
  );

  api.use((_req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });

  app.use('/api', api);
  app.use('/api', errorHandler);

  // The built screens (npm run build). In development Vite serves them on port 5182 and forwards /api here.
  const indexFile = path.join(ctx.config.clientDir, 'progress.html');
  if (fs.existsSync(indexFile)) {
    app.use(express.static(ctx.config.clientDir, { index: false, maxAge: '1h' }));
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indexFile);
    });
  } else {
    app.get('/', (_req, res) => {
      res
        .status(503)
        .type('text/plain')
        .send('The screens are not built yet. Run "npm run build", or use "npm run dev" while developing.');
    });
  }
  return app;
}
