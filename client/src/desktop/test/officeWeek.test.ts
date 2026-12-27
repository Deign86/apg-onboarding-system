import { describe, expect, it } from 'vitest';
import { mondayToFriday, officeWeekOf, officeWeeks, periodWords, reportDays, weekPeriod, weekWith, withWeekendAfter } from '../../progress/utils/officeWeek.ts';
import { renamedTo } from '../../progress/utils/useSameIntern.ts';

// The days and weeks the downloads and the school report cover (progress/utils/officeWeek.ts).

const on = (year: number, month: number, day: number) => ({ year, month, day });

describe('the days of a month a report can cover', () => {
  it('are its weekdays, and the weekend days somebody worked', () => {
    // January 2, 2027 is a Saturday.
    const days = reportDays(2027, 1, [on(2027, 1, 2), on(2027, 1, 4), on(2027, 1, 4), on(2026, 12, 5)]);
    expect(days.slice(0, 4)).toEqual([
      { day: 1, taskCount: 0 },
      { day: 2, taskCount: 1 },
      { day: 4, taskCount: 2 },
      { day: 5, taskCount: 0 },
    ]);
    expect(days).toHaveLength(22);
  });
});

describe('the office weeks of a month', () => {
  it('run Monday to Friday, each with the weekend after it', () => {
    const weeks = officeWeeks(2026, 12);
    expect(weeks.map((w) => w.shortLabel)).toEqual(['Dec 1–4, 2026', 'Dec 7–11, 2026', 'Dec 14–18, 2026', 'Dec 21–25, 2026', 'Dec 28, 2026 – Jan 1, 2027']);
    expect(weekWith(weeks, new Date(2026, 11, 20))).toBe(2);
    expect(weekWith(weeks, new Date(2026, 11, 26))).toBe(3);
    expect(weekWith(weeks, new Date(2026, 11, 27))).toBe(3);
    expect(weekWith(weeks, new Date(2027, 0, 3))).toBe(4);
  });

  it('put every day of a year in exactly one week, but for a weekend at the edge of its month', () => {
    const all = Array.from({ length: 12 }, (_, i) => officeWeeks(2027, i + 1)).flat();
    for (let day = new Date(2027, 0, 4); day < new Date(2027, 11, 25); day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1)) {
      const holding = all.filter((week) => weekWith([week], day) === 0);
      // A week over the end of a month is in both months' lists, each with its own part.
      expect(holding.length, day.toDateString()).toBeGreaterThanOrEqual(1);
      expect(holding.length, day.toDateString()).toBeLessThanOrEqual(2);
    }
  });

  it('hold a weekend at the edge of a month, in the month its week is listed under', () => {
    // Sunday, January 31, 2027 and Saturday, May 1, 2027: both used to give the first week of their month.
    expect(officeWeekOf(2027, 1, 31)).toEqual({ year: 2027, month: 1, index: 4 });
    expect(officeWeekOf(2027, 5, 1)).toEqual({ year: 2027, month: 4, index: 4 });
    expect(officeWeekOf(2028, 1, 2)).toEqual({ year: 2027, month: 12, index: 4 });
    for (let day = new Date(2026, 10, 1); day < new Date(2029, 0, 1); day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1)) {
      const { year, month, index } = officeWeekOf(day.getFullYear(), day.getMonth() + 1, day.getDate());
      const week = officeWeeks(year, month)[index];
      expect(day >= week.from && day <= week.to, day.toDateString()).toBe(true);
      // The school report opened on that day shows it too, in the same week.
      const school = mondayToFriday(day);
      expect(day >= school.start && day <= withWeekendAfter(school.end), day.toDateString()).toBe(true);
      expect(school.end).toEqual(week.end);
    }
  });

  it('are named by the days they cover: the weekend only when somebody worked it', () => {
    const week = officeWeeks(2026, 12)[3];
    expect(weekPeriod(week, [on(2026, 12, 22)])).toBe('December 21–25, 2026');
    expect(weekPeriod(week, [on(2026, 12, 22), on(2026, 12, 26)])).toBe('December 21–26, 2026');
    expect(weekPeriod(week, [on(2026, 12, 27)])).toBe('December 21–27, 2026');
    expect(periodWords(new Date(2027, 0, 1), new Date(2027, 0, 1))).toBe('January 1, 2027');
    expect(periodWords(new Date(2027, 0, 29), new Date(2027, 1, 2))).toBe('January 29 – February 2, 2027');
  });

  it('of a school report take in the weekend after a Friday, and nothing after another day', () => {
    expect(withWeekendAfter(new Date(2027, 0, 8))).toEqual(new Date(2027, 0, 10));
    expect(withWeekendAfter(new Date(2027, 0, 6))).toEqual(new Date(2027, 0, 6));
  });
});

describe('a window open on an intern', () => {
  const directory = [{ employee_no: '150', full_name: 'Anne Cruz', display_name: 'ANNE', role: 'IT', status: 'Active' as const, source: 'custom' as const }];

  it('follows them to a new name by their number, and goes nowhere otherwise', () => {
    expect(renamedTo('ANNA', '150', directory)).toBe('ANNE');
    expect(renamedTo('ANNE', '150', directory)).toBeNull();
    // A name typed on the day, with no number, and an intern no longer in the list.
    expect(renamedTo('GUEST', '', directory)).toBeNull();
    expect(renamedTo('BEN', '151', directory)).toBeNull();
  });
});
