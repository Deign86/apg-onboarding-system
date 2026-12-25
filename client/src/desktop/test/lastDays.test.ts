import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { lastDayChanges, lastDaysIn } from '../onboard/lastDays.ts';

describe("the interns' last days Onboard shares", () => {
  it('are read by employee ID, null while there is none, with nothing else about them', () => {
    const db = new DatabaseSync(':memory:');
    db.exec("CREATE TABLE interns (employee_id TEXT, last_day TEXT, outcome TEXT); INSERT INTO interns VALUES ('APG-2026-130', '2026-12-22', 'terminated'), ('apg 2026 131', '2026-12-30', 'completed'), ('APG-2026-132', NULL, 'completed'), ('', '2026-12-01', ''), ('none yet', '2026-12-01', '')");
    expect([...lastDaysIn(db as never)]).toEqual([['APG-2026-130', '2026-12-22'], ['APG-2026-131', '2026-12-30'], ['APG-2026-132', null]]);
    db.close();
  });

  it('are shared when new or changed, and taken back only from an intern who is still here without one', () => {
    const shared = new Map([['APG-2026-130', '2026-12-22'], ['APG-2026-131', '2026-12-30'], ['APG-2026-132', '2026-12-01'], ['APG-2026-140', '2026-11-05']]);
    const now = new Map([['APG-2026-130', '2026-12-22'], ['APG-2026-131', '2027-01-08'], ['APG-2026-132', null], ['APG-2026-133', '2026-12-24'], ['APG-2026-134', null]]);
    expect(lastDayChanges(shared, now)).toEqual({
      share: [['APG-2026-131', '2027-01-08'], ['APG-2026-133', '2026-12-24']],
      // 140's record was deleted: their card stays off.
      takeBack: ['APG-2026-132'],
    });
  });
});
