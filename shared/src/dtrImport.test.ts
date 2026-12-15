import { describe, expect, it } from 'vitest';
import { type SheetCell, type SheetTab, parseDtrSheet } from './index.ts';

// Made-up interns only: the real DTR sheet never goes into tests.

/** An Excel date number, as the .xlsx keeps a date. */
const serial = (iso: string) => (Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) - Date.UTC(1899, 11, 30)) / 86_400_000;
const tab = (name: string, rows: SheetCell[][]): SheetTab => ({ name, rows: rows.map((cells, index) => ({ row: index + 1, cells })) });
const HEADER = ['TIME IN MORNING', 'OUT LUNCH', 'TIME IN AFTERNOON', 'TIME OUT', 'TOTAL HOURS'];
const day = (iso: string, hours: number, extra: SheetCell[] = []): SheetCell[] => [serial(iso), hours ? 0.33 : null, null, null, null, hours, ...extra];

describe('reading the INTERN DTR sheet', () => {
  it('adds up the day rows; the summary cells are found by their labels wherever they are', () => {
    const sheet = parseDtrSheet(
      [
        // The headers in row 2 and the summary beside them; a stray month total with no date; a day after today.
        tab('Rosa P. Ramon ', [
          ['``````````'],
          ['DATE-October', ...HEADER, null, 'TOTAL HOURS: ', null, 400],
          day('2026-10-01', 0, [null, 'COMPLETED HOURS:', null, 70]),
          day('2026-10-02', 8, [null, 'REMAINING HOURS:', null, 330]),
          day('2026-10-05', 7.5),
          [null, null, null, null, null, 15.5],
          [null, null, null, null, 'TOTAL HOURS', 31],
          [],
          ['DATE-November', ...HEADER],
          day('2026-11-03', 8),
          day('2026-11-03', 8),
          day('2026-11-04', 4),
          day('2099-01-05', 8),
          [null, null, null, null, 'TOTAL HOURS', 28],
        ]),
        // The headers in row 1, the summary from row 2, dates typed as text.
        tab('Ben Diaz', [
          ['Column 1', ...HEADER],
          ['12/1/2026', null, null, null, null, 8, null, 'TOTAL HOURS: ', null, 300],
          ['12/2/2026', null, null, null, null, 8, null, 'COMPLETED HOURS:', null, 16],
          [null, null, null, null, 'TOTAL HOURS', 16],
        ]),
        tab('COPY OF TEMPLATE', [['Column 1', ...HEADER], day('2026-12-01', 0)]),
        tab('Notes', [['Something else']]),
        tab('Pia Gomez', [['Pia Gomez'], ['No days yet']]),
      ],
      { today: '2026-12-15' },
    );

    expect(sheet.skippedTabs).toEqual([
      { name: 'COPY OF TEMPLATE', reason: 'A template' },
      { name: 'Notes', reason: 'Not an intern’s name' },
      { name: 'Pia Gomez', reason: 'No day rows' },
    ]);
    expect(sheet.asOf).toBe('2026-12-02');
    const [rosa, ben] = sheet.tabs;
    expect(rosa).toMatchObject({
      tab: 'Rosa P. Ramon ',
      name: 'Rosa P. Ramon',
      person: { firstName: 'Rosa', middleName: 'P.', lastName: 'Ramon' },
      requiredHours: 400,
      completedCell: 70,
      hours: 27.5,
      days: 4,
      lastDay: '2026-11-04',
    });
    expect(rosa.problems).toEqual([
      'Nov 3, 2026 is in the tab twice: its hours are counted once.',
      'Jan 5, 2099 is after today, so its 8 hours are left out.',
      'COMPLETED HOURS says 70, but the day rows add up to 27.5: the day rows are used. Check the tab\'s totals.',
    ]);
    expect(ben).toMatchObject({ name: 'Ben Diaz', requiredHours: 300, completedCell: 16, hours: 16, days: 2, lastDay: '2026-12-02', problems: [] });
  });

  it('notes hours that cannot be read, and does not compare a COMPLETED HOURS that counts days after today', () => {
    const sheet = parseDtrSheet(
      [
        tab('Joy Navarro', [
          ['Column 1', ...HEADER, null, 'COMPLETED HOURS:', null, 24],
          day('2026-12-14', 8),
          day('2026-12-15', 8),
          [serial('2026-12-16'), null, null, null, null, 8],
          [serial('2026-12-11'), null, null, null, null, 'half day'],
          [serial('2026-12-10'), null, null, null, null, 30],
        ]),
      ],
      { today: '2026-12-15' },
    );
    expect(sheet.tabs[0]).toMatchObject({ hours: 16, days: 2, lastDay: '2026-12-15', requiredHours: null, completedCell: 24 });
    expect(sheet.tabs[0].problems).toEqual([
      'Dec 16, 2026 is after today, so its 8 hours are left out.',
      'Dec 11, 2026: the day\'s hours "half day" cannot be read, so the day is left out.',
      'Dec 10, 2026: 30 hours in one day cannot be right, so the day is left out.',
    ]);
  });
});
