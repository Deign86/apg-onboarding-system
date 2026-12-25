import { formatDateShort, formatHours, isIsoDate, todayIso } from './format.ts';
import { EMPLOYEE_ID_PATTERN, type HoursSource, type InternSummary, normalizeEmployeeId } from './types.ts';

/**
 * Interns' hours from the INTERN DTR sheet, which the attendance tracker fills in from the front desk and HR corrects.
 * The tracker reads each tab's total back and shares it by employee ID (Keystone docs/adr/0083); Onboard follows it.
 */
export type SheetProblem = '' | 'no-tab' | 'two-tabs' | 'unreadable';

export interface SheetHours {
  employeeId: string;
  /** The tab's COMPLETED HOURS, with HR's corrections. */
  hours: number;
  /** The tab's day rows added up. */
  days: number;
  /** The tab's TOTAL HOURS: the hours the intern has to render at least. 0 when it has none. */
  required: number;
  /** The last day with hours in the tab. */
  upTo: string | null;
  tab: string;
  problem: SheetProblem;
}

const PROBLEMS: readonly SheetProblem[] = ['', 'no-tab', 'two-tabs', 'unreadable'];
const hoursIn = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 5000 ? Math.round(value * 100) / 100 : null);

/** One intern's hours as the tracker shared them, or null when they cannot be read. */
export function sheetHoursFrom(value: unknown): SheetHours | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  const employeeId = normalizeEmployeeId(String(row.employeeId ?? row.id ?? ''));
  const [hours, days, required] = [hoursIn(row.hours), hoursIn(row.days), hoursIn(row.required ?? 0)];
  const problem = PROBLEMS.find((item) => item === row.problem);
  if (!EMPLOYEE_ID_PATTERN.test(employeeId) || hours === null || days === null || required === null || problem === undefined) return null;
  const upTo = isIsoDate(row.upTo) && row.upTo <= todayIso() ? row.upTo : null;
  return { employeeId, hours, days, required, upTo, tab: String(row.tab ?? '').trim().slice(0, 200), problem };
}

/** Ended before the hours were done: unlike one who is Completed, they do not stay on unless a last day still ahead says so. */
const endedEarly = (outcome: string) => outcome === 'incomplete' || outcome === 'terminated';

/**
 * The intern comes in until their last day. Without one they still do, however many hours they have, unless HR marked
 * them Incomplete or Terminated (those from before last days were kept have none).
 */
export const stillComingIn = (intern: { archived: boolean; lastDay: string | null; outcome: string }, today = todayIso()) =>
  !intern.archived && (intern.lastDay ? intern.lastDay >= today : !endedEarly(intern.outcome));

/**
 * Whether hours HR typed (or imported) before they followed the sheet are counted up to a later day than the sheet's.
 * They are kept until the sheet catches up, or HR lets them follow it.
 */
export const keepsNewerHours = (intern: { hoursSource: HoursSource; completedHours: number; hoursAsOf: string | null }, sheet: SheetHours) =>
  intern.hoursSource === '' &&
  intern.completedHours > 0 &&
  intern.hoursAsOf !== null &&
  sheet.hours !== Math.round(intern.completedHours * 100) / 100 &&
  (sheet.upTo === null || sheet.upTo < intern.hoursAsOf);

/** How much more (or less) the tab's total is than its days: HR's own corrections to it. */
export const sheetExtra = (sheet: SheetHours) => Math.round((sheet.hours - sheet.days) * 100) / 100;

type Followed = Pick<InternSummary, 'id' | 'fullName' | 'employeeId' | 'archived' | 'completedHours' | 'hoursAsOf' | 'hoursSource' | 'sheetExtraOk' | 'lastDay' | 'outcome'>;

export interface SheetLook {
  intern: Followed;
  says: string;
  /** Set when the total was used all the same, and HR can say it is right. */
  extra: number | null;
}

export interface SheetReport {
  /** The interns still coming in whose hours follow the sheet. */
  following: number;
  /** Those of them with the sheet's hours. */
  current: number;
  /** Those HR set by hand. */
  byHand: Followed[];
  look: SheetLook[];
}

/** How Onboard's hours stand against the sheet, and what HR has to look at. */
export function sheetReport(interns: Followed[], sheets: readonly SheetHours[], today = todayIso()): SheetReport {
  const byId = new Map(sheets.map((sheet) => [sheet.employeeId, sheet]));
  const report: SheetReport = { following: 0, current: 0, byHand: [], look: [] };
  for (const intern of interns) {
    if (!stillComingIn(intern, today)) {
      if (!intern.archived && !intern.lastDay) report.look.push({ intern, says: 'Their internship ended, but no last day is set. Set it on their record, so their attendance card stops working.', extra: null });
      continue;
    }
    if (intern.hoursSource === 'hand') {
      report.byHand.push(intern);
      continue;
    }
    report.following += 1;
    const sheet = byId.get(normalizeEmployeeId(intern.employeeId));
    const look = (says: string, extra: number | null = null) => report.look.push({ intern, says, extra });
    if (!intern.employeeId) look("They have no employee ID here, so the sheet's hours can't find them. Add it to their profile.");
    else if (!sheet) look('The attendance tracker has no hours for their employee ID. Check that the number is the same in both.');
    else if (sheet.problem === 'two-tabs') look('Two tabs in the sheet have this name. Keep one, and the hours come in.');
    else if (sheet.problem === 'no-tab') look('There is no tab with this name in the sheet yet.');
    else if (sheet.problem === 'unreadable') look(`The tab "${sheet.tab}" has no COMPLETED HOURS that can be read.`);
    else if (!sheet.hours && intern.completedHours) look(`The sheet says 0 hours, so the ${formatHours(intern.completedHours)} here were kept.`);
    else if (keepsNewerHours(intern, sheet)) {
      look(`The ${formatHours(intern.completedHours)} hours here are counted up to ${formatDateShort(intern.hoursAsOf)}, later than the sheet's ${formatHours(sheet.hours)}, so they were kept.`);
    } else {
      if (sheet.hours === intern.completedHours) report.current += 1;
      const extra = sheetExtra(sheet);
      if (Math.abs(extra) >= 0.05 && extra !== intern.sheetExtraOk) {
        const by = `${formatHours(Math.abs(extra))} ${Math.abs(extra) === 1 ? 'hour' : 'hours'} ${extra > 0 ? 'more' : 'less'}`;
        look(`The sheet's total is ${by} than its days add up to. The total was used: ${formatHours(sheet.hours)}h.`, extra);
      }
    }
  }
  return report;
}

/** After this many days without a word from the tracker, the hours are called old. */
const QUIET_DAYS = 4;

/** What to say when the tracker has not read the sheet for some days, or null while it keeps up (a weekend is not a gap). */
export function trackerQuiet(checkedAt: string | null, now = new Date()): string | null {
  const at = checkedAt ? new Date(checkedAt) : null;
  if (!at || Number.isNaN(at.getTime())) return "The attendance tracker hasn't read the sheet yet.";
  if (now.getTime() - at.getTime() < QUIET_DAYS * 86_400_000) return null;
  return `The attendance tracker hasn't read the sheet since ${formatDateShort(new Date(at.getTime() + 8 * 3_600_000).toISOString().slice(0, 10))}.`;
}
