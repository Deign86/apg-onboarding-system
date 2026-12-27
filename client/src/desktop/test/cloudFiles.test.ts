import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// A file going up to Keystone (server/cloudFiles.ts). Everything else in Onboard waits behind it, so one that stands
// still must end, and the page must hear how far a slow one is.

interface Upload {
  move: (bytesTransferred: number) => void;
  done: () => void;
  cancelled: boolean;
}
const storage = vi.hoisted(() => ({ uploads: [] as Upload[], deleted: [] as string[] }));

vi.mock('firebase/storage', () => ({
  ref: (_storage: unknown, path: string) => path,
  deleteObject: (path: string) => {
    storage.deleted.push(path.split('/').at(-1)!);
    // Without internet Firebase does not answer for minutes.
    return new Promise(() => undefined);
  },
  uploadBytesResumable: () => {
    const upload: Upload = { move: () => undefined, done: () => undefined, cancelled: false };
    storage.uploads.push(upload);
    return {
      on: (_event: string, moved: (snap: { bytesTransferred: number }) => void, _failed: unknown, done: () => void) => {
        upload.move = (bytesTransferred) => moved({ bytesTransferred });
        upload.done = done;
      },
      cancel: () => {
        upload.cancelled = true;
      },
    };
  },
}));
vi.mock('../cloud.ts', () => ({ open: () => ({ storage: {} }) }));

const { CloudFiles } = await import('../server/cloudFiles.ts');
const { notSaved } = await import('../server/system.ts');

let told: (number | null)[] = [];
/** Large enough that Firebase sends it in pieces, and says how far it is. */
const BIG = 1_000_000;

beforeEach(() => {
  vi.useFakeTimers();
  told = [];
  storage.uploads.length = 0;
  storage.deleted.length = 0;
  vi.stubGlobal('window', { dispatchEvent: (event: CustomEvent<number | null>) => void told.push(event.detail) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a file going up', () => {
  it('ends with a word about the internet once nothing of it has gone for 45 seconds, and lets the next request go', async () => {
    const files = new CloudFiles('onboard');
    files.write('scan.pdf', new Uint8Array(BIG));
    const failed = files.sendWaiting().then(() => null, (error: unknown) => error);
    storage.uploads[0].move(BIG * 0.4);
    // The same place told again is not a move.
    await vi.advanceTimersByTimeAsync(30_000);
    storage.uploads[0].move(BIG * 0.4);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(notSaved(await failed)).toBe("Couldn't reach Keystone's Firebase, so nothing was saved. Check the internet connection and try again.");
    expect(storage.uploads[0].cancelled).toBe(true);
    await files.refused();
    expect(storage.deleted).toEqual(['scan.pdf']);
    expect(files.changed()).toBe(false);
    expect(told).toEqual([0, 0.4, null]);
  });

  it('goes on however slow it is, while it moves', async () => {
    const files = new CloudFiles('onboard');
    files.write('front.jpg', new Uint8Array(BIG));
    files.write('back.jpg', new Uint8Array(BIG));
    const sent = files.sendWaiting();
    // A break half way sends it back to where the piece it was in began.
    for (const part of [0.2, 0.5, 0.3, 0.4, 0.5, 0.8, 1]) {
      await vi.advanceTimersByTimeAsync(40_000);
      storage.uploads[0].move(BIG * part);
    }
    expect(told).toEqual([0, 0.1, 0.25, 0.4, 0.5]);
    storage.uploads[0].done();
    await vi.advanceTimersByTimeAsync(0);
    storage.uploads[1].move(BIG / 2);
    storage.uploads[1].done();
    await sent;
    expect(told.at(-2)).toBe(0.75);
    expect(told.at(-1)).toBeNull();
    expect(storage.uploads.some((upload) => upload.cancelled)).toBe(false);
  });

  it('gives a small one, which goes in one piece without a word, three minutes', async () => {
    const files = new CloudFiles('onboard');
    files.write('id.jpg', new Uint8Array(100));
    const sent = files.sendWaiting().then(() => 'sent', () => 'given up');
    await vi.advanceTimersByTimeAsync(170_000);
    expect(storage.uploads[0].cancelled).toBe(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await sent).toBe('given up');
  });
});
