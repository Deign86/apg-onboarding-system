import './node/globals.ts';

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
