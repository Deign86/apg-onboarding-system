import { describe, expect, it } from 'vitest';
import { mergeRoster, rosterFrom } from '../../progress/services/roster.ts';
import type { InternProfile } from '../../progress/types/index.ts';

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

describe("Onboard's roster brought into Daily Progress's intern directory", () => {
  // An intern already brought in from Onboard, unless another source is given.
  const here = (
    empNo: string,
    display: string,
    status: InternProfile['status'] = 'Active',
    year = '2026',
    source: InternProfile['source'] = 'onboard',
  ): InternProfile => ({
    employee_no: empNo,
    user_id: `APG-${year}-${empNo}`,
    full_name: display,
    display_name: display.split(' ')[0].toUpperCase(),
    role: 'Intern',
    status,
    source,
  });
  const onboard = (employeeId: string, fullName: string, status: 'Active' | 'Completed' = 'Active') => ({ employeeId, fullName, department: '', status });

  it('adds a new intern on OJT and has names follow Onboard', () => {
    const { directory, changed } = mergeRoster(
      [here('123', 'Lord Bartolome')],
      [onboard('APG-2026-123', 'Lord L. Bartolome'), onboard('APG-2026-126', 'Rocel Ann Ramos')],
    );
    expect(changed).toBe(2);
    expect(directory).toEqual([
      { ...here('123', 'Lord Bartolome'), full_name: 'Lord L. Bartolome' },
      { employee_no: '126', user_id: 'APG-2026-126', full_name: 'Rocel Ann Ramos', display_name: 'ROCEL', role: 'Intern', status: 'Active', source: 'onboard' },
    ]);
  });

  it("marks the interns Onboard answers for as Onboard's, and hands back one it no longer lists", () => {
    const { directory, changed } = mergeRoster(
      [
        here('123', 'Lord L. Bartolome', 'Active', '2026', 'custom'),
        here('130', 'Typed Here', 'Active', '2026', 'custom'),
        here('140', 'Left Onboard'),
      ],
      [onboard('APG-2026-123', 'Lord L. Bartolome')],
    );
    expect(changed).toBe(2);
    expect(directory.map((p) => [p.employee_no, p.source])).toEqual([
      ['123', 'onboard'],
      ['130', 'custom'],
      ['140', 'custom'],
    ]);
  });

  it("does not mark an intern for an older year's finished intern with the same number", () => {
    const { directory, changed } = mergeRoster(
      [here('105', 'Narciso Lantoc', 'Active', '2026', 'custom')],
      [onboard('APG-2025-105', 'Someone Earlier', 'Completed')],
    );
    expect(changed).toBe(0);
    expect(directory[0]).toEqual(here('105', 'Narciso Lantoc', 'Active', '2026', 'custom'));
  });

  it('archives an intern Onboard has archived, and does not add a finished intern it never had', () => {
    const { directory, changed } = mergeRoster(
      [here('102', 'Deign Grey O. Lozaro'), here('123', 'Lord L. Bartolome')],
      [onboard('APG-2026-102', 'Deign Grey O. Lozaro', 'Completed'), onboard('APG-2026-123', 'Lord L. Bartolome'), onboard('APG-2026-109', 'Elaizah Jane Altiche', 'Completed')],
    );
    expect(changed).toBe(1);
    expect(directory.map((p) => [p.user_id, p.status])).toEqual([
      ['APG-2026-102', 'Completed'],
      ['APG-2026-123', 'Active'],
    ]);
  });

  it('never archives someone else: an older year with the same number, or an ID an intern on OJT still has', () => {
    const { directory, changed } = mergeRoster(
      [here('105', 'Narciso Lantoc'), here('124', 'Prince Lorenz Luang')],
      [
        onboard('APG-2025-105', 'Someone Earlier', 'Completed'),
        onboard('APG-2026-105', 'Narciso Lantoc'),
        onboard('APG-2026-124', 'Prince Lorenz Luang', 'Completed'),
        onboard('APG-2026-124', 'Prince Lorenz Luang'),
      ],
    );
    expect(changed).toBe(0);
    expect(directory.map((p) => p.status)).toEqual(['Active', 'Active']);
  });

  it('brings back an intern Onboard archived and now says is on OJT, such as one past the required hours', () => {
    const { directory, changed } = mergeRoster([here('113', 'Arjee Felizarte', 'Completed')], [onboard('APG-2026-113', 'Arjee Felizarte')]);
    expect(changed).toBe(1);
    expect(directory[0].status).toBe('Active');
    const gone = mergeRoster(directory, [onboard('APG-2026-113', 'Arjee Felizarte', 'Completed')]);
    expect(gone.directory[0]).toMatchObject({ status: 'Completed', archived_by: 'onboard' });
    expect(mergeRoster(gone.directory, [onboard('APG-2026-113', 'Arjee Felizarte')]).directory[0].status).toBe('Active');
  });

  it("never makes Active again one HR archived here, one who was not Onboard's, or an older year's with the same number", () => {
    const { directory } = mergeRoster(
      [
        { ...here('113', 'Arjee Felizarte', 'Completed'), archived_by: 'here' },
        here('114', 'Typed Here', 'Completed', '2026', 'custom'),
        here('115', 'Someone Earlier', 'Completed', '2025'),
      ],
      [onboard('APG-2026-113', 'Arjee Felizarte'), onboard('APG-2026-114', 'Typed Here'), onboard('APG-2026-115', 'Someone Newer')],
    );
    expect(directory.map((p) => p.status)).toEqual(['Completed', 'Completed', 'Completed']);
  });
});
