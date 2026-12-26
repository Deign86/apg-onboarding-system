import type { AppKey } from '../apps.ts';

/** What stage.tsx decides, apart from the page it does it to. */

export const SYSTEMS: readonly AppKey[] = ['onboard', 'progress', 'certify'];

/** The system an address belongs to, or null for any other page. `root` is where the systems' pages start. */
export function systemAt(pathname: string, root: string): AppKey | null {
  return SYSTEMS.find((key) => pathname === `${root}/${key}` || pathname.startsWith(`${root}/${key}/`)) ?? null;
}

/** The stylesheets each system's screens use, by address, as the build names them (vite.desktop.config.ts). */
export type SystemStyles = Partial<Record<AppKey, readonly string[]>>;

/** Which systems a stylesheet is for while developing, where it is known by its file. */
function byFile(file: string): readonly AppKey[] {
  if (file.includes('/src/progress/')) return ['progress'];
  // Shared by all three, so on whichever is open.
  if (/\/src\/(?:theme|fonts|splash|gate|components\/keystoneBar|desktop\/launcher)\.css/.test(file)) return SYSTEMS;
  return ['onboard', 'certify'];
}

/**
 * Whether a stylesheet is on while `open` is. Onboard's and Certify's styles and Daily Progress's say different things
 * of the same buttons, headings and tables, so only the open system's are. One no system names is always on.
 */
export function wears(sheet: { address?: string; file?: string }, open: AppKey, styles: SystemStyles): boolean {
  if (sheet.file) return byFile(sheet.file.replaceAll('\\', '/')).includes(open);
  const wearers = SYSTEMS.filter((key) => sheet.address && styles[key]?.includes(sheet.address));
  return wearers.length === 0 || wearers.includes(open);
}
