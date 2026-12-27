import { onAuthStateChanged } from 'firebase/auth';
import { open, signOut } from './cloud.ts';
import { watchIdle } from './idle.ts';
import { stillThere } from './StillThere.tsx';

/**
 * Keystone's sign-in, kept from these pages when they open inside it. Keystone signs out after ten minutes unused, and
 * on opening when it was last used longer ago than that (Keystone docs/adr/0012), so working here counts as using it:
 * the time is noted where Keystone reads it. Unused here for as long signs out here too, with the same question a minute
 * before (idle.ts). Signed out anywhere on this computer, these pages go back to Keystone, which asks who it is.
 */
const LAST_USED = 'keystone-last-used';
/** What counts as using the page. While the question is up only a press or a key does, and not one on the way to "Sign out now". */
const USE = ['pointerdown', 'keydown', 'pointermove', 'wheel', 'scroll', 'touchstart'];
const answers = (event: Event): boolean => {
  if (event.target instanceof Element && event.target.closest('[data-leaves]')) return false;
  return event.type === 'pointerdown' || (event instanceof KeyboardEvent && event.key !== 'Tab' && event.key !== 'Shift');
};

const lastUsed = (): number => {
  try {
    const at = Number(localStorage.getItem(LAST_USED));
    return Number.isFinite(at) ? at : 0;
  } catch {
    return 0;
  }
};

/** Lets nothing half-typed hold the page: the browser would ask about it, with the records left on the screen behind. */
function letGo(): void {
  document.documentElement.dataset.leaving = 'yes';
  document.documentElement.style.setProperty('display', 'none', 'important');
}

/** Back to Keystone, signed out. */
function leave(): void {
  letGo();
  window.location.assign('/');
}

function signOutAndLeave(): void {
  // Before, not after: other parts of the page leave by themselves the moment nobody is signed in.
  letGo();
  void signOut().finally(leave);
}

export function keepKeystoneSession(): void {
  const ask = stillThere(
    () => {
      idle.used(true);
      idle.look();
    },
    signOutAndLeave,
  );
  const idle = watchIdle({
    now: () => Date.now(),
    // Another tab of Keystone, or of these pages, counts too.
    noted: lastUsed,
    note: (at) => {
      try {
        localStorage.setItem(LAST_USED, String(at));
      } catch {
        // Storage refused: Keystone asks for the sign-in again when it opens.
      }
    },
    ask,
    signOut: signOutAndLeave,
  });
  for (const type of USE) window.addEventListener(type, (event) => idle.used(answers(event)), { passive: true, capture: true });
  window.setInterval(idle.look, 1_000);
  // Keystone clears the time as it signs out, which tells its other tabs and windows at once.
  window.addEventListener('storage', (event) => {
    if (event.key === LAST_USED && event.newValue === null) leave();
  });
  let was = false;
  onAuthStateChanged(open().auth, (user) => {
    if (user) was = true;
    else if (was) leave();
  });
}
