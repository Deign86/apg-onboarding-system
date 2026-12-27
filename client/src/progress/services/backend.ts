/**
 * Where the Daily Progress Report keeps its records and who signs in to them. The sync (sync.ts) is the same wherever
 * that is: one records file with a version, a save that never overwrites what another computer saved since, and the
 * interns brought in each time the records open. Two places keep them:
 *
 * - the office server (serverBackend.ts): the web version, behind APG Onboard's HR sign-in;
 * - Keystone's Firebase project (firebaseBackend.ts): the desktop app, APG Intern Systems, behind a Keystone account,
 *   so every computer with the app opens the same records.
 */
import type { LiveDoc, LiveWrite } from './live';
import type { DprModuleBackup, LiveMark, OnboardIntern } from './storage';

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
  /** Called with those interns each time their list changes while the page is open. Absent on the office server. */
  watchInterns?(onInterns: (interns: OnboardIntern[]) => void): () => void;
  /** Tells Keystone's Home how many interns are in on `date` (yyyy-MM-dd), of how many. Absent on the office server. */
  shareToday?(date: string, present: number, of: number): Promise<void>;
  /** Where each task is also saved on its own, so every computer shows the others' changes as they are made (live.ts). */
  live?: LiveTasks;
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

/**
 * Tasks saved one by one, each stamped with the time the server took it. Without the rule that allows them (Keystone's
 * firestore.rules), `listen` is refused and the records are saved whole, as before.
 */
export interface LiveTasks {
  /**
   * Listens to the tasks saved after `after` (all of them without it). Answers once the first of them are in, or refuses
   * with RefusedError. `onDocs` is called with every change after that, this computer's own saves included (without a time
   * until the server took them); `onError` when listening stops; `onReach` with whether the server is being heard.
   */
  listen(
    after: LiveMark | null,
    onDocs: (docs: LiveDoc[]) => void,
    onError: (error: Error) => void,
    onReach?: (heard: boolean) => void,
  ): Promise<() => void>;
  /** Saves these, all or none. */
  write(writes: LiveWrite[]): Promise<void>;
  /** Called with the records' version each time it changes, and once to start with; `onError` when that stops. */
  watchVersion(onVersion: (version: number) => void, onError: (error: Error) => void): () => void;
}

/** Listening to the tasks saved one by one was refused: the rule for them is not there yet. */
export class RefusedError extends Error {}
