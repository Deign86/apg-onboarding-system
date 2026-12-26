import { beforeEach, describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { CERTIFY, signIn } from './support/hr.ts';

test('a wrong password is refused', async ({ app, screen }) => {
  await app.open('/');
  await screen.getByLabel('Work email').fill('hr.demo@example.test');
  await screen.getByLabel('Password').fill('not-the-password');
  await screen.getByRole('button', 'Sign in').tap();

  await expect(screen.getByRole('alert')).toBeVisible();
  await expect(screen.getByRole('heading', 'HR sign in')).toBeVisible();
});

test("an intern's record does not open signed out", async ({ app, screen }) => {
  await app.open('/interns/2');

  await expect(screen.getByRole('heading', 'HR sign in')).toBeVisible();
  await expect(screen.getByText(/Bautista/)).toHaveCount(0);
  expect((await fetch(`${app.baseUrl}/api/interns`)).status).toBe(401);
});

test('a made-up intern link says it no longer works', async ({ app, screen }) => {
  await app.open('/submit/not-a-real-link-000000000000000');

  await expect(screen.getByRole('heading', 'This link no longer works')).toBeVisible();
});

describe('signed in', () => {
  beforeEach(({ app, screen }) => signIn(app, screen));

  test('ticking a physical copy moves the checklist on, and it stays after a reload', async ({ app, screen, browser }) => {
    await app.open('/interns/2');
    await expect(screen.getByRole('img', '2 of 5 requirements complete')).toBeVisible();
    await screen.getByRole('checkbox', 'CV or Résumé: physical copy received').tap();
    await screen.getByRole('img', '3 of 5 requirements complete').waitFor();
    await browser.reload();

    await expect(screen.getByRole('img', '3 of 5 requirements complete')).toBeVisible();
    await expect(screen.getByRole('checkbox', 'CV or Résumé: physical copy received')).toBeChecked();
  });

  test('a scan that is not really a PDF is refused; a real one is stored', async ({ app, screen, browser }) => {
    const card = screen.getByRole('article', 'Recommendation or Endorsement Letter');
    const upload = card.getByRole('button', /^Upload the scanned copy/);

    await app.open('/interns/2');
    await upload.setInputFiles('e2e/support/not-a-scan.pdf');
    await expect(screen.getByText('This item accepts PDF, JPG or PNG files only.')).toBeVisible();
    await expect(card.getByText('Not submitted')).toBeVisible();

    await upload.setInputFiles('e2e/support/sample-scan.pdf');
    await card.getByRole('button', /^Preview /).waitFor();
    await browser.reload();

    await expect(card.getByRole('button', /^Preview /)).toBeVisible();
    await expect(card.getByText('Physical copy pending')).toBeVisible();
  });

  test('an intern added in Onboard is on its list and in Certify', async ({ app, screen, browser }) => {
    await app.open('/');
    await screen.getByRole('button', 'Add intern').tap();

    const form = screen.getByRole('dialog', 'Add intern');

    await form.getByLabel('First name').fill('Nadia');
    await form.getByLabel('Last name').fill('Newcomer');
    await form.getByLabel('Email').fill('nadia.newcomer@example.test');
    await form.getByRole('button', 'Add intern').tap();
    await screen.getByRole('heading', 'Nadia Newcomer').waitFor();

    await app.open('/');
    await screen.getByRole('searchbox', 'Search interns').fill('Newcomer');
    await expect(screen.getByRole('link', /Nadia Newcomer/)).toBeVisible();

    await browser.goto(CERTIFY);
    await screen.getByRole('button', /^Certificate of Completion/).tap();
    await expect(screen.getByRole('checkbox', /^Nadia Newcomer/)).toBeVisible();
  });
});
