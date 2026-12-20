/**
 * Import from Google Doc: reads the Word download of the office's Daily Progress Report Google Doc
 * (utils/googleDocImport.ts) and shows what it will add (each tab's date, who each name is) before adding anything.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CircleCheck, FileText, FileUp, Info, LoaderCircle, TriangleAlert, Undo2, X } from 'lucide-react';
import type { InternProfile, TaskRecord } from '../types';
import { getHistoricalAliases } from '../data/internDirectory';
import { batchDeleteTaskRows, batchUpsertTaskRows, loadTasks } from '../services/storage';
import { NOT_A_DOCX, readDocxBlocks } from '../utils/docxBlocks';
import {
  assignDates,
  collectNames,
  defaultChoice,
  isoDate,
  lastImport,
  planImport,
  readDays,
  type DatedDay,
  type DayNote,
  type ImportBatch,
  type NameChoice,
  type NameEntry,
} from '../utils/googleDocImport';

interface GoogleDocImportDialogProps {
  isOpen: boolean;
  onClose: () => void;
  internDirectory: InternProfile[];
  /** After rows are added or an import is undone: the app shows the change. */
  onRecordsChanged: () => void;
  onShowMonth: (year: number, month: number) => void;
}

interface Loaded {
  fileName: string;
  days: DatedDay[];
  existing: TaskRecord[];
}

interface Done {
  tasks: number;
  days: number;
  first: string;
  last: string;
}

/** HR's answers for names, kept on this computer for the next import: name → choice. */
// Not under apg_dpr_: opening the records clears those keys.
const REMEMBERED_NAMES = 'apg-progress-google-doc-import-names';

function loadRememberedNames(): Record<string, NameChoice> {
  try {
    const value = JSON.parse(window.localStorage.getItem(REMEMBERED_NAMES) || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

function rememberNames(choices: Record<string, NameChoice>): void {
  try {
    window.localStorage.setItem(REMEMBERED_NAMES, JSON.stringify({ ...loadRememberedNames(), ...choices }));
  } catch {
    // Remembering is a convenience: the import itself is done.
  }
}

const formatWhen = (ms: number): string =>
  new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

const todayIso = (): string => {
  const now = new Date();
  return isoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
};

const partsOf = (iso: string) => iso.split('-').map(Number) as [number, number, number];

function formatDate(iso: string, withWeekday = false): string {
  const [year, month, day] = partsOf(iso);
  return new Date(year, month - 1, day).toLocaleDateString('en-US', {
    weekday: withWeekday ? 'short' : undefined,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatRange(first: string, last: string): string {
  if (first === last) return formatDate(first);
  const [y1, m1, d1] = partsOf(first);
  const start = new Date(y1, m1 - 1, d1).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: y1 === partsOf(last)[0] ? undefined : 'numeric',
  });
  return `${start} – ${formatDate(last)}`;
}

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

function noteText(note: DayNote, day: DatedDay): string {
  switch (note.kind) {
    case 'template':
      return 'Looks like the template: dated the same as the tab after it. Left out.';
    case 'repeat':
      return note.guessed
        ? 'Same date as a tab before it, so likely copied without changing the date. Taken as the next weekday.'
        : 'Same date as a tab before it. Left out: set its date to bring it in.';
    case 'no-date':
      return note.guessed
        ? 'No date line. Taken as the next weekday after the tab before.'
        : 'No date line. Left out: set its date to bring it in.';
    case 'future':
      return note.after
        ? `Dated after today. It comes after the ${formatDate(note.after)} tab: if it is an earlier day, set its date.`
        : `Dated after today (${day.statedText}). Set its date to bring it in.`;
  }
}

function reasonText(entry: NameEntry): string {
  const { match } = entry;
  const who = (p: InternProfile) => p.full_name || p.display_name;
  switch (match.kind) {
    case 'exact':
      return `Matched ${who(match.profile!)}`;
    case 'alias':
      return `Known name of ${who(match.profile!)}`;
    case 'close':
      return `Close to ${who(match.profile!)}: check it is them`;
    case 'ambiguous':
      return `Could be ${match.candidates.map(who).join(' or ')}: pick one`;
    case 'none':
      return 'Not on the intern list';
  }
}

const choiceValue = (choice: NameChoice): string =>
  choice.kind === 'intern' ? `intern:${choice.employeeNo}` : choice.kind;

const choiceFrom = (value: string): NameChoice =>
  value.startsWith('intern:') ? { kind: 'intern', employeeNo: value.slice(7) } : value === 'skip' ? { kind: 'skip' } : { kind: 'as-written' };

const fieldClass =
  'rounded-md border border-[#383A44] bg-[#1B1C20] px-2.5 py-1.5 text-xs text-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E5B85C]/60';

export const GoogleDocImportDialog: React.FC<GoogleDocImportDialogProps> = ({
  isOpen,
  onClose,
  internDirectory,
  onRecordsChanged,
  onShowMonth,
}) => {
  const [stage, setStage] = useState<'pick' | 'reading' | 'preview' | 'done' | 'undo' | 'undone'>('pick');
  const [error, setError] = useState<string | null>(null);
  const [readingName, setReadingName] = useState('');
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [choices, setChoices] = useState<Record<string, NameChoice>>({});
  const [done, setDone] = useState<Done | null>(null);
  // The rows the last import added (Undo import), and what an undo removed.
  const [last, setLast] = useState<ImportBatch | null>(null);
  const [undone, setUndone] = useState<ImportBatch | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    opener.current = document.activeElement as HTMLElement | null;
    setStage('pick');
    setError(null);
    setLoaded(null);
    setChoices({});
    setDone(null);
    setUndone(null);
    setLast(lastImport(loadTasks().tasks));
    window.setTimeout(() => dialog.current?.focus(), 0);
    return () => opener.current?.focus?.();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const byEmp = useMemo(
    () => new Map(internDirectory.map((p) => [p.employee_no.trim().toUpperCase(), p])),
    [internDirectory],
  );

  // The names on the days being brought in: ticking a tab in or out changes the list.
  const names = useMemo(
    () => (loaded ? collectNames(loaded.days.filter((d) => d.include && d.date), internDirectory, getHistoricalAliases()) : []),
    [loaded, internDirectory],
  );

  const plan = useMemo(
    () => (loaded ? planImport({ days: loaded.days, choices, names, directory: internDirectory, existing: loaded.existing }) : null),
    [loaded, names, choices, internDirectory],
  );

  const readFile = (file: File) => {
    setError(null);
    if (!/\.docx$/i.test(file.name)) {
      setError(NOT_A_DOCX);
      return;
    }
    setReadingName(file.name);
    setStage('reading');
    file
      .arrayBuffer()
      .then((buffer) => {
        const days = readDays(readDocxBlocks(new Uint8Array(buffer)));
        if (days.length === 0) {
          throw new Error(
            'No days were found in this file. Choose the Word download of the Daily Progress Report doc, where each tab has an INDIVIDUAL TASKS table.',
          );
        }
        const dated = assignDates(days, todayIso());
        const remembered = loadRememberedNames();
        const kept: Record<string, NameChoice> = {};
        for (const entry of collectNames(dated, internDirectory, {})) {
          const choice = remembered[entry.name];
          if (!choice || (choice.kind === 'intern' && !byEmp.has(choice.employeeNo.trim().toUpperCase()))) continue;
          if (choice.kind === 'intern' || choice.kind === 'skip' || choice.kind === 'as-written') kept[entry.name] = choice;
        }
        setChoices(kept);
        setLoaded({ fileName: file.name, days: dated, existing: loadTasks().tasks });
        setStage('preview');
      })
      .catch((reason: unknown) => {
        const message = reason instanceof Error && reason.message ? reason.message : '';
        setError(
          message.startsWith('No days') || message === NOT_A_DOCX
            ? message
            : 'This file could not be read. Download the Google Doc again (File → Download → Microsoft Word (.docx), with Tab set to All tabs) and choose that file.',
        );
        setStage('pick');
      });
  };

  const updateDay = (tab: number, patch: Partial<DatedDay>) =>
    setLoaded((prev) => (prev ? { ...prev, days: prev.days.map((d) => (d.tab === tab ? { ...d, ...patch } : d)) } : prev));

  const runImport = () => {
    if (!plan || plan.tasks.length === 0) return;
    batchUpsertTaskRows(plan.tasks, 300);
    rememberNames(choices);
    const dates = plan.days.filter((d) => d.add > 0).map((d) => d.date).sort();
    setDone({ tasks: plan.tasks.length, days: dates.length, first: dates[0], last: dates[dates.length - 1] });
    setStage('done');
    setLast(lastImport(loadTasks().tasks));
    onRecordsChanged();
  };

  const runUndo = () => {
    if (!last) return;
    batchDeleteTaskRows(last.ids, 300);
    setUndone(last);
    // An earlier import, if any, is the last one now.
    setLast(lastImport(loadTasks().tasks));
    setStage('undone');
    onRecordsChanged();
  };

  if (!isOpen) return null;

  const today = todayIso();
  // Google's Download box picks the open tab unless told All tabs.
  const oneTab = loaded?.days.length === 1;
  const flagged = loaded?.days.filter((d) => d.note) ?? [];
  const toCheck = names.filter((n) => n.match.kind !== 'exact' && n.match.kind !== 'alias');
  const matched = names.filter((n) => n.match.kind === 'exact' || n.match.kind === 'alias');
  const addedDays = plan?.days.filter((d) => d.add > 0) ?? [];
  const people = plan ? new Set(plan.tasks.map((t) => (t.employeeNo ? `E:${t.employeeNo}` : `N:${t.assignedPerson}`))).size : 0;
  const datesInUse = new Map<string, number[]>();
  loaded?.days.forEach((d) => {
    if (d.include && d.date) datesInUse.set(d.date, [...(datesInUse.get(d.date) ?? []), d.tab]);
  });
  const active = internDirectory.filter((p) => p.status === 'Active').sort((a, b) => a.display_name.localeCompare(b.display_name));
  const past = internDirectory.filter((p) => p.status !== 'Active').sort((a, b) => a.display_name.localeCompare(b.display_name));

  const nameRow = (entry: NameEntry) => {
    const choice = choices[entry.name] ?? defaultChoice(entry.match);
    const label = (p: InternProfile) => `${p.display_name}${p.full_name ? ` · ${p.full_name}` : ''}`;
    return (
      <li
        key={entry.name}
        className="grid gap-2 py-2.5 border-t border-[#2A2B30] first:border-t-0 sm:grid-cols-[minmax(0,1fr)_minmax(0,260px)] sm:items-center"
      >
        <div className="min-w-0">
          <div className="font-semibold text-zinc-100 break-words">{entry.name}</div>
          <div className="text-zinc-400">
            {count(entry.rows, 'task')} on {count(entry.days, 'day')} · {reasonText(entry)}
          </div>
        </div>
        <select
          aria-label={`Who ${entry.name} is`}
          value={choiceValue(choice)}
          onChange={(e) => setChoices((prev) => ({ ...prev, [entry.name]: choiceFrom(e.target.value) }))}
          className={`${fieldClass} w-full`}
        >
          <option value="as-written">Keep the name as written</option>
          <option value="skip">Skip their tasks</option>
          {active.length > 0 && (
            <optgroup label="Interns">
              {active.map((p) => (
                <option key={p.employee_no} value={`intern:${p.employee_no}`}>
                  {label(p)}
                </option>
              ))}
            </optgroup>
          )}
          {past.length > 0 && (
            <optgroup label="Past interns">
              {past.map((p) => (
                <option key={p.employee_no} value={`intern:${p.employee_no}`}>
                  {label(p)}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </li>
    );
  };

  const sectionTitle = 'font-tech text-xs font-bold uppercase tracking-wider text-zinc-300';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm overscroll-contain flex items-center justify-center p-2.5 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="doc-import-title"
        tabIndex={-1}
        className="rounded-[18px] border border-[#E5B85C]/45 bg-[#1B1C20] p-[3px] shadow-[0_24px_64px_rgba(0,0,0,0.75)] w-full max-w-3xl max-h-[calc(100dvh-20px)] sm:max-h-[calc(100dvh-32px)] flex text-zinc-100 focus:outline-none"
      >
        <div className="bg-[#141416] rounded-[14px] flex flex-col min-h-0 w-full">
          <div className="rounded-t-[14px] overflow-hidden shrink-0">
            <div className="h-[3px] w-full bg-gradient-to-r from-[#8A640D] via-[#E5B85C] to-[#8A640D]" />
            <div className="px-4 sm:px-5 py-3 sm:py-3.5 bg-[#0F1013] border-b border-[#E5B85C]/45 flex items-center justify-between">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#F7E192] to-[#C29720] text-zinc-950 flex items-center justify-center shrink-0">
                  <FileUp className="w-3.5 h-3.5 stroke-[2.25]" aria-hidden />
                </div>
                <h2 id="doc-import-title" className="font-tech font-bold text-xs tracking-wider text-[#E5B85C] uppercase truncate">
                  Import from Google Doc
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="text-zinc-400 hover:text-white cursor-pointer transition-colors shrink-0 ml-2 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E5B85C]/60"
              >
                <X className="w-4 h-4" aria-hidden />
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs leading-relaxed">
            {(stage === 'pick' || stage === 'reading') && (
              <>
                <p className="text-zinc-300">
                  Brings in the days from the office's Daily Progress Report Google Doc, one tab per day. You check the
                  dates and names first; nothing is added until you choose Import.
                </p>
                <ol className="list-decimal pl-5 space-y-1 text-zinc-300 marker:text-[#E5B85C]">
                  <li>Open the Google Doc.</li>
                  <li>
                    Choose <span className="text-zinc-100 font-semibold">File → Download → Microsoft Word (.docx)</span>.
                  </li>
                  <li>
                    In the box that opens, set <span className="text-zinc-100 font-semibold">Tab</span> to{' '}
                    <span className="text-zinc-100 font-semibold">All tabs</span>, then choose{' '}
                    <span className="text-zinc-100 font-semibold">Export</span>. Google downloads only the open tab
                    otherwise, which brings in just that day.
                  </li>
                  <li>Choose that file below.</li>
                </ol>
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    const file = e.dataTransfer.files[0];
                    if (file && stage === 'pick') readFile(file);
                  }}
                  className={`rounded-xl border border-dashed px-4 py-7 flex flex-col items-center gap-3 text-center transition-colors ${
                    dragging ? 'border-[#E5B85C] bg-[#E5B85C]/8' : 'border-[#383A44] bg-[#1B1C20]/60'
                  }`}
                >
                  {stage === 'reading' ? (
                    <div role="status" className="flex items-center gap-2 text-zinc-300">
                      <LoaderCircle className="w-4 h-4 animate-spin text-[#E5B85C]" aria-hidden />
                      Reading {readingName}…
                    </div>
                  ) : (
                    <>
                      <span className="text-zinc-400">Drop the .docx file here, or</span>
                      <button type="button" onClick={() => fileInput.current?.click()} className="dpr-btn dpr-btn-primary">
                        <FileText aria-hidden />
                        <span>Choose the Word file</span>
                      </button>
                    </>
                  )}
                  <input
                    ref={fileInput}
                    type="file"
                    accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) readFile(file);
                    }}
                  />
                </div>
                {error && (
                  <p role="alert" className="flex items-start gap-2 text-[#efaa92]">
                    <TriangleAlert className="w-4 h-4 shrink-0 mt-px" aria-hidden />
                    <span>{error}</span>
                  </p>
                )}
                {last && stage === 'pick' && (
                  <div className="rounded-xl border border-[#2A2B30] bg-[#1B1C20] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold text-zinc-100">Last import</div>
                      <div className="text-zinc-400">
                        {count(last.ids.length, 'task')} for {formatRange(last.first, last.last)} · imported {formatWhen(last.at)}
                      </div>
                    </div>
                    <button type="button" onClick={() => setStage('undo')} className="dpr-btn dpr-btn-outline">
                      <Undo2 aria-hidden />
                      <span>Undo import</span>
                    </button>
                  </div>
                )}
              </>
            )}

            {stage === 'undo' && last && (
              <div className="flex items-start gap-3 py-1">
                <TriangleAlert className="w-5 h-5 shrink-0 text-[#efaa92]" aria-hidden />
                <div className="space-y-2">
                  <p className="text-sm font-semibold text-[#efaa92]">Remove the last import?</p>
                  <p className="text-zinc-300">
                    This removes the {count(last.ids.length, 'task')} it added on {formatWhen(last.at)}, for{' '}
                    {formatRange(last.first, last.last)}. Any change made to those tasks since goes with them. Tasks typed
                    in the app are not touched.
                  </p>
                  <p className="text-zinc-400">It cannot be taken back, but you can import the doc again afterwards.</p>
                </div>
              </div>
            )}

            {stage === 'undone' && undone && (
              <div role="status" className="flex items-start gap-3 py-2">
                <CircleCheck className="w-5 h-5 shrink-0 text-[#E5B85C]" aria-hidden />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-zinc-100">Removed {count(undone.ids.length, 'task')}.</p>
                  <p className="text-zinc-400">
                    The import of {formatRange(undone.first, undone.last)} is undone. Import the doc again to bring the days
                    back with the dates and names set the way you want.
                  </p>
                </div>
              </div>
            )}

            {stage === 'preview' && loaded && plan && (
              <>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-zinc-400">
                  <span className="inline-flex items-center gap-1.5 min-w-0 text-zinc-200">
                    <FileText className="w-4 h-4 shrink-0 text-[#E5B85C]" aria-hidden />
                    <span className="truncate">{loaded.fileName}</span>
                  </span>
                  <span>{count(loaded.days.length, 'tab')}</span>
                  <button
                    type="button"
                    onClick={() => fileInput.current?.click()}
                    className="text-[#E5B85C] hover:text-[#F7E192] underline underline-offset-2 cursor-pointer rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E5B85C]/60"
                  >
                    Choose another file
                  </button>
                  <input
                    ref={fileInput}
                    type="file"
                    accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) readFile(file);
                    }}
                  />
                </div>

                <div>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                    {[
                      ['Days', addedDays.length],
                      ['Tasks', plan.tasks.length],
                      ['People', people],
                      ['Listings', plan.listings],
                      ['Inquiries', plan.inquiries],
                    ].map(([label, value]) => (
                      <div key={label} className="rounded-lg border border-[#2A2B30] bg-[#1B1C20] px-3 py-2">
                        <div className="text-zinc-400">{label}</div>
                        <div className="font-tech text-base font-bold text-zinc-100 tabular-nums">
                          {Number(value).toLocaleString('en-US')}
                        </div>
                      </div>
                    ))}
                  </div>
                  {addedDays.length > 0 && (
                    <p className="mt-2 text-zinc-400">
                      {formatRange(addedDays[0].date, addedDays[addedDays.length - 1].date)}
                    </p>
                  )}
                </div>

                {(oneTab || plan.alreadyLogged > 0 || plan.unclearCounts > 0 || plan.skippedLines > 0) && (
                  <ul className="space-y-1.5 text-zinc-300">
                    {oneTab && (
                      <li className="flex items-start gap-2">
                        <Info className="w-4 h-4 shrink-0 mt-px text-[#E5B85C]" aria-hidden />
                        <span>
                          This file has one tab, so only that day comes in. To bring in the whole doc, download it again
                          with Tab set to All tabs.
                        </span>
                      </li>
                    )}
                    {plan.alreadyLogged > 0 && (
                      <li className="flex items-start gap-2">
                        <Info className="w-4 h-4 shrink-0 mt-px text-[#E5B85C]" aria-hidden />
                        <span>
                          {count(plan.alreadyLogged, 'person-day')} already {plan.alreadyLogged === 1 ? 'has' : 'have'} tasks
                          in the app, so {plan.alreadyLogged === 1 ? 'it is' : 'they are'} left out and nothing is added twice.
                        </span>
                      </li>
                    )}
                    {plan.unclearCounts > 0 && (
                      <li className="flex items-start gap-2">
                        <Info className="w-4 h-4 shrink-0 mt-px text-[#E5B85C]" aria-hidden />
                        <span>
                          {count(plan.unclearCounts, 'TIME entry', 'TIME entries')} {plan.unclearCounts === 1 ? 'is' : 'are'} just
                          a number (like “3”): kept in Time as written, not counted as listings or inquiries.
                        </span>
                      </li>
                    )}
                    {plan.skippedLines > 0 && (
                      <li className="flex items-start gap-2">
                        <Info className="w-4 h-4 shrink-0 mt-px text-[#E5B85C]" aria-hidden />
                        <span>{count(plan.skippedLines, 'task')} left out: their names are set to Skip.</span>
                      </li>
                    )}
                  </ul>
                )}

                {flagged.length > 0 && (
                  <section aria-labelledby="doc-import-dates" className="space-y-1">
                    <h3 id="doc-import-dates" className={sectionTitle}>
                      Dates to check ({flagged.length})
                    </h3>
                    <ul>
                      {flagged.map((day) => {
                        const clash = day.include && day.date ? (datesInUse.get(day.date) ?? []).filter((t) => t !== day.tab) : [];
                        const names = [...new Set(day.rows.map((r) => r.person))].slice(0, 4).join(', ');
                        return (
                          <li
                            key={day.tab}
                            className="grid gap-2 py-2.5 border-t border-[#2A2B30] first:border-t-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-zinc-100">
                                Tab {day.tab} · {day.statedText ? `“${day.statedText}”` : 'no date'}
                              </div>
                              <div className="text-zinc-400">{noteText(day.note!, day)}</div>
                              {names && (
                                <div className="text-zinc-500 truncate">
                                  {count(day.rows.reduce((n, r) => n + r.tasks.length, 0), 'task')} · {names}
                                  {day.rows.length > 4 ? '…' : ''}
                                </div>
                              )}
                              {day.include && !day.date && <div className="text-[#efaa92]">Set a date to bring it in.</div>}
                              {clash.length > 0 && (
                                <div className="text-[#efaa92]">
                                  Tab {clash.join(', ')} has this date too: anyone on both is brought in once.
                                </div>
                              )}
                            </div>
                            <div className="flex items-center gap-3">
                              <label className="inline-flex items-center gap-1.5 text-zinc-300 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={day.include}
                                  onChange={(e) => updateDay(day.tab, { include: e.target.checked })}
                                  className="accent-[#E5B85C] w-3.5 h-3.5"
                                />
                                Bring in
                              </label>
                              <input
                                type="date"
                                aria-label={`Date for tab ${day.tab}`}
                                value={day.date ?? ''}
                                max={today}
                                onChange={(e) =>
                                  updateDay(day.tab, {
                                    date: e.target.value || null,
                                    include: e.target.value ? true : day.include,
                                  })
                                }
                                className={`${fieldClass} [color-scheme:dark]`}
                              />
                              {day.date && (
                                <span className="hidden md:inline text-zinc-400 w-8">{formatDate(day.date, true).slice(0, 3)}</span>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                )}

                {toCheck.length > 0 && (
                  <section aria-labelledby="doc-import-names" className="space-y-1">
                    <h3 id="doc-import-names" className={sectionTitle}>
                      Names to check ({toCheck.length})
                    </h3>
                    <p className="text-zinc-400">
                      Pick who each one is. A name kept as written shows in the report but is not linked to an intern;
                      choose Skip for staff or anything that is not a person.
                    </p>
                    <ul>{toCheck.map(nameRow)}</ul>
                  </section>
                )}

                {matched.length > 0 && (
                  <details className="group">
                    <summary className={`${sectionTitle} cursor-pointer select-none rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E5B85C]/60`}>
                      Matched names ({matched.length})
                    </summary>
                    <ul className="mt-1">{matched.map(nameRow)}</ul>
                  </details>
                )}

                {plan.days.length > 0 && (
                  <details>
                    <summary className={`${sectionTitle} cursor-pointer select-none rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E5B85C]/60`}>
                      By day ({plan.days.length})
                    </summary>
                    <div className="mt-2 overflow-x-auto">
                      <table className="w-full text-left tabular-nums">
                        <thead className="text-zinc-400">
                          <tr>
                            <th className="py-1.5 pr-3 font-semibold">Date</th>
                            <th className="py-1.5 pr-3 font-semibold">Tab</th>
                            <th className="py-1.5 pr-3 font-semibold text-right">People</th>
                            <th className="py-1.5 pr-3 font-semibold text-right">Tasks</th>
                            <th className="py-1.5 pr-3 font-semibold text-right">Listings</th>
                            <th className="py-1.5 pr-3 font-semibold text-right">Inquiries</th>
                            <th className="py-1.5 font-semibold">Already in the app</th>
                          </tr>
                        </thead>
                        <tbody>
                          {plan.days.map((d) => (
                            <tr key={d.tab} className="border-t border-[#2A2B30] text-zinc-200">
                              <td className="py-1.5 pr-3 whitespace-nowrap">{formatDate(d.date, true)}</td>
                              <td className="py-1.5 pr-3 text-zinc-400">{d.tab}</td>
                              <td className="py-1.5 pr-3 text-right">{d.people}</td>
                              <td className="py-1.5 pr-3 text-right">{d.add}</td>
                              <td className="py-1.5 pr-3 text-right">{d.listings}</td>
                              <td className="py-1.5 pr-3 text-right">{d.inquiries}</td>
                              <td className="py-1.5 text-zinc-400">{d.alreadyLogged.join(', ')}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                )}

                {error && (
                  <p role="alert" className="flex items-start gap-2 text-[#efaa92]">
                    <TriangleAlert className="w-4 h-4 shrink-0 mt-px" aria-hidden />
                    <span>{error}</span>
                  </p>
                )}
              </>
            )}

            {stage === 'done' && done && (
              <div role="status" className="flex items-start gap-3 py-2">
                <CircleCheck className="w-5 h-5 shrink-0 text-[#E5B85C]" aria-hidden />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-zinc-100">
                    Added {count(done.tasks, 'task')} for {count(done.days, 'day')}.
                  </p>
                  <p className="text-zinc-400">
                    {formatRange(done.first, done.last)}. They save like any other change you make here; to take them
                    back out, open Import Google Doc again and choose Undo import.
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="shrink-0 border-t border-[#2A2B30] px-4 sm:px-5 py-3 flex flex-wrap items-center justify-end gap-2">
            {stage === 'preview' && plan && (
              <>
                <span className="mr-auto text-zinc-400 text-xs">Only adds; changes nothing already in the app.</span>
                <button type="button" onClick={onClose} className="dpr-btn dpr-btn-outline">
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={runImport}
                  disabled={plan.tasks.length === 0}
                  className="dpr-btn dpr-btn-primary disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <FileUp aria-hidden />
                  <span>Import {count(plan.tasks.length, 'task')}</span>
                </button>
              </>
            )}
            {stage === 'done' && done && (
              <>
                <button type="button" onClick={onClose} className="dpr-btn dpr-btn-outline">
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const [year, month] = partsOf(done.first);
                    onShowMonth(year, month);
                    onClose();
                  }}
                  className="dpr-btn dpr-btn-primary"
                >
                  Show {new Date(partsOf(done.first)[0], partsOf(done.first)[1] - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
                </button>
              </>
            )}
            {(stage === 'pick' || stage === 'reading') && (
              <button type="button" onClick={onClose} className="dpr-btn dpr-btn-outline">
                Cancel
              </button>
            )}
            {stage === 'undo' && last && (
              <>
                <button type="button" autoFocus onClick={() => setStage('pick')} className="dpr-btn dpr-btn-outline">
                  Cancel
                </button>
                <button type="button" onClick={runUndo} className="dpr-btn dpr-btn-danger">
                  <Undo2 aria-hidden />
                  <span>Remove {count(last.ids.length, 'task')}</span>
                </button>
              </>
            )}
            {stage === 'undone' && (
              <>
                <button type="button" onClick={onClose} className="dpr-btn dpr-btn-outline">
                  Close
                </button>
                <button type="button" onClick={() => setStage('pick')} className="dpr-btn dpr-btn-primary">
                  <FileUp aria-hidden />
                  <span>Import again</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
