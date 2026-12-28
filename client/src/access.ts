/**
 * Who opens APG Onboard on Keystone accounts, and APG Certify with it, which makes certificates from its records
 * (Keystone docs/adr/0088, 0092): the CEO, staff, HR, IT and HR's interns. Onboard holds medical papers and clearances. Keystone's firestore.rules and storage.rules decide it; this only spares the
 * others a page that would be refused. The office version, with its own accounts, never sets a role: everything opens.
 */
const OPENS_ONBOARD: ReadonlySet<string> = new Set(['owner', 'staff', 'hr', 'hr-intern', 'it-intern']);

let role: string | null = null;

export function setRole(next: string): void {
  role = next;
}

export const opensOnboard = (): boolean => role === null || OPENS_ONBOARD.has(role);

/** Why a system is closed to a member, by its key. */
export const CLOSED = {
  onboard: "APG Onboard holds interns' papers, so only HR, IT, staff and the CEO open it. Ask the CEO if you need it.",
  certify: "APG Certify works from interns' records in APG Onboard, so only HR, IT, staff and the CEO open it. Ask the CEO if you need it.",
};
