/**
 * APG Onboard, APG Certify and APG Daily Progress run side by side on the same computer, each on its own port: Onboard
 * on 4310, Certify on 4320 and Daily Progress on 4330 (5180, 5181 and 5182 while developing). Each app links to the
 * others on the same computer name. A build can point elsewhere with VITE_ONBOARD_URL / VITE_CERTIFY_URL /
 * VITE_PROGRESS_URL (for example when IT puts them behind other addresses).
 */
import { inDesktopApp, insideKeystone, ROOT } from './place.ts';

export type AppKey = 'onboard' | 'certify' | 'progress';

const PORTS: Record<AppKey, string[]> = {
  // Same position = the same setup (development, installed).
  onboard: ['5180', '4310'],
  certify: ['5181', '4320'],
  progress: ['5182', '4330'],
};

const OVERRIDES: Record<AppKey, string | undefined> = {
  onboard: import.meta.env.VITE_ONBOARD_URL as string | undefined,
  certify: import.meta.env.VITE_CERTIFY_URL as string | undefined,
  progress: import.meta.env.VITE_PROGRESS_URL as string | undefined,
};

function appOrigin(app: AppKey): string {
  const override = OVERRIDES[app];
  if (override) return override.replace(/\/+$/, '');
  const { protocol, hostname, port } = window.location;
  const slot = Math.max(...Object.values(PORTS).map((ports) => ports.indexOf(port)));
  if (slot < 0) return window.location.origin;
  return `${protocol}//${hostname}:${PORTS[app][slot]}`;
}

/** A page in one of the apps, e.g. appUrl('onboard', '/interns/12'). In the desktop app each is at its own prefix. */
export function appUrl(app: AppKey, path: string): string {
  const page = path.startsWith('/') ? path : `/${path}`;
  if (inDesktopApp() || insideKeystone()) return `${ROOT}/${app}${page === '/' ? '' : page}`;
  return `${appOrigin(app)}${page}`;
}
