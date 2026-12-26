import { type ComponentType, type ReactNode, StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { GatePanel } from '../components/Gate.tsx';
import { Opening } from '../components/Opening.tsx';
import { CLOSED, opensOnboard } from '../access.ts';
import { appUrl } from '../apps.ts';
import { applySavedTextSize } from '../components/ui.tsx';
import { insideKeystone, useDesktopPlace } from '../place.ts';
import { RouterProvider } from '../router.tsx';
import { applySavedTheme } from '../theme.ts';
import { ToastProvider } from '../toasts.tsx';
import '../styles.css';
import { signedIn } from './cloud.ts';
import { type SystemKey, answerRequestsInThePage, setOpenSystem, system } from './systems.ts';

const NAMES: Record<SystemKey, string> = { onboard: 'Onboard', certify: 'Certify' };

/** For a member whose role opens neither Onboard nor Certify (access.ts). */
function Closed({ system }: { system: SystemKey }) {
  return (
    <GatePanel kicker={NAMES[system]} title="This isn’t open to your account" sub={CLOSED[system]}>
      <div className="gate-actions">
        <a className="gate-button" href={appUrl('progress', '/')}>
          Open Daily Progress
        </a>
        <a className="gate-button is-plain" href="/">
          {insideKeystone() ? 'Back to Keystone' : 'Choose a system'}
        </a>
      </div>
    </GatePanel>
  );
}

/**
 * APG Onboard or APG Certify on Keystone's records: its own screens, its server in the page (systems.ts). Nobody signed
 * in goes back to the first page to sign in.
 */
function OnRecords({ system: key, App }: { system: SystemKey; App: ComponentType }) {
  const [who, setWho] = useState<'checking' | 'in' | 'closed'>('checking');
  useEffect(() => {
    signedIn().then(
      (answer) => {
        if (!answer.user) return window.location.assign('/');
        // Starts loading the records now; the screens' first requests wait for them.
        if (opensOnboard()) void system(key).catch(() => undefined);
        setWho(opensOnboard() ? 'in' : 'closed');
      },
      () => window.location.assign('/'),
    );
  }, [key]);
  // Says which system is opening while the sign-in is checked (the screens then say it themselves).
  if (who === 'checking') return <Opening system={key} title={NAMES[key]} message="Checking your sign-in…" />;
  if (who === 'closed') return <Closed system={key} />;
  return (
    <StrictMode>
      <RouterProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </RouterProvider>
    </StrictMode>
  );
}

/** The system's page, for whoever shows it: a page of its own (`openSystem`), or the one all three share (stage.tsx). */
export const systemPage = (key: SystemKey, App: ComponentType): ReactNode => <OnRecords system={key} App={App} />;

/** Opens the system as the page itself, at /<system>. */
export function openSystem(key: SystemKey, page: ReactNode): void {
  useDesktopPlace(`/${key}`);
  setOpenSystem(key);
  createRoot(document.getElementById('root')!).render(page);
}

answerRequestsInThePage();
applySavedTheme();
applySavedTextSize();
