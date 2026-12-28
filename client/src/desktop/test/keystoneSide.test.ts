import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_SIGNATORIES } from '@apg/shared';
import { takeKeystoneSignatories, withKeystone } from '../../../../certify/src/keystoneSignatories.ts';
import { mayBeTicked, opensOnboard, setRole } from '../../access.ts';
import { excusedFrom, excusedOn } from '../../excused.ts';
import { sharedRoster } from '../../progress/services/roster.ts';
import { signatoriesIn } from '../certify/keystone.ts';

describe('who opens Onboard and Certify', () => {
  it('is the CEO, staff, HR, IT and HR interns, and nobody whose role is another or not set', () => {
    const opens = (role: string) => (setRole(role), opensOnboard());
    expect(['owner', 'staff', 'hr', 'hr-intern', 'it-intern'].map(opens)).toEqual([true, true, true, true, true]);
    expect(['marketing', 'intern', 'accounting-intern', 'marketing-intern', 'finance-intern', ''].map(opens)).toEqual([false, false, false, false, false, false]);
  });

  it('is whoever Keystone’s Roles screen ticked Onboard or Certify for, once a role is ticked', () => {
    const opens = (role: string, ticked: string[]) => (setRole(role, ticked), opensOnboard());
    expect(opens('marketing', ['directory', 'onboard'])).toBe(true);
    expect(opens('marketing', ['certify'])).toBe(true);
    expect(opens('hr', ['directory'])).toBe(false);
    // Nobody locks out the CEO, IT or staff.
    expect(['owner', 'staff', 'it-intern'].map((role) => opens(role, []))).toEqual([true, true, true]);
    expect(['hr', 'owner', 'it-intern', ''].map(mayBeTicked)).toEqual([true, false, false, false]);
  });
});

describe('the days HR excused', () => {
  const members = new Map([['uid-carlo', 'APG-2026-105']]);
  const entry = (over = {}) => excusedFrom({ no: 'EL-2026-0001', names: ['Carlo M. Peñaflor'], uids: ['uid-carlo'], from: '2026-12-22', to: '2026-12-23', ...over }, members)!;
  const carlo = { employeeId: 'APG-2026-105', fullName: 'Carlo Peñaflor' };

  it('are the intern’s by the ID card their account names, or by their whole name', () => {
    expect(excusedOn([entry()], carlo, '2026-12-22')?.no).toBe('EL-2026-0001');
    expect(excusedOn([entry({ names: ['someone else'] })], carlo, '2026-12-23')).not.toBeNull();
    expect(excusedOn([entry({ uids: [] })], { ...carlo, employeeId: '' }, '2026-12-22')).not.toBeNull();
    expect(excusedOn([entry({ uids: [], names: ['CARLO PENAFLOR'] })], carlo, '2026-12-22')).not.toBeNull();
  });

  it('are nobody else’s, and no other day', () => {
    expect(excusedOn([entry()], carlo, '2026-12-24')).toBeNull();
    expect(excusedOn([entry()], carlo, '2026-12-21')).toBeNull();
    expect(excusedOn([entry()], { employeeId: 'APG-2026-106', fullName: 'Carlo Reyes' }, '2026-12-22')).toBeNull();
    // A first name alone could be anyone's.
    expect(excusedOn([entry({ names: ['Carlo'], uids: [] })], { fullName: 'Carlo' }, '2026-12-22')).toBeNull();
  });

  it('read nothing but who and when, and pass over what is not an entry', () => {
    expect(JSON.stringify(entry({ reason: 'dengue', category: 'Medical' }))).not.toMatch(/dengue|Medical/);
    expect(excusedFrom({ no: 'EL-2026-0002', from: 'tomorrow', to: '2026-12-23' }, members)).toBeNull();
  });
});

describe('the roster Onboard shares', () => {
  it('counts an intern whose last day has passed since as finished', () => {
    const row = { employeeId: 'APG-2026-101', fullName: 'Juan Dela Cruz', department: 'IT', status: 'Active', lastDay: '2026-12-22' };
    expect(sharedRoster([row], '2026-12-22')[0].status).toBe('Active');
    expect(sharedRoster([row], '2026-12-23')[0].status).toBe('Completed');
    expect(sharedRoster([{ ...row, lastDay: null }, null, 'x'], '2026-12-23')).toEqual([{ employeeId: 'APG-2026-101', fullName: 'Juan Dela Cruz', department: 'IT', status: 'Active' }]);
  });
});

describe('the signatories Keystone names', () => {
  afterEach(() => takeKeystoneSignatories([]));
  const details = JSON.stringify({
    certificates: [{ key: 'president', name: 'MR. RAMON D.  VILLAREAL', title: 'President/CEO' }, { key: 'it_admin', name: '', title: 'x' }],
    signatures: { 'RAMON D. VILLAREAL': 'data:image/png;base64,AAAA' },
  });

  it('come with the signature kept under their name, titles before it or not', () => {
    expect(signatoriesIn(details, () => -7)).toEqual([{ key: 'president', name: 'MR. RAMON D.  VILLAREAL', role: 'President/CEO', signatureId: -7 }]);
    expect(signatoriesIn('not json', () => -7)).toEqual([]);
  });

  it('take the place of Certify’s own, and only where Keystone names one', () => {
    takeKeystoneSignatories(signatoriesIn(details, () => -7));
    const list = withKeystone(DEFAULT_SIGNATORIES);
    expect(list.find((item) => item.key === 'president')).toMatchObject({ role: 'President/CEO', signatureId: -7, fromKeystone: true });
    expect(list.filter((item) => item.key !== 'president')).toEqual(DEFAULT_SIGNATORIES.filter((item) => item.key !== 'president'));
  });
});
