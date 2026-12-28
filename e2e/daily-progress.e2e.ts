import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { test, type Browser } from '@e2e-dev/web';
import { expect, type Screen } from 'e2e';
import { progressDoc } from './support/progress-doc.ts';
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

const DAY_MS = 24 * 60 * 60 * 1000;

/** The page's clock reads Saturday of last week. Answers that day, as the reports write it. */
async function onSaturday(browser: Browser): Promise<Date> {
  const offset = (6 - new Date().getDay() - 7) * DAY_MS;
  await browser.addInitScript((by: number) => {
    const RealDate = Date;
    globalThis.Date = class extends RealDate {
      constructor(...args: ConstructorParameters<typeof RealDate> | []) {
        super(...((args.length ? args : [RealDate.now() + by]) as ConstructorParameters<typeof RealDate>));
      }
      static now() {
        return RealDate.now() + by;
      }
    } as DateConstructor;
  }, offset);
  return new Date(Date.now() + offset);
}

const inWords = (date: Date) => date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

async function markPresent(screen: Screen, name: string) {
  await screen.getByRole('button', 'Add intern present today').first().tap();
  await screen.getByRole('group', 'Active interns').getByRole('checkbox', name).tap();
  await screen.getByRole('button', 'Add 1 to the list').tap();
  // The page stays on the intern it shows, when an earlier test has logged one on this day.
  await screen.getByRole('complementary', 'Present today').getByRole('button', new RegExp(`^${name} `)).tap();
  await screen.getByRole('region', `${name}'s tasks`).waitFor();
}

test("a Saturday's work is in the downloads and the school report, whose dates stay as chosen", async ({ app, screen, browser }) => {
  const saturday = await onSaturday(browser);
  const iso = `${saturday.getFullYear()}-${String(saturday.getMonth() + 1).padStart(2, '0')}-${String(saturday.getDate()).padStart(2, '0')}`;
  await signIn(app, screen);
  await browser.goto(PROGRESS);
  await markPresent(screen, 'Jose');

  await screen.getByRole('button', 'Download Report').tap();
  const download = screen.getByRole('dialog', 'Download progress report');
  await download.getByRole('button', 'Download PDF').tap();
  await expect(download.getByText(`Downloaded APG-Daily_Progress_Report-${iso}.pdf`)).toBeVisible();
  await download.getByRole('button', 'Office week').tap();
  await expect(download.getByRole('button', 'Download PDF')).toBeEnabled();
  await download.getByRole('button', 'Close').first().tap();

  await screen.getByRole('button', 'Weekly School Report').tap();
  const report = screen.getByRole('dialog', 'Weekly school report');
  await report.getByRole('combobox', 'Intern').fill('Jose');
  await report.getByRole('option', /JOSE/).tap();
  await expect(report.getByRole('cell', inWords(saturday))).toBeVisible();

  // From the week before; then another intern, which used to put the dates back.
  const earlier = new Date(saturday.getTime() - 12 * DAY_MS);
  const start = report.getByRole('button', /^Start/);
  await start.tap();
  if (earlier.getMonth() !== new Date(saturday.getTime() - 5 * DAY_MS).getMonth()) await report.getByRole('button', 'Previous month').tap();
  await report.getByRole('button', new RegExp(`, ${inWords(earlier)}`)).tap();
  await expect(report.getByRole('cell', inWords(earlier))).toBeVisible();
  await report.getByRole('combobox', 'Intern').fill('Maria');
  await report.getByRole('option', /MARIA/).tap();
  await expect(report.getByRole('cell', inWords(earlier))).toBeVisible();
});

test('Office week in the download window is the week of the day on screen, from the month too, and leaves the day as it was', async ({ app, screen, browser }) => {
  // May 1, 2027 is a Saturday: its week is listed under April.
  await browser.addInitScript(() => {
    const RealDate = Date;
    const by = new RealDate(2027, 4, 1, 10).getTime() - RealDate.now();
    globalThis.Date = class extends RealDate {
      constructor(...args: ConstructorParameters<typeof RealDate> | []) {
        super(...((args.length ? args : [RealDate.now() + by]) as ConstructorParameters<typeof RealDate>));
      }
      static now() {
        return RealDate.now() + by;
      }
    } as DateConstructor;
  });
  await signIn(app, screen);
  await browser.goto(PROGRESS);
  await markPresent(screen, 'Maria');
  await screen.getByRole('button', 'Download Report').tap();
  const download = screen.getByRole('dialog', 'Download progress report');
  const scope = (name: string) => download.getByRole('button', { name, exact: true }).tap();

  await expect(download.getByRole('button', /Saturday, May 1, 2027/)).toBeVisible();
  await scope('Office week');
  await expect(download.getByRole('button', /Apr 26–30, 2027/)).toBeVisible();
  await expect(download.getByText('April 26 – May 1, 2027')).toBeVisible();
  await scope('One day');
  await expect(download.getByRole('button', /Saturday, May 1, 2027/)).toBeVisible();
  await scope('Whole month');
  await scope('Office week');
  await expect(download.getByRole('button', /Apr 26–30, 2027/)).toBeVisible();
});

test('a removed task comes back with Undo, and stays after a reload', async ({ app, screen, browser }) => {
  await onSaturday(browser);
  await signIn(app, screen);
  await browser.goto(PROGRESS);
  await markPresent(screen, 'Carlo');
  const tasks = screen.getByRole('region', "Carlo's tasks");

  await tasks.getByRole('textbox', 'New task for Carlo').fill('Called the owner of Unit 5');
  await browser.keyboard.press('Enter');
  await tasks.getByRole('button', 'Remove the task Called the owner of Unit 5').tap();
  await expect(tasks.getByText('Called the owner of Unit 5')).toHaveCount(0);
  await screen.getByRole('button', 'Undo').tap();
  await expect(tasks.getByText('Called the owner of Unit 5')).toBeVisible();

  await tasks.getByRole('button', 'More for Carlo').tap();
  await screen.getByRole('menuitem', 'Remove from this day').tap();
  await screen.getByRole('button', 'Remove from day').tap();
  await expect(tasks).toHaveCount(0);
  await expect(screen.getByText('2 tasks removed')).toBeVisible();

  const saved = browser.waitForResponse('**/api/records');

  await screen.getByRole('button', 'Undo').tap();
  await expect(tasks.getByText('Called the owner of Unit 5')).toBeVisible();
  await expect(screen.getByRole('button', 'Undo')).toHaveCount(0);
  await saved;
  await screen.getByText(/^Saved at/).waitFor();
  await browser.reload();
  await expect(screen.getByRole('button', /Carlo/).first()).toBeVisible();
});

// Follows the test above, which logs Carlo's work.
test('a time and the ticks of a checklist stay as they were entered, whatever the status and after a reload', async ({ app, screen, browser }) => {
  await onSaturday(browser);
  await signIn(app, screen);
  await browser.goto(PROGRESS);
  const carlo = screen.getByRole('complementary', 'Present today').getByRole('button', /^Carlo /);
  await carlo.tap();
  const tasks = screen.getByRole('region', "Carlo's tasks");

  // The task every intern starts with, and the hours people write most.
  await tasks.getByRole('textbox', 'Time for Look for listing and inquiries').fill('9:00 AM - 5:00 PM');
  await browser.keyboard.press('Enter');
  // A line under the task's own becomes an item of its checklist.
  await tasks.getByRole('textbox', 'New task for Carlo').fill('Post the units\nMarketplace\nGroups\nPage');
  await browser.keyboard.press('Enter');

  const item = (name: string) => tasks.getByRole('checkbox', name);
  const mark = (status: string) => tasks.getByRole('group', 'Status').last().getByRole('button', status).tap();
  const oneTicked = async () => {
    await expect(item('Marketplace')).toBeChecked();
    await expect(item('Groups')).not.toBeChecked();
    await expect(item('Page')).not.toBeChecked();
  };
  await item('Marketplace').tap();
  await mark('Blocked');
  await oneTicked();
  await mark('In progress');
  await oneTicked();
  // Completed by mistake, then taken back.
  await mark('Completed');
  await expect(item('Page')).toBeChecked();
  const saved = browser.waitForResponse('**/api/records');
  await mark('In progress');
  await oneTicked();
  await saved;
  await screen.getByText(/^Saved at/).waitFor();
  await browser.reload();
  await carlo.tap();
  await oneTicked();
  await expect(tasks.getByRole('textbox', 'Time for Look for listing and inquiries')).toHaveValue('9:00 AM - 5:00 PM');
  // All of it can be read: cut off, it looked erased.
  expect(await browser.evaluate<boolean>(`(() => { const time = document.querySelector('.dpr-time'); return time.scrollWidth <= time.clientWidth; })()`)).toBe(true);
});

test('on a phone, the list of interns to add is on the screen', async ({ app, screen, browser }) => {
  await browser.setViewport({ width: 375, height: 812 });
  await signIn(app, screen);
  await browser.goto(PROGRESS);
  await screen.getByRole('button', 'Add intern present today').first().tap();
  await expect(screen.getByRole('group', 'Active interns')).toBeVisible();

  const { left, right, search } = await browser.evaluate<{ left: number; right: number; search: number }>(`(() => {
    const list = document.querySelector('.dpr-picker');
    const box = list.getBoundingClientRect();
    return { left: box.left, right: box.right, search: list.querySelector('.dpr-search').getBoundingClientRect().height };
  })()`);
  expect(left >= 0 && right <= 375).toBe(true);
  expect(search < 60).toBe(true);
});

test('without internet the page says so, and what is typed goes once it is back', async ({ app, screen, browser }) => {
  await signIn(app, screen);
  await browser.goto(PROGRESS);
  await screen.getByRole('button', 'Weekly School Report').waitFor();
  const internet = (on: boolean) =>
    browser.evaluate<boolean>(`(() => {
      Object.defineProperty(navigator, 'onLine', { value: ${on}, configurable: true });
      return window.dispatchEvent(new Event('${on ? 'online' : 'offline'}'));
    })()`);

  await browser.route('**/api/records', (route) => route.abort());
  await internet(false);
  await markPresent(screen, 'Juan');
  await expect(screen.getByText(/^Not saved: /)).toBeVisible();
  await expect(screen.getByText('No internet: your changes are kept here')).toBeVisible();

  await browser.unroute('**/api/records');
  await internet(true);
  await screen.getByText(/^Saved at/).waitFor();
  await browser.reload();
  await expect(screen.getByRole('complementary', 'Present today').getByRole('button', /^Juan /)).toBeVisible();
});

// No later test needs Carlo active.
test('an archived intern still has a school report and a turnover', async ({ app, screen, browser }) => {
  await onSaturday(browser);
  await signIn(app, screen);
  await browser.goto(PROGRESS);
  await screen.getByRole('button', 'Manage interns').tap();
  const manage = screen.getByRole('dialog', 'Manage interns');

  await manage.getByPlaceholder('Search an Emp. No. (APG-2026-104), name or role').fill('Carlo');
  await manage.getByRole('button', { name: 'Archive', exact: true }).tap();
  await screen.getByRole('button', 'Archive intern').tap();
  await manage.getByText(/^No intern matches/).waitFor();
  await manage.getByRole('button', 'Close').first().tap();

  for (const [button, title] of [['Weekly School Report', 'Weekly school report'], ['Intern Turnover', 'Intern turnover']] as const) {
    await screen.getByRole('button', button).tap();
    const paper = screen.getByRole('dialog', title);
    await paper.getByRole('combobox', 'Intern').fill('Carlo');
    await expect(paper.getByText(/^Past interns/)).toBeVisible();
    await paper.getByRole('option', /CARLO/).tap();
    const file = await browser.waitForDownload(() => paper.getByRole('button', 'Download PDF').tap());
    expect(file.suggestedFilename).toContain('CARLO');
    await paper.getByRole('button', 'Close').first().tap();
  }
});

test('the Google Doc comes in with its days and interns, and importing it again adds nothing twice', async ({ app, screen, browser }) => {
  const file = '.e2e/made-up-progress-report.docx';
  mkdirSync('.e2e', { recursive: true });
  writeFileSync(
    file,
    progressDoc([
      {
        date: 'March 2, 2026',
        rows: [
          { person: 'ANDREA', task: 'Listed the made-up warehouse', time: '2 Listings, 1 Inquiry', status: 'Completed' },
          { person: 'PATRICIA', task: 'Filed the made-up receipts', time: '9:00 AM', status: 'In progress' },
        ],
      },
      { date: 'March 3, 2026', rows: [{ person: 'ANDREA', task: 'Called the made-up tenant', time: '', status: 'Completed' }] },
    ]),
  );
  await signIn(app, screen);
  await browser.goto(PROGRESS);
  const choose = async () => {
    await screen.getByRole('button', 'Import Google Doc').tap();
    await screen.getByRole('button', 'Choose the Word file').setInputFiles(file);
  };
  const added = () => {
    const tasks = ['Listed the made-up warehouse', 'Filed the made-up receipts', 'Called the made-up tenant'];
    return Promise.all(tasks.map((task) => expect(screen.getByText(task)).toHaveCount(1)));
  };

  await choose();
  await expect(screen.getByText('Mar 2 – Mar 3, 2026')).toBeVisible();
  const saved = browser.waitForResponse('**/api/records');
  await screen.getByRole('button', 'Import 3 tasks').tap();
  await expect(screen.getByText('Added 3 tasks for 2 days.')).toBeVisible();
  await screen.getByRole('button', 'Show March 2026').tap();
  await added();
  await saved;
  await screen.getByText(/^Saved at/).waitFor();
  await browser.reload();

  await choose();
  await expect(screen.getByText(/^3 person-days already have tasks in the app/)).toBeVisible();
  await expect(screen.getByRole('button', 'Import 0 tasks')).toBeDisabled();
});

test('one tab of the Google Doc with the wrong date is put between its neighbours, whose dates stay', async ({ app, screen, browser }) => {
  const file = '.e2e/made-up-wrong-date.docx';
  mkdirSync('.e2e', { recursive: true });
  const work = (task: string) => [{ person: 'ANDREA', task, time: '', status: 'Completed' }];
  writeFileSync(
    file,
    progressDoc([
      { date: 'April 6, 2026', rows: work('Made-up Monday work') },
      { date: 'April 9, 2026', rows: work('Made-up Tuesday work') },
      { date: 'April 8, 2026', rows: work('Made-up Wednesday work') },
      { date: 'April 9, 2026', rows: work('Made-up Thursday work') },
    ]),
  );
  await signIn(app, screen);
  await browser.goto(PROGRESS);
  await screen.getByRole('button', 'Import Google Doc').tap();
  await screen.getByRole('button', 'Choose the Word file').setInputFiles(file);

  await expect(screen.getByText('Dates to check (1)')).toBeVisible();
  await expect(screen.getByLabel('Date for tab 2')).toHaveValue('2026-04-07');
  await expect(screen.getByText('Apr 6 – Apr 9, 2026')).toBeVisible();
  await expect(screen.getByRole('button', 'Import 4 tasks')).toBeEnabled();

  // Given the day of another tab, both are listed, so either date can be put right.
  await expect(screen.getByLabel('Date for tab 1')).toHaveCount(0);
  await screen.getByLabel('Date for tab 2').fill('2026-04-06');
  await screen.getByLabel('Date for tab 1').fill('2026-04-03');
  await expect(screen.getByText('Apr 3 – Apr 9, 2026')).toBeVisible();
});

test('importing the Google Doc fills in the day of an intern who was only marked present', async ({ app, screen, browser }) => {
  const saturday = await onSaturday(browser);
  const file = '.e2e/made-up-present-only.docx';
  mkdirSync('.e2e', { recursive: true });
  const row = (task: string, time: string) => ({ person: 'MARIA', task, time, status: 'Completed' });
  writeFileSync(
    file,
    progressDoc([{ date: inWords(saturday), rows: [row('Look for listing and inquiries', '2 listings'), row('Sorted the made-up keys', '')] }]),
  );
  await signIn(app, screen);
  await browser.goto(PROGRESS);
  await markPresent(screen, 'Maria');
  await screen.getByRole('button', 'Import Google Doc').tap();
  await screen.getByRole('button', 'Choose the Word file').setInputFiles(file);
  await screen.getByRole('button', 'Import 2 tasks').tap();
  await screen.getByText('Added 2 tasks for 1 day.').waitFor();
  await screen.getByRole('button', 'Close').first().tap();

  const tasks = screen.getByRole('region', "Maria's tasks");
  await expect(tasks.getByText('Sorted the made-up keys')).toBeVisible();
  await expect(tasks.getByRole('textbox', 'Time for Look for listing and inquiries')).toHaveCount(1);
});
