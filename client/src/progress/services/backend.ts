/**
 * Where the Daily Progress Report keeps its records and who signs in to them. The sync (sync.ts) is the same wherever
 * that is: one records file with a version, a save that never overwrites what another computer saved since, and the
 * interns brought in each time the records open. Two places keep them:
 *
 * - the office server (serverBackend.ts): the web version, behind APG Onboard's HR sign-in;
 * - Keystone's Firebase project (firebaseBackend.ts): the desktop app, APG Intern Systems, behind a Keystone account,
 *   so every computer with the app opens the same records.
 */
import type { DprModuleBackup, OnboardIntern } from './storage';

/** The records as last saved: their version (0 when none were saved yet), who saved them and when. */
export interface SavedRecords {
  version: number;
  savedAt: string | null;
  savedBy: string | null;
  backup: unknown;
}

/** A save refused because the records were saved elsewhere since this page opened them. */
export class ConflictError extends Error {
  constructor(
    readonly savedBy?: string,
    readonly savedAt?: string,
  ) {
    super('The records were changed elsewhere since this page opened them.');
  }
}

/** A request refused because the sign-in ran out or was taken away. */
export class SignedOutError extends Error {}

export interface Backend {
  /**
   * Who is signed in on this computer already, if anyone; whether there is no account at all yet; and, when a sign-in
   * kept here may no longer open the records, why.
   */
  signedIn(): Promise<{ user: string | null; setupRequired?: boolean; error?: string }>;
  /** Signs in and answers the person's name. Throws with the sentence to show. */
  signIn(email: string, password: string): Promise<string>;
  signOut(): Promise<void>;
  read(): Promise<SavedRecords>;
  /** Saves over version `baseVersion`, or over whatever is there with `overwrite`. Answers the new version. */
  write(backup: DprModuleBackup, baseVersion: number, overwrite: boolean): Promise<number>;
  /** The interns to bring into the intern directory. */
  interns(): Promise<OnboardIntern[]>;
  /** The words and links that differ between the two. */
  words: {
    /** Under the sign-in form. */
    signIn: string;
    /** When there is no account yet (the office server's first run). */
    setup?: { before: string; link: string; linkText: string; after: string };
    /** Where the interns come from, e.g. "APG Onboard". */
    internsFrom: string;
    /** The page listing the other systems. */
    systems: string;
  };
}
