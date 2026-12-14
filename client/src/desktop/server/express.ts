/**
 * The part of Express that Onboard's and Certify's routes use, for the desktop app, where their servers run in the page
 * (host.ts). A request is a fetch Request turned into `req`; what the routes write to `res` becomes a fetch Response.
 * Routes, middleware, routers, `:params`, error handlers (four arguments) and next(error) behave as in Express 4.
 */

export type Next = (error?: unknown) => void;
export type Handler = (req: LocalRequest, res: LocalResponse, next: Next) => unknown;
type ErrorHandler = (error: unknown, req: LocalRequest, res: LocalResponse, next: Next) => unknown;
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface UploadedFile {
  fieldname: string;
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export interface LocalRequest {
  method: Method;
  url: string;
  originalUrl: string;
  path: string;
  baseUrl: string;
  query: Record<string, string | string[]>;
  params: Record<string, string>;
  headers: Record<string, string | undefined>;
  body: unknown;
  /** Files sent with the request, read before the routes run (multer.ts hands them out). */
  uploads: UploadedFile[];
  file?: UploadedFile;
  files?: UploadedFile[];
  ip: string;
  get(name: string): string | undefined;
  header(name: string): string | undefined;
  [key: string]: unknown;
}

/** Reads a file a route sends with res.sendFile (FileStore.pathFor gives the name). */
export type FileReader = (name: string) => Promise<Uint8Array>;

export class LocalResponse {
  statusCode = 200;
  headersSent = false;
  finished = false;
  readonly headers = new Headers();
  private chunks: BlobPart[] = [];
  private resolveDone!: () => void;
  readonly done = new Promise<void>((resolve) => (this.resolveDone = resolve));
  readonly locals: Record<string, unknown> = {};

  constructor(private readonly readFile: FileReader) {}

  status(code: number): this {
    this.statusCode = code;
    return this;
  }

  setHeader(name: string, value: string | number | readonly string[]): this {
    this.headers.set(name, Array.isArray(value) ? value.join(', ') : String(value));
    return this;
  }

  set(name: string | Record<string, string>, value?: string): this {
    if (typeof name === 'string') this.setHeader(name, value ?? '');
    else for (const [key, item] of Object.entries(name)) this.setHeader(key, item);
    return this;
  }

  header(name: string, value: string): this {
    return this.setHeader(name, value);
  }

  getHeader(name: string): string | undefined {
    return this.headers.get(name) ?? undefined;
  }

  get(name: string): string | undefined {
    return this.getHeader(name);
  }

  hasHeader(name: string): boolean {
    return this.headers.has(name);
  }

  removeHeader(name: string): void {
    this.headers.delete(name);
  }

  type(value: string): this {
    return this.setHeader('Content-Type', value);
  }

  attachment(name?: string): this {
    return this.setHeader('Content-Disposition', name ? `attachment; filename="${name}"` : 'attachment');
  }

  // The desktop app has no cookies: its sign-in is Firebase's.
  cookie(): this {
    return this;
  }

  clearCookie(): this {
    return this;
  }

  write(chunk: string | Uint8Array): boolean {
    this.headersSent = true;
    this.chunks.push(typeof chunk === 'string' ? chunk : new Uint8Array(chunk));
    return true;
  }

  // Writers that wait for 'drain' or 'finish' never have to here: every write is taken at once.
  on(): this {
    return this;
  }

  once(): this {
    return this;
  }

  off(): this {
    return this;
  }

  emit(): boolean {
    return false;
  }

  end(chunk?: string | Uint8Array): this {
    if (this.finished) return this;
    if (chunk !== undefined) this.write(chunk);
    this.headersSent = true;
    this.finished = true;
    this.resolveDone();
    return this;
  }

  json(body: unknown): this {
    if (!this.headers.has('Content-Type')) this.setHeader('Content-Type', 'application/json; charset=utf-8');
    return this.end(JSON.stringify(body));
  }

  send(body?: unknown): this {
    if (body === undefined || body === null) return this.end();
    if (typeof body === 'string') {
      if (!this.headers.has('Content-Type')) this.setHeader('Content-Type', 'text/html; charset=utf-8');
      return this.end(body);
    }
    if (body instanceof Uint8Array) {
      if (!this.headers.has('Content-Type')) this.setHeader('Content-Type', 'application/octet-stream');
      return this.end(body);
    }
    return this.json(body);
  }

  sendStatus(code: number): this {
    return this.status(code).end();
  }

  sendFile(name: string, optionsOrDone?: unknown, maybeDone?: (error?: unknown) => void): void {
    const done = typeof optionsOrDone === 'function' ? (optionsOrDone as (error?: unknown) => void) : maybeDone;
    this.readFile(name).then(
      (bytes) => {
        this.end(bytes);
        done?.();
      },
      (error: unknown) => {
        if (done) done(error);
        else this.status(404).json({ error: 'That file is no longer kept.' });
      },
    );
  }

  /** What the routes sent, as a fetch Response. */
  toResponse(): Response {
    const empty = this.statusCode === 204 || this.statusCode === 304;
    return new Response(empty ? null : new Blob(this.chunks), { status: this.statusCode, headers: this.headers });
  }
}

interface Layer {
  method?: Method;
  /** Matches the start of the path for `use`, the whole path for a route. */
  match: (path: string) => { params: Record<string, string>; rest: string; matched: string } | null;
  handlers: (Handler | ErrorHandler | LocalRouter)[];
}

function compile(pattern: string, whole: boolean): Layer['match'] {
  const keys: string[] = [];
  const source = pattern
    .replace(/\/+$/, '')
    .split('/')
    .map((part) =>
      part.startsWith(':')
        ? (keys.push(part.slice(1)), '([^/]+)')
        : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    )
    .join('/');
  const regex = new RegExp(`^${source}${whole ? '/?$' : '(?=/|$)'}`, 'i');
  return (path) => {
    const found = regex.exec(path);
    if (!found) return null;
    const params: Record<string, string> = {};
    keys.forEach((key, index) => (params[key] = decodeURIComponent(found[index + 1])));
    return { params, rest: path.slice(found[0].length) || '/', matched: found[0] };
  };
}

const always: Layer['match'] = (path) => ({ params: {}, rest: path, matched: '' });

export class LocalRouter {
  readonly stack: Layer[] = [];

  use(...args: unknown[]): this {
    const path = typeof args[0] === 'string' ? (args.shift() as string) : null;
    const handlers = args.flat() as Layer['handlers'];
    this.stack.push({ match: path && path !== '/' ? compile(path, false) : always, handlers });
    return this;
  }

  private route(method: Method, path: string, handlers: Layer['handlers']): this {
    this.stack.push({ method, match: compile(path, true), handlers: handlers.flat() });
    return this;
  }

  get(path: string, ...handlers: Handler[]): this {
    return this.route('GET', path, handlers);
  }

  post(path: string, ...handlers: Handler[]): this {
    return this.route('POST', path, handlers);
  }

  put(path: string, ...handlers: Handler[]): this {
    return this.route('PUT', path, handlers);
  }

  patch(path: string, ...handlers: Handler[]): this {
    return this.route('PATCH', path, handlers);
  }

  delete(path: string, ...handlers: Handler[]): this {
    return this.route('DELETE', path, handlers);
  }

  all(path: string, ...handlers: Handler[]): this {
    this.stack.push({ match: compile(path, true), handlers: handlers.flat() });
    return this;
  }

  /** Runs the request through this router; `out` is called when nothing here ended it (with the error, if any). */
  handle(req: LocalRequest, res: LocalResponse, out: Next, error?: unknown): void {
    const path = req.path;
    const base = req.baseUrl;
    const params = req.params;
    let index = 0;

    const restore = () => {
      req.path = path;
      req.baseUrl = base;
      req.params = params;
    };

    const nextLayer = (error?: unknown): void => {
      restore();
      if (error === 'router' || error === 'route') error = undefined;
      while (index < this.stack.length) {
        const layer = this.stack[index++];
        if (layer.method && (layer.method !== req.method || error !== undefined)) continue;
        const found = layer.match(path);
        if (!found) continue;
        runHandlers(layer, found, error);
        return;
      }
      out(error);
    };

    const runHandlers = (layer: Layer, found: NonNullable<ReturnType<Layer['match']>>, error: unknown) => {
      let step = 0;
      const nextHandler = (err?: unknown): void => {
        if (err === 'route') return nextLayer();
        if (step >= layer.handlers.length) return nextLayer(err);
        const handler = layer.handlers[step++];
        req.params = { ...params, ...found.params };
        if (handler instanceof LocalRouter) {
          req.path = layer.method ? path : found.rest;
          req.baseUrl = layer.method ? base : base + found.matched;
          // An error goes into a nested router too, where its own error handlers may answer it.
          handler.handle(
            req,
            res,
            (inner) => {
              restore();
              nextHandler(inner);
            },
            err,
          );
          return;
        }
        const isErrorHandler = handler.length === 4;
        if ((err !== undefined) !== isErrorHandler) return nextHandler(err);
        try {
          const result = isErrorHandler
            ? (handler as ErrorHandler)(err, req, res, nextHandler)
            : (handler as Handler)(req, res, nextHandler);
          if (result instanceof Promise) result.catch(nextHandler);
        } catch (thrown) {
          nextHandler(thrown);
        }
      };
      nextHandler(error);
    };

    nextLayer(error);
  }
}

/** `Router()`, called with or without `new`, as Express allows. */
export function Router(): LocalRouter {
  return new LocalRouter();
}
export type Router = LocalRouter;

/** The `express` default export: an app is a router; the rest of what servers call on it does nothing here. */
function express() {
  const app = new LocalRouter() as LocalRouter & { disable(): void; enable(): void; set(): void; listen(): void };
  app.disable = app.enable = app.set = app.listen = () => {};
  return app;
}

/** Bodies are read before the routes run (host.ts), so express.json() and express.static() have nothing to do. */
const passThrough = (): Handler => (_req, _res, next) => next();
express.Router = Router;
express.json = passThrough;
express.urlencoded = passThrough;
express.static = passThrough;

export default express;
export { express };
