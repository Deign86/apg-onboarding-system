import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { signIn } from './support/hr.ts';

test("an intern's own link opens without a sign-in, and shows no stored file", async ({ app, screen, browser }) => {
  await signIn(app, screen);
  await app.open('/interns/2');
  await screen.getByRole('button', 'Intern link').tap();

  const link = await screen.getByRole('dialog', 'Intern link').getByLabel('Or send just the link').inputValue();

  await browser.clearCookies();
  await browser.goto(link);

  await expect(screen.getByRole('heading', { level: 1 })).toContainText('Maria');
  await expect(screen.getByRole('button', /^Preview /)).toHaveCount(0);
});
