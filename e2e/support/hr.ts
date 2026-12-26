import type { App, Screen } from 'e2e';
import { DEMO_EMAIL, DEMO_PASSWORD } from '../../server/src/demo.ts';

/** The other two apps. Onboard is the config's own address, so its pages are opened by path. */
export const CERTIFY = 'http://localhost:4320';
export const PROGRESS = 'http://localhost:4330';

/** Signs in on Onboard with the made-up HR account that the seed adds. One sign-in opens all three apps. */
export async function signIn(app: App, screen: Screen): Promise<void> {
  await app.open('/');
  await screen.getByLabel('Work email').fill(DEMO_EMAIL);
  await screen.getByLabel('Password').fill(DEMO_PASSWORD);
  await screen.getByRole('button', 'Sign in').tap();
  await screen.getByRole('heading', 'Choose a system').waitFor();
}
