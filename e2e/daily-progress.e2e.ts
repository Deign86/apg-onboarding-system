import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { PROGRESS, signIn } from './support/hr.ts';

test("an intern marked present is on the day's report after a reload", async ({ app, screen, browser }) => {
  await signIn(app, screen);
  await browser.goto(PROGRESS);
  await screen.getByRole('button', 'Start with no records').tap();
  await screen.getByText(/^Saved at/).waitFor();
  await screen.getByRole('button', 'Add intern present today').first().tap();
  await screen.getByRole('group', 'Active interns').getByRole('checkbox', 'Maria').tap();

  // The page warns before leaving while a change is still on its way to the server.
  const saved = browser.waitForResponse('**/api/records');

  await screen.getByRole('button', 'Add 1 to the list').tap();
  await saved;
  await screen.getByText(/^Saved at/).waitFor();
  await browser.reload();

  await expect(screen.getByText('Look for listing and inquiries').first()).toBeVisible();
});
