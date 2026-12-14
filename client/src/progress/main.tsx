import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ProgressGate } from './components/ProgressGate';
import './index.css';
import { serverBackend } from './services/serverBackend';
import { useBackend } from './services/sync';

// The web version: the records on the office server, behind APG Onboard's HR sign-in.
useBackend(serverBackend);

createRoot(document.getElementById('root')!).render(
  <ProgressGate>
    <App />
  </ProgressGate>
);
