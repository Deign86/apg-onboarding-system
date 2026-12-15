import { type NameParts, formatDateShort, formatFullName, formatHours } from './format.ts';
import { type SheetCell, type SheetTab, parseSheetDate, splitSheetName } from './sheetImport.ts';

/**
 * Reading HR's INTERN DTR sheet (the Google Sheet downloaded as .xlsx): one tab per intern, named with the intern's
 * name. Each month is a block of day rows (the date in column A, the times, and the day's hours under TOTAL HOURS)
 * with the month's total under it. Beside the first block: "TOTAL HOURS:" (the hours required), "COMPLETED HOURS:",
 * "REMAINING HOURS:" and "REMAINING DAYS:", on rows that vary from tab to tab. The hours rendered are the day rows
 * added up: some tabs' COMPLETED HOURS formula counts a month twice, so it is only compared. These functions only
 * read values; the server matches the tabs to the interns in Onboard by name and saves.
 */

// ---------------------------------------------------------------------------------------------------------------
// What the server sends back (preview and import)
// ---------------------------------------------------------------------------------------------------------------

/** update: importing changes the intern's hours (or required hours); same: nothing to change; review: not imported. */
export type DtrRowStatus = 'update' | 'same' | 'review';

export interface DtrImportRow {
  /** The tab's name as it is in the sheet. */
  tab: string;
  /** The name read from the tab's name and tidied ("Juan A. Dela Cruz"). */
  name: string;
  status: DtrRowStatus;
  /** The intern the tab matches. */
  internId: number | null;
  /** The name on the record here. */
  existingName: string | null;
  /** name: the same first and last name; similar: a spelling a letter or two off, or a name with fewer words (check it). */
  matchedBy: 'name' | 'similar' | null;
  /** The intern is in the archive. */
  archived: boolean;
  /** The tab's day rows up to today, added up. */
  hours: number;
  /** Days with hours. */
  days: number;
  /** The last day with hours. */
  lastDay: string | null;
  /** What the tab's TOTAL HOURS: cell says (the hours required). */
  requiredHours: number | null;
  /** What the tab's COMPLETED HOURS: cell says (compared only). */
  sheetCompleted: number | null;
  /** What importing changes, in plain words ("Hours rendered: 195, as of Dec 15, 2026 (was 0)"). */
  fills: string[];
  /** Where the sheet and the record disagree and the record is kept. */
  differences: string[];
  /** For "review" rows, why the tab is not imported; otherwise what to check in the tab. */
  problems: string[];
}

export interface DtrImportReport {
  rows: DtrImportRow[];
  /** The hours are counted up to this day: the last day with hours in any tab, not after today. */
  asOf: string | null;
  /** Tabs that are not an intern's DTR (the template, a tab with no day rows). */
  skippedTabs: { name: string; reason: string }[];
  totals: { update: number; same: number; review: number };
  applied: boolean;
  /** Where the backup made before importing was saved (none in the desktop app). */
  backup: string | null;
}

// ---------------------------------------------------------------------------------------------------------------
// Reading the tabs
// ---------------------------------------------------------------------------------------------------------------

/** One intern's tab, read. */
export interface DtrTab {
  tab: string;
  person: NameParts;
  name: string;
  /** "TOTAL HOURS:", the hours required. */
  requiredHours: number | null;
  /** "COMPLETED HOURS:" as the tab's formula has it. */
  completedCell: number | null;
  /** The day rows up to today, added up (each day once). */
  hours: number;
  days: number;
  lastDay: string | null;
  /** What to check in the tab: days left out, and a COMPLETED HOURS that is not the day rows added up. */
  problems: string[];
}

export interface ParsedDtrSheet {
  tabs: DtrTab[];
  skippedTabs: { name: string; reason: string }[];
  asOf: string | null;
}

const cellText = (value: SheetCell | undefined): string => (value === null || value === undefined ? '' : String(value).replace(/\s+/g, ' ').trim());

/** A number in a cell: a number, or text such as "400.00" or "1,200". */
function cellNumber(value: SheetCell | undefined): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const text = cellText(value).replace(/,/g, '');
  if (!text || !/^-?\d+(\.\d+)?$/.test(text)) return null;
  return Number(text);
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/** "TOTAL HOURS:" and "COMPLETED HOURS:" beside the first month. Without the colon, only right of the day table (column G on). */
const SUMMARY = /^(total|completed)\s*hours\s*(:)?$/i;
const HOURS_HEADER = /^total\s*hours$/i;

/** One tab: its summary cells and its day rows. Null when it is not an intern's DTR. */
function readTab(tab: SheetTab, today: string, date1904: boolean): DtrTab | { skip: string } {
  const name = tab.name.trim();
  if (/template/i.test(name)) return { skip: 'A template' };
  const person = splitSheetName(name);
  if (person.oneWord) return { skip: 'Not an intern’s name' };

  let requiredHours: number | null = null;
  let completedCell: number | null = null;
  // The day's hours are under the header TOTAL HOURS, beside the times (column F in the sheet).
  let hoursColumn = 5;
  let headerFound = false;
  for (const { cells } of tab.rows) {
    const texts = cells.map(cellText);
    if (!headerFound && texts.some((text) => /^time\s*in/i.test(text))) {
      const index = texts.findIndex((text, column) => column < 10 && HOURS_HEADER.test(text));
      if (index > 0) hoursColumn = index;
      headerFound = true;
    }
    texts.forEach((text, column) => {
      const label = SUMMARY.exec(text);
      if (!label || (!label[2] && column <= hoursColumn)) return;
      const value = cells.slice(column + 1).map(cellNumber).find((number) => number !== null) ?? null;
      if (value === null) return;
      if (label[1].toLowerCase() === 'total' && requiredHours === null) requiredHours = round2(value);
      if (label[1].toLowerCase() === 'completed' && completedCell === null) completedCell = round2(value);
    });
  }

  const problems: string[] = [];
  const seen = new Set<string>();
  let hours = 0;
  let days = 0;
  let lastDay: string | null = null;
  let dayRows = 0;
  let later = 0;
  for (const { cells } of tab.rows) {
    const first = cells[0];
    if (first === null || first === undefined) continue;
    const { date } = parseSheetDate(first, date1904);
    if (!date) continue;
    dayRows += 1;
    const raw = cells[hoursColumn];
    const value = cellNumber(raw);
    if (value === null) {
      if (cellText(raw)) problems.push(`${formatDateShort(date)}: the day's hours "${cellText(raw)}" cannot be read, so the day is left out.`);
      continue;
    }
    if (value === 0) continue;
    if (value < 0 || value > 24) {
      problems.push(`${formatDateShort(date)}: ${formatHours(value)} hours in one day cannot be right, so the day is left out.`);
      continue;
    }
    if (date > today) {
      later += value;
      problems.push(`${formatDateShort(date)} is after today, so its ${formatHours(value)} hours are left out.`);
      continue;
    }
    if (seen.has(date)) {
      problems.push(`${formatDateShort(date)} is in the tab twice: its hours are counted once.`);
      continue;
    }
    seen.add(date);
    hours += value;
    days += 1;
    if (!lastDay || date > lastDay) lastDay = date;
  }
  if (!dayRows) return { skip: 'No day rows' };
  hours = round2(hours);
  if (completedCell !== null && completedCell !== hours && completedCell !== round2(hours + later)) {
    problems.push(`COMPLETED HOURS says ${formatHours(completedCell)}, but the day rows add up to ${formatHours(hours)}: the day rows are used. Check the tab's totals.`);
  }
  return { tab: tab.name, person, name: formatFullName(person), requiredHours, completedCell, hours, days, lastDay, problems };
}

/** Every intern's tab in the workbook; the template and tabs without day rows are listed as left out. */
export function parseDtrSheet(tabs: readonly SheetTab[], options: { today: string; date1904?: boolean }): ParsedDtrSheet {
  const read: DtrTab[] = [];
  const skippedTabs: ParsedDtrSheet['skippedTabs'] = [];
  for (const tab of tabs) {
    const result = readTab(tab, options.today, options.date1904 ?? false);
    if ('skip' in result) skippedTabs.push({ name: tab.name.trim(), reason: result.skip });
    else read.push(result);
  }
  const asOf = read.reduce<string | null>((latest, tab) => (tab.lastDay && (!latest || tab.lastDay > latest) ? tab.lastDay : latest), null);
  return { tabs: read, skippedTabs, asOf };
}
