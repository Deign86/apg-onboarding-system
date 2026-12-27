import type { E2EConfig } from 'e2e';
import { web } from '@e2e-dev/web';

// End-to-end tests of Onboard, Certify and Daily Progress in Chromium (npm run test:e2e), on the built screens and
// the real servers. Build first: npm run build. e2e/support/start.mjs starts the three together on made-up data in a
// temporary folder, never on data/. It uses their own ports, because the apps link to each other by them, so e2e
// refuses to run while a copy of the apps is already up.
//
// No model is configured, so tests use exact locators and assertions only.
//
// E2E_CDP_ENDPOINT (for example http://127.0.0.1:9222) attaches to a Chromium that is already running instead of
// launching one: useful where the browser download is blocked.
// The office's clock, for the tests themselves as for the pages (timezoneId below): they count days too, and on GitHub's
// computers it is still the day before until 8 in the morning.
process.env.TZ = 'Asia/Manila';

const cdpEndpoint = process.env.E2E_CDP_ENDPOINT;

export default {
  tests: ['e2e/**/*.e2e.ts'],
  // The tests change one shared set of records, so a second try would not start where the first did.
  retries: 0,
  targets: [
    {
      engine: web({
        timezoneId: 'Asia/Manila',
        connect: cdpEndpoint ? { cdpEndpoint: () => cdpEndpoint } : undefined,
      }),
      app: {
        url: 'http://localhost:4310',
        command: { executable: process.execPath, args: ['e2e/support/start.mjs'], log: '.e2e/logs/app.log' },
      },
    },
  ],
} satisfies E2EConfig;
