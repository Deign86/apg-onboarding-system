import { useSyncExternalStore } from 'react';
import { THEME_CHOICES, setTheme, subscribeTheme, themeChoice } from '../../theme';
import { Dialog } from './Dialog';

/**
 * Settings, from the gear at the top right: what this computer shows. The theme is the same choice as in APG Onboard's
 * and APG Certify's Settings (theme.ts), so picking it here changes all three.
 */
export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const choice = useSyncExternalStore(subscribeTheme, themeChoice);
  return (
    <Dialog
      title="Settings"
      description="These choices are kept on this computer only."
      onClose={onClose}
      initialFocus='[aria-pressed="true"]'
      footer={
        <button type="button" className="dpr-btn dpr-btn-outline" onClick={onClose}>
          Done
        </button>
      }
    >
      <div className="dpr-f">
        <span className="dpr-f-l" id="dpr-theme-label">
          Theme
        </span>
        <div className="dpr-seg dpr-seg--view dpr-seg--fill" role="group" aria-labelledby="dpr-theme-label" aria-describedby="dpr-theme-note">
          {THEME_CHOICES.map((option) => (
            <button key={option.value} type="button" aria-pressed={choice === option.value} onClick={() => setTheme(option.value)}>
              {option.label}
            </button>
          ))}
        </div>
        <p id="dpr-theme-note" className="text-xs leading-relaxed text-(--muted)">
          Dark or light in APG Daily Progress, APG Onboard and APG Certify. Match computer follows the computer&apos;s own
          light or dark setting.
        </p>
      </div>
    </Dialog>
  );
}
