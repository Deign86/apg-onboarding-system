import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { applySavedTextSize } from '../components/ui.tsx';
import { SubmitPage } from '../pages/Submit.tsx';
import { answerInThePage } from '../place.ts';
import { RouterProvider } from '../router.tsx';
import { ToastProvider, useToast } from '../toasts.tsx';
import '../styles.css';
import { SignIn } from './SignIn.tsx';
import { REFUSED_EVENT, answerLinkRequests } from './backend.ts';

// The intern link page, on Keystone's Firebase Hosting: an intern's private link (/submit/<token>) opens Onboard's own
// submit screens once the intern has signed in with their email address (SignIn.tsx), answered from the link's
// documents in Keystone's Firebase (backend.ts). Nothing else is here.
answerInThePage();
answerLinkRequests();
applySavedTextSize();

/** Says what HR's app could not take in (a request refused after the page had shown it). */
function Refusals() {
  const toast = useToast();
  useEffect(() => {
    const show = (event: Event) => toast(`HR's app could not take in something you sent: ${String((event as CustomEvent).detail)}`, 'error');
    window.addEventListener(REFUSED_EVENT, show);
    return () => window.removeEventListener(REFUSED_EVENT, show);
  }, [toast]);
  return null;
}

function NoLink() {
  return (
    <main className="submit-shell" style={{ padding: 24 }}>
      <h1>Intern onboarding · Alpha Premier</h1>
      <p>Open the link APG HR sent you. Each intern has their own.</p>
    </main>
  );
}

const token = /^\/submit\/([A-Za-z0-9_-]{20,64})\/?$/.exec(window.location.pathname)?.[1];

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider>
      <ToastProvider>
        <Refusals />
        {token ? (
          <SignIn token={token}>
            <SubmitPage token={token} />
          </SignIn>
        ) : (
          <NoLink />
        )}
      </ToastProvider>
    </RouterProvider>
  </StrictMode>,
);
