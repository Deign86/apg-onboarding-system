import { describe, expect, it } from 'vitest';
import { checklistFor } from '../../progress/utils/checklist.ts';

const items = ['[x] Marketplace', 'Groups', '[X] Page'];
const done = ['[x] Marketplace', '[x] Groups', '[X] Page'];

describe('the ticks of a checklist', () => {
  it('stay when the task is Blocked or In progress', () => {
    expect(checklistFor('Blocked', items)).toBe(items);
    expect(checklistFor('In progress', items)).toBe(items);
  });

  it('are all set when it is Completed, and come back when that is taken back', () => {
    expect(checklistFor('Completed', items)).toEqual(done);
    expect(checklistFor('In progress', done, items)).toBe(items);
  });

  it('stay as they are when the checklist changed since it was Completed', () => {
    const changed = [...done, '[x] Reels'];
    expect(checklistFor('In progress', changed, items)).toBe(changed);
    expect(checklistFor('Blocked', done)).toBe(done);
  });
});
