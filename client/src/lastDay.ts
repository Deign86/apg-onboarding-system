import { type InternRecord, todayIso } from '@apg/shared';

type Ending = Pick<InternRecord, 'archived' | 'lastDay'> & { profile: Pick<InternRecord['profile'], 'outcome'> };

export interface LastDayAnswer {
  /** The internship is being marked Completed too. */
  complete: boolean;
  /** Still coming in, with no last day. */
  staying: boolean;
  lastDay: string;
}

/** What puts a record back as it was before it was archived, restored or given a last day. */
export const undoEnding = (record: Ending) => ({ outcome: record.profile.outcome, archived: record.archived, lastDay: record.lastDay });

/**
 * What to save for HR's answer (pages/LastDayDialog.tsx). Someone Completed whose last day has come moves to Past interns;
 * anyone still coming in, until a day ahead or with none, is a current intern. Correcting the day of someone Incomplete or
 * Terminated to one already past leaves the record where it is.
 */
export function lastDayChange(record: Ending, answer: LastDayAnswer, today = todayIso()) {
  const lastDay = answer.staying ? null : answer.lastDay;
  const completed = answer.complete || record.profile.outcome === 'completed';
  const archived = lastDay !== null && lastDay <= today ? completed || record.archived : false;
  return { ...(answer.complete ? { outcome: 'completed' as const } : {}), lastDay, ...(archived !== record.archived ? { archived } : {}) };
}
