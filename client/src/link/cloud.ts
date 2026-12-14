import { initializeApp } from 'firebase/app';
import { connectFirestoreEmulator, doc, initializeFirestore } from 'firebase/firestore';
import { connectStorageEmulator, getStorage } from 'firebase/storage';

/**
 * Keystone's Firebase, as the intern link page uses it: no sign-in, only the link's own documents, which the token in
 * its address opens (Keystone's firestore.rules and storage.rules). The project's web config comes from the same build
 * variables as the desktop app's (desktop/cloud.ts); it is not a secret.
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
    storageBucket: text(env.VITE_FIREBASE_STORAGE_BUCKET) || `${projectId}.firebasestorage.app`,
  });
  const db = initializeFirestore(app, {});
  const storage = getStorage(app);
  // The emulators stand in for Google's servers in tests, and only for a demo project, which exists nowhere else.
  const firestoreEmulator = text(env.VITE_FIREBASE_FIRESTORE_EMULATOR);
  const storageEmulator = text(env.VITE_FIREBASE_STORAGE_EMULATOR);
  if (projectId.startsWith('demo-') && firestoreEmulator) {
    const [host, port] = firestoreEmulator.split(':');
    connectFirestoreEmulator(db, host, Number(port));
    if (storageEmulator) {
      const [storageHost, storagePort] = storageEmulator.split(':');
      connectStorageEmulator(storage, storageHost, Number(storagePort));
    }
  }
  return { db, storage, company: doc(db, 'keystone', 'apg') };
}

export function cloud() {
  opened ??= start();
  return opened;
}
