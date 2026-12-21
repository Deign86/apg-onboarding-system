import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ProgressGate } from './components/ProgressGate';
import './index.css';
import { serverBackend } from './services/serverBackend';
import { useBackend } from './services/sync';
import { applySavedTheme } from '../theme';

// The theme chosen in Settings on this computer, shared with APG Onboard and APG Certify.
applySavedTheme();

// The web version: the records on the office server, behind APG Onboard's HR sign-in.
useBackend(serverBackend);

createRoot(document.getElementById('root')!).render(
  <ProgressGate>
    <App />
  </ProgressGate>
);
