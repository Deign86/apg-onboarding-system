import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { HrUser } from '@apg/shared';

export class HttpError extends Error {
  status: number;
  /** Sent along with the message (a refused save says who saved last, and when). */
  extra?: Record<string, unknown>;
  constructor(status: number, message: string, extra?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

/** Lets route handlers be async and throw HttpError. */
export function handle(fn: (req: Request, res: Response) => unknown | Promise<unknown>): RequestHandler {
  return (req, res, next) => {
    Promise.resolve()
      .then(() => fn(req, res))
      .catch(next);
  };
}

export function errorHandler(error: unknown, _req: Request, res: Response, next: NextFunction): void {
  if (res.headersSent) {
    next(error);
    return;
  }
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message, ...error.extra });
    return;
  }
  const type = (error as { type?: string })?.type;
  if (type === 'entity.parse.failed') {
    res.status(400).json({ error: 'The request was not valid JSON.' });
    return;
  }
  if (type === 'entity.too.large') {
    res.status(413).json({ error: 'The records are larger than this server takes (50 MB).' });
    return;
  }
  console.error(error);
  res.status(500).json({ error: 'Something went wrong on the server. Try again.' });
}

/** The signed-in HR user, set by requireHr. */
export function currentUser(req: Request): HrUser {
  const user = (req as Request & { user?: HrUser }).user;
  if (!user) throw new HttpError(401, 'Sign in to continue.');
  return user;
}

export function setUser(req: Request, user: HrUser): void {
  (req as Request & { user?: HrUser }).user = user;
}

/** Blocks cross-site form posts: a browser always sends Origin on cross-origin writes, and it must name this server. */
export const sameOriginWrites: RequestHandler = (req, _res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }
  const origin = req.headers.origin;
  if (origin) {
    let sameHost = false;
    try {
      sameHost = new URL(origin).host === req.headers.host;
    } catch {
      sameHost = false;
    }
    if (!sameHost) {
      next(new HttpError(403, 'This request came from another site and was blocked.'));
      return;
    }
  }
  next();
};
