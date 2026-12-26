import type { AppKey } from '../apps.ts';
import certifyIcon from '../assets/certify-icon.png';
import onboardIcon from '../assets/onboard-icon.png';
import progressIcon from '../assets/progress-icon.png';
import { KeystoneBar } from './KeystoneBar.tsx';

const SHOWN: Record<AppKey, { icon: string; name: string }> = {
  onboard: { icon: onboardIcon, name: 'Onboard' },
  progress: { icon: progressIcon, name: 'Daily Progress' },
  certify: { icon: certifyIcon, name: 'Certify' },
};

/** A system still opening after moving to it: its bar at once, and the shape of a page until its records are there. */
export function SystemOutline({ system }: { system: AppKey }) {
  const { icon, name } = SHOWN[system];
  return (
    <div className="system-outline" data-opening aria-busy="true">
      <div className="system-outline-in">
        <KeystoneBar
          system={system}
          brand={
            <span className="system-outline-name">
              <img src={icon} alt="" />
              <b style={{ fontWeight: 'inherit' }}>
                <span>APG</span> {name}
              </b>
            </span>
          }
        />
        <p className="keystone-said" role="status">
          Opening {name}…
        </p>
        <i style={{ width: 190, height: 26, marginTop: 4 }} />
        <div className="system-outline-card">
          {[70, 55, 80, 62, 74, 50].map((width) => (
            <i key={width} style={{ width: `${width}%` }} />
          ))}
        </div>
      </div>
    </div>
  );
}
