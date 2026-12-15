/**
 * APG Onboard's roster for the daily report, as its bridge answers it (`GET /api/bridge/roster`): every intern with an
 * APG employee ID who is not archived, with their name, role and whether they are still on OJT. The office version gets
 * it through this app's server (serverBackend.ts), the desktop app from Onboard in the same page (firebaseBackend.ts).
 */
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
  return body
    .filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object')
    .map((row) => ({
      employeeId: text(row.employeeId),
      fullName: text(row.fullName),
      department: text(row.department),
      status: row.status === 'Completed' ? ('Completed' as const) : ('Active' as const),
    }))
    .filter((intern) => intern.employeeId.trim() && intern.fullName.trim());
}
