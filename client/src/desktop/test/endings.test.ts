import { EMPTY_PROFILE } from '@apg/shared';
import { describe, expect, it } from 'vitest';
import { lastDayChange, undoEnding } from '../../lastDay.ts';
import { changedFields, toForm } from '../../profileForm.ts';

// What Onboard's screens save for Edit profile, the last day, and Undo. Made-up interns only.

describe('Edit profile', () => {
  it('saves only what HR changed, though the hours came in from the sheet behind the open form', () => {
    const opened = toForm({ ...EMPTY_PROFILE, firstName: 'Sample', completedHours: 100 });
    const values = { ...opened, phone: '0917 000 0000' };
    // The record is read again at 108 hours while the form is open; the form still holds 100, and must not send it.
    expect(changedFields(opened, values)).toEqual(['phone']);
    expect(changedFields(opened, { ...opened, firstName: ' Sample ' })).toEqual([]);
  });
});

describe('the last day', () => {
  const today = '2026-12-25';
  const record = (outcome: '' | 'completed' | 'incomplete' | 'terminated', archived = false, lastDay: string | null = null) => ({ profile: { outcome }, archived, lastDay });
  const answer = (lastDay: string, more = {}) => ({ complete: false, staying: false, lastDay, ...more });

  it('moves someone Completed to Past interns once it has come, and not before', () => {
    expect(lastDayChange(record(''), answer(today, { complete: true }), today)).toEqual({ outcome: 'completed', lastDay: today, archived: true });
    expect(lastDayChange(record(''), answer(today, { complete: true, staying: true }), today)).toEqual({ outcome: 'completed', lastDay: null });
    expect(lastDayChange(record('completed'), answer('2027-01-08'), today)).toEqual({ lastDay: '2027-01-08' });
  });

  it('can be corrected afterwards, for a past intern and for one Terminated', () => {
    expect(lastDayChange(record('completed', true, today), answer('2026-12-23'), today)).toEqual({ lastDay: '2026-12-23' });
    expect(lastDayChange(record('completed', true, today), answer(today, { staying: true }), today)).toEqual({ lastDay: null, archived: false });
    expect(lastDayChange(record('terminated', false, '2026-12-23'), answer('2026-12-27'), today)).toEqual({ lastDay: '2026-12-27' });
    expect(lastDayChange(record('terminated', false, today), answer('2026-12-23'), today)).toEqual({ lastDay: '2026-12-23' });
    expect(lastDayChange(record('terminated', true, today), answer('2026-12-27'), today)).toEqual({ lastDay: '2026-12-27', archived: false });
  });

  it('is part of what Undo puts back, also when there was none', () => {
    expect(undoEnding(record('completed'))).toEqual({ outcome: 'completed', archived: false, lastDay: null });
  });
});
