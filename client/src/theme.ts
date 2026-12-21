/**
 * Dark or light (Settings → Theme), chosen per computer and shared by APG Onboard, APG Certify and APG Daily Progress.
 * Light sets data-theme="light" on <html>, which swaps theme.css's colours. public/theme-boot.js applies the saved
 * choice before the first paint; this module keeps it up to date once the app runs.
 */
export type ThemeChoice = 'dark' | 'light' | 'system';

export const THEME_CHOICES: { value: ThemeChoice; label: string }[] = [
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
  { value: 'system', label: 'Match computer' },
];

const STORAGE_KEY = 'apg:theme';

/** The cookie all three systems read: they run on different ports, so their own storage is separate, but cookies are shared. */
const COOKIE = 'apg_theme';

const PAGE_COLOUR = { dark: '#090a09', light: '#f2eee5' };

let current: ThemeChoice = 'dark';
let started = false;
const listeners = new Set<() => void>();

function isChoice(value: unknown): value is ThemeChoice {
  return value === 'dark' || value === 'light' || value === 'system';
}

/** The choice saved on this computer: the shared cookie first, then this system's own storage. Dark when neither says. */
export function savedTheme(): ThemeChoice {
  const fromCookie = document.cookie
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1);
  if (isChoice(fromCookie)) return fromCookie;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (isChoice(stored)) return stored;
  } catch {
    // Storage blocked: the cookie alone decides.
  }
  return 'dark';
}

function prefersLight(): MediaQueryList | undefined {
  return typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: light)') : undefined;
}

/** What the page shows for a choice: "Match computer" follows the computer's own light or dark setting. */
export function shownTheme(choice: ThemeChoice = current): 'dark' | 'light' {
  if (choice === 'system') return prefersLight()?.matches ? 'light' : 'dark';
  return choice;
}

function paint(): void {
  const theme = shownTheme();
  const root = document.documentElement;
  if (theme === 'light') root.dataset.theme = 'light';
  else delete root.dataset.theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', PAGE_COLOUR[theme]);
  listeners.forEach((listener) => listener());
}

/**
 * Applies the saved choice. Called once before the first render. After that the page follows the computer's setting
 * while on "Match computer", and picks up a choice made in another system when it is shown again.
 */
export function applySavedTheme(): void {
  current = savedTheme();
  paint();
  if (started) return;
  started = true;
  prefersLight()?.addEventListener('change', () => {
    if (current === 'system') paint();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const saved = savedTheme();
    if (saved === current) return;
    current = saved;
    paint();
  });
}

/** Saves a choice on this computer, for all three systems, and shows it at once. */
export function setTheme(choice: ThemeChoice): void {
  current = choice;
  // Always written, dark included: a system's own storage can't then win over a choice made in another system.
  document.cookie = `${COOKIE}=${choice}; path=/; max-age=31536000; SameSite=Lax`;
  try {
    localStorage.setItem(STORAGE_KEY, choice);
  } catch {
    // Storage blocked: the cookie still keeps it.
  }
  paint();
}

export function themeChoice(): ThemeChoice {
  return current;
}

/** For useSyncExternalStore: called whenever the choice or the theme shown changes. */
export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
