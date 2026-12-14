import { createRoot } from 'react-dom/client';
import '../progress/index.css';
import { firebaseBackend } from '../progress/services/firebaseBackend';
import { useBackend } from '../progress/services/sync';
import { Shell } from './Shell';

// The chooser and APG Daily Progress: the records in Keystone's Firebase, behind a Keystone account.
useBackend(firebaseBackend);

createRoot(document.getElementById('root')!).render(<Shell />);
