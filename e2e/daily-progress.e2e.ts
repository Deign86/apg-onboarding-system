import { readFileSync } from 'node:fs';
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

// Follows the test above, which starts the records.
test('the progress report, the school report and the turnover download as PDF and Word', async ({ app, screen, browser }) => {
  // The page's clock reads Wednesday of last week: the reports cover weekdays only, whatever day the test runs on.
  await browser.addInitScript(() => {
    const RealDate = Date;
    const offset = (3 - new RealDate().getDay() - 7) * 24 * 60 * 60 * 1000;
    globalThis.Date = class extends RealDate {
      constructor(...args: ConstructorParameters<typeof RealDate> | []) {
        super(...((args.length ? args : [RealDate.now() + offset]) as ConstructorParameters<typeof RealDate>));
      }
      static now() {
        return RealDate.now() + offset;
      }
    } as DateConstructor;
  });
  await signIn(app, screen);
  await browser.goto(PROGRESS);
  await screen.getByRole('button', 'Add intern present today').first().tap();
  await screen.getByRole('group', 'Active interns').getByRole('checkbox', 'Maria').tap();
  await screen.getByRole('button', 'Add 1 to the list').tap();
  await screen.getByText('Look for listing and inquiries').first().waitFor();

  /** Presses a download button and reads what kind of file came: a PDF starts with %PDF, a Word file with PK. */
  const download = async (button: string) => {
    const file = await browser.waitForDownload(() => screen.getByRole('button', button).tap());
    return `${file.suggestedFilename.split('.').at(-1)} ${readFileSync(file.absolutePath).toString('latin1', 0, 4).replace(/[^%\w]/g, '')}`;
  };

  await screen.getByRole('button', 'Download Report').tap();
  expect(await download('Download PDF')).toBe('pdf %PDF');
  await screen.getByText(/^Downloaded APG-Daily_Progress_Report-.*\.pdf$/).waitFor();
  expect(await download('Download Word')).toBe('docx PK');
  await screen.getByText(/^Downloaded APG-Daily_Progress_Report-.*\.docx$/).waitFor();

  // The button pressed is off while the file is made, so it loses the focus: the keys still belong to the pop-up.
  const report = screen.getByRole('dialog', 'Download progress report');
  await browser.keyboard.press('Tab');
  await expect(report.getByRole('button', 'Close').first()).toBeFocused();
  expect(await download('Download PDF')).toBe('pdf %PDF');
  await screen.getByText(/^Downloaded APG-Daily_Progress_Report-.*\.pdf$/).waitFor();
  await browser.keyboard.press('Escape');
  await expect(report).toHaveCount(0);

  await screen.getByRole('button', 'Weekly School Report').tap();
  expect(await download('Download PDF')).toBe('pdf %PDF');
  expect(await download('Download Word')).toBe('docx PK');
  await screen.getByRole('button', 'Close').first().tap();

  await screen.getByRole('button', 'Intern Turnover').tap();
  expect(await download('Download PDF')).toBe('pdf %PDF');
  expect(await download('Download Word')).toBe('docx PK');
});
