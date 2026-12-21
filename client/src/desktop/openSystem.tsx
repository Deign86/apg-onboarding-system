import { type ComponentType, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Splash } from '../components/Splash.tsx';
import { applySavedTextSize } from '../components/ui.tsx';
import { useDesktopPlace } from '../place.ts';
import { RouterProvider } from '../router.tsx';
import { applySavedTheme } from '../theme.ts';
import { ToastProvider } from '../toasts.tsx';
import '../styles.css';
import { signedIn } from './cloud.ts';
import { type SystemKey, answerRequestsInThePage, system } from './systems.ts';

/**
 * Opens APG Onboard or APG Certify in the desktop app: its own screens at /<system>, its server in the page
 * (systems.ts), its records in Keystone's Firebase. Nobody signed in goes back to the first page to sign in.
 */
export function openSystem(key: SystemKey, App: ComponentType): void {
  useDesktopPlace(`/${key}`);
  answerRequestsInThePage(key);
  applySavedTheme();
  applySavedTextSize();

  const root = createRoot(document.getElementById('root')!);
  // The loading screen says which system is opening while the sign-in is checked (the screens then say it themselves).
  root.render(<Splash title={key === 'onboard' ? 'Onboard' : 'Certify'} message="Checking your sign-in…" />);
  signedIn().then(
    (answer) => {
      if (!answer.user) return window.location.assign('/');
      // Starts loading the records now; the screens' first requests wait for them.
      void system(key).catch(() => undefined);
      root.render(
        <StrictMode>
          <RouterProvider>
            <ToastProvider>
              <App />
            </ToastProvider>
          </RouterProvider>
        </StrictMode>,
      );
    },
    () => window.location.assign('/'),
  );
}
