/**
 * The office's days and weeks, for the downloads and the school report. Office days are Monday to Friday, but some interns
 * come in on a weekend: a Saturday or Sunday with tasks logged on it counts too, and is never left out of a report.
 */
import { MONTH_NAMES } from '../data/defaultTasks';
import type { TaskRecord } from '../types';

type OnDay = Pick<TaskRecord, 'year' | 'month' | 'day'>;

export const isWeekend = (year: number, month: number, day: number): boolean => {
  const dow = new Date(year, month - 1, day).getDay();
  return dow === 0 || dow === 6;
};

/** The days of a month a report can cover: every weekday, and the weekend days with tasks. */
export function reportDays(year: number, month: number, tasks: readonly OnDay[]): { day: number; taskCount: number }[] {
  const counts = new Map<number, number>();
  for (const t of tasks) if (t.year === year && t.month === month) counts.set(t.day, (counts.get(t.day) ?? 0) + 1);
  const days = Array.from({ length: new Date(year, month, 0).getDate() }, (_, i) => ({ day: i + 1, taskCount: counts.get(i + 1) ?? 0 }));
  return days.filter(({ day, taskCount }) => taskCount > 0 || !isWeekend(year, month, day));
}

export interface OfficeWeek {
  /** Its Monday to Friday, in words, short enough for a button. */
  shortLabel: string;
  /** Monday to Friday; from the 1st when the month starts in the middle of the week. */
  start: Date;
  end: Date;
  /** All it covers: from the same day to the Sunday after, for the weekend work. */
  from: Date;
  to: Date;
}

const plusDays = (date: Date, days: number): Date => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

/** "December 28, 2026 – January 1, 2027", "December 21–25, 2026", "January 1, 2027". */
export function periodWords(start: Date, end: Date, monthLetters?: number): string {
  const month = (date: Date) => MONTH_NAMES[date.getMonth()].slice(0, monthLetters);
  const [first, last] = [`${month(start)} ${start.getDate()}`, `${month(end)} ${end.getDate()}`];
  if (start.getFullYear() !== end.getFullYear()) return `${first}, ${start.getFullYear()} – ${last}, ${end.getFullYear()}`;
  if (start.getMonth() !== end.getMonth()) return `${first} – ${last}, ${end.getFullYear()}`;
  return start.getDate() === end.getDate() ? `${first}, ${end.getFullYear()}` : `${first}–${end.getDate()}, ${end.getFullYear()}`;
}

/** The office weeks that start in a month. The last one may end in the next. */
export function officeWeeks(year: number, month: number): OfficeWeek[] {
  const weeks: OfficeWeek[] = [];
  let start = new Date(year, month - 1, 1);
  while (isWeekend(start.getFullYear(), start.getMonth() + 1, start.getDate())) start = plusDays(start, 1);
  while (start.getMonth() === month - 1) {
    const end = plusDays(start, 5 - start.getDay());
    weeks.push({
      shortLabel: periodWords(start, end, 3),
      start,
      end,
      from: start,
      to: plusDays(end, 2),
    });
    start = plusDays(end, 3);
  }
  return weeks;
}

/** Which of the weeks a day is in, its weekend included; -1 for none. */
export function weekWith(weeks: readonly OfficeWeek[], day: Date): number {
  return weeks.findIndex((week) => day >= week.from && day <= week.to);
}

/**
 * The office week a day is in, and the month that has it: a weekend that starts a month belongs to the week before,
 * which is the last month's.
 */
export function officeWeekOf(year: number, month: number, day: number): { year: number; month: number; index: number } {
  const date = new Date(year, month - 1, day);
  const index = weekWith(officeWeeks(year, month), date);
  if (index >= 0) return { year, month, index };
  const before = new Date(year, month - 2, 1);
  const [beforeYear, beforeMonth] = [before.getFullYear(), before.getMonth() + 1];
  return { year: beforeYear, month: beforeMonth, index: weekWith(officeWeeks(beforeYear, beforeMonth), date) };
}

/** Monday to Friday of the week a day is in; a weekend is in the week before it. Whole, whatever month it starts in. */
export function mondayToFriday(day: Date): { start: Date; end: Date } {
  const start = plusDays(day, -((day.getDay() + 6) % 7));
  return { start, end: plusDays(start, 4) };
}

/** What a week's report covers, in words: Monday to Friday, and the weekend days with tasks. */
export function weekPeriod(week: OfficeWeek, tasks: readonly OnDay[]): string {
  const times = tasks.map((t) => new Date(t.year, t.month - 1, t.day).getTime());
  return periodWords(new Date(Math.min(week.start.getTime(), ...times)), new Date(Math.max(week.end.getTime(), ...times)));
}

/** The last day a school report from `start` to `end` may show: one that ends on a Friday takes in the weekend after it. */
export function withWeekendAfter(end: Date): Date {
  return end.getDay() === 5 ? plusDays(end, 2) : end;
}
