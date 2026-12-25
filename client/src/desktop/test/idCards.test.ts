import { describe, expect, it } from 'vitest';
import { cardDay, cardName, cardsLeft, idCardFrom } from '../../idCards.ts';

// Add intern starts from an ID card (components/IdCardPicker.tsx). These are what it makes of Keystone's list of issued
// IDs, as the Alpha Premier ID Maker writes it.

const entry = (more: Record<string, unknown> = {}) => ({
  id: 'APG-2026-131', year: 2026, seq: 131, name: 'Gio A. Sy Jr.', title: 'IT / Marketing Associate', first: 'Gio', middle: 'A.', last: 'Sy', suffix: 'Jr.',
  role1: 'IT / Marketing', role2: 'Associate', issuedAt: '2026-12-22T02:00:00Z', replacement: false, kind: 'intern', by: 'u1', ...more,
});
const card = (id: string, first: string, last: string, issuedAt = '2026-12-22T02:00:00Z') =>
  idCardFrom(entry({ id, first, middle: '', last, suffix: '', issuedAt }))!;
const intern = (id: number, firstName: string, lastName: string, employeeId: string) => ({ id, firstName, lastName, fullName: `${firstName} ${lastName}`, employeeId });

describe('an entry of the list of issued IDs', () => {
  it('gives the name in its parts, the number, the role and when it was made', () => {
    expect(idCardFrom(entry())).toEqual({
      employeeId: 'APG-2026-131',
      name: { firstName: 'Gio', middleName: 'A.', lastName: 'Sy', suffix: 'Jr.' },
      role: 'IT / Marketing Associate',
      issuedAt: '2026-12-22T02:00:00Z',
    });
  });

  it('tidies capitals, and reads the name as printed when the card has no parts', () => {
    const typed = idCardFrom(entry({ first: 'MARIA CLARA', middle: '', last: 'DELA CRUZ', suffix: '', title: 'HR ASSOCIATE' }))!;
    expect(cardName(typed)).toBe('Maria Clara Dela Cruz');
    expect(typed.role).toBe('HR Associate');
    const printed = idCardFrom(entry({ first: undefined, middle: undefined, last: undefined, suffix: undefined, name: 'MARIA CLARA S. DELA CRUZ' }))!;
    expect(printed.name).toEqual({ firstName: 'Maria Clara', middleName: 'S.', lastName: 'Dela Cruz', suffix: '' });
  });

  it("is not an intern's card when it is an employee's, does not say, or has no number or name", () => {
    expect(idCardFrom(entry({ kind: 'employee' }))).toBeNull();
    expect(idCardFrom(entry({ kind: undefined }))).toBeNull();
    expect(idCardFrom(entry({ id: '' }))).toBeNull();
    expect(idCardFrom(entry({ first: '', last: '', name: '' }))).toBeNull();
    expect(idCardFrom({})).toBeNull();
  });

  it('says the day only when the card does', () => {
    expect(cardDay(card('APG-2026-131', 'Gio', 'Sy'))).toMatch(/^2026-12-2[12]$/);
    expect(cardDay(card('APG-2026-131', 'Gio', 'Sy', ''))).toBeNull();
  });
});

describe('the cards left to add', () => {
  it('are those whose number nobody in Onboard has, however it was typed, the newest first', () => {
    const { toAdd, withoutId } = cardsLeft(
      [card('APG-2026-130', 'Carla', 'Diaz', '2026-12-21T02:00:00Z'), card('APG-2026-132', 'Hana', 'Go'), card('APG-2026-108', 'Lea', 'Tan'), card('APG-2026-131', 'Gio', 'Sy')],
      [intern(1, 'Lea', 'Tan', 'apg 2026 108')],
    );
    expect(toAdd.map(cardName)).toEqual(['Hana Go', 'Gio Sy', 'Carla Diaz']);
    expect(withoutId).toEqual([]);
  });

  it('point at the record of someone here without their number, not a second record', () => {
    const here = intern(7, 'Gio', 'Sy', '');
    const { toAdd, withoutId } = cardsLeft([card('APG-2026-131', 'GIO', 'SY')], [here]);
    expect(toAdd).toEqual([]);
    expect(withoutId.map((row) => [row.card.employeeId, row.intern])).toEqual([['APG-2026-131', here]]);
  });

  it('offer the card when it could be anyone of two, or the name is taken by someone with another number', () => {
    const two = [intern(7, 'Gio', 'Sy', ''), intern(8, 'Gio', 'Sy', '')];
    expect(cardsLeft([card('APG-2026-131', 'Gio', 'Sy')], two).toAdd).toHaveLength(1);
    expect(cardsLeft([card('APG-2026-131', 'Gio', 'Sy')], [intern(7, 'Gio', 'Sy', 'APG-2025-009')]).toAdd).toHaveLength(1);
  });
});
