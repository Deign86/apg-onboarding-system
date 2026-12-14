import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ProgressGate } from './components/ProgressGate';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <ProgressGate>
    <App />
  </ProgressGate>
);
