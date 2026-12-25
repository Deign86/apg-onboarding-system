import {
  type DtrImportReport,
  type DtrImportRow,
  type DtrTab,
  type InternProfile,
  type NameParts,
  type ParsedDtrSheet,
  editDistance,
  formatDateShort,
  formatFullName,
  formatHours,
  parseDtrSheet,
  todayIso,
} from '@apg/shared';
import type { AppContext } from './context.ts';
import { type Db, all, run, transaction } from './db/index.ts';
import { badRequest } from './http.ts';
import { logActivity, updateIntern } from './records.ts';
import { readWorkbook, samePerson } from './sheetImport.ts';

/**
 * Importing HR's INTERN DTR sheet: each intern's tab gives their hours rendered (the day rows added up) and required
 * hours. Tabs are matched to interns by name, as the tabs have no APG ID. An intern at 0 hours gets the sheet's; one
 * with hours gets the sheet's when the sheet is newer and has more. Anything else is listed and left as it is.
 */

interface InternNow {
  id: number;
  first_name: string;
  middle_name: string;
  last_name: string;
  suffix: string;
  required_hours: number;
  completed_hours: number;
  hours_as_of: string | null;
  hours_source: string;
  archived_at: string | null;
}

export interface PlannedDtrRow {
  tab: DtrTab;
  report: DtrImportRow;
  changes: Partial<InternProfile>;
}

export interface PlannedDtrImport {
  rows: PlannedDtrRow[];
  asOf: string | null;
}

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');

const nameOf = (row: InternNow): NameParts => ({ firstName: row.first_name, middleName: row.middle_name, lastName: row.last_name, suffix: row.suffix });

/**
 * How close a tab's name is to an intern's, or null when it is someone else: 0 for the same first and last name
 * (case, spaces, dots and hyphens ignored); 1 for the same person written another way (a first name with fewer words,
 * the words split differently); 2 or 3 for a first and last name one or two letters off ("Ramon" for "Ramos").
 */
export function nameCloseness(tab: NameParts, intern: NameParts): number | null {
  const tabName = plain(tab.firstName) + plain(tab.lastName);
  const internName = plain(intern.firstName) + plain(intern.lastName);
  if (!plain(tab.lastName) || !plain(intern.lastName)) return null;
  if (tabName === internName) return 0;
  if (samePerson(tab, intern)) return 1;
  const distance = editDistance(tabName, internName);
  return Math.min(tabName.length, internName.length) >= 8 && distance <= 2 ? 1 + distance : null;
}

const hoursText = (value: number) => `${formatHours(value)} ${value === 1 ? 'hour' : 'hours'}`;

/** What importing would do with each tab. */
export function planDtrImport(db: Db, sheet: ParsedDtrSheet): PlannedDtrImport {
  const interns = all<InternNow>(
    db,
    'SELECT id, first_name, middle_name, last_name, suffix, required_hours, completed_hours, hours_as_of, hours_source, archived_at FROM interns',
  );
  const { asOf } = sheet;

  const rows = sheet.tabs.map((tab): PlannedDtrRow => {
    const report: DtrImportRow = {
      tab: tab.tab,
      name: tab.name,
      status: 'review',
      internId: null,
      existingName: null,
      matchedBy: null,
      archived: false,
      hours: tab.hours,
      days: tab.days,
      lastDay: tab.lastDay,
      requiredHours: tab.requiredHours,
      sheetCompleted: tab.completedCell,
      fills: [],
      differences: [],
      problems: [...tab.problems],
    };
    const planned: PlannedDtrRow = { tab, report, changes: {} };

    // The closest names; on a tie, an intern still here before one in the archive.
    let best: { intern: InternNow; score: number }[] = [];
    for (const intern of interns) {
      const score = nameCloseness(tab.person, nameOf(intern));
      if (score === null) continue;
      if (!best.length || score < best[0].score) best = [{ intern, score }];
      else if (score === best[0].score) best.push({ intern, score });
    }
    if (best.length > 1) {
      const current = best.filter((item) => !item.intern.archived_at);
      if (current.length === 1) best = current;
    }
    if (!best.length) {
      report.problems.unshift('No intern here has this name. Add them in Onboard, or rename the tab to the name they have here.');
      return planned;
    }
    if (best.length > 1) {
      report.problems.unshift(
        `${best.length} interns here could be this tab: ${best.map((item) => formatFullName(nameOf(item.intern))).join(', ')}. Rename the tab to the intern's full name, or set their hours by hand.`,
      );
      return planned;
    }
    const { intern, score } = best[0];
    report.internId = intern.id;
    report.existingName = formatFullName(nameOf(intern));
    report.matchedBy = score === 0 ? 'name' : 'similar';
    report.archived = Boolean(intern.archived_at);
    return planned;
  });

  // Two tabs for one intern: the one with hours, if only one has any; otherwise neither, for HR to sort out.
  const byIntern = new Map<number, PlannedDtrRow[]>();
  for (const row of rows) if (row.report.internId) byIntern.set(row.report.internId, [...(byIntern.get(row.report.internId) ?? []), row]);
  for (const group of byIntern.values()) {
    if (group.length < 2) continue;
    const withHours = group.filter((row) => row.tab.hours > 0);
    const kept = withHours.length === 1 ? withHours[0] : null;
    for (const row of group) {
      if (row === kept) continue;
      const others = group.filter((other) => other !== row).map((other) => `"${other.tab.tab.trim()}"`);
      row.report.problems.unshift(
        kept
          ? `The tab ${others.join(', ')} is for the same intern and has the hours, so this one is left out.`
          : `The tab${others.length > 1 ? 's' : ''} ${others.join(', ')} ${others.length > 1 ? 'are' : 'is'} for the same intern. Keep one tab and import again.`,
      );
      row.report.internId = null;
      row.report.existingName = null;
      row.report.matchedBy = null;
      row.report.archived = false;
    }
  }

  const byId = new Map(interns.map((intern) => [intern.id, intern]));
  for (const row of rows) {
    const intern = row.report.internId ? byId.get(row.report.internId) : undefined;
    if (intern) fillHours(row, intern, asOf);
  }
  return { rows, asOf };
}

/**
 * Required hours: only when the record has none. Hours rendered: when the record has none, or when the sheet is newer
 * than the record's hours and has more. Otherwise the record keeps its hours, as it does when HR set them by hand over
 * the sheet's (sheetHours.ts).
 */
function fillHours(planned: PlannedDtrRow, intern: InternNow, asOf: string | null): void {
  const { tab, report, changes } = planned;
  const requiredHere = Number(intern.required_hours) || 0;
  if (tab.requiredHours) {
    if (!requiredHere) {
      changes.requiredHours = tab.requiredHours;
      report.fills.push(`Required hours: ${formatHours(tab.requiredHours)}`);
    } else if (requiredHere !== tab.requiredHours) {
      report.differences.push(`Required hours: ${formatHours(tab.requiredHours)} in the sheet, ${formatHours(requiredHere)} here.`);
    }
  }
  // Past the required hours too: they are a minimum, and interns stay on.
  const hours = tab.hours;
  const here = Math.round((Number(intern.completed_hours) || 0) * 100) / 100;
  if (hours !== here) {
    const when = asOf ? `, as of ${formatDateShort(asOf)}` : '';
    const sheetNewer = asOf !== null && (!intern.hours_as_of || intern.hours_as_of < asOf);
    if (intern.hours_source === 'hand') {
      report.differences.push(`Hours rendered: ${formatHours(hours)} in the sheet${when}, ${formatHours(here)} here, set by hand, so they are kept.`);
    } else if (!here || (hours > here && sheetNewer)) {
      changes.completedHours = hours;
      report.fills.push(`Hours rendered: ${formatHours(hours)}${when}${here ? ` (was ${formatHours(here)})` : ''}`);
    } else {
      const hereWhen = intern.hours_as_of ? ` as of ${formatDateShort(intern.hours_as_of)}` : '';
      report.differences.push(
        `Hours rendered: ${formatHours(hours)} in the sheet${when}, ${formatHours(here)} here${hereWhen}. ${hours < here ? 'The sheet has fewer' : 'The hours here are newer'}, so they are kept.`,
      );
    }
  }
  report.status = Object.keys(changes).length ? 'update' : 'same';
}

/** Saves the hours of the tabs to update, in one transaction. Importing the same sheet again changes nothing. */
export function applyDtrImport(ctx: AppContext, plan: PlannedDtrImport, actor: string): void {
  const { db } = ctx;
  transaction(db, () => {
    for (const { report, changes } of plan.rows) {
      if (report.status !== 'update' || !report.internId) continue;
      updateIntern(db, report.internId, changes);
      if (changes.completedHours !== undefined) {
        run(db, 'UPDATE interns SET hours_as_of = :day WHERE id = :id', { day: plan.asOf ?? todayIso(), id: report.internId });
      }
      logActivity(db, report.internId, actor, `Filled in from the INTERN DTR sheet (tab "${report.tab.trim()}"): ${report.fills.join('; ')}`);
    }
    const count = (status: DtrImportRow['status']) => plan.rows.filter((row) => row.report.status === status).length;
    logActivity(db, null, actor, `Imported the INTERN DTR sheet: ${count('update')} updated, ${count('same')} already up to date, ${count('review')} left for a look`);
  });
}

/** Reads the workbook's intern tabs. */
export function readDtrSheet(buffer: Buffer): ParsedDtrSheet {
  const { tabs, date1904 } = readWorkbook(buffer);
  const sheet = parseDtrSheet(tabs, { today: todayIso(), date1904 });
  if (!sheet.tabs.length) throw badRequest("No intern tabs in that file. Each tab should be one intern's DTR, named with their name, with the days in column A.");
  return sheet;
}

export function dtrReport(plan: PlannedDtrImport, sheet: ParsedDtrSheet, applied: boolean, backup: string | null): DtrImportReport {
  const rows = plan.rows.map((row) => row.report);
  const count = (status: DtrImportRow['status']) => rows.filter((row) => row.status === status).length;
  return {
    rows,
    asOf: plan.asOf,
    skippedTabs: sheet.skippedTabs,
    totals: { update: count('update'), same: count('same'), review: count('review') },
    applied,
    backup,
  };
}
