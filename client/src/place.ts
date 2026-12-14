/**
 * Where this app's pages are. On the office server each system has its own address and its pages start at `/`. In
 * the desktop app (src/desktop) the systems share one page and each starts at its own prefix (`/onboard`, `/certify`),
 * and their requests are answered in the page (src/desktop/server). The desktop app says so before its screens start.
 */
let base = '';
let desktop = false;

export function useDesktopPlace(prefix: string): void {
  base = prefix.replace(/\/+$/, '');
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
