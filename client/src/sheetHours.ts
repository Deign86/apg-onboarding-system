import { useSyncExternalStore } from 'react';
import type { SheetHours } from '@apg/shared';

/**
 * The INTERN DTR sheet's hours as the attendance tracker shares them, while the desktop app hears them
 * (desktop/onboard/sheetHours.ts). Null in the office version, and until the tracker has shared any: the screens then
 * say nothing of it, and hours are typed in or imported as before.
 */
export interface SheetFeed {
  sheets: SheetHours[];
  /** When the tracker last read the sheet, as an ISO time; null when it has not said. */
  checkedAt: string | null;
}

let feed: SheetFeed | null = null;
const listeners = new Set<() => void>();

export function setSheetFeed(next: SheetFeed | null): void {
  feed = next;
  for (const tell of listeners) tell();
}

export function useSheetFeed(): SheetFeed | null {
  return useSyncExternalStore(
    (tell) => {
      listeners.add(tell);
      return () => listeners.delete(tell);
    },
    () => feed,
  );
}

/** Hours came in from the sheet and were saved: screens showing interns read them again. */
export const HOURS_CAME_IN_EVENT = 'apg:hours-came-in';
