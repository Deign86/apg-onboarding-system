/**
 * Who opens APG Onboard on Keystone accounts (Keystone docs/adr/0087): the CEO, staff, and HR's and IT's interns. It
 * holds medical papers and clearances. Keystone's firestore.rules and storage.rules decide it; this only spares the
 * others a page that would be refused. The office version, with its own accounts, never sets a role: everything opens.
 */
const OPENS_ONBOARD: ReadonlySet<string> = new Set(['owner', 'staff', 'hr-intern', 'it-intern']);

let role: string | null = null;

export function setRole(next: string): void {
  role = next;
}

export const opensOnboard = (): boolean => role === null || OPENS_ONBOARD.has(role);

export const ONBOARD_CLOSED = "APG Onboard holds interns' papers, so only HR, IT, staff and the CEO open it. Ask the CEO if you need it.";
