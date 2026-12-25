import { ChevronLeft } from 'lucide-react';
import { opensOnboard } from '../access.ts';
import { type AppKey, appUrl } from '../apps.ts';
import { insideKeystone } from '../place.ts';
import './keystoneBar.css';

/** Inside Keystone, the way back to it, before each system's own name. Nothing anywhere else. */
export function BackToKeystone() {
  if (!insideKeystone()) return null;
  return (
    <>
      <a href="/" className="keystone-back" title="Back to Keystone">
        <ChevronLeft aria-hidden />
        <svg viewBox="0 0 125 160" aria-hidden="true" className="keystone-mark">
          <path d="M24 0h77l-5 24h29L89 160H36L0 24h29z" />
        </svg>
        Keystone
      </a>
      <span className="keystone-rule" aria-hidden />
    </>
  );
}

const SYSTEMS: [AppKey, string][] = [['onboard', 'Onboard'], ['progress', 'Daily Progress'], ['certify', 'Certify']];

/** Inside Keystone, the three systems side by side, in place of the page to choose one. */
export function InternSystemsNav({ current }: { current: AppKey }) {
  if (!insideKeystone()) return null;
  return (
    <nav className="keystone-nav" aria-label="Interns' systems">
      {SYSTEMS.filter(([key]) => key !== 'onboard' || opensOnboard()).map(([key, name]) => (
        <a key={key} href={appUrl(key, '/')} aria-current={key === current ? 'page' : undefined}>
          {name}
        </a>
      ))}
    </nav>
  );
}
