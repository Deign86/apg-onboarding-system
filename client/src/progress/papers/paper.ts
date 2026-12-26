/**
 * What Daily Progress's documents print: the progress report, the weekly school report and the intern turnover. Each is
 * described once here, as a paper (its title, its lines and its tables), and drawn twice from that: as a PDF
 * (pdfPaper.ts) and as a Word file (wordPaper.ts), so the two never say different things.
 *
 * The look is Keystone's own paper: a centred gold title, the company's logo and address over a gold line, and a ruled
 * table whose rows are shaded one intern (or one day) at a time.
 */
import { DEFAULT_SETTINGS } from '@apg/shared';
import { MONTH_NAMES } from '../data/defaultTasks';
import type { TaskRecord, TurnoverRow } from '../types';
import { groupByPerson, type PersonTaskGroup, statusOf, tally } from '../utils/dayReport';

export type Tone = 'ink' | 'muted' | 'gold' | 'green' | 'red';

export interface Run {
  text: string;
  bold?: boolean;
}

/** One paragraph of a cell. */
export interface Line {
  runs: Run[];
  tone?: Tone;
  /** The weight of the words that are not bold: 'medium' for a task's name. */
  weight?: 'medium' | 'bold';
  /** A size smaller: a checklist line. */
  small?: boolean;
  /** What stands before the line, which its wrapped lines are set in from. */
  mark?: 'done' | 'open' | 'bullet' | 'dash';
}

export type Cell = Line[];

export interface Column {
  title: string;
  /** Its share of the table's width. */
  width: number;
  /** Centred both ways, as the turnover's second column. */
  centre?: boolean;
}

/** Rows that belong together: one intern's tasks beside their name, or a single row. Every other group is shaded. */
export interface Group {
  /** The first cell, beside all of the group's rows. */
  head?: { cell: Cell; name: string };
  rows: Cell[][];
}

export type Block =
  /** The line over a day's table. */
  | { kind: 'heading'; text: string; aside?: string }
  /** The paper's facts in a shaded band: a label and what it is. */
  | { kind: 'facts'; facts: [label: string, value: string][] }
  /** A name over a role, centred in a shaded band. */
  | { kind: 'person'; name: string; role: string }
  | { kind: 'table'; columns: Column[]; groups: Group[] }
  | { kind: 'signatures'; signers: [name: string, role: string][] };

export interface Paper {
  title: string;
  /** On the right of the letterhead: what the paper covers, and a line under it. */
  covers?: [string, string];
  /** At the foot of every page, beside its number. */
  foot: string;
  blocks: Block[];
}

export const COMPANY = {
  name: DEFAULT_SETTINGS.companyName,
  address: DEFAULT_SETTINGS.companyAddress,
};

const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** "6 listings, 2 inquiries", leaving out what there is none of. */
export function found(listings: number, inquiries: number): string {
  return [listings > 0 && count(listings, 'listing'), inquiries > 0 && count(inquiries, 'inquiry', 'inquiries')]
    .filter(Boolean)
    .join(', ');
}

const plain = (text: string, line: Omit<Line, 'runs'> = {}): Line => ({ runs: [{ text }], ...line });

/** A line with **double asterisks** around its bold words, as the turnover keeps them. */
export function boldRuns(text: string): Run[] {
  return text
    .split(/(\*\*.+?\*\*)/g)
    .filter(Boolean)
    .map((part) => (/^\*\*.+\*\*$/.test(part) ? { text: part.slice(2, -2), bold: true } : { text: part }));
}

const STATUS_TONE: Record<string, Tone> = { Completed: 'green', Blocked: 'red', 'In progress': 'gold' };

function taskCell(task: TaskRecord): Cell {
  const counts = found(task.listingsCount || 0, task.inquiriesCount || 0);
  return [
    ...task.task.split(/\r?\n/).map((text) => plain(text, { weight: 'medium' })),
    ...(counts ? [plain(counts, { tone: 'gold', weight: 'medium', small: true })] : []),
    ...(task.details ?? []).map((item): Line => {
      const done = /^\[[xX]\]/.test(item);
      const text = item.replace(/^\[[xX\s]?\]\s*/, '');
      return plain(text, { mark: done ? 'done' : 'open', tone: done ? 'muted' : 'ink', small: true });
    }),
  ];
}

const personGroup = (group: PersonTaskGroup): Group => ({
  head: { cell: [plain(group.person, { weight: 'bold' })], name: group.person },
  rows: group.tasks.map((task) => {
    const time = (task.time || '').trim();
    const status = statusOf(task);
    return [
      taskCell(task),
      [plain(time ? time.replace(/\s+-\s+/g, ' – ') : '—', { small: true, tone: time ? 'ink' : 'muted' })],
      [plain(status, { small: true, weight: 'bold', tone: STATUS_TONE[status] ?? 'ink' })],
    ];
  }),
});

const REPORT_COLUMNS: Column[] = [
  { title: 'Intern', width: 84 },
  { title: 'Task', width: 257 },
  { title: 'Time', width: 102 },
  { title: 'Status', width: 68 },
];

/** The progress report of a day, a week or a month. The tasks come sorted by day, then by intern. */
export function progressPaper(tasks: readonly TaskRecord[], periodLabel: string, scope: 'daily' | 'weekly' | 'monthly'): Paper {
  const days = new Map<string, PersonTaskGroup[]>();
  for (const group of groupByPerson(tasks)) {
    const key = `${group.year}-${group.month}-${group.day}`;
    days.set(key, [...(days.get(key) ?? []), group]);
  }
  const weekday = (g: PersonTaskGroup) => new Date(g.year, g.month - 1, g.day).toLocaleDateString('en-US', { weekday: 'long' });
  const interns = new Set(tasks.map((t) => t.assignedPerson.trim().toUpperCase())).size;
  const totals = `${count(interns, 'intern')}, ${count(tasks.length, 'task')}`;
  const all = Array.from(days.values());

  return {
    title: 'Daily Progress Report',
    // A day's report names its weekday here and has its totals over the table; a longer one names each day there.
    covers: [periodLabel, scope === 'daily' && all[0] ? weekday(all[0][0]) : totals],
    foot: `Daily Progress Report, ${periodLabel}`,
    blocks: all.flatMap((groups): Block[] => {
      const first = groups[0];
      const sums = tally(groups.flatMap((g) => g.tasks));
      return [
        {
          kind: 'heading',
          text: scope === 'daily' ? totals : `${weekday(first)}, ${MONTH_NAMES[first.month - 1]} ${first.day}, ${first.year}`,
          aside: found(sums.listings, sums.inquiries),
        },
        { kind: 'table', columns: REPORT_COLUMNS, groups: groups.map(personGroup) },
      ];
    }),
  };
}

/** An activity as it was logged or typed: its bullets hang, whatever was typed for them. */
function activityCell(text: string, none: string): Cell {
  if (!text.trim()) return [plain(none, { tone: 'muted' })];
  return text
    .trim()
    .split(/\r?\n/)
    .map((raw): Line => {
      const bullet = raw.match(/^\s*([•\-*–])\s+(.*)$/);
      if (!bullet) return plain(raw);
      return plain(bullet[2], { mark: bullet[1] === '-' || bullet[1] === '–' ? 'dash' : 'bullet' });
    });
}

export interface SchoolReport {
  intern: string;
  period: string;
  /** What they did each day, or the whole week's summary. */
  work: { date: string; day: string; activities: string }[] | { summary: string };
}

export function schoolPaper({ intern, period, work }: SchoolReport): Paper {
  const table: Block =
    'summary' in work
      ? {
          kind: 'table',
          columns: [
            { title: 'Week', width: 130 },
            { title: 'Weekly accomplishment summary', width: 381 },
          ],
          groups: [
            { rows: [[[plain(period, { weight: 'bold' })], activityCell(work.summary, 'No recorded activities for the selected period.')]] },
          ],
        }
      : {
          kind: 'table',
          columns: [
            { title: 'Date', width: 108 },
            { title: 'Day', width: 76 },
            { title: 'Activities', width: 327 },
          ],
          groups: work.map((row) => ({
            rows: [
              [[plain(row.date, { weight: 'bold' })], [plain(row.day)], activityCell(row.activities, 'No recorded activities.')],
            ],
          })),
        };

  return {
    title: 'Weekly Internship Accomplishment Report',
    foot: `Weekly Internship Accomplishment Report, ${intern}`,
    blocks: [
      {
        kind: 'facts',
        facts: [
          ['Intern name', intern],
          ['Period covered', period],
        ],
      },
      table,
      {
        kind: 'signatures',
        signers: [
          [intern || 'Student Intern', 'Prepared by (Student Intern)'],
          ['Immediate Supervisor', 'Noted & Verified by · Alpha Premier Group'],
        ],
      },
    ],
  };
}

export function turnoverPaper(name: string, role: string, rows: readonly Pick<TurnoverRow, 'jobTask' | 'turnoverTo'>[]): Paper {
  return {
    title: 'Intern Turnover Document',
    foot: `Intern Turnover Document, ${name}`,
    blocks: [
      { kind: 'person', name, role },
      {
        kind: 'table',
        columns: [
          { title: 'Job tasks', width: 311 },
          { title: 'Turnover', width: 200, centre: true },
        ],
        groups: rows.map((row) => ({
          rows: [
            [
              (row.jobTask || '').trim().split(/\r?\n/).map((line) => ({ runs: boldRuns(line) })),
              (row.turnoverTo || '').trim().split(/\r?\n/).map((line) => plain(line, { weight: 'medium' })),
            ],
          ],
        })),
      },
    ],
  };
}
