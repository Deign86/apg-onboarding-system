// node:zlib as the servers use it (zip files in and out), for the desktop app, from fflate.
import { Buffer } from 'buffer';
import { deflateSync, gunzipSync as gunzip, gzipSync as gzip, inflateSync, unzlibSync, zlibSync } from 'fflate';

type Level = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
const level = (options?: { level?: number }) => (options?.level ?? 6) as Level;

export const deflateRawSync = (data: Uint8Array, options?: { level?: number }) => Buffer.from(deflateSync(data, { level: level(options) }));
export const inflateRawSync = (data: Uint8Array) => Buffer.from(inflateSync(data));
export const deflateSync_ = (data: Uint8Array, options?: { level?: number }) => Buffer.from(zlibSync(data, { level: level(options) }));
export const inflateSync_ = (data: Uint8Array) => Buffer.from(unzlibSync(data));
export const gzipSync = (data: Uint8Array, options?: { level?: number }) => Buffer.from(gzip(data, { level: level(options) }));
export const gunzipSync = (data: Uint8Array) => Buffer.from(gunzip(data));

export default {
  deflateRawSync,
  inflateRawSync,
  deflateSync: deflateSync_,
  inflateSync: inflateSync_,
  gzipSync,
  gunzipSync,
};
