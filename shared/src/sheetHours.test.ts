import { describe, expect, it } from 'vitest';
import { type SheetHours, sheetHoursFrom, sheetReport, stillComingIn, trackerQuiet } from './sheetHours.ts';

const sheet = (employeeId: string, hours: number, more: Partial<SheetHours> = {}): SheetHours => ({ employeeId, hours, days: hours, required: 400, upTo: '2026-12-22', tab: 'Tab', problem: '', ...more });
const intern = (id: number, employeeId: string, completedHours: number, more = {}) => ({
  id, fullName: `Intern ${id}`, employeeId, archived: false, completedHours, hoursSource: 'sheet' as const, sheetExtraOk: null, lastDay: null, ...more,
});

describe('one intern’s hours as the tracker shares them', () => {
  it('are read leniently in form and strictly in value', () => {
    expect(sheetHoursFrom({ id: 'apg 2026 130', hours: 445.004, days: 434, required: 400, upTo: '2026-11-30', tab: ' Carla ', problem: '' })).toEqual({
      employeeId: 'APG-2026-130', hours: 445, days: 434, required: 400, upTo: '2026-11-30', tab: 'Carla', problem: '',
    });
    for (const bad of [null, 'x', { id: 'APG-2026-130' }, { id: 'nobody', hours: 1, days: 1, problem: '' }, { id: 'APG-2026-130', hours: -1, days: 0, problem: '' }, { id: 'APG-2026-130', hours: 1, days: 1, problem: 'new' }]) {
      expect(sheetHoursFrom(bad)).toBeNull();
    }
  });
});

describe('still coming in', () => {
  it('until the last day, that day included, however many hours they have', () => {
    expect(stillComingIn({ archived: false, lastDay: null }, '2026-12-22')).toBe(true);
    expect(stillComingIn({ archived: false, lastDay: '2026-12-22' }, '2026-12-22')).toBe(true);
    expect(stillComingIn({ archived: false, lastDay: '2026-12-21' }, '2026-12-22')).toBe(false);
    expect(stillComingIn({ archived: true, lastDay: null }, '2026-12-22')).toBe(false);
  });
});

describe('the report HR sees', () => {
  it('counts who follows the sheet, past the required hours too, and leaves out who is gone', () => {
    const report = sheetReport(
      [intern(1, 'APG-2026-101', 445), intern(2, 'APG-2026-102', 100), intern(3, 'APG-2026-103', 9, { hoursSource: 'hand' }), intern(4, 'APG-2026-104', 400, { archived: true })],
      [sheet('APG-2026-101', 445), sheet('APG-2026-102', 108), sheet('APG-2026-103', 8)],
      '2026-12-22',
    );
    expect(report).toMatchObject({ following: 2, current: 1, look: [] });
    expect(report.byHand.map((row) => row.id)).toEqual([3]);
  });

  it('brings up only what HR can settle, each with what to do', () => {
    const { look, current } = sheetReport(
      [
        intern(1, '', 10), intern(2, 'APG-2026-102', 10), intern(3, 'APG-2026-103', 0), intern(4, 'APG-2026-104', 10), intern(5, 'APG-2026-105', 10),
        intern(6, 'APG-2026-106', 493.18), intern(7, 'APG-2026-107', 493.18, { sheetExtraOk: 11 }),
      ],
      [
        sheet('APG-2026-103', 0, { problem: 'two-tabs' }), sheet('APG-2026-104', 0, { problem: 'no-tab' }), sheet('APG-2026-105', 0),
        sheet('APG-2026-106', 493.18, { days: 482.18 }), sheet('APG-2026-107', 493.18, { days: 482.18 }),
      ],
      '2026-12-22',
    );
    expect(current).toBe(2);
    expect(look.map((row) => [row.intern.id, row.says, row.extra])).toEqual([
      [1, "They have no employee ID here, so the sheet's hours can't find them. Add it to their profile.", null],
      [2, 'The attendance tracker has no hours for their employee ID. Check that the number is the same in both.', null],
      [3, 'Two tabs in the sheet have this name. Keep one, and the hours come in.', null],
      [4, 'There is no tab with this name in the sheet yet.', null],
      [5, 'The sheet says 0 hours, so the 10 here were kept.', null],
      [6, "The sheet's total is 11 hours more than its days add up to. The total was used: 493.18h.", 11],
    ]);
  });
});

describe('a tracker that went quiet', () => {
  it('is said after some days, not after a weekend', () => {
    const now = new Date('2026-12-22T01:00:00Z');
    expect(trackerQuiet('2026-12-18T09:00:00Z', now)).toBeNull();
    expect(trackerQuiet('2026-12-17T17:00:00Z', now)).toBe("The attendance tracker hasn't read the sheet since Dec 18, 2026.");
    expect(trackerQuiet(null, now)).toBe("The attendance tracker hasn't read the sheet yet.");
  });
});
