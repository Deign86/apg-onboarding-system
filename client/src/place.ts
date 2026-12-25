/**
 * Where this app's pages are. On the office server each system has its own address and its pages start at `/`. In
 * the desktop app (src/desktop) the systems share one page and each starts at its own prefix (`/onboard`, `/certify`),
 * and their requests are answered in the page (src/desktop/server). The desktop app says so before its screens start.
 */
/**
 * Where the pages sit on their address: '' in this repository's own desktop app, `/interns` when they are built to open
 * inside Keystone (VITE_INSIDE_KEYSTONE=1, vite.desktop.config.ts), which has the rest of the address.
 */
export const ROOT = import.meta.env.BASE_URL.replace(/\/+$/, '');

/** Whether the pages open inside Keystone: signed in there, and signed out to there. */
export const insideKeystone = (): boolean => ROOT !== '';

/** The pages' first page: Keystone's own when inside it, else the chooser. */
export const FIRST_PAGE = '/';

let base = '';
let desktop = false;

export function useDesktopPlace(prefix: string): void {
  base = ROOT + prefix.replace(/\/+$/, '');
  desktop = true;
}

/** The prefix this system's pages start at: '' on the office server. */
export function routeBase(): string {
  return base;
}

/** Whether the screens run in the desktop app. */
export function inDesktopApp(): boolean {
  return desktop;
}

let inPage = false;

/** The intern link page (src/link) answers its screens' requests in the page, as the desktop app does. */
export function answerInThePage(): void {
  inPage = true;
}

let signedIn: string | null = null;

/** The intern link page (src/link): the address the intern signed in with, which their record's email must stay. */
export function signInAs(email: string | null): void {
  signedIn = email;
}

/** The address the intern signed in with on the intern link page, or null anywhere else. */
export function signedInAs(): string | null {
  return signedIn;
}

/** Whether `/api` requests are answered in the page (only fetch reaches them there, not XMLHttpRequest). */
export function answeredInThePage(): boolean {
  return desktop || inPage;
}

/**
 * Where interns' links open when they are made in the desktop app: the intern link page on Keystone's Firebase Hosting
 * (src/link), since no server of the desktop app is on the office network. VITE_INTERN_LINK_URL sets it; otherwise it
 * is the project's own Hosting address.
 */
export function internLinkPage(): string {
  const set = String(import.meta.env.VITE_INTERN_LINK_URL ?? '').trim();
  const project = String(import.meta.env.VITE_FIREBASE_PROJECT_ID ?? '').trim();
  return (set || (project ? `https://${project}.web.app` : '')).replace(/\/+$/, '');
}
