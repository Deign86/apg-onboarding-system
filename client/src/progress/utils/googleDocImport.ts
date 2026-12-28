/**
 * The Google Doc import: the office's "Daily Progress Report" Google Doc, one tab per day, downloaded as a Word file,
 * read into this app's task rows (components/GoogleDocImportDialog.tsx shows what will be added first).
 *
 * In each tab: a date line ("December 16, 2026"), then the INDIVIDUAL TASKS table (ASSIGNED PERSON | TASKS | TIME |
 * STATUS) and the GROUP TASKS table (ASSIGNED PERSONS, several names). A name cell merged down covers the rows under
 * it, and so does a blank one; each bullet in TASKS is a task; listings and inquiries are written in TIME ("1 Listing",
 * "2 inquiries"). Other tables (REMINDERS, POSTING & JOINING) are left out.
 *
 * The download keeps no tab names, so a day's date is its date line. A tab copied from another can keep the wrong date:
 * one that does not fit the order of the tabs around it is taken as the weekday after the tab before, and shown for
 * checking. The other tabs keep the dates they state.
 */
import { STARTER_TASK } from '../data/defaultTasks.ts';
import type { InternProfile, TaskRecord, TaskStatus } from '../types';
import type { DocBlock, DocCell, DocParagraph, DocTable } from './docxBlocks';

// ---------------------------------------------------------------------------------------------------------------
// Days and their tables
// ---------------------------------------------------------------------------------------------------------------

export interface DocTask {
  text: string;
  /** Bullets under the task (in this app, its checklist); struck-through ones are ticked ("[x] "). */
  details: string[];
}

export interface DocRow {
  /** As written: one name, or several for a group task. */
  person: string;
  tasks: DocTask[];
  time: string;
  status: string;
  group: boolean;
}

export interface DocDay {
  /** Its place among the doc's tabs, from 1. */
  tab: number;
  /** The date line, as a date (YYYY-MM-DD), or null when the tab has none that reads as one. */
  stated: string | null;
  statedText: string;
  rows: DocRow[];
}

const MONTH_INDEX: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

// "December 16, 2026", "October 13,, 2026", "NOVEMBER 23,2026", "December 11, 2026."
const DATE_LINE = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*(\d{1,2})(?:st|nd|rd|th)?[\s,.]*(\d{4})[\s.]*$/i;

export const isoDate = (year: number, month: number, day: number): string =>
  `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

/** A date line as YYYY-MM-DD, or null. */
export function readDateLine(text: string): string | null {
  const match = text.trim().match(DATE_LINE);
  if (!match) return null;
  const month = MONTH_INDEX[match[1].slice(0, 3).toLowerCase()];
  const day = Number(match[2]);
  const year = Number(match[3]);
  const date = new Date(Date.UTC(year, month, day));
  if (date.getUTCMonth() !== month || date.getUTCDate() !== day) return null;
  return isoDate(year, month + 1, day);
}

const cellText = (cell: DocCell): string =>
  cell.paragraphs
    .map((p) => p.text)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

interface Placed {
  start: number;
  cell: DocCell;
}

function placeCells(row: DocCell[]): Placed[] {
  let column = 0;
  return row.map((cell) => {
    const placed = { start: column, cell };
    column += cell.span;
    return placed;
  });
}

const cellAt = (row: Placed[], column: number): DocCell | undefined =>
  column < 0 ? undefined : row.find((p) => p.start <= column && column < p.start + p.cell.span)?.cell;

interface Header {
  index: number;
  person: number;
  tasks: number;
  time: number;
  status: number;
  group: boolean;
}

function findHeader(table: DocTable): Header | null {
  for (let index = 0; index < table.rows.length; index += 1) {
    const row = placeCells(table.rows[index]);
    const column = (test: (text: string) => boolean) => row.find((p) => test(cellText(p.cell).toUpperCase()))?.start ?? -1;
    const person = column((t) => t.startsWith('ASSIGNED PERSON'));
    const tasks = column((t) => t === 'TASKS' || t === 'TASK');
    if (person < 0 || tasks < 0) continue;
    const personHeader = cellText(cellAt(row, person)!).toUpperCase();
    return {
      index,
      person,
      tasks,
      time: column((t) => t === 'TIME'),
      status: column((t) => t === 'STATUS'),
      group: /PERSONS|PERSON\(S\)|PERSON\/S/.test(personHeader),
    };
  }
  return null;
}

const cleanLine = (text: string): string =>
  text
    .replace(/\s+/g, ' ')
    .replace(/^[\s•●○◦▪■\-–—*·]+/, '')
    .trim();

/** A short plain line, or one ending in ":", heads the bullets under it ("Postings" and its addresses). */
const isHeading = (paragraph: DocParagraph, text: string): boolean =>
  !paragraph.list && (text.endsWith(':') || text.split(' ').length <= 3);

/**
 * The tasks in a TASKS cell: each bullet is one, and a line break inside a bullet continues it; plain lines are one
 * each. The checklist of the task above: deeper bullets, bullets under a short plain heading ("Postings"), and
 * struck-through bullets, which is how the doc ticks off the addresses under "Posting" and the leads under "Look for
 * listing" (ticked here).
 */
export function readTasks(paragraphs: DocParagraph[]): DocTask[] {
  const tasks: DocTask[] = [];
  let underHeading = false;
  for (const paragraph of paragraphs) {
    const lines = paragraph.list
      ? [paragraph.text.replace(/\n/g, ' ')]
      : paragraph.text.split('\n');
    for (const line of lines) {
      const text = cleanLine(line);
      if (!text) continue;
      const last = tasks[tasks.length - 1];
      if (last && paragraph.list && (paragraph.level > 0 || underHeading || paragraph.struck)) {
        last.details.push(paragraph.struck ? `[x] ${text}` : text);
        continue;
      }
      tasks.push({ text: text.replace(/:$/, ''), details: [] });
      underHeading = isHeading(paragraph, text);
    }
  }
  return tasks;
}

function readTaskTable(table: DocTable): DocRow[] {
  const header = findHeader(table);
  if (!header) return [];
  const rows: DocRow[] = [];
  let person = '';
  let status = '';
  for (const cells of table.rows.slice(header.index + 1)) {
    const row = placeCells(cells);
    const personCell = cellAt(row, header.person);
    if (personCell?.merge !== 'continue') {
      const written = personCell ? cellText(personCell) : '';
      // A blank name cell in INDIVIDUAL TASKS carries on the person above; group rows name their own people.
      if (written || header.group) person = written;
    }
    const statusCell = cellAt(row, header.status);
    if (statusCell?.merge !== 'continue') status = statusCell ? cellText(statusCell) : '';
    const tasksCell = cellAt(row, header.tasks);
    const tasks = tasksCell && tasksCell.merge !== 'continue' ? readTasks(tasksCell.paragraphs) : [];
    if (!person || tasks.length === 0) continue;
    const timeCell = cellAt(row, header.time);
    const time = timeCell && timeCell.merge !== 'continue' ? cellText(timeCell) : '';
    rows.push({ person, tasks, time, status, group: header.group });
  }
  return rows;
}

/** The days in the document: each section (a tab, in a Google Docs download) with a task table. */
export function readDays(blocks: DocBlock[]): DocDay[] {
  const sections: DocBlock[][] = [[]];
  for (const block of blocks) {
    sections[sections.length - 1].push(block);
    if (block.kind === 'p' && block.endsSection) sections.push([]);
  }
  const days: DocDay[] = [];
  for (const section of sections) {
    const tables = section.filter((b): b is DocTable => b.kind === 'table');
    if (!tables.some((table) => findHeader(table))) continue;
    const dateLine = section.find((b): b is DocParagraph => b.kind === 'p' && readDateLine(b.text) !== null);
    days.push({
      tab: days.length + 1,
      stated: dateLine ? readDateLine(dateLine.text) : null,
      statedText: dateLine?.text.trim() ?? '',
      rows: tables.flatMap(readTaskTable),
    });
  }
  return days;
}

// ---------------------------------------------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------------------------------------------

export type DayNote =
  /** The first tab, dated like the one after it: the template. */
  | { kind: 'template' }
  /**
   * The date is the tab before's, does not fit between the tabs around it, or is missing: the weekday after the tab
   * before is taken, when it comes before the next tab's date.
   */
  | { kind: 'repeat' | 'out-of-order' | 'no-date'; guessed: string | null }
  /** Dated after today: left out unless HR changes it. `after` is the date of the tab before. */
  | { kind: 'future'; after: string | null };

export interface DatedDay extends DocDay {
  date: string | null;
  include: boolean;
  note: DayNote | null;
}

export function nextWeekday(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  do date.setUTCDate(date.getUTCDate() + 1);
  while (date.getUTCDay() === 0 || date.getUTCDay() === 6);
  return isoDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

/**
 * The tabs whose stated dates are kept: the most that go up from tab to tab, so one wrong date moves no other day. Of
 * two with the same date it is the first, since the second is the copy.
 */
function tabsInOrder(stated: (string | null)[]): Set<number> {
  const longest = stated.map(() => 0);
  for (let i = stated.length - 1; i >= 0; i -= 1) {
    const date = stated[i];
    if (!date) continue;
    longest[i] = 1;
    for (let j = i + 1; j < stated.length; j += 1) {
      const later = stated[j];
      if (later && later > date) longest[i] = Math.max(longest[i], longest[j] + 1);
    }
  }
  const kept = new Set<number>();
  let left = Math.max(0, ...longest);
  let last = '';
  stated.forEach((date, i) => {
    if (!date || left === 0 || longest[i] !== left || date <= last) return;
    kept.add(i);
    last = date;
    left -= 1;
  });
  return kept;
}

/** Each day's date, and whether it is brought in, as the preview first shows them. */
export function assignDates(days: DocDay[], today: string): DatedDay[] {
  const isTemplate = Boolean(days[0]?.stated && days[1]?.stated && days[0].stated >= days[1].stated);
  const kept = tabsInOrder(days.map((day, i) => (day.stated && day.stated <= today && !(i === 0 && isTemplate) ? day.stated : null)));
  let previous: string | null = null;
  return days.map((day, index) => {
    const stated = day.stated;
    if (index === 0 && isTemplate) return { ...day, date: null, include: false, note: { kind: 'template' } };
    if (stated && kept.has(index)) {
      previous = stated;
      return { ...day, date: stated, include: true, note: null };
    }
    if (stated && stated > today) return { ...day, date: stated, include: false, note: { kind: 'future', after: previous } };
    const kind = !stated ? 'no-date' : stated === previous ? 'repeat' : 'out-of-order';
    const next = days.find((_, i) => i > index && kept.has(i))?.stated;
    const guessed = previous ? nextWeekday(previous) : null;
    if (guessed && guessed <= today && (!next || guessed < next)) {
      previous = guessed;
      return { ...day, date: guessed, include: true, note: { kind, guessed } };
    }
    return { ...day, date: null, include: false, note: { kind, guessed: null } };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------------------------------------------

const TITLE = /^(?:SIR|MA'?AM|MAAM|MAM|MS|MR|MRS|MISS)\.?\s+/;

/** A name as the import keys it: capitals, no "Sir"/"Ma'am", no trailing punctuation. */
export function cleanPersonName(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[’‘`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .replace(TITLE, '')
    .replace(/[\s:;,.]+$/, '')
    .trim();
}

/** The people a group task names: "Vince, Bea, Rex & Joseph". */
export const splitGroup = (written: string): string[] =>
  written
    .split(/\s*(?:,|&|\/|\+|\band\b|\n)\s*/i)
    .map(cleanPersonName)
    .filter(Boolean);

const letters = (text: string): string => text.toUpperCase().replace(/[^A-Z]/g, '');

/** The people a row is for. Two are sometimes written in one individual row too ("Noeme, Raphael"). */
const peopleOf = (row: DocRow): string[] => splitGroup(row.person);

/** "CHRISTOPHER (CJ)" → CHRISTOPHER, CJ; "AR-JEE" → ARJEE. */
function nameKeys(clean: string): string[] {
  const inside = clean.match(/\(([^)]+)\)/)?.[1] ?? '';
  const outside = clean.replace(/\([^)]*\)/g, ' ').trim();
  const keys = [letters(outside), letters(outside.split(' ')[0] ?? ''), letters(inside)];
  return [...new Set(keys.filter(Boolean))];
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const above = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[b.length];
}

export type MatchKind = 'exact' | 'alias' | 'close' | 'ambiguous' | 'none';

export interface NameMatch {
  kind: MatchKind;
  /** The intern it matched, for exact, alias and close. */
  profile?: InternProfile;
  /** The interns it could be, for close and ambiguous. */
  candidates: InternProfile[];
}

/** Matches one name to the intern list: by name or first name, by a remembered alias, then by a near spelling. */
export function matchName(
  clean: string,
  directory: InternProfile[],
  aliases: Record<string, string>,
): NameMatch {
  const keys = nameKeys(clean);
  if (keys.length === 0) return { kind: 'none', candidates: [] };
  const firstKey = (p: InternProfile) => letters(p.display_name.split(' ')[0] ?? '') || letters(p.full_name.split(' ')[0] ?? '');
  const ownKeys = (p: InternProfile) =>
    new Set([letters(p.display_name), firstKey(p), letters(p.full_name.split(' ')[0] ?? ''), letters(p.full_name)].filter(Boolean));

  const unique = (list: InternProfile[]) => [...new Map(list.map((p) => [p.employee_no || p.display_name, p])).values()];

  const byName = unique(directory.filter((p) => keys.some((k) => ownKeys(p).has(k))));
  if (byName.length === 1) return { kind: 'exact', profile: byName[0], candidates: byName };
  if (byName.length > 1) return { kind: 'ambiguous', candidates: byName };

  const aliasEmp = Object.entries(aliases).find(([alias]) => keys.includes(letters(alias)))?.[1];
  const byAlias = aliasEmp ? directory.find((p) => p.employee_no.trim().toUpperCase() === aliasEmp.trim().toUpperCase()) : undefined;
  if (byAlias) return { kind: 'alias', profile: byAlias, candidates: [byAlias] };

  const near = unique(
    directory.filter((p) => {
      const own = firstKey(p);
      // A short form of their name (RAPH → RAPHAEL), or a long name spelt a little differently (LORAINNE → LORRAINE).
      // Not a longer name (JOSEPH is not JOSE), nor a short one a letter off (ANDREI is not ANDREA).
      return keys.some(
        (k) => (k.length >= 3 && own.length > k.length && own.startsWith(k)) || (Math.min(k.length, own.length) >= 7 && distance(k, own) <= 2),
      );
    }),
  );
  if (near.length === 1) return { kind: 'close', profile: near[0], candidates: near };
  if (near.length > 1) return { kind: 'ambiguous', candidates: near };
  return { kind: 'none', candidates: [] };
}

export type NameChoice = { kind: 'intern'; employeeNo: string } | { kind: 'as-written' } | { kind: 'skip' };

export interface NameEntry {
  /** cleanPersonName of what is written. */
  name: string;
  match: NameMatch;
  /** Task lines with this name, and on how many days. */
  rows: number;
  days: number;
}

/** Every name in the days, matched; the ones to look at first. */
export function collectNames(days: DocDay[], directory: InternProfile[], aliases: Record<string, string>): NameEntry[] {
  const seen = new Map<string, { rows: number; days: Set<number> }>();
  for (const day of days) {
    for (const row of day.rows) {
      const names = peopleOf(row);
      for (const name of names) {
        if (!name) continue;
        const entry = seen.get(name) ?? { rows: 0, days: new Set<number>() };
        entry.rows += row.tasks.length;
        entry.days.add(day.tab);
        seen.set(name, entry);
      }
    }
  }
  const order: Record<MatchKind, number> = { ambiguous: 0, close: 1, none: 2, alias: 3, exact: 4 };
  return [...seen.entries()]
    .map(([name, { rows, days: on }]) => ({ name, match: matchName(name, directory, aliases), rows, days: on.size }))
    .sort((a, b) => order[a.match.kind] - order[b.match.kind] || b.rows - a.rows || a.name.localeCompare(b.name));
}

/** What the preview picks first: the intern it matched, or the name as written. */
export function defaultChoice(match: NameMatch): NameChoice {
  return match.profile ? { kind: 'intern', employeeNo: match.profile.employee_no } : { kind: 'as-written' };
}

// ---------------------------------------------------------------------------------------------------------------
// Counts, status and the plan
// ---------------------------------------------------------------------------------------------------------------

// "1 Listing", "2 listings", "1 Inquiiry", "3 INQUIRIES", "2 inq."
const LISTINGS = /(\d+)\s*list[a-z()]*\.?/gi;
const INQUIRIES = /(\d+)\s*inq[a-z()]*\.?/gi;

/**
 * Listings and inquiries written in TIME, and the time that is left ("9:00 AM"). Text with no count stays as written;
 * a bare number is kept too, and marked unclear: it could be either.
 */
export function readCounts(written: string): { listings: number; inquiries: number; time: string; unclear: boolean } {
  const trimmed = written.replace(/\s+/g, ' ').trim();
  let listings = 0;
  let inquiries = 0;
  const rest = trimmed
    .replace(LISTINGS, (_, n: string) => {
      listings += Number(n);
      return ' ';
    })
    .replace(INQUIRIES, (_, n: string) => {
      inquiries += Number(n);
      return ' ';
    });
  if (listings === 0 && inquiries === 0) {
    const time = /^[-–—]$/.test(trimmed) ? '' : trimmed;
    return { listings, inquiries, time, unclear: /^\d+$/.test(time) };
  }
  // What joined the counts ("1 listing, 1 inquiry", "3 Listing & 1 Inquiry") goes with them.
  const time = rest
    .replace(/\s+(?:and|&|\+)\s+/gi, ' ')
    .replace(/^[\s,;&+\-–—]+|[\s,;&+\-–—]+$/g, '')
    .replace(/^(?:and|&)\s+|\s+(?:and|&)$/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  return { listings, inquiries, time, unclear: false };
}

export function readStatus(written: string): TaskStatus {
  const text = written.toLowerCase();
  if (/complete|done|finished/.test(text)) return 'Completed';
  if (/block|on hold|hold/.test(text)) return 'Blocked';
  // "In progress", "Not started" (this app has no such status) and blank.
  return 'In progress';
}

export interface PlannedDay {
  tab: number;
  date: string;
  /** Task rows to add, and for how many people. */
  add: number;
  people: number;
  /** People left out because the app already has tasks for them that day. */
  alreadyLogged: string[];
  listings: number;
  inquiries: number;
}

export interface ImportPlan {
  tasks: TaskRecord[];
  days: PlannedDay[];
  listings: number;
  inquiries: number;
  /** Person-days already in the app (or in an earlier tab with the same date), left out. */
  alreadyLogged: number;
  /** Task lines left out because their name is set to Skip. */
  skippedLines: number;
  /** Times that are a bare number, kept in Time as written. */
  unclearCounts: number;
}

let sequence = 0;
/** "task-<time made>-import<n>-<random>": the import's rows are told from typed ones by their id (see lastImport). */
const newTaskId = (): string => `task-${Date.now()}-import${(sequence += 1)}-${Math.random().toString(36).slice(2, 7)}`;

const IMPORTED_ID = /^task-(\d+)-import\d+-/;

export interface ImportBatch {
  ids: string[];
  /** When it was imported (ms). */
  at: number;
  first: string;
  last: string;
}

/**
 * The rows the last import added, for Undo import. An import makes all its rows at once, so they are the newest
 * imported rows down to the first gap of more than `gapMs` between their times; an earlier import is further back.
 * Rows typed in the app have ids without "import" and are never among them.
 */
export function lastImport(tasks: TaskRecord[], gapMs = 10_000): ImportBatch | null {
  const imported = tasks
    .map((task) => ({ task, at: Number(task.id.match(IMPORTED_ID)?.[1]) }))
    .filter((row) => Number.isFinite(row.at))
    .sort((a, b) => b.at - a.at);
  if (imported.length === 0) return null;
  const batch = [imported[0]];
  for (let i = 1; i < imported.length && imported[i - 1].at - imported[i].at <= gapMs; i += 1) batch.push(imported[i]);
  const dates = batch.map((row) => row.task.date).sort();
  return { ids: batch.map((row) => row.task.id), at: batch[0].at, first: dates[0], last: dates[dates.length - 1] };
}

const isStarter = (text: string): boolean => text.trim().toLowerCase() === STARTER_TASK.toLowerCase();

/** The doc says no more of the day's starting task than the app does. */
function sameAsStarted(row: DocRow, started: TaskRecord | undefined): boolean {
  if (!started || !isStarter(row.tasks[0].text) || row.tasks[0].details.length > 0) return false;
  const read = readCounts(row.time);
  const status = readStatus(row.status);
  return (
    !read.time &&
    read.listings <= started.listingsCount &&
    read.inquiries <= started.inquiriesCount &&
    (status === started.status || status === 'In progress')
  );
}

/**
 * The task rows to add, from the days brought in, the name choices and what the app already has. An intern with tasks on a day is
 * left out for it, unless all they have is the task a day starts with: the doc's line for it then fills that row in,
 * under its own id, and keeps a count or a status already given to it.
 */
export function planImport({
  days,
  choices,
  names,
  directory,
  existing,
  makeId = newTaskId,
}: {
  days: DatedDay[];
  choices: Record<string, NameChoice>;
  names: NameEntry[];
  directory: InternProfile[];
  existing: TaskRecord[];
  makeId?: () => string;
}): ImportPlan {
  const byEmp = new Map(directory.map((p) => [p.employee_no.trim().toUpperCase(), p]));
  const taken = new Set<string>();
  const starters = new Map<string, TaskRecord>();
  for (const task of existing) {
    const keys = [`${task.date}|N:${task.assignedPerson.trim().toUpperCase()}`];
    if (task.employeeNo) keys.push(`${task.date}|E:${task.employeeNo.trim().toUpperCase()}`);
    const starter = isStarter(task.task) && !task.time && !task.details?.length;
    for (const key of keys) {
      if (starter && !starters.has(key)) starters.set(key, task);
      else taken.add(key);
    }
  }

  const plan: ImportPlan = { tasks: [], days: [], listings: 0, inquiries: 0, alreadyLogged: 0, skippedLines: 0, unclearCounts: 0 };
  const matchOf = new Map(names.map((n) => [n.name, n.match]));

  const resolve = (name: string): { assignedPerson: string; employeeNo?: string } | null => {
    const choice = choices[name] ?? defaultChoice(matchOf.get(name) ?? { kind: 'none', candidates: [] });
    if (choice.kind === 'skip') return null;
    if (choice.kind === 'intern') {
      const profile = byEmp.get(choice.employeeNo.trim().toUpperCase());
      if (profile) return { assignedPerson: profile.display_name.trim().toUpperCase(), employeeNo: profile.employee_no };
    }
    return { assignedPerson: name };
  };

  for (const day of days) {
    if (!day.include || !day.date) continue;
    const [year, month, dayOfMonth] = day.date.split('-').map(Number);
    const people = new Map<string, { who: { assignedPerson: string; employeeNo?: string }; rows: { row: DocRow; counts: boolean }[] }>();
    for (const row of day.rows) {
      let counts = !row.group;
      for (const name of peopleOf(row)) {
        const who = resolve(name);
        if (!who) {
          plan.skippedLines += row.tasks.length;
          continue;
        }
        const key = who.employeeNo ? `E:${who.employeeNo.trim().toUpperCase()}` : `N:${who.assignedPerson}`;
        const entry = people.get(key) ?? { who, rows: [] };
        // What two people found together is counted once, for the first of them.
        entry.rows.push({ row, counts });
        counts = false;
        people.set(key, entry);
      }
    }

    const planned: PlannedDay = { tab: day.tab, date: day.date, add: 0, people: 0, alreadyLogged: [], listings: 0, inquiries: 0 };
    for (const [key, { who, rows }] of people) {
      const started = starters.get(`${day.date}|${key}`) ?? starters.get(`${day.date}|N:${who.assignedPerson}`);
      const texts = rows.flatMap(({ row }) => row.tasks.map((task) => task.text));
      const nothingMore = texts.length === 1 && rows.every(({ row }) => sameAsStarted(row, started));
      const logged =
        taken.has(`${day.date}|${key}`) ||
        taken.has(`${day.date}|N:${who.assignedPerson}`) ||
        // Counts typed into it have no line of the doc's to go with, and may be on another of its lines.
        Boolean(started && !texts.some(isStarter) && (started.listingsCount || started.inquiriesCount)) ||
        nothingMore;
      if (logged) {
        planned.alreadyLogged.push(who.assignedPerson);
        plan.alreadyLogged += 1;
        continue;
      }
      taken.add(`${day.date}|${key}`);
      taken.add(`${day.date}|N:${who.assignedPerson}`);
      planned.people += 1;
      let starter = started;
      for (const { row, counts } of rows) {
        const read = counts ? readCounts(row.time) : { listings: 0, inquiries: 0, time: row.time, unclear: false };
        if (read.unclear) plan.unclearCounts += 1;
        const status = readStatus(row.status);
        row.tasks.forEach((task, index) => {
          const first = index === 0;
          const filled = isStarter(task.text) ? starter : undefined;
          if (filled) starter = undefined;
          const listings = Math.max(first ? read.listings : 0, filled?.listingsCount ?? 0);
          const inquiries = Math.max(first ? read.inquiries : 0, filled?.inquiriesCount ?? 0);
          plan.tasks.push({
            id: filled?.id ?? makeId(),
            year,
            month,
            day: dayOfMonth,
            date: day.date!,
            assignedPerson: who.assignedPerson,
            employeeNo: who.employeeNo,
            task: task.text,
            time: first ? read.time : '',
            listingsCount: listings,
            inquiriesCount: inquiries,
            status: filled && filled.status !== 'In progress' ? filled.status : status,
            details: task.details.map((d) => (status === 'Completed' && !d.startsWith('[x] ') ? `[x] ${d}` : d)),
          });
          planned.add += 1;
          planned.listings += listings;
          planned.inquiries += inquiries;
        });
      }
    }
    plan.listings += planned.listings;
    plan.inquiries += planned.inquiries;
    plan.days.push(planned);
  }
  return plan;
}
