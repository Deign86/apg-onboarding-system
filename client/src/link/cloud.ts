import { initializeApp } from 'firebase/app';
import { browserLocalPersistence, connectAuthEmulator, initializeAuth } from 'firebase/auth';
import { connectFirestoreEmulator, doc, initializeFirestore } from 'firebase/firestore';
import { connectStorageEmulator, getStorage } from 'firebase/storage';

/**
 * Keystone's Firebase, as the intern link page uses it: the intern signs in with their own email address, from a link
 * Firebase emails them (SignIn.tsx), and then opens only their link's documents: the token in the address names them,
 * and Keystone's firestore.rules and storage.rules open them only to the address on the intern's record. Such an
 * account is no Keystone member and opens nothing else. The project's web config comes from the same build variables
 * as the desktop app's (desktop/cloud.ts); it is not a secret.
 */
const env = import.meta.env;
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

let opened: ReturnType<typeof start> | null = null;

function start() {
  const projectId = text(env.VITE_FIREBASE_PROJECT_ID);
  const app = initializeApp({
    apiKey: text(env.VITE_FIREBASE_API_KEY),
    projectId,
    appId: text(env.VITE_FIREBASE_APP_ID) || undefined,
    authDomain: text(env.VITE_FIREBASE_AUTH_DOMAIN) || `${projectId}.firebaseapp.com`,
    storageBucket: text(env.VITE_FIREBASE_STORAGE_BUCKET) || `${projectId}.firebasestorage.app`,
  });
  // Signed in on this phone until Sign out; no popup or redirect, so no Google frames.
  const auth = initializeAuth(app, { persistence: browserLocalPersistence });
  const db = initializeFirestore(app, {});
  const storage = getStorage(app);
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
  return { auth, db, storage, company: doc(db, 'keystone', 'apg') };
}

export function cloud() {
  opened ??= start();
  return opened;
}
