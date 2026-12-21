/**
 * The arithmetic behind the Daily Report's day (components/DayReport.tsx): the interns on a day and their tasks, the
 * figures for the day, which tasks a search and the status filter keep, where the listings and inquiries counters
 * write, and which of the two views this computer used last.
 */
import type { TaskRecord, TaskStatus } from '../types';
import { formatTitleCaseName } from '../data/internDirectory';

/** One intern at a time, or every intern on the day (the Google Doc's grouped sheet). */
export type DayView = 'one' | 'all';
export type StatusFilter = 'all' | 'In progress' | 'Blocked';
export type CountField = 'listingsCount' | 'inquiriesCount';

/** An intern on one day, with that day's tasks: the task that holds the listings and inquiries comes first. */
export interface PersonTaskGroup {
  groupKey: string;
  year: number;
  month: number;
  day: number;
  person: string;
  tasks: TaskRecord[];
}

export interface Tally {
  total: number;
  done: number;
  inProgress: number;
  blocked: number;
  listings: number;
  inquiries: number;
}

/** A record saved before statuses existed reads as In progress. */
export const statusOf = (t: TaskRecord): TaskStatus => t.status || 'In progress';

export const personKey = (name: string): string => name.trim().toUpperCase();

/** "BEA" → "Bea", "MA'AM JEAN" → "Ma'am Jean", "JM" stays: names are kept in capitals, as the Google Doc writes them. */
export const displayName = (person: string): string => formatTitleCaseName(person) || person;

export const initialOf = (person: string): string => displayName(person).charAt(0) || '?';

/** How likely a task is to be the one the day's listings and inquiries are logged on. */
function countRowScore(task: TaskRecord): number {
  const lower = task.task.toLowerCase();
  if (lower.includes('look for') && (lower.includes('listing') || lower.includes('inquir'))) return 3;
  if ((task.listingsCount || 0) > 0 || (task.inquiriesCount || 0) > 0) return 2;
  if (lower.includes('listing') || lower.includes('inquir')) return 1;
  return 0;
}

/**
 * Who a group is, across days and renames: their employee number when a task carries one (a rename the directory
 * undoes keeps it), else their name.
 */
export function groupId(group: PersonTaskGroup): string {
  const emp = group.tasks.find((t) => t.employeeNo?.trim())?.employeeNo?.trim().toUpperCase();
  return emp ? `emp:${emp}` : `name:${group.person}`;
}

/**
 * Whether the intern list names a group's intern: a task of theirs carries an employee number the list has. Their name
 * then follows the list (the page puts it back), so they change to another intern instead of being renamed.
 */
export function isListedGroup(group: PersonTaskGroup, listedEmployeeNos: ReadonlySet<string>): boolean {
  return group.tasks.some((t) => {
    const emp = t.employeeNo?.trim().toUpperCase();
    return Boolean(emp) && listedEmployeeNos.has(emp as string);
  });
}

/** Who a group's intern can change to: the active interns not on that day yet (themselves included). */
export function swapChoices(
  group: PersonTaskGroup,
  groups: readonly PersonTaskGroup[],
  activeInterns: readonly string[]
): string[] {
  const onDay = new Set(
    groups
      .filter((g) => g.year === group.year && g.month === group.month && g.day === group.day)
      .map((g) => g.person)
  );
  onDay.add(group.person);
  return activeInterns.filter((p) => !onDay.has(personKey(p)));
}

/** Each intern's tasks on each day, in the order the tasks come (sort them by day, then name, first). */
export function groupByPerson(tasks: readonly TaskRecord[]): PersonTaskGroup[] {
  const groups = new Map<string, PersonTaskGroup>();
  for (const task of tasks) {
    const person = personKey(task.assignedPerson);
    const key = `${task.year}-${task.month}-${task.day}-${person}`;
    let group = groups.get(key);
    if (!group) {
      group = { groupKey: key, year: task.year, month: task.month, day: task.day, person, tasks: [] };
      groups.set(key, group);
    }
    group.tasks.push(task);
  }
  const list = Array.from(groups.values());
  for (const group of list) group.tasks.sort((a, b) => countRowScore(b) - countRowScore(a));
  return list;
}

export function tally(tasks: readonly TaskRecord[]): Tally {
  const t: Tally = { total: 0, done: 0, inProgress: 0, blocked: 0, listings: 0, inquiries: 0 };
  for (const task of tasks) {
    t.total++;
    const status = statusOf(task);
    if (status === 'Completed') t.done++;
    else if (status === 'Blocked') t.blocked++;
    else t.inProgress++;
    t.listings += task.listingsCount || 0;
    t.inquiries += task.inquiriesCount || 0;
  }
  return t;
}

/** The search box: a name, a task, a time or a checklist line. An intern's name keeps all of their tasks. */
export function matchesSearch(task: TaskRecord, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    task.assignedPerson.toLowerCase().includes(q) ||
    task.task.toLowerCase().includes(q) ||
    (task.time || '').toLowerCase().includes(q) ||
    Boolean(task.details?.some((d) => d.toLowerCase().includes(q)))
  );
}

export const matchesFilter = (task: TaskRecord, filter: StatusFilter): boolean =>
  filter === 'all' || statusOf(task) === filter;

/** "5 tasks · all done", "3 of 5 done". */
export function progressMeta(t: Tally): string {
  if (t.total === 0) return 'No tasks';
  if (t.done === t.total) return t.total === 1 ? '1 task · done' : `${t.total} tasks · all done`;
  return `${t.done} of ${t.total} done`;
}

/** What still needs a look: blocked before in progress. */
export function progressFlag(t: Tally): { text: string; tone: 'blocked' | 'prog' } | null {
  if (t.blocked > 0) return { text: `${t.blocked} blocked`, tone: 'blocked' };
  if (t.inProgress > 0) return { text: `${t.inProgress} in progress`, tone: 'prog' };
  return null;
}

export const donePercent = (t: Tally): number => (t.total ? Math.round((t.done / t.total) * 100) : 0);

/** The intern's listings (or inquiries) for the day: the counter beside the name shows the whole day's. */
export const groupCount = (group: PersonTaskGroup, field: CountField): number =>
  group.tasks.reduce((sum, t) => sum + (t[field] || 0), 0);

/**
 * Which task one more or one fewer goes on. One more goes on the task that holds the counts (the first); one fewer
 * comes off that task while it has any, then off the first other task that has some (an imported day can hold them
 * elsewhere). Null when there is nothing to take away.
 */
export function stepTarget(group: PersonTaskGroup, field: CountField, delta: number): string | null {
  const [first] = group.tasks;
  if (!first || delta === 0) return null;
  if (delta > 0) return first.id;
  return group.tasks.find((t) => (t[field] || 0) > 0)?.id ?? null;
}

/** A total typed into the counter: the task that holds the counts takes what the other tasks don't already hold. */
export function totalTarget(
  group: PersonTaskGroup,
  field: CountField,
  total: number
): { id: string; value: number } | null {
  const [first, ...rest] = group.tasks;
  if (!first) return null;
  const wanted = Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0;
  const elsewhere = rest.reduce((sum, t) => sum + (t[field] || 0), 0);
  return { id: first.id, value: Math.max(0, wanted - elsewhere) };
}

/** "Bea", "Bea and Carlo", "Bea, Carlo and Denise". */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Which view this computer used last. Not under apg_dpr_: opening the records clears those keys. */
export const DAY_VIEW_KEY = 'apg-progress-day-view';

type ViewStore = Pick<Storage, 'getItem' | 'setItem'>;

function localStore(): ViewStore | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadDayView(store: ViewStore | null = localStore()): DayView {
  try {
    return store?.getItem(DAY_VIEW_KEY) === 'all' ? 'all' : 'one';
  } catch {
    return 'one';
  }
}

export function saveDayView(view: DayView, store: ViewStore | null = localStore()): void {
  try {
    store?.setItem(DAY_VIEW_KEY, view);
  } catch {
    // Remembering the view is a convenience.
  }
}
