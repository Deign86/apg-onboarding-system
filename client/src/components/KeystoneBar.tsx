import { ChevronLeft } from 'lucide-react';
import { type ReactNode, useLayoutEffect } from 'react';
import type { AppKey } from '../apps.ts';
import { headerShown } from '../stage.ts';
import '../fonts.css';
import './keystoneBar.css';

/**
 * The top of every page inside Keystone: the way back to it and the system's own name on the left, what the system has
 * on the right. The middle is kept free for the systems' tabs, which are not in here: they belong to the page the
 * systems share (desktop/stage.tsx), so they stay where they are when one system takes the place of another.
 */
export function KeystoneBar({ system, className = '', brand, children }: { system: AppKey; className?: string; brand: ReactNode; children?: ReactNode }) {
  useLayoutEffect(() => headerShown(system), [system]);
  return (
    <div className={`keystone-bar ${className}`.trim()}>
      <div className="keystone-bar-side">
        <a href="/" className="keystone-back">
          <ChevronLeft aria-hidden />
          Keystone
        </a>
        <span className="keystone-rule" aria-hidden />
        {brand}
      </div>
      <span className="keystone-tabs-room" aria-hidden />
      <div className="keystone-bar-side is-end">{children}</div>
    </div>
  );
}
