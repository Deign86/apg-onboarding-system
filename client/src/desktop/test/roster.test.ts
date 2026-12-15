import { describe, expect, it } from 'vitest';
import { rosterFrom } from '../../progress/services/roster.ts';

// APG Daily Progress in the desktop app reads its interns from APG Onboard's roster (GET /api/bridge/roster), answered
// in the page (desktop/systems.ts › askOnboard). These are what it makes of Onboard's answer.
describe("Daily Progress's interns from APG Onboard's roster", () => {
  it('takes each intern with their employee ID, name, role and whether they are still on OJT', async () => {
    const answer = Response.json([
      { employeeId: 'APG-2026-123', fullName: 'Lord L. Bartolome', department: '', status: 'Active' },
      { employeeId: 'APG-2026-102', fullName: 'Deign Grey O. Lozaro', department: 'Marketing', status: 'Completed' },
    ]);
    expect(await rosterFrom(answer)).toEqual([
      { employeeId: 'APG-2026-123', fullName: 'Lord L. Bartolome', department: '', status: 'Active' },
      { employeeId: 'APG-2026-102', fullName: 'Deign Grey O. Lozaro', department: 'Marketing', status: 'Completed' },
    ]);
  });

  it('leaves out a row without an employee ID or a name, and reads a missing role as none', async () => {
    const answer = Response.json([
      { employeeId: '', fullName: 'No Number', department: '', status: 'Active' },
      { employeeId: 'APG-2026-125', fullName: '  ', department: '', status: 'Active' },
      null,
      'APG-2026-126',
      { employeeId: 'APG-2026-126', fullName: 'Rocel Ann Ramos', status: 'Active' },
    ]);
    expect(await rosterFrom(answer)).toEqual([{ employeeId: 'APG-2026-126', fullName: 'Rocel Ann Ramos', department: '', status: 'Active' }]);
  });

  it("says Onboard's own sentence when it refuses", async () => {
    const answer = Response.json({ error: "Couldn't open the records." }, { status: 503 });
    await expect(rosterFrom(answer)).rejects.toThrow("Couldn't open the records.");
  });

  it('says what went wrong when the answer is not a roster', async () => {
    await expect(rosterFrom(new Response('Not found', { status: 404 }))).rejects.toThrow('APG Onboard answered with an error (404).');
    await expect(rosterFrom(Response.json({ interns: [] }))).rejects.toThrow("APG Onboard's list of interns could not be read.");
  });
});
