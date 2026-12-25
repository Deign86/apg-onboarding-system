import { onAuthStateChanged } from 'firebase/auth';
import { open, signOut } from './cloud.ts';

/**
 * Keystone's sign-in, kept from these pages when they open inside it. Keystone signs out after ten minutes unused, and
 * on opening when it was last used longer ago than that (Keystone docs/adr/0012), so working here counts as using it:
 * the time is noted where Keystone reads it. Unused here for as long signs out here too. Signed out anywhere on this
 * computer, these pages go back to Keystone, which asks who it is.
 */
const LAST_USED = 'keystone-last-used';
const IDLE_MS = 10 * 60 * 1000;
const NOTE_EVERY_MS = 30_000;
const USE = ['pointerdown', 'keydown', 'pointermove', 'wheel', 'scroll', 'touchstart'] as const;

const lastUsed = (): number => {
  try {
    return Number(localStorage.getItem(LAST_USED)) || 0;
  } catch {
    return 0;
  }
};

export function keepKeystoneSession(): void {
  let used = Date.now();
  let noted = 0;
  const use = () => {
    used = Date.now();
    if (used - noted < NOTE_EVERY_MS) return;
    noted = used;
    try {
      localStorage.setItem(LAST_USED, String(used));
    } catch {
      // Storage refused: Keystone asks for the sign-in again when it opens.
    }
  };
  use();
  for (const type of USE) window.addEventListener(type, use, { passive: true, capture: true });
  // Another tab of Keystone, or of these pages, counts too.
  window.setInterval(() => {
    if (Date.now() - Math.max(used, lastUsed()) >= IDLE_MS) void signOut();
  }, 1_000);
  // Keystone clears the time as it signs out, which tells its other tabs and windows at once.
  window.addEventListener('storage', (event) => {
    if (event.key === LAST_USED && event.newValue === null) window.location.assign('/');
  });
  let was = false;
  onAuthStateChanged(open().auth, (user) => {
    if (user) was = true;
    else if (was) window.location.assign('/');
  });
}
