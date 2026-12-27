import type { TaskStatus } from '../types/index.ts';

/** Whether a checklist item is ticked: "[x] Post on FB". */
const isTicked = (item: string): boolean => /^\[[xX]\] /.test(item);

const tickAll = (items: string[]): string[] => items.map((item) => (isTicked(item) ? item : `[x] ${item}`));

const same = (a: string[], b: string[]): boolean => a.length === b.length && a.every((item, i) => item === b[i]);

/**
 * A task's checklist once it is marked `next`. Completed ticks every item. In progress and Blocked leave the ticks as
 * they are; taking back a Completed pressed by mistake gives the ticks from `before` it again, unless the checklist was
 * changed since.
 */
export function checklistFor(next: TaskStatus, items: string[] | undefined, before?: string[]): string[] | undefined {
  if (!items?.length) return items;
  if (next === 'Completed') return items.every(isTicked) ? items : tickAll(items);
  return before && same(items, tickAll(before)) ? before : items;
}
