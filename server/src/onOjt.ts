import { type InternSummary, stillComingIn } from '@apg/shared';

/** Internship statuses that still log daily work: not started yet, or running. */
const ONGOING: ReadonlySet<InternSummary['internshipStatus']> = new Set(['not_scheduled', 'upcoming', 'ongoing']);

/**
 * Whether the intern still logs daily work. The required hours are a minimum, so one who has them, marked Completed or
 * not, still does until their last day; one marked Incomplete or Terminated does only when that day is still ahead.
 */
export const stillOnOjt = (summary: InternSummary): boolean =>
  stillComingIn(summary) && (ONGOING.has(summary.internshipStatus) || summary.outcome !== '' || summary.requiredHours > 0);
