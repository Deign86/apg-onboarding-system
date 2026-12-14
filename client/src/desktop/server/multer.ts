import type { Handler, UploadedFile } from './express.ts';

/**
 * The part of multer that Onboard's and Certify's routes use (`upload.single`, `upload.array`), for the desktop app.
 * The request's files were already read into memory (host.ts); this hands them to the route as multer would, and refuses
 * the same things multer refuses, with multer's error codes, so the servers' own messages are shown.
 */

interface Options {
  limits?: { fileSize?: number; files?: number };
}

class MulterError extends Error {
  constructor(
    readonly code: string,
    readonly field?: string,
  ) {
    super(code);
    this.name = 'MulterError';
  }
}

function multer(options: Options = {}) {
  const maxSize = options.limits?.fileSize ?? Infinity;
  const maxFiles = options.limits?.files ?? Infinity;

  const take = (field: string | null, max: number, single: boolean): Handler => (req, _res, next) => {
    const files = req.uploads;
    const unexpected = files.find((file) => field !== null && file.fieldname !== field);
    if (unexpected) return next(new MulterError('LIMIT_UNEXPECTED_FILE', unexpected.fieldname));
    if (files.length > Math.min(max, maxFiles)) return next(new MulterError(single ? 'LIMIT_UNEXPECTED_FILE' : 'LIMIT_FILE_COUNT', field ?? undefined));
    const tooLarge = files.find((file) => file.size > maxSize);
    if (tooLarge) return next(new MulterError('LIMIT_FILE_SIZE', tooLarge.fieldname));
    if (single) req.file = files[0] as UploadedFile | undefined;
    else req.files = files;
    next();
  };

  return {
    single: (field: string) => take(field, 1, true),
    array: (field: string, max = Infinity) => take(field, max, false),
    any: () => take(null, Infinity, false),
    none: () => take(null, 0, false),
  };
}

multer.memoryStorage = () => ({});
multer.MulterError = MulterError;

export default multer;
