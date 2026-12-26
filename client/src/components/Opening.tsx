import type { AppKey } from '../apps.ts';
import { arrivedByMove } from '../stage.ts';
import { Splash } from './Splash.tsx';
import { SystemOutline } from './SystemOutline.tsx';

/**
 * A system that is still opening. As the page's first it has the loading screen; opened from another system, whose page
 * was just there, it shows its own bar and the shape of what comes.
 */
export function Opening({ system, title, message }: { system: AppKey; title: string; message: string }) {
  return arrivedByMove() ? <SystemOutline system={system} /> : <Splash title={title} message={message} />;
}
