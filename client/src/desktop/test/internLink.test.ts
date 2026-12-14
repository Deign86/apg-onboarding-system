import { describe, expect, it } from 'vitest';
import type { SubmissionView } from '@apg/shared';
import { expectedView, inboxRoute, linkEmail, methodOf } from '../../internLink.ts';

const TOKEN = 'UWsijRrMciIPmAjXj0OiZC68qxWrMDDm';

const view = (): SubmissionView => ({
  firstName: 'Juan',
  companyName: 'Alpha Premier',
  expiresAt: '2026-12-28T15:59:59.999Z',
  submittedAt: null,
  changedSinceSubmit: false,
  // SAFETY: the profile fields this test reads; the rest are not looked at.
  profile: { phone: '', email: '' } as SubmissionView['profile'],
  internship: { requiredHours: 0, startDate: null, workDays: ['mon', 'tue', 'wed', 'thu', 'fri'], pending: [] },
  requirements: [{ key: 'medical_certificate', submitted: false, variant: null, fileName: null, uploadedAt: null, later: false }],
  reviews: null,
});

describe("an intern link's requests", () => {
  it("are only Onboard's six submit routes, for that link's own token", () => {
    expect(inboxRoute(TOKEN, 'PATCH', `/submit/${TOKEN}/profile`)).toEqual({ kind: 'profile', method: 'PATCH', part: null });
    expect(inboxRoute(TOKEN, 'PUT', `/submit/${TOKEN}/requirements/medical_certificate/file`)).toEqual({ kind: 'file', method: 'PUT', part: 'medical_certificate' });
    expect(inboxRoute(TOKEN, 'POST', `/submit/${TOKEN}/submit`)?.kind).toBe('submit');
    // Another link's token, the wrong method, a route outside the submit screens, a token that is not one.
    expect(inboxRoute(TOKEN, 'PATCH', '/submit/someone-elses-link-token/profile')).toBeNull();
    expect(inboxRoute(TOKEN, 'DELETE', `/submit/${TOKEN}/profile`)).toBeNull();
    expect(inboxRoute(TOKEN, 'POST', `/submit/${TOKEN}/../../interns`)).toBeNull();
    expect(inboxRoute('short', 'PATCH', '/submit/short/profile')).toBeNull();
    expect(methodOf('review')).toBe('PUT');
  });

  it('show on the page as Onboard would make them, until HR takes them in', () => {
    const now = '2026-12-14T09:45:00.000Z';
    const details = expectedView(view(), { kind: 'profile', part: null, body: { phone: '09171234567', requiredHours: '486', startDate: '2027-01-04' }, fileNames: [] }, now);
    expect(details.profile.phone).toBe('09171234567');
    expect(details.internship).toMatchObject({ requiredHours: 486, startDate: '2027-01-04', pending: ['requiredHours', 'startDate'] });

    const sent = expectedView(details, { kind: 'file', part: 'medical_certificate', body: {}, fileNames: ['medical.pdf'] }, now);
    expect(sent.requirements[0]).toMatchObject({ submitted: true, fileName: 'medical.pdf', uploadedAt: now, later: false });

    const submitted = expectedView(sent, { kind: 'submit', part: null, body: {}, fileNames: [] }, now);
    expect(submitted.submittedAt).toBe(now);
    expect(expectedView(submitted, { kind: 'later', part: 'medical_certificate', body: { later: true }, fileNames: [] }, now).changedSinceSubmit).toBe(true);
    // The view it started from is left as it was.
    expect(view().requirements[0].submitted).toBe(false);
    expect(details.requirements[0].submitted).toBe(false);
  });

  it("sign in with the address on the intern's record, as Keystone's rules compare it", () => {
    expect(linkEmail('  Juan.DelaCruz@Example.com ')).toBe('juan.delacruz@example.com');
    // No address, or one no sign-in link could reach: no link is published.
    expect(linkEmail('')).toBeNull();
    expect(linkEmail(null)).toBeNull();
    expect(linkEmail('juan delacruz@example.com')).toBeNull();
    expect(linkEmail('juan@example')).toBeNull();
    expect(linkEmail(`${'a'.repeat(250)}@example.com`)).toBeNull();
  });
});
