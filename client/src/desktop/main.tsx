import './node/globals.ts';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { insideKeystone, ROOT } from '../place.ts';
import { applySavedTheme, subscribeTheme, themeChoice } from '../theme.ts';

// The theme chosen in any system's Settings, for every screen of the app: the chooser, the sign-in and each system.
applySavedTheme();

// The window's own title bar follows it too: light or dark as chosen, or the computer's setting for Match computer.
if (isTauri() && !insideKeystone()) {
  const appWindow = getCurrentWindow();
  const titleBar = () => {
    const choice = themeChoice();
    appWindow.setTheme(choice === 'system' ? null : choice).catch(() => {
      // An older app without the permission keeps the computer's title bar.
    });
  };
  titleBar();
  subscribeTheme(titleBar);
}

/**
 * The desktop app's one page. Each system opens at its own address, and each address loads only its own screens and
 * styles: APG Onboard at /onboard, APG Certify at /certify, and the chooser and APG Daily Progress everywhere else
 * (Shell.tsx). Inside Keystone the page stays when another system is opened (stage.tsx). Tauri answers this page for any address it does not have, so a reload stays where it was.
 */
// Inside Keystone a page is asked for as `?at=/onboard/interns/3`: Keystone's own page answers any address it does not
// have, so only this one is sure to open (docs/DESKTOP.md). The address then reads as the page it is.
const at = insideKeystone() ? new URLSearchParams(window.location.search).get('at') : null;
if (at?.startsWith('/') && !at.startsWith('//')) window.history.replaceState(null, '', ROOT + at);

const path = window.location.pathname.slice(ROOT.length) || '/';
const under = (prefix: string) => path === prefix || path.startsWith(`${prefix}/`);
if (insideKeystone()) {
  // First of all that listen for this, or it would come too late to quiet them: signed out, no form may hold the page.
  window.addEventListener('beforeunload', (event) => {
    if (document.documentElement.dataset.leaving) event.stopImmediatePropagation();
  });
  // Kept by the browser for its Back button, a page somebody signed out of opens afresh instead.
  window.addEventListener('pageshow', (event) => {
    if (event.persisted && document.documentElement.dataset.leaving) window.location.reload();
  });
  void import('./keystoneSession.ts').then((m) => m.keepKeystoneSession());
  // The three systems share the page, so moving between them opens nothing again.
  void import('./stage.tsx').then((m) => m.openStage());
} else if (under('/onboard')) void import('./onboard/main.tsx').then((m) => m.open());
else if (under('/certify')) void import('./certify/main.tsx').then((m) => m.open());
else void import('./home.tsx');
