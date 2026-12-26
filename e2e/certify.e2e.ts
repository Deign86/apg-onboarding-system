import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { CERTIFY, signIn } from './support/hr.ts';

test('a Certificate of Completion fills in from Onboard, and can be issued only once the Google reviews are cleared', async ({ app, screen, browser }) => {
  await signIn(app, screen);
  await browser.goto(CERTIFY);
  await screen.getByRole('button', /^Certificate of Completion/).tap();

  const dialog = screen.getByRole('dialog', 'Certificate of Completion');

  await dialog.getByRole('checkbox', /^Juan S\. Dela Cruz/).tap();
  await dialog.getByRole('button', 'Open in editor').tap();

  const certificate = screen.getByRole('img', 'Certificate of Completion for Juan S. Dela Cruz');

  await expect(certificate).toContainText('486');
  await expect(certificate).toContainText('BS Information Technology');
  await expect(screen.getByRole('button', 'Issue certificate')).toBeDisabled();
  await expect(screen.getByText(/Google reviews not verified yet \(0 of 2\)/)).toBeVisible();
});
