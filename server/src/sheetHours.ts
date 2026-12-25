import { type SheetHours, formatDateShort, formatHoursMinutes, keepsNewerHours, normalizeEmployeeId, sheetHoursFrom, stillComingIn } from '@apg/shared';
import { type Db, all, run, transaction } from './db/index.ts';
import { type InternRow, getInternRow, hoursSourceOf, logActivity, updateIntern } from './records.ts';

const ACTOR = 'INTERN DTR sheet';

/** The hours the page sent, leaving out any that cannot be read. */
export const readSheetHours = (value: unknown): SheetHours[] =>
  Array.isArray(value) ? value.slice(0, 2000).map(sheetHoursFrom).filter((row) => row !== null) : [];

/**
 * Gives one intern the sheet's hours. The sheet is the official record, so its total is used even when it is lower, and
 * past the required hours too: those are a minimum, and interns stay on. Left as they are: a tab with a problem, and a
 * total of 0 over hours already here, which is a cleared tab far more often than an intern who lost every hour.
 * Writes only what differs, so taking in the same hours again saves nothing. Returns whether anything changed.
 */
function take(db: Db, row: InternRow, sheet: SheetHours): boolean {
  const here = Math.round((Number(row.completed_hours) || 0) * 100) / 100;
  if (sheet.problem || (!sheet.hours && here)) return false;
  const required = Number(row.required_hours) || 0;
  const changes = {
    ...(sheet.hours !== here ? { completedHours: sheet.hours } : {}),
    ...(!required && sheet.required ? { requiredHours: sheet.required } : {}),
  };
  const asOf = sheet.upTo ?? row.hours_as_of;
  if (!Object.keys(changes).length && row.hours_source === 'sheet' && asOf === row.hours_as_of) return false;
  updateIntern(db, row.id, changes);
  run(db, "UPDATE interns SET hours_source = 'sheet', hours_as_of = :asOf WHERE id = :id", { asOf, id: row.id });
  // A day's hours coming in is what always happens, so only what HR may wonder about is on the record's activity: the
  // first time, a total that went down, and one that jumped.
  if (sheet.hours !== here && (row.hours_source !== 'sheet' || sheet.hours < here || sheet.hours - here > 16)) {
    const upTo = sheet.upTo ? `, up to ${formatDateShort(sheet.upTo)}` : '';
    logActivity(db, row.id, ACTOR, `Set hours rendered to ${formatHoursMinutes(sheet.hours)} (was ${formatHoursMinutes(here)})${upTo}`);
  }
  return true;
}

/**
 * Whether the sheet's hours are for this intern to take. One still coming in takes them, unless theirs are newer. One who
 * has left, archived or past their last day, still takes what the sheet has up to that day: the last day's own hours reach
 * it after HR has set the day and moved the record. Hours that never followed the sheet are then left alone.
 */
function takes(row: InternRow, sheet: SheetHours): boolean {
  if (stillComingIn({ archived: Boolean(row.archived_at), lastDay: row.last_day, outcome: row.outcome })) {
    return !keepsNewerHours({ hoursSource: hoursSourceOf(row), completedHours: Number(row.completed_hours) || 0, hoursAsOf: row.hours_as_of }, sheet);
  }
  return row.hours_source === 'sheet' && row.last_day !== null && sheet.upTo !== null && sheet.upTo <= row.last_day;
}

/** Takes in the sheet's hours for every intern whose hours HR has not set by hand. Returns how many changed. */
export function takeSheetHours(db: Db, sheets: SheetHours[]): number {
  const byId = new Map(sheets.map((sheet) => [sheet.employeeId, sheet]));
  return transaction(db, () => {
    let changed = 0;
    for (const row of all<InternRow>(db, "SELECT * FROM interns WHERE employee_id != '' AND hours_source != 'hand'")) {
      const sheet = byId.get(normalizeEmployeeId(row.employee_id));
      if (sheet && takes(row, sheet) && take(db, row, sheet)) changed += 1;
    }
    return changed;
  });
}

/** HR lets an intern's hours follow the sheet again, with the sheet's hours now when they are known. */
export function followSheet(db: Db, id: number, sheet: SheetHours | null, actor: string): void {
  transaction(db, () => {
    const row = getInternRow(db, id);
    if (row.hours_source !== 'sheet') {
      run(db, "UPDATE interns SET hours_source = '' WHERE id = :id", { id });
      logActivity(db, id, actor, 'Let the hours follow the INTERN DTR sheet again');
    }
    if (sheet && sheet.employeeId === normalizeEmployeeId(row.employee_id)) take(db, getInternRow(db, id), sheet);
  });
}
