import React, { createContext, useContext, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  ListChecks,
  Minus,
  MoreHorizontal,
  OctagonAlert,
  Pencil,
  Plus,
  Rows3,
  Search,
  User,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import type { TaskRecord, TaskStatus } from '../types';
import { MONTH_NAMES } from '../data/defaultTasks';
import { editLabel, onRecentEdits, type RecentEdit, recentEdits } from '../services/recentEdits';
import {
  type CountField,
  type DayView,
  type PersonTaskGroup,
  type StatusFilter,
  type Tally,
  displayName,
  donePercent,
  groupCount,
  groupId,
  initialOf,
  isListedGroup,
  joinNames,
  loadDayView,
  matchesFilter,
  matchesSearch,
  personKey,
  progressFlag,
  progressMeta,
  saveDayView,
  statusOf,
  stepTarget,
  swapChoices,
  tally,
  totalTarget,
} from '../utils/dayReport';
import '../../fonts.css';
import './dayReport.css';

/*
 * The Daily Report's day. One intern: the interns present down the left, one intern's tasks on the right, worked
 * through one at a time. Whole day: every intern's table, as the Google Doc lays the day out. A switch picks one, and
 * this computer remembers it; both share the figures, the search, the status filter and the counters. A whole month
 * (All days) is always the grouped sheet, with each day's heading.
 */

export interface MonthTotals {
  listings: number;
  inquiries: number;
  topListers: string[];
  maxListings: number;
  topInquirers: string[];
  maxInquiries: number;
}

export interface DayReportProps {
  year: number;
  month: number;
  day: number | 'all';
  isToday: boolean;
  /** The day's (or month's) interns and all of their tasks: the search and the filter are applied here. */
  groups: PersonTaskGroup[];
  rosterCount: number;
  monthTotals: MonthTotals;
  searchQuery: string;
  onSearch: (query: string) => void;
  /** Manage interns and Add intern present, at the toolbar's end. */
  toolbarEnd: React.ReactNode;
  onAddIntern: () => void;
  /** The active interns' names, as tasks carry them: what "Change to another intern" offers. */
  internChoices: string[];
  /**
   * The employee numbers on the intern list. An intern whose tasks carry one has their name from the list (APG
   * Onboard's), so they change to another intern instead of being renamed.
   */
  listedEmployeeNos: ReadonlySet<string>;
  /** A day picked from the month's sheet (its intern opens in One intern). */
  onPickDay: (day: number) => void;
  editingId: string | null;
  editingText: string;
  setEditingId: (id: string | null) => void;
  setEditingText: (text: string) => void;
  onSaveEdit: (taskId: string) => void;
  onAddTask: (person: string, day: number, text: string) => void;
  onRename: (oldName: string, newName: string, day: number) => void;
  onRemovePerson: (person: string, year: number, month: number, day: number) => void;
  onRemoveTask: (taskId: string) => void;
  onStatus: (taskId: string, status: TaskStatus) => void;
  onTime: (taskId: string, time: string) => void;
  onAdjustCount: (taskId: string, field: CountField, delta: number) => void;
  onSetCount: (taskId: string, field: CountField, value: number) => void;
  onUpdateDetails: (taskId: string, details: string[]) => void;
  onToggleItem: (taskId: string, index: number) => void;
  onRemoveItem: (taskId: string, index: number) => void;
  newTaskInputs: Record<string, string>;
  setNewTaskInputs: React.Dispatch<React.SetStateAction<Record<string, string>>>;
}

const STATUSES: { status: TaskStatus; tone: 'done' | 'prog' | 'blocked' }[] = [
  { status: 'Completed', tone: 'done' },
  { status: 'In progress', tone: 'prog' },
  { status: 'Blocked', tone: 'blocked' },
];

const toneOf = (status: TaskStatus) => STATUSES.find((s) => s.status === status)?.tone ?? 'prog';

const FILTERS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'In progress', label: 'In progress' },
  { value: 'Blocked', label: 'Blocked' },
];

const isDone = (item: string) => item.startsWith('[x] ') || item.startsWith('[X] ');
const itemText = (item: string) => item.replace(/^\[[xX]\]\s*/, '');

/** Lines pasted or typed as a checklist lose their box or bullet. */
const CHECKLIST_MARK = /^(?:☐|☑|\[\s?\]|[-*•])\s*/;

function autoResize(el: HTMLTextAreaElement | null) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
}

const weekdayOf = (year: number, month: number, day: number) =>
  new Date(year, month - 1, day).toLocaleDateString('en-US', { weekday: 'long' });

/** The time now, again every `everyMs` while `active`, so "just now" turns into "1 min ago". */
function useNow(active: boolean, everyMs = 15_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [active, everyMs]);
  return now;
}

/** A row another computer just changed flashes; each change that comes in flashes it again. */
function flashClass(edit: RecentEdit | undefined): string {
  return edit ? (edit.seq % 2 ? ' dpr-remote-a' : ' dpr-remote-b') : '';
}

/** "Ben · just now" under a task another computer just changed. */
const EditedBy: React.FC<{ edit: RecentEdit | undefined; now: number }> = ({ edit, now }) => {
  if (!edit) return null;
  const at = new Date(edit.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return (
    <p className="dpr-remote-label" title={`${edit.added ? 'Added' : 'Changed'} on another computer by ${edit.by} at ${at}`}>
      {editLabel(edit, now)}
    </p>
  );
};

/** Completed, In progress (a half-filled circle) or Blocked. */
const StatusIcon: React.FC<{ status: TaskStatus }> = ({ status }) => {
  if (status === 'Completed') return <CircleCheck aria-hidden />;
  if (status === 'Blocked') return <OctagonAlert aria-hidden />;
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <circle cx="12" cy="12" r="9.5" />
      <path d="M12 2.5a9.5 9.5 0 0 1 0 19z" fill="currentColor" stroke="none" />
    </svg>
  );
};

interface MenuItem {
  key: string;
  label: React.ReactNode;
  tone?: string;
  checked?: boolean;
  onSelect: () => void;
}

/** A button that opens a short list: arrows move through it, Escape closes it and returns to the button. */
const Menu: React.FC<{
  buttonClass: string;
  content: React.ReactNode;
  label?: string;
  title?: string;
  items: MenuItem[];
  align?: 'start' | 'end';
  radio?: boolean;
}> = ({ buttonClass, content, label, title, items, align = 'start', radio = false }) => {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement | null>(null);
  const button = useRef<HTMLButtonElement | null>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    const start = Math.max(0, items.findIndex((item) => item.checked));
    itemRefs.current[start]?.focus();
    return () => document.removeEventListener('mousedown', close);
    // Focus moves in once, as the menu opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) return;
    const list = itemRefs.current.filter((el): el is HTMLButtonElement => Boolean(el));
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      list[(at + step + list.length) % list.length]?.focus();
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  return (
    <div className="dpr-menuwrap" ref={wrap} onKeyDown={onKeyDown}>
      <button
        ref={button}
        type="button"
        className={buttonClass}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={title}
        onClick={() => setOpen((o) => !o)}
      >
        {content}
      </button>
      {open && (
        <div className={`dpr-menu dpr-menu--${align}`} role="menu">
          {items.map((item, i) => (
            <button
              key={item.key}
              ref={(el) => {
                itemRefs.current[i] = el;
              }}
              type="button"
              role={radio ? 'menuitemradio' : 'menuitem'}
              aria-checked={radio ? Boolean(item.checked) : undefined}
              className={`dpr-mi${item.tone ? ` ${item.tone}` : ''}`}
              onClick={() => {
                setOpen(false);
                button.current?.focus();
                item.onSelect();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

/**
 * Who a day's tasks belong to, changed to another intern on the list: typed to narrow the list, then picked with the
 * arrows and Enter, or clicked. Escape, or leaving the box, keeps them as they were.
 */
const InternSwap: React.FC<{
  name: string;
  choices: string[];
  onPick: (person: string) => void;
  onCancel: () => void;
}> = ({ name, choices, onPick, onCancel }) => {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listId = useId();
  const q = query.trim().toLowerCase();
  const matches = choices.filter((p) => !q || displayName(p).toLowerCase().includes(q));
  const at = Math.min(active, Math.max(0, matches.length - 1));

  return (
    <div className="dpr-swap">
      <input
        className="dpr-rename"
        autoFocus
        value={query}
        role="combobox"
        aria-expanded="true"
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={matches.length > 0 ? `${listId}-${at}` : undefined}
        aria-label={`Change ${name} to another intern`}
        placeholder="Change to…"
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (matches.length === 0) return;
            const step = e.key === 'ArrowDown' ? 1 : -1;
            setActive((at + step + matches.length) % matches.length);
          } else if (e.key === 'Enter') {
            e.preventDefault();
            if (matches[at]) onPick(matches[at]);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onCancel();
          }
        }}
        onBlur={onCancel}
      />
      <div className="dpr-menu dpr-menu--start dpr-swap-list" id={listId} role="listbox" aria-label="Interns">
        {matches.length === 0 ? (
          <p className="dpr-swap-none">
            {choices.length === 0 ? 'Every other intern is already on this day.' : `No intern matches “${query.trim()}”.`}
          </p>
        ) : (
          matches.map((p, i) => (
            <div
              key={p}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === at}
              className={`dpr-mi${i === at ? ' on' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => onPick(p)}
            >
              {displayName(p)}
            </div>
          ))
        )}
      </div>
    </div>
  );
};

/** What the rows, headers and add boxes share: the editing in progress and the page's handlers. */
interface DayCtx {
  props: DayReportProps;
  edits: ReadonlyMap<string, RecentEdit>;
  now: number;
  itemKey: string | null;
  itemText: string;
  setItemText: (text: string) => void;
  startItem: (task: TaskRecord, index: number) => void;
  closeItem: () => void;
  addItem: (task: TaskRecord) => void;
  commitItem: (task: TaskRecord, index: number, value: string, removeIfEmpty?: boolean) => void;
  itemKeyDown: (e: React.KeyboardEvent<HTMLInputElement>, task: TaskRecord, index: number) => void;
  itemPaste: (e: React.ClipboardEvent<HTMLInputElement>, task: TaskRecord, index: number) => void;
  removeTask: (task: TaskRecord, group: PersonTaskGroup) => void;
  askRemoveGroup: (group: PersonTaskGroup) => void;
  renamingKey: string | null;
  setRenamingKey: (key: string | null) => void;
  commitRename: (group: PersonTaskGroup, value: string) => void;
  /** Whether the intern list names this intern (their tasks carry an employee number it has). */
  isListed: (group: PersonTaskGroup) => boolean;
  changingKey: string | null;
  setChangingKey: (key: string | null) => void;
  /** The active interns not on the group's day yet. */
  swapChoices: (group: PersonTaskGroup) => string[];
  commitSwap: (group: PersonTaskGroup, person: string) => void;
  stepCount: (group: PersonTaskGroup, field: CountField, delta: number) => void;
  setCount: (group: PersonTaskGroup, field: CountField, total: number) => void;
}

const Ctx = createContext<DayCtx | null>(null);
const useDay = () => useContext(Ctx)!;

const Counter: React.FC<{ group: PersonTaskGroup; field: CountField }> = ({ group, field }) => {
  const c = useDay();
  const value = groupCount(group, field);
  const label = field === 'listingsCount' ? 'Listings' : 'Inquiries';
  const one = field === 'listingsCount' ? 'listing' : 'inquiry';
  const who = displayName(group.person);
  return (
    <div className="dpr-ctr">
      <span className="dpr-ctr-l">{label}</span>
      <button
        type="button"
        className="dpr-ctr-b"
        aria-label={`One fewer ${one} for ${who}`}
        disabled={value <= 0}
        onClick={() => c.stepCount(group, field, -1)}
      >
        <Minus aria-hidden />
      </button>
      <input
        className="dpr-ctr-n"
        type="number"
        min={0}
        inputMode="numeric"
        aria-label={`${label} for ${who}`}
        value={value}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => c.setCount(group, field, parseInt(e.target.value, 10))}
      />
      <button
        type="button"
        className="dpr-ctr-b"
        aria-label={`One more ${one} for ${who}`}
        onClick={() => c.stepCount(group, field, 1)}
      >
        <Plus aria-hidden />
      </button>
    </div>
  );
};

/** An intern's name, how far along they are, their counters and More (rename, remove from the day). */
const InternHeader: React.FC<{
  group: PersonTaskGroup;
  t: Tally;
  large?: boolean;
  onOpen?: () => void;
  children?: React.ReactNode;
}> = ({ group, t, large = false, onOpen, children }) => {
  const c = useDay();
  const name = displayName(group.person);
  const flag = progressFlag(t);
  const renaming = c.renamingKey === group.groupKey;
  const changing = c.changingKey === group.groupKey;
  const listed = c.isListed(group);

  let title: React.ReactNode;
  if (changing) {
    title = (
      <InternSwap
        name={name}
        choices={c.swapChoices(group)}
        onPick={(person) => c.commitSwap(group, person)}
        onCancel={() => c.setChangingKey(null)}
      />
    );
  } else if (renaming) {
    title = (
      <input
        className="dpr-rename"
        autoFocus
        defaultValue={name}
        aria-label={`New name for ${name}`}
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.currentTarget.value = name;
            e.currentTarget.blur();
          }
        }}
        onBlur={(e) => c.commitRename(group, e.currentTarget.value)}
      />
    );
  } else if (onOpen) {
    title = (
      <button type="button" className="dpr-gname" onClick={onOpen} title={`Open ${name} in One intern`}>
        <span className="dpr-name">{name}</span>
        <ChevronRight aria-hidden />
      </button>
    );
  } else {
    title = <h2 className={`dpr-name${large ? ' lg' : ''}`}>{name}</h2>;
  }

  return (
    <div className={large ? 'dpr-mh' : 'dpr-gh'}>
      <span className={`dpr-av${large ? ' lg' : ''}`} aria-hidden="true">
        {initialOf(group.person)}
      </span>
      <div className="dpr-gn">
        {title}
        <span className="dpr-meta">
          {progressMeta(t)}
          {flag && <span className={`dpr-flag ${flag.tone}`}> · {flag.text}</span>}
        </span>
      </div>
      {!large && (
        <div className="dpr-bar" style={{ width: 96 }} aria-hidden="true">
          <i style={{ width: `${donePercent(t)}%` }} />
        </div>
      )}
      <div className="dpr-grow" />
      <Counter group={group} field="listingsCount" />
      <Counter group={group} field="inquiriesCount" />
      <Menu
        buttonClass="dpr-ib"
        label={`More for ${name}`}
        content={<MoreHorizontal aria-hidden />}
        align="end"
        items={[
          // A name from the intern list follows the list, so a rename would not hold: they change intern instead.
          listed
            ? {
                key: 'change',
                label: (
                  <>
                    <ArrowLeftRight aria-hidden />
                    Change to another intern
                  </>
                ),
                onSelect: () => c.setChangingKey(group.groupKey),
              }
            : {
                key: 'rename',
                label: (
                  <>
                    <Pencil aria-hidden />
                    Rename
                  </>
                ),
                onSelect: () => c.setRenamingKey(group.groupKey),
              },
          {
            key: 'remove',
            tone: 'danger',
            label: (
              <>
                <UserMinus aria-hidden />
                Remove from this day
              </>
            ),
            onSelect: () => c.askRemoveGroup(group),
          },
        ]}
      />
      {children}
    </div>
  );
};

/** One task: its words and checklist, its time, its status, and on hover, add a checklist or remove it. */
const TaskRow: React.FC<{ task: TaskRecord; group: PersonTaskGroup; variant: 'focus' | 'sheet' }> = ({
  task: t,
  group,
  variant,
}) => {
  const c = useDay();
  const { props } = c;
  const status = statusOf(t);
  const details = t.details || [];
  const isChecklist = details.length > 0 || /post|drive/i.test(t.task);
  const editing = props.editingId === t.id;
  const edit = c.edits.get(t.id);

  return (
    <li className={`dpr-row dpr-row--${variant}${flashClass(edit)}`}>
      <div className="dpr-row-main">
        {editing ? (
          <textarea
            className="dpr-task-edit"
            rows={1}
            autoFocus
            aria-label="Task"
            value={props.editingText}
            ref={autoResize}
            onChange={(e) => {
              props.setEditingText(e.target.value);
              autoResize(e.target);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                props.onSaveEdit(t.id);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                props.setEditingId(null);
              }
            }}
            onBlur={() => props.onSaveEdit(t.id)}
          />
        ) : (
          <button
            type="button"
            className="dpr-task-text"
            title="Click to edit"
            onClick={() => {
              props.setEditingId(t.id);
              props.setEditingText(t.task);
            }}
          >
            {t.task}
          </button>
        )}

        {isChecklist && (
          <ul className="dpr-cl">
            {details.map((item, i) => {
              const done = isDone(item);
              const text = itemText(item);
              const editingItem = c.itemKey === `${t.id}::${i}`;
              return (
                <li key={i} className={`dpr-ck${done ? ' on' : ''}`}>
                  <button
                    type="button"
                    className="dpr-ck-box"
                    role="checkbox"
                    aria-checked={done}
                    aria-label={text || 'Empty item'}
                    onClick={() => props.onToggleItem(t.id, i)}
                  >
                    <Check aria-hidden />
                  </button>
                  {editingItem ? (
                    <input
                      className="dpr-ck-input"
                      autoFocus
                      value={c.itemText}
                      placeholder="Type an item"
                      aria-label="Checklist item"
                      onChange={(e) => c.setItemText(e.target.value)}
                      onKeyDown={(e) => c.itemKeyDown(e, t, i)}
                      onPaste={(e) => c.itemPaste(e, t, i)}
                      onBlur={() => {
                        c.commitItem(t, i, c.itemText, true);
                        c.closeItem();
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      className="dpr-ck-text"
                      title="Click to edit (Enter adds the next item)"
                      onClick={() => c.startItem(t, i)}
                    >
                      {text || <em>Empty item</em>}
                    </button>
                  )}
                  <button
                    type="button"
                    className="dpr-ck-x"
                    aria-label={`Remove ${text || 'this item'}`}
                    onClick={() => props.onRemoveItem(t.id, i)}
                  >
                    <X aria-hidden />
                  </button>
                </li>
              );
            })}
            <li>
              <button type="button" className="dpr-ck-add" onClick={() => c.addItem(t)}>
                <span aria-hidden="true" />
                Add item
              </button>
            </li>
          </ul>
        )}
        <EditedBy edit={edit} now={c.now} />
      </div>

      <input
        className="dpr-time"
        type="text"
        value={t.time || ''}
        placeholder="Set time"
        aria-label={`Time for ${t.task}`}
        onChange={(e) => props.onTime(t.id, e.target.value)}
      />

      {variant === 'focus' ? (
        <div className="dpr-segst" role="group" aria-label="Status">
          {STATUSES.map(({ status: s, tone }) => (
            <button
              key={s}
              type="button"
              className={`dpr-ss ${tone}${status === s ? ' on' : ''}`}
              aria-pressed={status === s}
              onClick={() => status !== s && props.onStatus(t.id, s)}
            >
              <StatusIcon status={s} />
              {s}
            </button>
          ))}
        </div>
      ) : (
        <Menu
          buttonClass={`dpr-st ${toneOf(status)}`}
          title="Change the status"
          radio
          content={
            <>
              <StatusIcon status={status} />
              <span>{status}</span>
              <ChevronDown className="dpr-chev" aria-hidden />
            </>
          }
          items={STATUSES.map(({ status: s, tone }) => ({
            key: s,
            tone,
            checked: s === status,
            label: (
              <>
                <StatusIcon status={s} />
                {s}
              </>
            ),
            onSelect: () => s !== status && props.onStatus(t.id, s),
          }))}
        />
      )}

      <div className="dpr-row-acts">
        {!isChecklist && (
          <button
            type="button"
            className="dpr-act"
            title="Add a checklist"
            aria-label={`Add a checklist to ${t.task}`}
            onClick={() => c.addItem(t)}
          >
            <ListChecks aria-hidden />
          </button>
        )}
        {group.tasks.length > 1 && (
          <button
            type="button"
            className="dpr-act danger"
            title="Remove this task"
            aria-label={`Remove the task ${t.task}`}
            onClick={() => c.removeTask(t, group)}
          >
            <X aria-hidden />
          </button>
        )}
      </div>
    </li>
  );
};

/**
 * A new task for one intern. Enter adds it; Shift+Enter starts a new line, and the lines after the first become its
 * checklist. In the sheet it opens from "Add a task".
 */
const AddTask: React.FC<{ group: PersonTaskGroup; compact?: boolean }> = ({ group, compact = false }) => {
  const { props } = useDay();
  const value = props.newTaskInputs[group.groupKey] || '';
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLTextAreaElement | null>(null);
  const name = displayName(group.person);

  useEffect(() => autoResize(box.current), [value, open]);

  const set = (next: string) => props.setNewTaskInputs((prev) => ({ ...prev, [group.groupKey]: next }));
  const submit = () => {
    if (!value.trim()) return;
    props.onAddTask(group.person, group.day, value);
    set('');
    box.current?.focus();
  };
  const addLine = () => {
    const next = value ? (value.endsWith('\n') ? `${value}☐ ` : `${value}\n☐ `) : 'Posting\n☐ ';
    set(next);
    requestAnimationFrame(() => {
      const el = box.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(next.length, next.length);
    });
  };

  if (compact && !open && !value) {
    return (
      <button type="button" className="dpr-addt" onClick={() => setOpen(true)}>
        <Plus aria-hidden />
        Add a task
      </button>
    );
  }

  return (
    <div>
      <div className={`dpr-addin${compact ? ' dpr-addin--compact' : ''}`}>
        <Plus aria-hidden />
        <textarea
          ref={box}
          rows={1}
          autoFocus={compact}
          value={value}
          aria-label={`New task for ${name}`}
          placeholder={compact ? 'Add a task, then press Enter' : `Add a task for ${name}, then press Enter`}
          onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            } else if (e.key === 'Escape') {
              e.currentTarget.blur();
            }
          }}
          onBlur={() => {
            if (compact && !value.trim()) setOpen(false);
          }}
        />
        {value.trim() && (
          <div className="dpr-addin-acts">
            <button
              type="button"
              className="dpr-mini"
              title="Add a checklist line (☐)"
              onMouseDown={(e) => e.preventDefault()}
              onClick={addLine}
            >
              + ☐
            </button>
            <button type="button" className="dpr-mini gold" onMouseDown={(e) => e.preventDefault()} onClick={submit}>
              Add
            </button>
          </div>
        )}
      </div>
      {value.trim() && (
        <p className="dpr-hint">Enter adds it. Shift+Enter starts a new line, which becomes a checklist item.</p>
      )}
    </div>
  );
};

/** A gold-framed question before something is deleted. */
const Confirm: React.FC<{
  title: string;
  children: React.ReactNode;
  action: string;
  onCancel: () => void;
  onConfirm: () => void;
}> = ({ title, children, action, onCancel, onConfirm }) => {
  const cancel = useRef<HTMLButtonElement | null>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;
  useEffect(() => {
    const prevBody = document.body.style.overflow;
    const prevHtml = document.documentElement.style.overflow;
    const returnTo = document.activeElement as HTMLElement | null;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    cancel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancelRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevBody;
      document.documentElement.style.overflow = prevHtml;
      window.removeEventListener('keydown', onKey);
      if (returnTo?.isConnected) returnTo.focus();
    };
  }, []);

  // At the page's root, so the backdrop covers the header too (the board sits in a lower layer than the header).
  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm overscroll-contain flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="dpr-confirm-title"
    >
      <div className="rounded-[18px] border border-[#E5B85C]/55 bg-[#1B1C20] p-[3px] shadow-[0_24px_64px_rgba(0,0,0,0.75)] max-w-md w-full text-zinc-100">
        <div className="bg-[#141416] rounded-[14px] border border-[#32343E] overflow-hidden">
          <div className="h-[3px] w-full bg-gradient-to-r from-[#8A640D] via-[#E5B85C] to-[#8A640D]" />
          <div className="p-4 sm:p-5 space-y-3 text-xs">
            <div id="dpr-confirm-title" className="font-display font-bold text-sm sm:text-base text-white">
              {title}
            </div>
            <p className="text-zinc-300 leading-relaxed">{children}</p>
            <div className="pt-2 flex items-center justify-end gap-2">
              <button
                ref={cancel}
                type="button"
                onClick={onCancel}
                className="px-4 py-1.5 rounded-lg bg-[#1B1C20] hover:bg-[#25262C] text-zinc-200 border border-[#383A44] focus:outline-hidden focus:ring-2 focus:ring-[#E5B85C]/50 font-semibold cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button type="button" onClick={onConfirm} className="dpr-btn dpr-btn-danger">
                {action}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.querySelector('.apg-dpr-root') ?? document.body
  );
};

export const DayReport: React.FC<DayReportProps> = (props) => {
  const { year, month, day, isToday, groups, rosterCount, monthTotals, searchQuery, onSearch } = props;
  const allDays = day === 'all';
  const monthName = MONTH_NAMES[month - 1];

  const [viewPref, setViewPref] = useState<DayView>(() => loadDayView());
  const view: DayView = allDays ? 'all' : viewPref;
  const chooseView = (next: DayView) => {
    setViewPref(next);
    saveDayView(next);
  };
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [focusId, setFocusId] = useState<string | null>(null);
  const [renamingKey, setRenamingKey] = useState<string | null>(null);
  const [changingKey, setChangingKey] = useState<string | null>(null);
  const [itemKey, setItemKey] = useState<string | null>(null);
  const [itemTextValue, setItemText] = useState('');
  const [pendingGroup, setPendingGroup] = useState<PersonTaskGroup | null>(null);
  const [pendingTask, setPendingTask] = useState<{ id: string; task: string; person: string } | null>(null);
  const toolsRef = useRef<HTMLDivElement | null>(null);
  const railRefs = useRef(new Map<string, HTMLButtonElement>());

  const edits = useSyncExternalStore(onRecentEdits, recentEdits);
  const now = useNow(edits.size > 0);

  const q = searchQuery.trim();
  const dayTally = useMemo(() => tally(groups.flatMap((g) => g.tasks)), [groups]);
  const searchTally = useMemo(
    () => tally(groups.flatMap((g) => g.tasks).filter((t) => matchesSearch(t, q))),
    [groups, q]
  );
  const shown = useMemo(
    () =>
      groups.map((group) => {
        const hits = group.tasks.filter((t) => matchesSearch(t, q));
        return {
          group,
          t: tally(group.tasks),
          searchHit: hits.length > 0,
          rows: hits.filter((t) => matchesFilter(t, filter)),
        };
      }),
    [groups, q, filter]
  );

  const rail = shown.filter((s) => s.searchHit);
  // The intern chosen (by groupId, so a rename keeps them, or by the name they were just renamed or changed to); else
  // the one shown last; else the first.
  const lastShown = useRef<string | null>(null);
  const current =
    rail.find((s) => groupId(s.group) === focusId) ??
    rail.find((s) => `name:${s.group.person}` === focusId) ??
    rail.find((s) => groupId(s.group) === lastShown.current) ??
    rail[0] ??
    null;
  lastShown.current = current ? groupId(current.group) : lastShown.current;
  const currentId = current ? groupId(current.group) : null;

  // Keep the chosen intern in sight in the list (sideways on narrow screens, down a long one on wide), without
  // moving the page.
  useEffect(() => {
    const el = currentId ? railRefs.current.get(currentId) : null;
    const list = el?.parentElement;
    const rail = list?.parentElement;
    if (!el || !list || !rail) return;
    const box = el.getBoundingClientRect();
    if (list.scrollWidth > list.clientWidth) {
      const view = list.getBoundingClientRect();
      if (box.left < view.left) list.scrollLeft += box.left - view.left - 8;
      else if (box.right > view.right) list.scrollLeft += box.right - view.right + 8;
    }
    if (rail.scrollHeight > rail.clientHeight) {
      const view = rail.getBoundingClientRect();
      if (box.top < view.top) rail.scrollTop += box.top - view.top - 8;
      else if (box.bottom > view.bottom) rail.scrollTop += box.bottom - view.bottom + 8;
    }
  }, [currentId, view]);
  const at = current ? rail.indexOf(current) : -1;
  const prev = rail.length > 1 ? rail[(at - 1 + rail.length) % rail.length] : null;
  const next = rail.length > 1 ? rail[(at + 1) % rail.length] : null;

  const showEverything = () => {
    setFilter('all');
    onSearch('');
  };

  const openOne = (group: PersonTaskGroup) => {
    if (allDays) props.onPickDay(group.day);
    setFocusId(groupId(group));
    chooseView('one');
    requestAnimationFrame(() => toolsRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  };

  const pick = (group: PersonTaskGroup, focus = false) => {
    const id = groupId(group);
    setFocusId(id);
    if (focus) railRefs.current.get(id)?.focus();
  };

  const onRailKey = (e: React.KeyboardEvent) => {
    const forward = e.key === 'ArrowDown' || e.key === 'ArrowRight';
    const back = e.key === 'ArrowUp' || e.key === 'ArrowLeft';
    if (!forward && !back) return;
    const target = forward ? next : prev;
    e.preventDefault();
    if (target) pick(target.group, true);
  };

  const ctx: DayCtx = {
    props,
    edits,
    now,
    itemKey,
    itemText: itemTextValue,
    setItemText,
    startItem: (task, index) => {
      setItemKey(`${task.id}::${index}`);
      setItemText(itemText((task.details || [])[index] || ''));
    },
    closeItem: () => setItemKey(null),
    addItem: (task) => {
      const current = task.details || [];
      props.onUpdateDetails(task.id, [...current, '']);
      setItemKey(`${task.id}::${current.length}`);
      setItemText('');
    },
    commitItem: (task, index, value, removeIfEmpty = false) => {
      const current = task.details || [];
      const trimmed = value.trim();
      if (!trimmed && removeIfEmpty) {
        props.onUpdateDetails(task.id, current.filter((_, i) => i !== index));
        return;
      }
      const done = isDone(current[index] || '');
      props.onUpdateDetails(
        task.id,
        current.map((item, i) => (i === index ? (done ? `[x] ${trimmed}` : trimmed) : item))
      );
    },
    itemKeyDown: (e, task, index) => {
      const current = task.details || [];
      if (e.key === 'Enter') {
        e.preventDefault();
        const done = isDone(current[index] || '');
        const trimmed = itemTextValue.trim();
        const updated = [...current];
        updated[index] = done ? `[x] ${trimmed}` : trimmed;
        updated.splice(index + 1, 0, '');
        props.onUpdateDetails(task.id, updated);
        setItemKey(`${task.id}::${index + 1}`);
        setItemText('');
      } else if (e.key === 'Backspace' && itemTextValue === '') {
        e.preventDefault();
        const updated = current.filter((_, i) => i !== index);
        props.onUpdateDetails(task.id, updated);
        if (index > 0) {
          setItemKey(`${task.id}::${index - 1}`);
          setItemText(itemText(updated[index - 1] || ''));
        } else {
          setItemKey(null);
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        ctx.commitItem(task, index, itemTextValue, true);
        setItemKey(null);
      }
    },
    itemPaste: (e, task, index) => {
      const pasted = e.clipboardData.getData('text');
      if (!pasted.includes('\n')) return;
      e.preventDefault();
      const lines = pasted
        .split('\n')
        .map((l) => l.replace(CHECKLIST_MARK, '').trim())
        .filter(Boolean);
      if (lines.length === 0) return;
      const updated = [...(task.details || [])];
      updated.splice(index, 1, ...lines);
      props.onUpdateDetails(task.id, updated);
      setItemKey(null);
    },
    removeTask: (task, group) => {
      // A task with work logged on it asks first; an empty one goes at once.
      const hasWork =
        (task.listingsCount || 0) > 0 ||
        (task.inquiriesCount || 0) > 0 ||
        Boolean(task.time?.trim()) ||
        Boolean(task.details?.some((d) => itemText(d).trim())) ||
        statusOf(task) !== 'In progress';
      if (hasWork) setPendingTask({ id: task.id, task: task.task, person: group.person });
      else props.onRemoveTask(task.id);
    },
    askRemoveGroup: (group) => setPendingGroup(group),
    renamingKey,
    setRenamingKey,
    commitRename: (group, value) => {
      setRenamingKey(null);
      const nextName = value.trim().toUpperCase();
      if (!nextName || nextName === group.person) return;
      props.onRename(group.person, nextName, group.day);
      // Follow them under the new name.
      if (current?.group === group) setFocusId(`name:${nextName}`);
    },
    isListed: (group) => isListedGroup(group, props.listedEmployeeNos),
    changingKey,
    setChangingKey,
    swapChoices: (group) => swapChoices(group, groups, props.internChoices),
    commitSwap: (group, person) => {
      setChangingKey(null);
      const nextName = personKey(person);
      if (!nextName || nextName === group.person) return;
      props.onRename(group.person, nextName, group.day);
      if (current?.group === group) setFocusId(`name:${nextName}`);
    },
    stepCount: (group, field, delta) => {
      const id = stepTarget(group, field, delta);
      if (id) props.onAdjustCount(id, field, delta);
    },
    setCount: (group, field, total) => {
      const target = totalTarget(group, field, total);
      if (target) props.onSetCount(target.id, field, target.value);
    },
  };

  // ---- The day in figures ----
  const present = allDays ? new Set(groups.map((g) => g.person)).size : groups.length;
  const top = (names: string[], most: number) =>
    most > 0 ? `${joinNames(names.map(displayName))}, ${most}` : '';
  const topListers = top(monthTotals.topListers, monthTotals.maxListings);
  const topInquirers = top(monthTotals.topInquirers, monthTotals.maxInquiries);
  const countWhen = allDays ? `in ${monthName}` : isToday ? 'today' : 'that day';
  const countSub = (monthTotal: number, best: string) =>
    allDays
      ? best
        ? `most: ${best}`
        : 'none yet'
      : `${monthTotal} in ${monthName}${best ? ` · most: ${best}` : ''}`;
  const width = (n: number) => `${dayTally.total ? (n / dayTally.total) * 100 : 0}%`;
  const presentLabel = allDays ? `Interns in ${monthName}` : isToday ? 'Present today' : 'Present';
  const dayLabel = allDays ? `${monthName} ${year}` : `${weekdayOf(year, month, day)}, ${monthName} ${day}`;

  const summary = (
    <section className="dpr-sum" aria-label={`${dayLabel} in figures`}>
      <div className="dpr-cell">
        <span className="dpr-lab">{presentLabel}</span>
        <span className="dpr-big">
          {present}
          <small>{present === 1 ? 'intern' : 'interns'}</small>
        </span>
        <span className="dpr-sub">of {rosterCount} on the roster</span>
      </div>
      <div className="dpr-cell">
        <span className="dpr-lab">Tasks</span>
        <span className="dpr-big">
          {dayTally.done}
          <small>of {dayTally.total} done</small>
        </span>
        <div className="dpr-split" aria-hidden="true">
          <i style={{ width: width(dayTally.done), background: '#8fcaa0' }} />
          <i style={{ width: width(dayTally.inProgress), background: '#e1c477' }} />
          <i style={{ width: width(dayTally.blocked), background: '#efaa92' }} />
        </div>
        <span className="dpr-sub">
          {dayTally.inProgress} in progress · {dayTally.blocked} blocked
        </span>
      </div>
      <div className="dpr-cell">
        <span className="dpr-lab">Listings</span>
        <span className="dpr-big">
          {dayTally.listings}
          <small>{countWhen}</small>
        </span>
        <span className="dpr-sub" title={countSub(monthTotals.listings, topListers)}>
          {countSub(monthTotals.listings, topListers)}
        </span>
      </div>
      <div className="dpr-cell">
        <span className="dpr-lab">Inquiries</span>
        <span className="dpr-big">
          {dayTally.inquiries}
          <small>{countWhen}</small>
        </span>
        <span className="dpr-sub" title={countSub(monthTotals.inquiries, topInquirers)}>
          {countSub(monthTotals.inquiries, topInquirers)}
        </span>
      </div>
    </section>
  );

  // ---- Toolbar ----
  const filterCount = (f: StatusFilter) =>
    f === 'all' ? searchTally.total : f === 'In progress' ? searchTally.inProgress : searchTally.blocked;

  const tools = (
    <div className="dpr-tools" ref={toolsRef}>
      <div>
        <div className="dpr-seg dpr-seg--view" role="group" aria-label="View">
          <button
            type="button"
            aria-pressed={view === 'one'}
            disabled={allDays}
            title={allDays ? 'Pick one day to see one intern at a time' : undefined}
            onClick={() => chooseView('one')}
          >
            <User aria-hidden />
            One intern
          </button>
          <button
            type="button"
            aria-pressed={view === 'all'}
            onClick={() => chooseView('all')}
          >
            <Rows3 aria-hidden />
            {allDays ? 'Whole month' : 'Whole day'}
          </button>
        </div>
        <div className="dpr-seg" role="group" aria-label="Show">
          {FILTERS.map((f) => (
            <button key={f.value} type="button" aria-pressed={filter === f.value} onClick={() => setFilter(f.value)}>
              {f.label} <span className="dpr-n">{filterCount(f.value)}</span>
            </button>
          ))}
        </div>
      </div>
      <div>
        <label className="dpr-search">
          <Search aria-hidden />
          <span className="dpr-sr">Search</span>
          <input
            type="search"
            value={searchQuery}
            placeholder="Search a name or task"
            onChange={(e) => onSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && searchQuery) {
                e.preventDefault();
                onSearch('');
              }
            }}
          />
          {searchQuery && (
            <button type="button" className="dpr-act" aria-label="Clear the search" onClick={() => onSearch('')}>
              <X aria-hidden />
            </button>
          )}
        </label>
        {props.toolbarEnd}
      </div>
    </div>
  );

  // ---- The board ----
  const filterWord = filter === 'In progress' ? 'in-progress ' : filter === 'Blocked' ? 'blocked ' : '';
  const nothingMatches = (whose: string) =>
    q ? `No ${filterWord}tasks ${whose} match “${q}”.` : `No ${filterWord}tasks ${whose}.`;

  let board: React.ReactNode;
  if (groups.length === 0) {
    board = (
      <div className="dpr-empty">
        <p className="dpr-empty-t">
          {allDays ? `Nothing logged in ${monthName} ${year} yet` : `No one is on the list for ${dayLabel} yet`}
        </p>
        <p className="dpr-empty-s">
          {allDays
            ? 'Pick a day to add the interns who came in.'
            : 'Add the interns who came in. Each starts with “Look for listing and inquiries”.'}
        </p>
        {!allDays && (
          <button type="button" className="dpr-tbtn gold" onClick={props.onAddIntern}>
            <UserPlus aria-hidden />
            {isToday ? 'Add intern present today' : 'Add intern present'}
          </button>
        )}
      </div>
    );
  } else if (view === 'one') {
    if (!current) {
      board = (
        <div className="dpr-empty">
          <p className="dpr-empty-t">No one matches “{q}”</p>
          <p className="dpr-empty-s">The search looks through names, tasks, times and checklists.</p>
          <button type="button" className="dpr-tbtn" onClick={() => onSearch('')}>
            Clear the search
          </button>
        </div>
      );
    } else {
      const name = displayName(current.group.person);
      const hidden = current.group.tasks.length - current.rows.length;
      board = (
        <div className="dpr-focus">
          <aside className="dpr-rail" aria-label={presentLabel}>
            <div className="dpr-rail-h">
              <span>{presentLabel}</span>
              <span>{rail.length}</span>
            </div>
            <div className="dpr-rail-list" onKeyDown={onRailKey}>
              {rail.map((s) => {
                const flag = progressFlag(s.t);
                return (
                  <button
                    key={s.group.groupKey}
                    ref={(el) => {
                      if (el) railRefs.current.set(groupId(s.group), el);
                      else railRefs.current.delete(groupId(s.group));
                    }}
                    type="button"
                    className={`dpr-ri${s.rows.length === 0 ? ' dim' : ''}`}
                    aria-current={s === current}
                    onClick={() => pick(s.group)}
                  >
                    <span className="dpr-av" aria-hidden="true">
                      {initialOf(s.group.person)}
                    </span>
                    <span className="dpr-ri-b">
                      <span className="dpr-ri-n">{displayName(s.group.person)}</span>
                      <span className="dpr-ri-m">
                        {progressMeta(s.t)}
                        {flag && <span className={`dpr-flag ${flag.tone}`}> · {flag.text}</span>}
                      </span>
                      <span className="dpr-bar" aria-hidden="true">
                        <i style={{ width: `${donePercent(s.t)}%` }} />
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </aside>

          <section className="dpr-panel" aria-label={`${name}'s tasks`}>
            <InternHeader group={current.group} t={current.t} large>
              {(prev || next) && (
                <div className="dpr-nav">
                  {prev && (
                    <button
                      type="button"
                      className="dpr-tbtn"
                      title={`Previous: ${displayName(prev.group.person)}`}
                      onClick={() => pick(prev.group)}
                    >
                      <ChevronLeft aria-hidden />
                      <span>{displayName(prev.group.person)}</span>
                    </button>
                  )}
                  {next && (
                    <button
                      type="button"
                      className="dpr-tbtn"
                      title={`Next: ${displayName(next.group.person)}`}
                      onClick={() => pick(next.group)}
                    >
                      <span>{displayName(next.group.person)}</span>
                      <ChevronRight aria-hidden />
                    </button>
                  )}
                </div>
              )}
            </InternHeader>
            <div className="dpr-pl" aria-hidden="true">
              <i style={{ width: `${donePercent(current.t)}%` }} />
            </div>
            <ul className="dpr-rows">
              {current.rows.map((t) => (
                <TaskRow key={t.id} task={t} group={current.group} variant="focus" />
              ))}
            </ul>
            {hidden > 0 && (
              <p className="dpr-note">
                <span>
                  {current.rows.length === 0
                    ? nothingMatches(`for ${name}`)
                    : `${hidden} more ${hidden === 1 ? 'task' : 'tasks'} not shown.`}
                </span>
                <button type="button" className="dpr-link" onClick={showEverything}>
                  Show all {current.group.tasks.length}
                </button>
              </p>
            )}
            <div className="dpr-addrow">
              <AddTask key={current.group.groupKey} group={current.group} />
            </div>
          </section>
        </div>
      );
    }
  } else {
    const visible = shown.filter((s) => s.rows.length > 0);
    board =
      visible.length === 0 ? (
        <div className="dpr-empty">
          <p className="dpr-empty-t">{nothingMatches(allDays ? `in ${monthName}` : isToday ? 'today' : 'on this day')}</p>
          <button type="button" className="dpr-tbtn" onClick={showEverything}>
            Show everything
          </button>
        </div>
      ) : (
        <div className="dpr-sheet">
          {visible.map((s, i) => {
            const g = s.group;
            const newDay = allDays && (i === 0 || visible[i - 1].group.day !== g.day);
            return (
              <React.Fragment key={g.groupKey}>
                {newDay && (
                  <h3 className="dpr-dayh">
                    {weekdayOf(g.year, g.month, g.day)}, {MONTH_NAMES[g.month - 1]} {g.day}
                  </h3>
                )}
                <section className="dpr-grp" aria-label={displayName(g.person)}>
                  <InternHeader group={g} t={s.t} onOpen={() => openOne(g)} />
                  <ul className="dpr-rows">
                    {s.rows.map((t) => (
                      <TaskRow key={t.id} task={t} group={g} variant="sheet" />
                    ))}
                  </ul>
                  <div className="dpr-gf">
                    <AddTask group={g} compact />
                  </div>
                </section>
              </React.Fragment>
            );
          })}
        </div>
      );
  }

  return (
    <Ctx.Provider value={ctx}>
      <div className="dpr-day">
        {summary}
        {tools}
        {board}
      </div>

      {pendingGroup && (
        <Confirm
          title="Remove from this day?"
          action="Remove"
          onCancel={() => setPendingGroup(null)}
          onConfirm={() => {
            props.onRemovePerson(pendingGroup.person, pendingGroup.year, pendingGroup.month, pendingGroup.day);
            setPendingGroup(null);
          }}
        >
          Remove <strong className="text-[#E5B85C]">{displayName(pendingGroup.person)}</strong> from{' '}
          {weekdayOf(pendingGroup.year, pendingGroup.month, pendingGroup.day)}, {MONTH_NAMES[pendingGroup.month - 1]}{' '}
          {pendingGroup.day}? All of their tasks that day are deleted with them.
        </Confirm>
      )}

      {pendingTask && (
        <Confirm
          title="Remove this task?"
          action="Remove"
          onCancel={() => setPendingTask(null)}
          onConfirm={() => {
            props.onRemoveTask(pendingTask.id);
            setPendingTask(null);
          }}
        >
          Remove <strong className="text-[#E5B85C] whitespace-pre-line">{pendingTask.task}</strong> from{' '}
          <strong className="text-[#E5B85C]">{displayName(pendingTask.person)}</strong>'s list? What was logged on it
          (listings, inquiries, time, checklist and status) is deleted with it.
        </Confirm>
      )}
    </Ctx.Provider>
  );
};
