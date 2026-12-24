import { collection, getDocsFromServer, query, where } from 'firebase/firestore';
import { type IdCard, idCardFrom } from '../../idCards.ts';
import { open } from '../cloud.ts';

/**
 * The interns' cards in Keystone's list of issued IDs, `keystone/apg/idreg/{number}`, which the Alpha Premier ID Maker
 * writes (Keystone docs/adr/0025; the fields are in the ID Maker's register/README.md). Any member may read it. This only
 * reads: cards are made, corrected and removed in the ID Maker.
 */
export async function readIdCards(): Promise<IdCard[]> {
  const issued = await getDocsFromServer(query(collection(open().company, 'idreg'), where('kind', '==', 'intern')));
  return issued.docs.map((entry) => idCardFrom(entry.data())).filter((card) => card !== null);
}
