/**
 * Keystone's Firebase project, as APG Intern Systems (the desktop app) asks it: signing in with a Keystone account, and
 * the records under the company's document, `keystone/apg`, which Keystone's firestore.rules guard. The project comes
 * from the build (VITE_FIREBASE_*), as Keystone's does; it names the project and is not a secret. Who may read and
 * write is decided by the sign-in and the rules.
 *
 * A Keystone account opens the records when the CEO made it a member (`keystone/apg/members/{uid}`), as in Keystone
 * and the attendance tracker. A sign-in that is not a member opens nothing.
 */
import { type FirebaseApp, FirebaseError, initializeApp } from 'firebase/app';
import {
  type Auth,
  browserLocalPersistence,
  connectAuthEmulator,
  indexedDBLocalPersistence,
  initializeAuth,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import { connectFirestoreEmulator, doc, type DocumentReference, type Firestore, getDocFromServer, initializeFirestore } from 'firebase/firestore';
import { mayBeTicked, opensOnboard, setRole } from '../access.ts';
import { connectStorageEmulator, type FirebaseStorage, getStorage } from 'firebase/storage';

/** The company's document in Keystone's project (Keystone's platform/firestore.ts, COMPANY). */
const COMPANY = 'apg';

const env = import.meta.env;
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

export const NOT_A_MEMBER = "This account may not open APG's records. Ask the CEO to add it in Keystone, under User Accounts.";

interface Cloud {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  /** Files kept beside the records, under `keystone/apg/files/<part>/…`, as Keystone keeps its own (storage.rules). */
  storage: FirebaseStorage;
  company: DocumentReference;
}

let cloud: Cloud | null = null;

/** Whether this build names a Firebase project. Without one the app says so and opens nothing. */
export function configured(): boolean {
  return Boolean(text(env.VITE_FIREBASE_API_KEY) && text(env.VITE_FIREBASE_PROJECT_ID));
}

/** The project, opened once. */
export function open(): Cloud {
  if (cloud) return cloud;
  const projectId = text(env.VITE_FIREBASE_PROJECT_ID);
  const app = initializeApp({
    apiKey: text(env.VITE_FIREBASE_API_KEY),
    projectId,
    appId: text(env.VITE_FIREBASE_APP_ID) || undefined,
    authDomain: text(env.VITE_FIREBASE_AUTH_DOMAIN) || `${projectId}.firebaseapp.com`,
    storageBucket: text(env.VITE_FIREBASE_STORAGE_BUCKET) || `${projectId}.firebasestorage.app`,
  });
  // Signed in until signing out, on this computer only. No popup or redirect sign-in, so no Google frames.
  const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
  const db = initializeFirestore(app, {});
  const storage = getStorage(app);
  // How long a file that fails to go up is tried again; ten minutes otherwise, with all of Onboard waiting behind it. One
  // that is on its way, however slowly, is not cut off by this (server/cloudFiles.ts watches those).
  storage.maxUploadRetryTime = 45_000;
  // The emulators stand in for Google's servers in tests, and only for a demo project, which exists nowhere else.
  const authEmulator = text(env.VITE_FIREBASE_AUTH_EMULATOR);
  const firestoreEmulator = text(env.VITE_FIREBASE_FIRESTORE_EMULATOR);
  const storageEmulator = text(env.VITE_FIREBASE_STORAGE_EMULATOR);
  if (projectId.startsWith('demo-') && authEmulator && firestoreEmulator) {
    connectAuthEmulator(auth, `http://${authEmulator}`, { disableWarnings: true });
    const [host, port] = firestoreEmulator.split(':');
    connectFirestoreEmulator(db, host, Number(port));
    if (storageEmulator) {
      const [storageHost, storagePort] = storageEmulator.split(':');
      connectStorageEmulator(storage, storageHost, Number(storagePort));
    }
  }
  cloud = { app, auth, db, storage, company: doc(db, 'keystone', COMPANY) };
  return cloud;
}

/** The sentence to show for something Firebase refused or could not do. */
export function sentence(error: unknown): string {
  if (error instanceof FirebaseError) {
    switch (error.code) {
      case 'auth/invalid-credential':
      case 'auth/invalid-email':
      case 'auth/user-not-found':
      case 'auth/wrong-password':
        return "That email and password don't match a Keystone account.";
      case 'auth/user-disabled':
        return 'This account was switched off. Ask the CEO.';
      case 'auth/too-many-requests':
        return 'Too many tries. Wait a few minutes, or reset the password.';
      case 'auth/network-request-failed':
      case 'unavailable':
        return "Can't reach APG's records. Check this computer's internet connection.";
      case 'permission-denied':
        return NOT_A_MEMBER;
      default:
        return error.message;
    }
  }
  return error instanceof Error ? error.message : 'Something went wrong.';
}

interface SignedIn {
  user: string | null;
  error?: string;
}

let known: Promise<SignedIn> | null = null;
let checkedAt = 0;

/**
 * The member signed in on this computer, or null. A sign-in that is not a member is signed out, with why. Throws when
 * Keystone could not be reached. Asked once for the page: the systems that share it (stage.tsx) need not each ask again.
 */
export function signedIn(): Promise<SignedIn> {
  if (known) return known;
  const asked = askSignedIn();
  known = asked;
  const forget = () => {
    if (known === asked) known = null;
  };
  asked.then((answer) => answer.user === null && forget(), forget);
  return asked;
}

/** How long an answer about the member stands before a move between systems asks again. */
const CHECK_EVERY_MS = 60_000;

/** Asks again, behind the page, whether the member may still open what is open; if not, back to Keystone. */
export async function checkMemberAgain(): Promise<void> {
  if (Date.now() - checkedAt < CHECK_EVERY_MS) return;
  const before = opensOnboard();
  try {
    await memberName();
  } catch (error) {
    // Out of reach is not refused: the records say so themselves when they are asked for.
    if (error instanceof FirebaseError && error.code !== 'permission-denied') return;
    return window.location.assign('/');
  }
  if (opensOnboard() !== before) window.location.reload();
}

async function askSignedIn(): Promise<SignedIn> {
  const { auth } = open();
  await auth.authStateReady();
  if (!auth.currentUser) return { user: null };
  try {
    return { user: await memberName() };
  } catch (error) {
    // Out of reach is not refused: the sign-in stays, in Keystone's other tabs too, and the page offers to try again.
    if (auth.currentUser && !refused(error)) throw new Error(sentence(error));
    await firebaseSignOut(auth);
    return { user: null, error: sentence(error) };
  }
}

/** Whether Keystone answered that the account opens nothing, rather than not answering at all. */
function refused(error: unknown): boolean {
  if (error instanceof FirebaseError) return error.code === 'permission-denied' || error.code === 'unauthenticated';
  return error instanceof Error && error.message === NOT_A_MEMBER;
}

/** Signs in with a Keystone account and answers the member's name. */
export async function signIn(email: string, password: string): Promise<string> {
  const { auth } = open();
  try {
    await signInWithEmailAndPassword(auth, email, password);
    return await memberName();
  } catch (error) {
    await firebaseSignOut(auth).catch(() => undefined);
    throw new Error(sentence(error));
  }
}

export async function signOut(): Promise<void> {
  known = null;
  await firebaseSignOut(open().auth);
}

/** Asks Firebase to email a link to set a new password, the same email Keystone's sign-in sends. */
export async function resetPassword(email: string): Promise<void> {
  try {
    await sendPasswordResetEmail(open().auth, email);
  } catch (error) {
    throw new Error(sentence(error));
  }
}

/** The signed-in account's uid. Throws when nobody is signed in. */
export function uid(): string {
  const user = open().auth.currentUser;
  if (!user) throw new Error('Not signed in.');
  return user.uid;
}

/** Who is signed in: their uid, email and the name their member document gives. Throws when nobody is. */
export async function member(): Promise<{ uid: string; email: string; name: string }> {
  const user = open().auth.currentUser;
  if (!user) throw new Error('Not signed in.');
  return { uid: user.uid, email: user.email ?? '', name: await memberName() };
}

/** Two roles from before there was one for interns, which Keystone reads as it (its docs/adr/0092). */
const NOW_INTERN: ReadonlySet<string> = new Set(['accounting-intern', 'marketing-intern']);

/**
 * The screens ticked for a member's role on Keystone's Roles screen (its docs/adr/0095), read as its rules do: the company's
 * own role they were given (`madeRole`), while it exists, or else the one it was made from. Null while neither is ticked.
 */
async function tickedFor(company: DocumentReference, kind: string, made: unknown): Promise<string[] | null> {
  const ids = [typeof made === 'string' ? made : '', NOW_INTERN.has(kind) ? 'intern' : kind].filter(Boolean);
  for (const id of ids) {
    try {
      const found = await getDocFromServer(doc(company, 'roles', id));
      const opens: unknown = found.get('opens');
      if (found.exists() && Array.isArray(opens)) return opens.filter((x): x is string => typeof x === 'string');
    } catch (error) {
      // Every member reads the roles, so a refusal is a Keystone from before there were any.
      if (error instanceof FirebaseError && error.code === 'permission-denied') return null;
      throw error;
    }
  }
  return null;
}

async function memberName(): Promise<string> {
  const { auth, company } = open();
  const user = auth.currentUser;
  if (!user) throw new Error('Not signed in.');
  const member = await getDocFromServer(doc(company, 'members', user.uid));
  if (!member.exists()) throw new Error(NOT_A_MEMBER);
  // As Keystone's rules read it: a member without a role opens no Onboard.
  const role = member.get('role');
  const kind = typeof role === 'string' ? role : '';
  setRole(kind, mayBeTicked(kind) ? await tickedFor(company, kind, member.get('madeRole')) : null);
  checkedAt = Date.now();
  const name = member.get('name');
  return typeof name === 'string' && name.trim() ? name.trim() : (user.email ?? 'A member');
}
