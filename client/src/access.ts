/**
 * Who opens APG Onboard on Keystone accounts, and APG Certify with it, which makes certificates from its records
 * (Keystone docs/adr/0088, 0092): the CEO, staff, HR, IT and HR's interns. Onboard holds medical papers and clearances. Keystone's firestore.rules and storage.rules decide it; this only spares the
 * others a page that would be refused. The office version, with its own accounts, never sets a role: everything opens.
 */
const OPENS_ONBOARD: ReadonlySet<string> = new Set(['owner', 'staff', 'hr', 'hr-intern', 'it-intern']);

/** The roles Keystone's Roles screen never changes: what they open here is always as above. */
const FIXED: ReadonlySet<string> = new Set(['owner', 'staff', 'it-intern']);

let role: string | null = null;
let ticked: readonly string[] | null = null;

/** The member's role, and the Keystone screens ticked for it on its Roles screen (Keystone docs/adr/0095), or null while none are. */
export function setRole(next: string, opens: readonly string[] | null = null): void {
  role = next;
  ticked = FIXED.has(next) ? null : opens;
}

/** Whether what a role opens may be ticked on Keystone's Roles screen, so it is worth asking what was. */
export const mayBeTicked = (next: string): boolean => next !== '' && !FIXED.has(next);

/** Either of the two ticked opens both, since Certify works from Onboard's records. */
export const opensOnboard = (): boolean =>
  role === null || (ticked ? ticked.includes('onboard') || ticked.includes('certify') : OPENS_ONBOARD.has(role));

/** Why a system is closed to a member, by its key. */
export const CLOSED = {
  onboard: "APG Onboard holds interns' papers, so only HR, IT, staff and the CEO open it. Ask the CEO if you need it.",
  certify: "APG Certify works from interns' records in APG Onboard, so only HR, IT, staff and the CEO open it. Ask the CEO if you need it.",
};
