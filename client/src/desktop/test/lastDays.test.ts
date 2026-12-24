import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { lastDaysIn } from '../onboard/lastDays.ts';

describe("the interns' last days Onboard shares", () => {
  it('are only those HR set, by employee ID, with nothing else about them', () => {
    const db = new DatabaseSync(':memory:');
    db.exec("CREATE TABLE interns (employee_id TEXT, last_day TEXT, outcome TEXT); INSERT INTO interns VALUES ('APG-2026-130', '2026-12-22', 'terminated'), ('apg 2026 131', '2026-12-30', 'completed'), ('APG-2026-132', NULL, 'completed'), ('', '2026-12-01', ''), ('none yet', '2026-12-01', '')");
    expect([...lastDaysIn(db as never)]).toEqual([['APG-2026-130', '2026-12-22'], ['APG-2026-131', '2026-12-30']]);
    db.close();
  });
});
