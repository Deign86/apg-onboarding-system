import { doc, onSnapshot } from 'firebase/firestore';
import { type KeystoneSignatory, takeKeystoneSignatories } from '../../../../certify/src/keystoneSignatories.ts';
import { RECORDS_CHANGED_EVENT } from '../../recordsChanged.ts';
import { open } from '../cloud.ts';

/** A name as Keystone keeps signatures under it: capitals, single spaces, and without the "MS." a certificate prints before it. */
export const signatureKey = (name: string): string =>
  name.trim().replace(/\s+/g, ' ').toUpperCase().replace(/^(?:(?:MR|MS|MRS|DR|ENGR|ATTY|HON)\. ?)+/, '');

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const object = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/** Who signs certificates in Keystone's company details (their JSON text), each with the signature kept under their name. */
export function signatoriesIn(details: string, takeSignature: (image: string) => number | null): KeystoneSignatory[] {
  let company: Record<string, unknown>;
  try {
    company = object(JSON.parse(details));
  } catch {
    return [];
  }
  const signatures = object(company.signatures);
  return (Array.isArray(company.certificates) ? company.certificates : []).map(object).flatMap((row) => {
    const name = text(row.name);
    if (!text(row.key) || !name) return [];
    const image = text(signatures[signatureKey(name)]) || text(signatures[name.replace(/\s+/g, ' ').toUpperCase()]);
    return [{ key: text(row.key), name, role: text(row.title), signatureId: image ? takeSignature(image) : null }];
  });
}

/** How long Certify waits for them before it opens with its own list; they take over as soon as they arrive. */
const WAIT_MS = 4000;

/** Hears Keystone's Company Details, and answers once they are in (or cannot be read: Certify then uses its own list). */
export function hearSignatories(takeSignature: (image: string) => number | null): Promise<void> {
  return new Promise((ready) => {
    let first = true;
    const heard = (list: KeystoneSignatory[] | null) => {
      if (list) takeKeystoneSignatories(list);
      if (first) ready();
      else if (list) window.dispatchEvent(new Event(RECORDS_CHANGED_EVENT));
      first = false;
    };
    onSnapshot(
      doc(open().company, 'company', 'details'),
      (found) => heard(signatoriesIn(text(found.get('body')), takeSignature)),
      (error) => {
        console.warn("Couldn't hear Keystone's signatories", error);
        heard(null);
      },
    );
    setTimeout(ready, WAIT_MS);
  });
}
