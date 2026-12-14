import { Buffer } from 'buffer';
import { type FileReader, LocalResponse, type LocalRequest, type Router, type UploadedFile } from './express.ts';

/**
 * Answers a page's `/api/…` request with a server's routes, in the page: the fetch Request becomes `req`, its JSON or
 * form body and files are read first (as express.json() and multer would), the routes run, and `res` becomes the
 * Response. Nothing leaves the computer here; records.ts decides when the database is saved.
 */
export async function toLocalRequest(request: Request, mount: string): Promise<LocalRequest> {
  const url = new URL(request.url);
  const path = url.pathname.startsWith(mount) ? url.pathname.slice(mount.length) || '/' : url.pathname;
  const headers: Record<string, string> = {};
  request.headers.forEach((value, key) => (headers[key.toLowerCase()] = value));

  const query: Record<string, string | string[]> = {};
  url.searchParams.forEach((value, key) => {
    const before = query[key];
    query[key] = before === undefined ? value : Array.isArray(before) ? [...before, value] : [before, value];
  });

  let body: unknown = {};
  const uploads: UploadedFile[] = [];
  const type = headers['content-type'] ?? '';
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    if (type.includes('application/json')) {
      const text = await request.text();
      try {
        body = text ? JSON.parse(text) : {};
      } catch {
        throw Object.assign(new SyntaxError('Unexpected JSON'), { type: 'entity.parse.failed', status: 400 });
      }
    } else if (type.includes('multipart/form-data')) {
      const form = await request.formData();
      const fields: Record<string, string> = {};
      for (const [name, item] of form.entries()) {
        if (typeof item === 'string') fields[name] = item;
        else {
          const buffer = Buffer.from(await item.arrayBuffer());
          uploads.push({ fieldname: name, originalname: item.name, mimetype: item.type, size: buffer.length, buffer });
        }
      }
      body = fields;
    }
  }

  const get = (name: string) => headers[name.toLowerCase()];
  return {
    method: request.method.toUpperCase() as LocalRequest['method'],
    url: path + url.search,
    originalUrl: url.pathname + url.search,
    path,
    baseUrl: '',
    query,
    params: {},
    headers,
    body,
    uploads,
    ip: '127.0.0.1',
    get,
    header: get,
  };
}

/** Runs `request` through `app`. A route that never answers is stopped after `timeoutMs`. */
export async function answer(app: Router, request: LocalRequest, readFile: FileReader, timeoutMs = 120_000): Promise<Response> {
  const res = new LocalResponse(readFile);
  app.handle(request, res, (error) => {
    if (res.finished) return;
    if (error !== undefined) {
      console.error(error);
      res.status(500).json({ error: 'Something went wrong in the app. Try again.' });
    } else res.status(404).json({ error: 'Not found.' });
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      if (!res.finished) res.status(504).json({ error: 'That took too long. Try again.' });
      resolve();
    }, timeoutMs);
  });
  await Promise.race([res.done, late]);
  clearTimeout(timer);
  return res.toResponse();
}
