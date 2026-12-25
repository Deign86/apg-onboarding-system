import { useSyncExternalStore } from 'react';

/**
 * The days HR excused, from excuse letters approved in Keystone (Keystone docs/adr/0087): who and when, never why.
 * Heard by desktop/excusedDays.ts; empty in the office version, whose screens then say nothing of it.
 */
export interface ExcusedDays {
  /** The letter's number: "EL-2026-0001". */
  no: string;
  /** Everyone on the letter, as they wrote their names. */
  names: string[];
  /** The employee IDs of those whose Keystone account says which intern they are. */
  employeeIds: string[];
  from: string;
  to: string;
  half: 'morning' | 'afternoon' | null;
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const texts = (value: unknown): string[] => (Array.isArray(value) ? value.map(text).filter(Boolean) : []);
const isDay = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value);

/** One entry of the list, or null for anything else. `internOf` names the intern an account is for. */
export function excusedFrom(row: Record<string, unknown>, internOf: ReadonlyMap<string, string>): ExcusedDays | null {
  const from = text(row.from);
  const to = text(row.to);
  if (!text(row.no) || !isDay(from) || !isDay(to)) return null;
  return {
    no: text(row.no),
    names: texts(row.names),
    employeeIds: texts(row.uids).flatMap((uid) => internOf.get(uid) ?? []),
    from,
    to,
    half: row.half === 'morning' || row.half === 'afternoon' ? row.half : null,
  };
}

/** A name to compare by: its words without titles, punctuation, accents or middle initials ("Carlo M. Peñaflor" is "carlo penaflor"). */
function plain(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z ]+/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 1)
    .join(' ');
}

/**
 * Whether this is that intern's day off, and for how much of it. The employee ID decides where the letter has one; else
 * the whole name does, so two Carlos are never taken for each other.
 */
export function excusedOn(list: readonly ExcusedDays[], intern: { employeeId?: string; fullName: string }, day: string): ExcusedDays | null {
  const id = intern.employeeId?.trim().toUpperCase();
  const name = plain(intern.fullName);
  return (
    list.find(
      (entry) =>
        entry.from <= day && day <= entry.to && ((id && entry.employeeIds.includes(id)) || (name.includes(' ') && entry.names.some((other) => plain(other) === name))),
    ) ?? null
  );
}

export const excusedLabel = (entry: ExcusedDays): string => (entry.half ? `Excused this ${entry.half}` : 'Excused today');

let excused: readonly ExcusedDays[] = [];
const listeners = new Set<() => void>();

export function setExcused(next: readonly ExcusedDays[]): void {
  excused = next;
  for (const tell of listeners) tell();
}

export function useExcused(): readonly ExcusedDays[] {
  return useSyncExternalStore(
    (tell) => {
      listeners.add(tell);
      return () => listeners.delete(tell);
    },
    () => excused,
  );
}
