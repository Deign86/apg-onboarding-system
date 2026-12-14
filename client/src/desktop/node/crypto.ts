// node:crypto as the servers use it, for the desktop app (vite.desktop.config.ts): random bytes and ids from the
// browser's crypto, SHA hashes from @noble/hashes. Passwords are Keystone's here, so scrypt is never called.
import { Buffer } from './buffer.ts';
import { sha1 } from '@noble/hashes/legacy.js';
import { sha256, sha512 } from '@noble/hashes/sha2.js';

export function randomBytes(size: number): Buffer {
  const bytes = new Uint8Array(size);
  globalThis.crypto.getRandomValues(bytes);
  return Buffer.from(bytes);
}

export function randomUUID(): string {
  return globalThis.crypto.randomUUID();
}

export function randomInt(min: number, max?: number): number {
  const [low, high] = max === undefined ? [0, min] : [min, max];
  const span = high - low;
  const value = new Uint32Array(1);
  globalThis.crypto.getRandomValues(value);
  return low + (value[0] % span);
}

const HASHES = { sha1, sha256, sha512 } as const;

export function createHash(algorithm: string) {
  const hash = HASHES[algorithm.toLowerCase().replace('-', '') as keyof typeof HASHES];
  if (!hash) throw new Error(`The desktop app has no ${algorithm} hash.`);
  const parts: Uint8Array[] = [];
  const api = {
    update(data: string | Uint8Array) {
      parts.push(typeof data === 'string' ? new TextEncoder().encode(data) : data);
      return api;
    },
    digest(encoding?: 'hex' | 'base64' | 'base64url') {
      const all = Buffer.concat(parts);
      const out = Buffer.from(hash(all));
      return encoding ? out.toString(encoding) : out;
    },
  };
  return api;
}

export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) throw new RangeError('Input buffers must have the same byte length');
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export function scrypt(): never {
  throw new Error("Passwords are Keystone's in the desktop app.");
}

export default { randomBytes, randomUUID, randomInt, createHash, timingSafeEqual, scrypt };
