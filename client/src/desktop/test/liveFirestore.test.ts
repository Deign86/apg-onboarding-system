import { beforeEach, describe, expect, it, vi } from 'vitest';

// Listening to the tasks saved one by one (progress/services/liveFirestore.ts), against how Firestore answers a page that
// listened before: first from its memory, then the server's answer as only what differs from that.

const heard = vi.hoisted(() => ({ next: null as null | ((snap: unknown) => void), options: null as unknown, fail: null as null | ((error: unknown) => void) }));

vi.mock('firebase/firestore', () => {
  class Timestamp {
    constructor(
      readonly seconds: number,
      readonly nanoseconds: number,
    ) {}
  }
  return {
    Timestamp,
    collection: () => ({}),
    doc: () => ({}),
    query: () => ({}),
    where: () => ({}),
    onSnapshot: (_query: unknown, options: unknown, next: (snap: unknown) => void, fail: (error: unknown) => void) => {
      Object.assign(heard, { next, options, fail });
      return () => undefined;
    },
  };
});

const { Timestamp } = await import('firebase/firestore');
const { liveTasksOn } = await import('../../progress/services/liveFirestore.ts');

const saved = (id: string) => ({ id, get: () => new Timestamp(5, 0), data: () => ({ id }) });
const snap = (fromCache: boolean, all: string[], changed: string[]) => ({
  metadata: { fromCache },
  docs: all.map(saved),
  docChanges: () => changed.map((id) => ({ type: 'modified', doc: saved(id) })),
});

const listen = () => {
  const told: string[][] = [];
  const answer = liveTasksOn(() => ({}) as never, () => ({ by: 'Ana', uid: 'ana' }), String).listen(null, (docs) => told.push(docs.map((d) => d.id)), () => undefined);
  return { told, answer };
};

beforeEach(() => void Object.assign(heard, { next: null, options: null }));

describe('listening again on a page that listened before', () => {
  it('gives every task there is, not only what the memory did not have', async () => {
    const { told, answer } = listen();
    heard.next!(snap(true, ['w', 'x'], ['w', 'x']));
    expect(told).toEqual([]);
    heard.next!(snap(false, ['w', 'x', 'y'], ['y']));
    await answer;
    expect(told).toEqual([['w', 'x', 'y']]);
    heard.next!(snap(false, ['w', 'x', 'y'], ['x']));
    expect(told[1]).toEqual(['x']);
  });

  it('says whether the server is heard: its first answer, a word from memory after it, and an end it put to it', async () => {
    const reached: boolean[] = [];
    const answer = liveTasksOn(() => ({}) as never, () => ({ by: 'Ana', uid: 'ana' }), String).listen(null, () => undefined, () => undefined, (is) => reached.push(is));
    heard.next!(snap(true, ['w'], ['w']));
    expect(reached).toEqual([]);
    heard.next!(snap(false, ['w'], []));
    await answer;
    heard.next!(snap(true, ['w'], []));
    heard.fail!({ code: 'permission-denied' });
    expect(reached).toEqual([true, false, true]);
  });

  it('is answered when nothing differs, which Firestore says only to who asks for it', async () => {
    const { told, answer } = listen();
    expect(heard.options).toEqual({ includeMetadataChanges: true });
    heard.next!(snap(true, ['x'], ['x']));
    heard.next!(snap(false, ['x'], []));
    await answer;
    expect(told).toEqual([['x']]);
  });
});
