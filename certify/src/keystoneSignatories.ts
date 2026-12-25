import { type SignatoryPreset, isCustomSignatoryKey } from '@apg/shared';

// Who signs certificates, as Keystone's Company Details keeps them (Keystone docs/adr/0087): the CEO types each name and
// title once, and their signature is the one Keystone's own papers print. The desktop app hands them over as it opens
// and whenever they change (client/src/desktop/certify/keystone.ts); the office version never does, and uses its own.

/** One of the standard signatories as Keystone names them. `signatureId` is the picture's id in the file store, if there is one. */
export interface KeystoneSignatory {
  key: string;
  name: string;
  role: string;
  signatureId: number | null;
}

let named: readonly KeystoneSignatory[] = [];

export function takeKeystoneSignatories(list: readonly KeystoneSignatory[]): void {
  named = list.filter((item) => item.name && !isCustomSignatoryKey(item.key));
}

export const namedInKeystone = (key: string): boolean => named.some((item) => item.key === key);

/** Certify's own list with Keystone's over it: a position Keystone names takes its name, title and signature from there. */
export function withKeystone(own: SignatoryPreset[]): SignatoryPreset[] {
  return own.map((item) => {
    const kept = named.find((other) => other.key === item.key);
    return kept ? { ...item, name: kept.name, role: kept.role || item.role, signatureId: kept.signatureId, fromKeystone: true } : item;
  });
}
