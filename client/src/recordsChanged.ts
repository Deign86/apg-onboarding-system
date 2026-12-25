import { useEffect } from 'react';

/** The records are not what the screens last read: a version saved on another computer was opened (desktop/server/system.ts). */
export const RECORDS_CHANGED_EVENT = 'apg:records-changed';
/** Hours came in from the sheet and were saved by this page (desktop/onboard/sheetHours.ts). */
export const HOURS_CAME_IN_EVENT = 'apg:hours-came-in';

/** Calls `reload` after either. Returns the way to stop. */
export function onRecordsChanged(reload: () => void, page: EventTarget = window): () => void {
  const events = [RECORDS_CHANGED_EVENT, HOURS_CAME_IN_EVENT];
  for (const name of events) page.addEventListener(name, reload);
  return () => {
    for (const name of events) page.removeEventListener(name, reload);
  };
}

/** A screen showing interns reads them again when they changed underneath it. */
export function useReloadOnChanges(reload: () => void): void {
  useEffect(() => onRecordsChanged(reload), [reload]);
}
