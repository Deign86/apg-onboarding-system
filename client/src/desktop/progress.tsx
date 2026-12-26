import '../progress/index.css';
import App from '../progress/App.tsx';
import { ProgressGate } from '../progress/components/ProgressGate';
import { firebaseBackend } from '../progress/services/firebaseBackend';
import { start, useBackend } from '../progress/services/sync';

// APG Daily Progress for the page the three systems share (stage.tsx): the records in Keystone's Firebase.
useBackend(firebaseBackend);

export const page = (
  <ProgressGate>
    <App />
  </ProgressGate>
);

/** Opens the records before the screen is. */
export const warm = start;
