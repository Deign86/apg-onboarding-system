import { type InternSummary, earnsCertificate } from '@apg/shared';
import { INTERN_ACTOR } from './context.ts';
import { type Db, all, one, run } from './db/index.ts';
import { stillOnOjt } from './onOjt.ts';
import { listSummaries } from './records.ts';

// What Onboard tells the rest of Keystone, so nothing else opens Onboard's own records, which hold medical papers
// (Keystone docs/adr/0087). Two short lists:
//
// - the roster, for APG Daily Progress, which every member uses: who the interns are;
// - what waits on HR, for Keystone's Home, which only the people who open Onboard read: names and counts, never a paper,
//   its kind, a school, hours or a reason.

export interface RosterEntry {
  employeeId: string;
  fullName: string;
  department: string;
  status: 'Active' | 'Completed';
  /** Their last day, when HR has set one: after it they are not on OJT, even before Onboard is opened again. */
  lastDay: string | null;
}

export interface WaitingEntry {
  id: number;
  employeeId: string;
  fullName: string;
  /** Papers they sent since anyone at HR last opened their record. */
  papers: number;
  /** Google reviews and changed answers waiting for HR to check. */
  checks: number;
  /** Their Certificate of Completion can be made now. */
  certificate: boolean;
}

export interface KeystoneLists {
  roster: RosterEntry[];
  waiting: WaitingEntry[];
  /** Interns who are not archived. */
  current: { id: number; employeeId: string; fullName: string }[];
}

const byName = (a: InternSummary, b: InternSummary) => a.sortName.localeCompare(b.sortName);

export function keystoneLists(db: Db): KeystoneLists {
  const interns = listSummaries(db).sort(byName);
  // By paper, not by upload: one sent twice before HR looked is one paper ("Uploaded Medical Certificate: scan.pdf").
  const papers = new Map<number, Set<string>>();
  for (const row of all<{ id: number; action: string }>(
    db,
    'SELECT a.intern_id AS id, a.action FROM activity a JOIN interns i ON i.id = a.intern_id WHERE a.actor = :actor AND a.id > i.looked_activity_id',
    { actor: INTERN_ACTOR },
  )) {
    const paper = /^(?:Uploaded|Replaced the file for) ([^:]+):/.exec(row.action)?.[1];
    if (paper) papers.set(row.id, (papers.get(row.id) ?? new Set()).add(paper));
  }
  const answers = new Map(
    all<{ id: number; n: number }>(db, 'SELECT intern_id AS id, COUNT(*) AS n FROM profile_proposals WHERE resolved_at IS NULL GROUP BY intern_id').map((row) => [row.id, row.n]),
  );
  const issued = new Set(
    all<{ id: number }>(db, "SELECT intern_id AS id FROM issued_documents WHERE doc_key = 'coc' UNION SELECT id FROM interns WHERE coc_outside = 1").map((row) => row.id),
  );
  const current = interns.filter((intern) => !intern.archived);
  return {
    roster: interns
      .filter((intern) => intern.employeeId)
      .map((intern) => ({
        employeeId: intern.employeeId,
        fullName: intern.fullName,
        department: intern.department,
        status: stillOnOjt(intern) ? 'Active' : 'Completed',
        lastDay: intern.lastDay,
      })),
    waiting: current
      .map((intern) => ({
        id: intern.id,
        employeeId: intern.employeeId,
        fullName: intern.fullName,
        papers: papers.get(intern.id)?.size ?? 0,
        checks: intern.reviews.toCheck + (answers.get(intern.id) ?? 0),
        certificate: earnsCertificate(intern.internshipStatus) && !issued.has(intern.id) && intern.reviews.cleared,
      }))
      .filter((entry) => entry.papers || entry.checks || entry.certificate),
    current: current.map(({ id, employeeId, fullName }) => ({ id, employeeId, fullName })),
  };
}

/** HR opened this intern's record: what they sent up to now has been looked at. Changes nothing when nothing was new. */
export function lookedAt(db: Db, internId: number): void {
  const last = one<{ top: number | null }>(db, 'SELECT MAX(id) AS top FROM activity WHERE intern_id = :id AND actor = :actor', { id: internId, actor: INTERN_ACTOR })?.top;
  if (last) run(db, 'UPDATE interns SET looked_activity_id = :last WHERE id = :id AND looked_activity_id < :last', { id: internId, last });
}
