import { beforeEach, describe, expect, it, vi } from 'vitest';

// Opening a system while Keystone cannot be reached (cloud.ts): only an account Keystone refuses is signed out.

const cloud = vi.hoisted(() => ({ signedOut: 0, answer: (): unknown => undefined, user: null as null | { uid: string; email: string } }));

vi.mock('firebase/app', () => {
  class FirebaseError extends Error {
    constructor(
      readonly code: string,
      message: string,
    ) {
      super(message);
    }
  }
  return { FirebaseError, initializeApp: () => ({}) };
});
vi.mock('firebase/auth', () => ({
  indexedDBLocalPersistence: {},
  browserLocalPersistence: {},
  initializeAuth: () => ({
    authStateReady: async () => undefined,
    get currentUser() {
      return cloud.user;
    },
  }),
  signOut: async () => {
    cloud.signedOut += 1;
    cloud.user = null;
  },
}));
vi.mock('firebase/firestore', () => ({ initializeFirestore: () => ({}), doc: () => ({}), getDocFromServer: async () => cloud.answer() }));
vi.mock('firebase/storage', () => ({ getStorage: () => ({}) }));

const { FirebaseError } = await import('firebase/app');
const { NOT_A_MEMBER, signedIn } = await import('../cloud.ts');

const member = { exists: () => true, get: (field: string) => ({ role: 'staff', name: 'Liza Bautista' })[field] };
const fails = (error: Error) => () => {
  throw error;
};

beforeEach(() => void Object.assign(cloud, { signedOut: 0, user: { uid: 'liza', email: 'liza@example.test' } }));

describe('checking who is signed in', () => {
  it('keeps the sign-in when Keystone cannot be reached, and opens when tried again', async () => {
    for (const code of ['unavailable', 'deadline-exceeded', 'auth/network-request-failed']) {
      cloud.answer = fails(new FirebaseError(code, 'client is offline'));
      await expect(signedIn()).rejects.toThrow();
    }
    expect(cloud.signedOut).toBe(0);
    cloud.answer = () => member;
    expect(await signedIn()).toEqual({ user: 'Liza Bautista' });
  });
});

describe('an account that may not open the records', () => {
  it.each([
    ['is no member', () => ({ exists: () => false })],
    ['is refused', fails(new FirebaseError('permission-denied', 'no'))],
  ])('is signed out when it %s', async (_, answer) => {
    vi.resetModules();
    const fresh = await import('../cloud.ts');
    cloud.answer = answer;
    expect(await fresh.signedIn()).toEqual({ user: null, error: NOT_A_MEMBER });
    expect(cloud.signedOut).toBe(1);
  });
});
