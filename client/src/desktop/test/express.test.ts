import { describe, expect, it } from 'vitest';
import express, { type LocalRequest, type LocalResponse, Router } from '../server/express.ts';
import { answer, toLocalRequest } from '../server/host.ts';
import multer from '../server/multer.ts';

const noFiles = async () => {
  throw new Error('no files here');
};

async function ask(app: ReturnType<typeof express>, path: string, init?: RequestInit) {
  const response = await answer(app, await toLocalRequest(new Request(`http://localhost${path}`, init), ''), noFiles, 2_000);
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

/** An app shaped like the servers': routers inside /api, a 404 and an error handler. */
function server() {
  const app = express();
  const api = express.Router();
  const interns = Router();
  interns.get('/interns/:id', (req, res) => {
    res.json({ id: req.params.id });
  });
  interns.post('/interns', (req, _res, next) => {
    // As the servers' handle() does: the error arrives after the route returned.
    Promise.resolve().then(() => next(Object.assign(new Error('Enter the first name.'), { status: 400 })));
  });
  const later = Router();
  later.get('/batches', (_req, res) => {
    res.json([]);
  });
  api.use(interns);
  api.use(later);
  api.use((_req: LocalRequest, res: LocalResponse) => {
    res.status(404).json({ error: 'Not found.' });
  });
  app.use('/api', api);
  app.use('/api', (error: { status?: number; message: string }, _req: unknown, res: { status(code: number): { json(body: unknown): void } }, _next: unknown) => {
    res.status(error.status ?? 500).json({ error: error.message });
  });
  return app;
}

describe('the Express stand-in', () => {
  it('makes a router when Router is called without new, as the servers do', () => {
    expect(() => Router()).not.toThrow();
    expect(express.Router()).toBeInstanceOf(Object);
  });

  it('matches route parameters inside nested routers', async () => {
    expect(await ask(server(), '/api/interns/7')).toEqual({ status: 200, body: { id: '7' } });
  });

  it("passes a route's error past later routers to the error handler, not to the 404", async () => {
    const answer = await ask(server(), '/api/interns', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    expect(answer).toEqual({ status: 400, body: { error: 'Enter the first name.' } });
  });

  it('answers 404 for an address no route has', async () => {
    expect(await ask(server(), '/api/nothing')).toEqual({ status: 404, body: { error: 'Not found.' } });
  });

  it('reads a multipart form into fields and files, and refuses files over the limit as multer does', async () => {
    const app = express();
    const upload = multer({ limits: { fileSize: 10 } });
    app.put('/api/file', upload.single('file'), (req, res) => {
      res.json({ note: (req.body as { note: string }).note, name: req.file?.originalname, size: req.file?.size });
    });
    app.use((error: { code?: string }, _req: unknown, res: { status(code: number): { json(body: unknown): void } }, _next: unknown) => {
      res.status(413).json({ code: error.code });
    });
    const form = (bytes: number) => {
      const body = new FormData();
      body.append('note', 'hello');
      body.append('file', new File([new Uint8Array(bytes)], 'scan.pdf', { type: 'application/pdf' }));
      return body;
    };
    expect(await ask(app, '/api/file', { method: 'PUT', body: form(4) })).toEqual({ status: 200, body: { note: 'hello', name: 'scan.pdf', size: 4 } });
    expect(await ask(app, '/api/file', { method: 'PUT', body: form(11) })).toEqual({ status: 413, body: { code: 'LIMIT_FILE_SIZE' } });
  });
});
