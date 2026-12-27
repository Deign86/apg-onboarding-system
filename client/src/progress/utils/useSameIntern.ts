import { useEffect, useRef } from 'react';
import { findInternProfile } from '../data/internDirectory';
import type { InternProfile } from '../types';

const clean = (value: string) => value.trim().toUpperCase();

/** The name an intern now goes by, when the one a window is open on was changed; null when it is still theirs. */
export function renamedTo(name: string, employeeNo: string, directory: InternProfile[]): string | null {
  if (!name || !employeeNo || findInternProfile(directory, name)) return null;
  const now = directory.find((p) => clean(p.employee_no) === clean(employeeNo));
  return now ? clean(now.display_name) || null : null;
}

/**
 * Keeps a window on the intern it is open on when somebody changes their name, here or on another computer. By the
 * name alone it would go to another intern, and what is being typed with it. True while the window has yet to take the
 * new name: until then it must not look for another intern in place of a name that is gone.
 */
export function useSameIntern(name: string, directory: InternProfile[], onRenamed: (name: string) => void): boolean {
  const employeeNo = useRef('');
  const renamed = renamedTo(name, employeeNo.current, directory);
  useEffect(() => {
    if (renamed) onRenamed(renamed);
    else employeeNo.current = findInternProfile(directory, name)?.employee_no ?? '';
  }, [name, directory]);
  return renamed !== null;
}
