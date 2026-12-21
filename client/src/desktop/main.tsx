import './node/globals.ts';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { applySavedTheme, subscribeTheme, themeChoice } from '../theme.ts';

// The theme chosen in any system's Settings, for every screen of the app: the chooser, the sign-in and each system.
applySavedTheme();

// The window's own title bar follows it too: light or dark as chosen, or the computer's setting for Match computer.
if (isTauri()) {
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
 * (Shell.tsx). Tauri answers this page for any address it does not have, so a reload stays where it was.
 */
const path = window.location.pathname;
const under = (prefix: string) => path === prefix || path.startsWith(`${prefix}/`);
if (under('/onboard')) void import('./onboard/main.tsx');
else if (under('/certify')) void import('./certify/main.tsx');
else void import('./home.tsx');
