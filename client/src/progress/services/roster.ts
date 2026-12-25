/**
 * APG Onboard's roster for the daily report, as its bridge answers it (`GET /api/bridge/roster`): every intern with an
 * APG employee ID, with their name, role and whether they are still on OJT (an archived intern is not). The office
 * version gets it through this app's server (serverBackend.ts), the desktop app from Onboard in the same page
 * (firebaseBackend.ts).
 */
import { formatInternApgId, formatTitleCaseName, getFirstName } from '../data/internDirectory';
import type { InternProfile } from '../types';
import type { OnboardIntern } from './storage';

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Onboard's answer, as interns for the intern directory. Throws with the sentence to show when it is not a roster. */
export async function rosterFrom(response: Response): Promise<OnboardIntern[]> {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const said = body && typeof body === 'object' ? text((body as { error?: unknown }).error) : '';
    throw new Error(said || `APG Onboard answered with an error (${response.status}).`);
  }
  if (!Array.isArray(body)) throw new Error("APG Onboard's list of interns could not be read.");
  return internsIn(body);
}

/** The list Onboard shares: one whose last day has passed since it was shared has finished. */
export function sharedRoster(rows: unknown[], today: string): OnboardIntern[] {
  const over = new Set(
    rows
      .filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object')
      .filter((row) => text(row.lastDay) && text(row.lastDay) < today)
      .map((row) => text(row.employeeId)),
  );
  return internsIn(rows).map((intern) => (over.has(intern.employeeId) ? { ...intern, status: 'Completed' as const } : intern));
}

function internsIn(rows: unknown[]): OnboardIntern[] {
  return rows
    .filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object')
    .map((row) => ({
      employeeId: text(row.employeeId),
      fullName: text(row.fullName),
      department: text(row.department),
      status: row.status === 'Completed' ? ('Completed' as const) : ('Active' as const),
    }))
    .filter((intern) => intern.employeeId.trim() && intern.fullName.trim());
}

/**
 * Onboard's interns brought into the intern directory, matched by APG employee ID: one still on OJT that the directory
 * lacks is added, and one already here takes Onboard's full name and role. One Onboard says has finished (or archived)
 * is archived here too, but only when it is the same APG ID, year and all, and no intern on OJT has that ID; a finished
 * intern the directory lacks is not added. One Onboard says is on OJT is made Active again when it was Onboard that archived
 * them (its rule was once that having the required hours ends an internship); one HR archived here stays archived.
 * Every intern Onboard answers for is marked as Onboard's (source 'onboard'), so Manage interns leaves their name, role
 * and ID to Onboard; one Onboard no longer lists is the directory's own again, to edit here.
 * Answers the new directory and how many interns were added or changed.
 */
export function mergeRoster(current: InternProfile[], roster: OnboardIntern[]): { directory: InternProfile[]; changed: number } {
  const directory = current.map((p) => ({ ...p }));
  const onOjt = new Set(roster.filter((i) => i.status === 'Active').map((i) => i.employeeId.trim().toUpperCase()));
  const answered = new Set<InternProfile>();
  let changed = 0;
  for (const intern of roster) {
    const match = intern.employeeId.trim().match(/^APG-(\d{4})-(\S+)$/i);
    if (!match || !intern.fullName.trim()) continue;
    const finished = intern.status === 'Completed';
    if (finished && onOjt.has(intern.employeeId.trim().toUpperCase())) continue;
    const [, year, empNo] = match;
    const userId = formatInternApgId(year, empNo);
    const fullName = formatTitleCaseName(intern.fullName);
    const role = intern.department.trim() || 'Intern';
    const index = directory.findIndex((p) => p.employee_no.trim().toUpperCase() === empNo.toUpperCase());
    if (index < 0) {
      if (finished) continue;
      const first = getFirstName(fullName);
      const lastInitial = fullName.split(/\s+/).slice(-1)[0]?.charAt(0).toUpperCase() ?? '';
      const taken = directory.some((p) => p.display_name === first);
      const added: InternProfile = {
        employee_no: empNo,
        user_id: userId,
        full_name: fullName,
        display_name: taken && lastInitial ? `${first} ${lastInitial}.` : first,
        role,
        status: 'Active',
        source: 'onboard',
      };
      directory.push(added);
      answered.add(added);
      changed++;
      continue;
    }
    const here = directory[index];
    if (finished && (here.user_id ?? '').trim().toUpperCase() !== userId.toUpperCase()) continue;
    const backOnOjt = here.source === 'onboard' && here.archived_by !== 'here' && (here.user_id ?? '').trim().toUpperCase() === userId.toUpperCase();
    const status = finished || (here.status === 'Completed' && !backOnOjt) ? 'Completed' : 'Active';
    const archivedNow = finished && here.status !== 'Completed';
    if (
      here.full_name !== fullName ||
      here.role !== role ||
      here.status !== status ||
      here.user_id !== userId ||
      here.source !== 'onboard'
    ) {
      directory[index] = { ...here, full_name: fullName, role, status, user_id: userId, source: 'onboard', ...(archivedNow ? { archived_by: 'onboard' as const } : {}) };
      changed++;
    }
    answered.add(directory[index]);
  }
  for (let i = 0; i < directory.length; i++) {
    if (directory[i].source === 'onboard' && !answered.has(directory[i])) {
      directory[i] = { ...directory[i], source: 'custom' };
      changed++;
    }
  }
  return { directory, changed };
}
