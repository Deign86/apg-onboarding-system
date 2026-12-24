import { type InternProfile, type InternSummary, normalizeEmployeeId, splitSheetName, tidyName, tidyRole } from '@apg/shared';

/**
 * The ID cards HR has made in the Alpha Premier ID Maker, so Add intern can start from one (components/IdCardPicker.tsx).
 * The cards are Keystone's list of issued IDs, which only the desktop app can read (desktop/onboard/idCards.ts); it says
 * how with `readIdCardsWith`. The office version has no sign-in to it, and shows no cards.
 */
export interface IdCard {
  employeeId: string;
  name: Pick<InternProfile, 'firstName' | 'middleName' | 'lastName' | 'suffix'>;
  role: string;
  /** When the card was made, as an ISO time; '' when the list does not say. */
  issuedAt: string;
}

type ReadIdCards = () => Promise<IdCard[]>;
let reader: ReadIdCards | null = null;

export function readIdCardsWith(read: ReadIdCards | null): void {
  reader = read;
}

/** How to read the ID cards, or null where they cannot be read. */
export function idCardReader(): ReadIdCards | null {
  return reader;
}

/**
 * One entry of the list of issued IDs as an intern's card, or null when it is not one: a card for an employee, a card
 * from before the ID Maker asked who it was for, or one without a number or a name.
 */
export function idCardFrom(entry: Record<string, unknown>): IdCard | null {
  const text = (key: string) => (typeof entry[key] === 'string' ? (entry[key] as string).replace(/\s+/g, ' ').trim() : '');
  const employeeId = normalizeEmployeeId(text('id'));
  if (text('kind') !== 'intern' || !employeeId) return null;
  // The parts as HR typed them; a card without them only has the name as printed, which is split.
  const parts = text('first') && text('last') ? { firstName: text('first'), middleName: text('middle'), lastName: text('last') } : null;
  const split = splitSheetName(text('name'));
  const name = parts
    ? { firstName: tidyName(parts.firstName), middleName: tidyName(parts.middleName), lastName: tidyName(parts.lastName), suffix: text('suffix') }
    : { firstName: split.firstName, middleName: split.middleName, lastName: split.lastName, suffix: split.suffix };
  if (!name.firstName) return null;
  return { employeeId, name, role: tidyRole(text('title') || [text('role1'), text('role2')].filter(Boolean).join(' / ')), issuedAt: text('issuedAt') };
}

/** First and last name as compared for duplicates: small letters, single spaces, no dots or commas. */
export function nameKey(first: string, last: string): string {
  const tidy = (text: string) => text.toLowerCase().replace(/[.,]/g, '').replace(/\s+/g, ' ').trim();
  return `${tidy(first)}|${tidy(last)}`;
}

export const cardName = (card: IdCard) => [card.name.firstName, card.name.middleName, card.name.lastName, card.name.suffix].filter(Boolean).join(' ');

/** The day the card was made on this computer's clock ("2026-12-22"), or null when the list does not say. */
export function cardDay(card: IdCard): string | null {
  const made = new Date(card.issuedAt);
  if (Number.isNaN(made.getTime())) return null;
  return [made.getFullYear(), String(made.getMonth() + 1).padStart(2, '0'), String(made.getDate()).padStart(2, '0')].join('-');
}

type Listed = Pick<InternSummary, 'id' | 'fullName' | 'firstName' | 'lastName' | 'employeeId'>;

export interface CardsLeft {
  /** Cards whose intern is not in Onboard, the newest first. */
  toAdd: IdCard[];
  /** Cards of someone Onboard has, by name, without an employee ID: their record needs the number, not a second record. */
  withoutId: { card: IdCard; intern: Listed }[];
}

/** The cards that nobody in Onboard, current or past, has the number of. */
export function cardsLeft(cards: IdCard[], interns: Listed[]): CardsLeft {
  const taken = new Set(interns.map((intern) => normalizeEmployeeId(intern.employeeId)).filter(Boolean));
  const left: CardsLeft = { toAdd: [], withoutId: [] };
  const newest = [...cards].sort((a, b) => b.issuedAt.localeCompare(a.issuedAt) || b.employeeId.localeCompare(a.employeeId));
  for (const card of newest) {
    if (taken.has(card.employeeId)) continue;
    const same = interns.filter((intern) => !intern.employeeId.trim() && nameKey(intern.firstName, intern.lastName) === nameKey(card.name.firstName, card.name.lastName));
    if (same.length === 1) left.withoutId.push({ card, intern: same[0] });
    else left.toAdd.push(card);
  }
  return left;
}
