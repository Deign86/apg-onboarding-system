/**
 * Moving between the three systems without opening the page afresh. Inside Keystone they share one page
 * (desktop/stage.tsx), which keeps their records open; this is what their screens need to know of it. Anywhere else no
 * stage is set, and a link to another system opens its page as any link does.
 */
import type { AppKey } from './apps.ts';

let moveTo: ((address: string) => boolean) | null = null;

/** The stage says how to move: it answers false for an address that is not a system's. */
export function setStage(move: (address: string) => boolean): void {
  moveTo = move;
}

/** Opens a page in another system (apps.ts, appUrl) from code, as a link to it does. */
export function goToSystem(address: string): void {
  if (!moveTo?.(address)) window.location.assign(address);
}

let moved = false;

/** Says that a system was opened from another one, not as the page's first. */
export function setMoved(): void {
  moved = true;
}

/** Whether to show a system still opening as the outline of its page, not as the page's first loading screen. */
export const arrivedByMove = (): boolean => moved;

// ---------- Unsaved changes on the page being left ----------

const unsaved = new Set<symbol>();

/** A form holds unsaved changes until the answered function is called. */
export function holdUnsaved(): () => void {
  const held = Symbol('unsaved');
  unsaved.add(held);
  return () => void unsaved.delete(held);
}

export const hasUnsaved = (): boolean => unsaved.size > 0;

// ---------- What the tabs show ----------

export interface TabsState {
  /** The systems whose header is on their page now: the tabs show only over one. */
  headers: ReadonlySet<AppKey>;
  /** Daily Progress keeps saving behind another system; this says that it could not. */
  notSaved: boolean;
}

let tabs: TabsState = { headers: new Set(), notSaved: false };
const listeners = new Set<() => void>();

function setTabs(change: Partial<TabsState>): void {
  tabs = { ...tabs, ...change };
  for (const tell of listeners) tell();
}

export const readTabs = (): TabsState => tabs;

export function onTabs(tell: () => void): () => void {
  listeners.add(tell);
  return () => void listeners.delete(tell);
}

/** A system's header is on its page until the answered function is called. */
export function headerShown(system: AppKey): () => void {
  setTabs({ headers: new Set([...tabs.headers, system]) });
  return () => setTabs({ headers: new Set([...tabs.headers].filter((key) => key !== system)) });
}

export function setNotSaved(notSaved: boolean): void {
  if (notSaved !== tabs.notSaved) setTabs({ notSaved });
}
