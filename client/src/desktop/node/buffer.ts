// The `buffer` package as the page's Buffer, with the one encoding the servers use that it lacks: base64url, which
// Onboard's tokens are written in (randomBytes(24).toString('base64url') in records.ts, auth.ts and the bridge).
import { Buffer } from 'buffer';

const toText = Buffer.prototype.toString;
const fromText = Buffer.from;

Buffer.prototype.toString = function toString(this: Buffer, encoding?: string, start?: number, end?: number): string {
  if (encoding !== 'base64url') return toText.call(this, encoding as BufferEncoding, start, end);
  return toText.call(this, 'base64', start, end).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

// SAFETY: Buffer.from's own arguments, passed on as they came, with base64url text turned into base64 first.
const passOn = fromText as unknown as (...args: unknown[]) => Buffer;

Buffer.from = function from(value: unknown, encodingOrOffset?: unknown, length?: unknown) {
  if (typeof value === 'string' && encodingOrOffset === 'base64url') {
    return passOn.call(Buffer, value.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  }
  return passOn.call(Buffer, value, encodingOrOffset, length);
} as typeof Buffer.from;

export { Buffer };
