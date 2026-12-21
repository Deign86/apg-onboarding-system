import React, { useState, useRef, useEffect, useSyncExternalStore } from 'react';
import {
  Check,
  CheckSquare,
  Clock,
  Square,
  Plus,
  X,
} from 'lucide-react';
import { TaskRecord, TaskStatus } from '../types';
import { MONTH_NAMES } from '../data/defaultTasks';
import { editLabel, onRecentEdits, type RecentEdit, recentEdits } from '../services/recentEdits';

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

export interface PersonTaskGroup {
  groupKey: string;
  year: number;
  month: number;
  day: number;
  person: string;
  tasks: TaskRecord[];
}

interface TaskTableProps {
  groupedTasks: PersonTaskGroup[];
  visibleTasks: TaskRecord[];
  selectedDay: number | 'all';
  selectedMonth: number;
  selectedYear: number;
  editingId: string | null;
  editingText: string;
  setEditingId: (id: string | null) => void;
  setEditingText: (text: string) => void;
  handleSaveInlineEdit: (taskId: string) => void;
  handleAddDetailBullet: (taskId: string, text: string) => void;
  handleRemoveDetailBullet: (taskId: string, index: number) => void;
  handleToggleDetailItem: (taskId: string, index: number) => void;
  handleEditDetailItem: (taskId: string, index: number, newText: string) => void;
  handleUpdateDetails: (taskId: string, newDetails: string[]) => void;
  handleUpdateTime: (taskId: string, time: string) => void;
  handleAdjustCount: (taskId: string, field: 'listingsCount' | 'inquiriesCount', delta: number) => void;
  handleSetCount: (taskId: string, field: 'listingsCount' | 'inquiriesCount', val: number) => void;
  handleUpdateStatus: (taskId: string, status: TaskStatus) => void;
  handleRemovePersonFromDay: (personName: string, year: number, month: number, day: number) => void;
  /** Deletes one task row from the day's list. */
  handleRemoveTask: (taskId: string) => void;
  hasPersonLoggedWork: (personName: string, year: number, month: number, day: number) => boolean;
  handleUpdatePersonName: (oldName: string, newName: string, day: number) => void;
  handleAddTaskForPerson: (personName: string, day: number, rawText: string) => void;
  newTaskInputs: Record<string, string>;
  setNewTaskInputs: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  isListingRow: (t: TaskRecord, group: PersonTaskGroup) => boolean;
}

export const TaskTable: React.FC<TaskTableProps> = React.memo(({
  groupedTasks,
  visibleTasks,
  selectedDay,
  selectedMonth,
  selectedYear,
  editingId,
  editingText,
  setEditingId,
  setEditingText,
  handleSaveInlineEdit,
  handleRemoveDetailBullet,
  handleToggleDetailItem,
  handleUpdateDetails,
  handleUpdateTime,
  handleAdjustCount,
  handleSetCount,
  handleUpdateStatus,
  handleRemovePersonFromDay,
  handleRemoveTask,
  handleUpdatePersonName,
  handleAddTaskForPerson,
  newTaskInputs,
  setNewTaskInputs,
  isListingRow,
}) => {
  const edits = useSyncExternalStore(onRecentEdits, recentEdits);
  const now = useNow(edits.size > 0);
  const [editingItemKey, setEditingItemKey] = useState<string | null>(null);
  const [editingItemText, setEditingItemText] = useState<string>('');
  const [pendingRemoveGroup, setPendingRemoveGroup] = useState<{
    person: string;
    year: number;
    month: number;
    day: number;
  } | null>(null);
  const [pendingRemoveTask, setPendingRemoveTask] = useState<{ id: string; task: string; person: string } | null>(null);
  const cancelRemoveBtnRef = useRef<HTMLButtonElement | null>(null);
  const itemInputRef = useRef<HTMLInputElement | null>(null);
  const addTextareaRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const confirmOpen = Boolean(pendingRemoveGroup || pendingRemoveTask);

  useEffect(() => {
    if (editingItemKey && itemInputRef.current) {
      itemInputRef.current.focus();
    }
  }, [editingItemKey]);

  useEffect(() => {
    if (!confirmOpen) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    cancelRemoveBtnRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setPendingRemoveGroup(null);
        setPendingRemoveTask(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [confirmOpen]);

  /**
   * Removes one task row. A row with work logged on it (listings, inquiries, a time, checklist items or a status other
   * than In progress) asks first; an empty one goes at once.
   */
  const requestRemoveTask = (t: TaskRecord, group: PersonTaskGroup) => {
    const hasWork =
      (t.listingsCount || 0) > 0 ||
      (t.inquiriesCount || 0) > 0 ||
      Boolean(t.time?.trim()) ||
      Boolean(t.details?.some((d) => d.replace(/^\[[xX]\]\s*/, '').trim())) ||
      Boolean(t.status && t.status !== 'In progress');
    if (hasWork) setPendingRemoveTask({ id: t.id, task: t.task, person: group.person });
    else handleRemoveTask(t.id);
  };

  const autoResize = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  };

  const handleStartOrAddChecklistItem = (task: TaskRecord) => {
    const current = task.details || [];
    const nextIndex = current.length;
    handleUpdateDetails(task.id, [...current, '']);
    setEditingItemKey(`${task.id}::${nextIndex}`);
    setEditingItemText('');
  };

  const commitChecklistItem = (task: TaskRecord, index: number, value: string, removeIfEmpty = false) => {
    const current = task.details || [];
    const existing = current[index] || '';
    const isDone = existing.startsWith('[x] ') || existing.startsWith('[X] ');
    const trimmed = value.trim();

    if (!trimmed && removeIfEmpty) {
      handleUpdateDetails(
        task.id,
        current.filter((_, i) => i !== index)
      );
      return;
    }

    const updated = current.map((item, i) => {
      if (i !== index) return item;
      return isDone ? `[x] ${trimmed}` : trimmed;
    });
    handleUpdateDetails(task.id, updated);
  };

  const handleChecklistKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    task: TaskRecord,
    index: number
  ) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const current = task.details || [];
      const existing = current[index] || '';
      const isDone = existing.startsWith('[x] ') || existing.startsWith('[X] ');
      const trimmed = editingItemText.trim();

      const updated = [...current];
      updated[index] = isDone ? `[x] ${trimmed}` : trimmed;
      updated.splice(index + 1, 0, '');
      handleUpdateDetails(task.id, updated);
      setEditingItemKey(`${task.id}::${index + 1}`);
      setEditingItemText('');
    } else if (e.key === 'Backspace' && editingItemText === '') {
      e.preventDefault();
      const current = task.details || [];
      const updated = current.filter((_, i) => i !== index);
      handleUpdateDetails(task.id, updated);

      if (index > 0) {
        const prevText = (updated[index - 1] || '').replace(/^\[[xX]\]\s*/, '');
        setEditingItemKey(`${task.id}::${index - 1}`);
        setEditingItemText(prevText);
      } else {
        setEditingItemKey(null);
      }
    } else if (e.key === 'Escape') {
      commitChecklistItem(task, index, editingItemText, true);
      setEditingItemKey(null);
    }
  };

  const handleChecklistPaste = (
    e: React.ClipboardEvent<HTMLInputElement>,
    task: TaskRecord,
    index: number
  ) => {
    const pasted = e.clipboardData.getData('text');
    if (!pasted.includes('\n')) return;

    e.preventDefault();
    const lines = pasted
      .split('\n')
      .map((l) => l.replace(/^(?:☐|☑|\[\s?\]|[-*•])\s*/, '').trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const current = task.details || [];
    const updated = [...current];
    updated.splice(index, 1, ...lines);
    handleUpdateDetails(task.id, updated);
    setEditingItemKey(null);
  };

  const handleInsertChecklistLineInNewTask = (groupKey: string) => {
    const currentVal = newTaskInputs[groupKey] || '';
    const nextVal = currentVal
      ? currentVal.endsWith('\n')
        ? `${currentVal}☐ `
        : `${currentVal}\n☐ `
      : 'Posting\n☐ ';

    setNewTaskInputs((prev) => ({ ...prev, [groupKey]: nextVal }));

    setTimeout(() => {
      const el = addTextareaRefs.current[groupKey];
      if (el) {
        el.focus();
        autoResize(el);
        el.setSelectionRange(nextVal.length, nextVal.length);
      }
    }, 0);
  };

  return (
    <div className="bg-[#141416] text-zinc-100">
      <div className="lg:hidden divide-y divide-[#383A44]">
        {groupedTasks.length > 0 ? (
          groupedTasks.map((group, groupIdx) => {
            const prevGroup = groupIdx > 0 ? groupedTasks[groupIdx - 1] : null;
            const showDayDivider =
              selectedDay === 'all' && (!prevGroup || prevGroup.day !== group.day);
            const weekdayLabel = new Date(
              group.year,
              group.month - 1,
              group.day
            ).toLocaleDateString('en-US', { weekday: 'long' });

            return (
              <React.Fragment key={`mobile-${group.groupKey}`}>
                {showDayDivider && (
                  <div className="py-2 px-3.5 bg-[#1B1C20] text-[11px] font-tech font-bold text-[#E5B85C] border-y border-[#E5B85C]/65 shadow-[inset_4px_0_0_#E5B85C] uppercase tracking-wider">
                    {MONTH_NAMES[group.month - 1]} {group.day}, {group.year}
                    <span className="text-[#E5B85C] mx-1.5">·</span>
                    <span className="text-zinc-200">{weekdayLabel}</span>
                  </div>
                )}

                <div className="border-b-2 border-b-[#E5B85C]/65 shadow-[inset_4px_0_0_#E5B85C] bg-[#141416]">
                  <div className="px-3.5 py-2.5 bg-[#18191D] border-b border-[#383A44] flex items-center justify-between gap-2">
                    <input
                      type="text"
                      value={group.person}
                      onChange={(e) =>
                        handleUpdatePersonName(group.person, e.target.value, group.day)
                      }
                      className="font-sans font-bold text-xs uppercase tracking-wider text-zinc-100 bg-transparent hover:bg-[#232429] focus:bg-[#141416] focus:outline-hidden focus:ring-1 focus:ring-[#E5B85C] rounded-lg px-2 py-1 min-w-0 flex-1 cursor-pointer transition-colors"
                      title="Click to rename intern"
                    />

                    <button
                      type="button"
                      onClick={() =>
                        setPendingRemoveGroup({
                          person: group.person,
                          year: group.year,
                          month: group.month,
                          day: group.day,
                        })
                      }
                      className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-950/50 transition-colors cursor-pointer shrink-0"
                      title={`Remove ${group.person} from this day's list`}
                      aria-label={`Remove ${group.person} from this day's list`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="divide-y divide-[#343640]">
                    {group.tasks.map((t) => {
                      const isListing = isListingRow(t, group);
                      const hasDetails = Boolean(t.details && t.details.length > 0);
                      const isChecklistTask =
                        hasDetails ||
                        t.task.toLowerCase().includes('post') ||
                        t.task.toLowerCase().includes('drive');

                      return (
                        <div key={`m-${t.id}`} className={`px-3.5 py-3 space-y-2.5 text-xs${flashClass(edits.get(t.id))}`}>
                          <div className="space-y-1.5">
                            {editingId === t.id ? (
                              <div className="flex items-start gap-2">
                                <span className="text-[#E5B85C] font-bold leading-5">•</span>
                                <textarea
                                  rows={1}
                                  value={editingText}
                                  ref={(el) => autoResize(el)}
                                  onChange={(e) => {
                                    setEditingText(e.target.value);
                                    autoResize(e.target);
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                                      e.preventDefault();
                                      handleSaveInlineEdit(t.id);
                                    }
                                    if (e.key === 'Escape') {
                                      setEditingId(null);
                                    }
                                  }}
                                  onBlur={() => handleSaveInlineEdit(t.id)}
                                  autoFocus
                                  className="w-full text-xs px-2 py-1 rounded-lg border border-[#E5B85C] bg-[#1B1C20] text-zinc-100 focus:outline-hidden focus:ring-2 focus:ring-[#E5B85C]/25 resize-none overflow-hidden leading-5"
                                />
                                <button
                                  type="button"
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    handleSaveInlineEdit(t.id);
                                  }}
                                  className="p-1.5 bg-[#E5B85C] text-zinc-950 rounded-lg cursor-pointer shrink-0 hover:brightness-105"
                                  title="Save"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-start gap-2">
                                <span className="text-[#E5B85C] font-bold leading-5">•</span>
                                <span
                                  onClick={() => {
                                    setEditingId(t.id);
                                    setEditingText(t.task);
                                  }}
                                  className="text-zinc-100 font-medium cursor-pointer flex-1 leading-5 whitespace-pre-line break-words"
                                  title="Tap to edit"
                                >
                                  {t.task}
                                </span>
                                {!isChecklistTask && (
                                  <button
                                    type="button"
                                    onClick={() => handleStartOrAddChecklistItem(t)}
                                    className="text-[10px] font-semibold text-[#E5B85C] bg-[#1B1C20] hover:bg-[#25262C] border border-[#E5B85C]/40 px-1.5 py-0.5 rounded cursor-pointer shrink-0"
                                    title="Add checklist item"
                                  >
                                    + ☐
                                  </button>
                                )}
                                {group.tasks.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => requestRemoveTask(t, group)}
                                    className="p-1 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-950/50 transition-colors cursor-pointer shrink-0"
                                    title="Remove this task"
                                    aria-label={`Remove the task "${t.task}"`}
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            )}

                            {(hasDetails || isChecklistTask) && (
                              <ul className="pl-4 space-y-1.5 text-xs text-zinc-300">
                                {(t.details || []).map((d, dIdx) => {
                                  const isDone = d.startsWith('[x] ') || d.startsWith('[X] ');
                                  const cleanText = d.replace(/^\[[xX]\]\s*/, '');
                                  const itemKey = `${t.id}::${dIdx}`;
                                  const isEditingThisItem = editingItemKey === itemKey;

                                  return (
                                    <li key={dIdx} className="flex items-start gap-2">
                                      <button
                                        type="button"
                                        onClick={() => handleToggleDetailItem(t.id, dIdx)}
                                        className="mt-0.5 text-zinc-500 hover:text-[#E5B85C] cursor-pointer shrink-0"
                                        title={isDone ? 'Uncheck' : 'Check'}
                                      >
                                        {isDone ? (
                                          <CheckSquare className="w-4 h-4 text-emerald-400" />
                                        ) : (
                                          <Square className="w-4 h-4 text-zinc-500" />
                                        )}
                                      </button>

                                      {isEditingThisItem ? (
                                        <input
                                          ref={itemInputRef}
                                          type="text"
                                          value={editingItemText}
                                          placeholder="Type item..."
                                          onChange={(e) => setEditingItemText(e.target.value)}
                                          onKeyDown={(e) => handleChecklistKeyDown(e, t, dIdx)}
                                          onPaste={(e) => handleChecklistPaste(e, t, dIdx)}
                                          onBlur={() => {
                                            commitChecklistItem(t, dIdx, editingItemText, true);
                                            setEditingItemKey(null);
                                          }}
                                          className="flex-1 min-w-0 text-xs px-1 py-0 bg-[#1B1C20] text-zinc-100 placeholder:text-zinc-500 border-b border-[#E5B85C] focus:outline-hidden leading-5"
                                        />
                                      ) : (
                                        <span
                                          onClick={() => {
                                            setEditingItemKey(itemKey);
                                            setEditingItemText(cleanText);
                                          }}
                                          className={`flex-1 min-w-0 cursor-pointer leading-5 min-h-[20px] break-words ${
                                            isDone ? 'line-through text-zinc-500' : 'text-zinc-200'
                                          }`}
                                        >
                                          {cleanText || (
                                            <span className="text-zinc-500 italic">Empty item...</span>
                                          )}
                                        </span>
                                      )}

                                      <button
                                        type="button"
                                        onClick={() => handleRemoveDetailBullet(t.id, dIdx)}
                                        className="text-zinc-500 hover:text-rose-400 p-1 cursor-pointer shrink-0"
                                        title="Remove"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                      </button>
                                    </li>
                                  );
                                })}

                                <li>
                                  <button
                                    type="button"
                                    onClick={() => handleStartOrAddChecklistItem(t)}
                                    className="flex items-center gap-2 text-zinc-500 hover:text-[#E5B85C] py-0.5 cursor-pointer text-[11px]"
                                  >
                                    <Square className="w-3.5 h-3.5 text-zinc-500" />
                                    <span>Add item...</span>
                                  </button>
                                </li>
                              </ul>
                            )}
                            <EditedBy edit={edits.get(t.id)} now={now} />
                          </div>

                          {isListing && (
                            <div className="grid grid-cols-2 gap-2 pt-0.5">
                              <div className="bg-[#1B1C20] border border-[#383A44] rounded-xl px-2.5 py-2 flex items-center justify-between gap-2">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                                  Listings
                                </span>
                                <div className="inline-flex items-center border border-[#3E404C] rounded-lg bg-[#141416] overflow-hidden">
                                  <button
                                    type="button"
                                    onClick={() => handleAdjustCount(t.id, 'listingsCount', -1)}
                                    className="w-7 h-7 bg-[#1B1C20] hover:bg-[#25262C] text-zinc-300 font-bold text-xs flex items-center justify-center cursor-pointer"
                                    title="Decrease (-1)"
                                  >
                                    −
                                  </button>
                                  <input
                                    type="number"
                                    min={0}
                                    value={t.listingsCount ?? 0}
                                    onChange={(e) =>
                                      handleSetCount(
                                        t.id,
                                        'listingsCount',
                                        parseInt(e.target.value, 10)
                                      )
                                    }
                                    className="w-9 text-center font-mono tabular-nums font-bold text-zinc-100 text-xs bg-[#141416] py-1 border-x border-[#3E404C] focus:outline-hidden focus:bg-[#1F2026]"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleAdjustCount(t.id, 'listingsCount', 1)}
                                    className="w-7 h-7 bg-gradient-to-b from-[#E5B85C] via-[#CCA43B] to-[#B5891C] hover:brightness-105 text-zinc-950 font-bold text-xs flex items-center justify-center cursor-pointer"
                                    title="Increase (+1)"
                                  >
                                    +
                                  </button>
                                </div>
                              </div>

                              <div className="bg-[#1B1C20] border border-[#383A44] rounded-xl px-2.5 py-2 flex items-center justify-between gap-2">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                                  Inquiries
                                </span>
                                <div className="inline-flex items-center border border-[#3E404C] rounded-lg bg-[#141416] overflow-hidden">
                                  <button
                                    type="button"
                                    onClick={() => handleAdjustCount(t.id, 'inquiriesCount', -1)}
                                    className="w-7 h-7 bg-[#1B1C20] hover:bg-[#25262C] text-zinc-300 font-bold text-xs flex items-center justify-center cursor-pointer"
                                    title="Decrease (-1)"
                                  >
                                    −
                                  </button>
                                  <input
                                    type="number"
                                    min={0}
                                    value={t.inquiriesCount ?? 0}
                                    onChange={(e) =>
                                      handleSetCount(
                                        t.id,
                                        'inquiriesCount',
                                        parseInt(e.target.value, 10)
                                      )
                                    }
                                    className="w-9 text-center font-mono tabular-nums font-bold text-zinc-100 text-xs bg-[#141416] py-1 border-x border-[#3E404C] focus:outline-hidden focus:bg-[#1F2026]"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleAdjustCount(t.id, 'inquiriesCount', 1)}
                                    className="w-7 h-7 bg-gradient-to-b from-[#E5B85C] via-[#CCA43B] to-[#B5891C] hover:brightness-105 text-zinc-950 font-bold text-xs flex items-center justify-center cursor-pointer"
                                    title="Increase (+1)"
                                  >
                                    +
                                  </button>
                                </div>
                              </div>
                            </div>
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                            <div className="relative flex items-center flex-1 min-w-[130px] max-w-[200px]">
                              {!t.time && (
                                <Clock className="w-3 h-3 text-zinc-500 absolute left-2.5 pointer-events-none" />
                              )}
                              <input
                                type="text"
                                value={t.time || ''}
                                onChange={(e) => handleUpdateTime(t.id, e.target.value)}
                                placeholder="Set time"
                                className={`text-[11px] font-mono tabular-nums text-zinc-100 bg-[#1B1C20] border border-[#383A44] focus:bg-[#202127] focus:outline-hidden focus:border-[#E5B85C] rounded-lg py-1 w-full placeholder:font-sans placeholder:text-zinc-500 ${
                                  !t.time ? 'pl-7 pr-2' : 'px-2.5'
                                }`}
                              />
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <select
                                value={t.status || 'In progress'}
                                onChange={(e) =>
                                  handleUpdateStatus(t.id, e.target.value as TaskStatus)
                                }
                                className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border cursor-pointer focus:outline-hidden transition-colors ${
                                  t.status === 'Completed'
                                    ? 'bg-emerald-950/60 text-emerald-300 border-emerald-500/45'
                                    : t.status === 'Blocked'
                                    ? 'bg-rose-950/60 text-rose-300 border-rose-500/45'
                                    : 'bg-[#E5B85C]/15 text-[#E5B85C] border-[#E5B85C]/45'
                                }`}
                              >
                                <option value="In progress" className="bg-[#141416] text-zinc-100">
                                  In progress
                                </option>
                                <option value="Blocked" className="bg-[#141416] text-zinc-100">
                                  Blocked
                                </option>
                                <option value="Completed" className="bg-[#141416] text-zinc-100">
                                  Completed
                                </option>
                              </select>
                            </div>
                          </div>
                        </div>
                      );
                    })}

                    <div className="px-3.5 py-2.5 bg-[#18191D]">
                      <div className="flex items-start gap-2">
                        <span className="text-[#E5B85C] font-bold leading-6">•</span>
                        <textarea
                          rows={1}
                          placeholder="Add Task..."
                          value={newTaskInputs[group.groupKey] || ''}
                          onChange={(e) => {
                            setNewTaskInputs((prev) => ({
                              ...prev,
                              [group.groupKey]: e.target.value,
                            }));
                            autoResize(e.target);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                              e.preventDefault();
                              const text = newTaskInputs[group.groupKey] || '';
                              if (!text.trim()) return;
                              handleAddTaskForPerson(group.person, group.day, text);
                              setNewTaskInputs((prev) => ({ ...prev, [group.groupKey]: '' }));
                              e.currentTarget.style.height = 'auto';
                            }
                          }}
                          style={!(newTaskInputs[group.groupKey]) ? { height: 'auto' } : undefined}
                          className="flex-1 min-w-0 text-xs px-2 py-1 rounded-lg border border-transparent hover:border-[#E5B85C]/40 focus:border-[#E5B85C] focus:bg-[#141416] bg-transparent text-zinc-100 placeholder:text-zinc-500 focus:outline-hidden resize-none overflow-hidden leading-5"
                        />
                        {(newTaskInputs[group.groupKey] || '').trim() && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleInsertChecklistLineInNewTask(group.groupKey)}
                              className="px-2 py-1 text-[11px] font-medium bg-[#141416] hover:bg-[#232429] text-zinc-200 border border-[#2A2B30] rounded-lg transition-colors cursor-pointer"
                              title="Add checklist item line (☐)"
                            >
                              + ☐
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const text = newTaskInputs[group.groupKey] || '';
                                if (!text.trim()) return;
                                handleAddTaskForPerson(group.person, group.day, text);
                                setNewTaskInputs((prev) => ({ ...prev, [group.groupKey]: '' }));
                              }}
                              className="px-2.5 py-1 text-[11px] font-bold bg-gradient-to-r from-[#F7E192] via-[#E5B85C] to-[#C29720] hover:brightness-105 text-zinc-950 ring-1 ring-[#E5B85C]/45 rounded-lg transition-all flex items-center gap-1 cursor-pointer shadow-2xs"
                            >
                              <Plus className="w-3 h-3 text-zinc-950 stroke-[2.25]" />
                              <span>Add</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </React.Fragment>
            );
          })
        ) : (
          <div className="py-10 px-4 text-center text-zinc-400">
            <div className="max-w-md mx-auto space-y-1">
              <p className="font-display font-semibold text-zinc-200 text-xs">
                No interns logged for {MONTH_NAMES[selectedMonth - 1]}{' '}
                {selectedDay !== 'all' ? `Day ${selectedDay}, ` : ''}
                {selectedYear}.
              </p>
              <p className="text-[11px] text-zinc-500">
                Use <strong>Add Intern (Present in Office)</strong> above to add interns.
              </p>
            </div>
          </div>
        )}
      </div>

      <div className="hidden lg:block overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="bg-[#0F1013] text-[#E5B85C] font-tech font-bold text-[10px] uppercase tracking-wider border-b-[2px] border-[#E5B85C]/80">
              <th className="py-3.5 px-3.5 w-36 min-w-[134px] text-center align-middle border-r border-[#383A44]">
                Intern Name
              </th>
              <th className="py-3.5 px-4 min-w-[270px] text-center align-middle border-r border-[#383A44]">
                Task Description
              </th>
              <th className="py-3.5 px-3 w-44 min-w-[165px] text-center align-middle border-r border-[#383A44]">
                Time
              </th>
              <th className="py-3.5 px-2 text-center align-middle w-24 border-r border-[#383A44]">
                Listings
              </th>
              <th className="py-3.5 px-2 text-center align-middle w-24 border-r border-[#383A44]">
                Inquiries
              </th>
              <th className="py-3.5 px-3 text-center align-middle w-32">
                Status
              </th>
            </tr>
          </thead>
          <tbody>
            {groupedTasks.length > 0 ? (
              groupedTasks.map((group, groupIdx) => {
                const totalGroupRows = group.tasks.length + 1;
                const prevGroup = groupIdx > 0 ? groupedTasks[groupIdx - 1] : null;
                const showDayDivider =
                  selectedDay === 'all' && (!prevGroup || prevGroup.day !== group.day);
                const weekdayLabel = new Date(
                  group.year,
                  group.month - 1,
                  group.day
                ).toLocaleDateString('en-US', { weekday: 'long' });

                return (
                  <React.Fragment key={group.groupKey}>
                    {showDayDivider && (
                      <tr className="bg-[#1B1C20]">
                        <td
                          colSpan={6}
                          className="py-2 px-4 text-[11px] font-tech font-bold text-[#E5B85C] border-y border-[#E5B85C]/65 shadow-[inset_4px_0_0_#E5B85C] uppercase tracking-wider"
                        >
                          {MONTH_NAMES[group.month - 1]} {group.day}, {group.year}
                          <span className="text-[#E5B85C] mx-1.5">·</span>
                          <span className="text-zinc-200">{weekdayLabel}</span>
                        </td>
                      </tr>
                    )}
                    {group.tasks.map((t, taskIdx) => {
                      const isListing = isListingRow(t, group);
                      const prevRowIsListing =
                        taskIdx > 0 ? isListingRow(group.tasks[taskIdx - 1], group) : false;
                      let blankRowSpan = 0;
                      let blankReachesGroupBottom = false;
                      if (!isListing && (taskIdx === 0 || prevRowIsListing)) {
                        let cursor = taskIdx;
                        while (cursor < group.tasks.length && !isListingRow(group.tasks[cursor], group)) {
                          blankRowSpan++;
                          cursor++;
                        }
                        if (cursor === group.tasks.length) {
                          blankRowSpan++;
                          blankReachesGroupBottom = true;
                        }
                      }
                      const hasDetails = Boolean(t.details && t.details.length > 0);
                      const isChecklistTask =
                        hasDetails ||
                        t.task.toLowerCase().includes('post') ||
                        t.task.toLowerCase().includes('drive');

                      return (
                        <tr
                          key={t.id}
                          className={`group/row bg-[#141416] transition-colors align-top border-b border-[#343640]${flashClass(edits.get(t.id))}`}
                        >
                          {taskIdx === 0 && (
                            <td
                              rowSpan={totalGroupRows}
                              className="relative group/person py-3.5 pl-3.5 pr-2.5 font-bold text-zinc-100 shadow-[inset_4px_0_0_#E5B85C] border-r border-r-[#383A44] border-b-2 border-b-[#E5B85C]/65 bg-[#18191D] align-middle text-center select-none w-36 min-w-[134px]"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingRemoveGroup({
                                    person: group.person,
                                    year: group.year,
                                    month: group.month,
                                    day: group.day,
                                  })
                                }
                                className="absolute top-1.5 right-1.5 p-0.5 rounded-md text-zinc-500 opacity-45 group-hover/person:opacity-100 focus:opacity-100 hover:text-rose-400 hover:bg-rose-950/50 transition-all cursor-pointer"
                                title={`Remove ${group.person} from this day's list`}
                                aria-label={`Remove ${group.person} from this day's list`}
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>

                              <input
                                type="text"
                                value={group.person}
                                onChange={(e) =>
                                  handleUpdatePersonName(group.person, e.target.value, group.day)
                                }
                                className="font-sans font-bold text-xs uppercase tracking-wider text-zinc-100 bg-transparent hover:bg-[#232429] focus:bg-[#141416] focus:outline-hidden focus:ring-1 focus:ring-[#E5B85C] rounded-lg px-1.5 py-1 w-full text-center cursor-pointer transition-colors"
                                title="Click to rename intern"
                              />
                            </td>
                          )}

                          <td className="py-2.5 px-4 min-w-[270px] border-r border-[#383A44] group/cell font-sans">
                            <div className="space-y-1">
                              {editingId === t.id ? (
                                <div className="flex items-start gap-2">
                                  <span className="text-[#E5B85C] font-bold leading-5">•</span>
                                  <textarea
                                    rows={1}
                                    value={editingText}
                                    ref={(el) => autoResize(el)}
                                    onChange={(e) => {
                                      setEditingText(e.target.value);
                                      autoResize(e.target);
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                                        e.preventDefault();
                                        handleSaveInlineEdit(t.id);
                                      }
                                      if (e.key === 'Escape') {
                                        setEditingId(null);
                                      }
                                    }}
                                    onBlur={() => handleSaveInlineEdit(t.id)}
                                    autoFocus
                                    className="w-full text-xs px-2 py-0.5 rounded-lg border border-[#E5B85C] bg-[#1B1C20] text-zinc-100 focus:outline-hidden focus:ring-2 focus:ring-[#E5B85C]/25 resize-none overflow-hidden leading-5"
                                  />
                                  <button
                                    type="button"
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      handleSaveInlineEdit(t.id);
                                    }}
                                    className="p-1 bg-[#E5B85C] text-zinc-950 rounded-lg cursor-pointer shrink-0 hover:brightness-105"
                                    title="Save"
                                  >
                                    <Check className="w-3 h-3" />
                                  </button>
                                </div>
                              ) : (
                                <div className="flex items-start gap-2">
                                  <span className="text-[#E5B85C] font-bold leading-5">•</span>
                                  <span
                                    onClick={() => {
                                      setEditingId(t.id);
                                      setEditingText(t.task);
                                    }}
                                    className="text-zinc-100 font-medium hover:underline decoration-[#E5B85C] underline-offset-2 cursor-pointer flex-1 leading-5 whitespace-pre-line"
                                    title="Click to edit"
                                  >
                                    {t.task}
                                  </span>
                                  {!isChecklistTask && (
                                    <button
                                      type="button"
                                      onClick={() => handleStartOrAddChecklistItem(t)}
                                      className="opacity-0 group-hover/cell:opacity-100 focus:opacity-100 text-[10px] font-semibold text-[#E5B85C] bg-[#1B1C20] hover:bg-[#25262C] border border-[#E5B85C]/40 px-1.5 py-0.5 rounded transition-opacity cursor-pointer shrink-0"
                                      title="Add checklist item"
                                    >
                                      + ☐
                                    </button>
                                  )}
                                  {group.tasks.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() => requestRemoveTask(t, group)}
                                      className="opacity-0 group-hover/row:opacity-100 focus:opacity-100 p-0.5 rounded-md text-zinc-500 hover:text-rose-400 hover:bg-rose-950/50 transition-all cursor-pointer shrink-0"
                                      title="Remove this task"
                                      aria-label={`Remove the task "${t.task}"`}
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              )}

                              {(hasDetails || isChecklistTask) && (
                                <ul className="pl-5 space-y-1 text-xs text-zinc-300">
                                  {(t.details || []).map((d, dIdx) => {
                                    const isDone = d.startsWith('[x] ') || d.startsWith('[X] ');
                                    const cleanText = d.replace(/^\[[xX]\]\s*/, '');
                                    const itemKey = `${t.id}::${dIdx}`;
                                    const isEditingThisItem = editingItemKey === itemKey;

                                    return (
                                      <li
                                        key={dIdx}
                                        className="flex items-start gap-2 group/item"
                                      >
                                        <button
                                          type="button"
                                          onClick={() => handleToggleDetailItem(t.id, dIdx)}
                                          className="mt-0.5 text-zinc-500 hover:text-[#E5B85C] cursor-pointer shrink-0"
                                          title={isDone ? 'Uncheck' : 'Check'}
                                        >
                                          {isDone ? (
                                            <CheckSquare className="w-3.5 h-3.5 text-emerald-400" />
                                          ) : (
                                            <Square className="w-3.5 h-3.5 text-zinc-500" />
                                          )}
                                        </button>

                                        {isEditingThisItem ? (
                                          <input
                                            ref={itemInputRef}
                                            type="text"
                                            value={editingItemText}
                                            placeholder="Type item..."
                                            onChange={(e) => setEditingItemText(e.target.value)}
                                            onKeyDown={(e) => handleChecklistKeyDown(e, t, dIdx)}
                                            onPaste={(e) => handleChecklistPaste(e, t, dIdx)}
                                            onBlur={() => {
                                              commitChecklistItem(t, dIdx, editingItemText, true);
                                              setEditingItemKey(null);
                                            }}
                                            className="flex-1 text-xs px-1 py-0 bg-[#1B1C20] text-zinc-100 placeholder:text-zinc-500 border-b border-[#E5B85C] focus:outline-hidden leading-5"
                                          />
                                        ) : (
                                          <span
                                            onClick={() => {
                                              setEditingItemKey(itemKey);
                                              setEditingItemText(cleanText);
                                            }}
                                            className={`flex-1 cursor-pointer leading-5 min-h-[20px] ${
                                              isDone ? 'line-through text-zinc-500' : 'text-zinc-200'
                                            }`}
                                            title="Click to edit (Enter adds next ☐)"
                                          >
                                            {cleanText || <span className="text-zinc-500 italic">Empty item...</span>}
                                          </span>
                                        )}

                                        <button
                                          type="button"
                                          onClick={() => handleRemoveDetailBullet(t.id, dIdx)}
                                          className="opacity-0 group-hover/item:opacity-100 text-zinc-500 hover:text-rose-400 p-0.5 cursor-pointer shrink-0 transition-opacity"
                                          title="Remove"
                                        >
                                          <X className="w-3 h-3" />
                                        </button>
                                      </li>
                                    );
                                  })}

                                  <li>
                                    <button
                                      type="button"
                                      onClick={() => handleStartOrAddChecklistItem(t)}
                                      className="flex items-center gap-2 text-zinc-500 hover:text-[#E5B85C] py-0.5 cursor-pointer text-[11px] group/addline"
                                      title="Add checklist item"
                                    >
                                      <Square className="w-3.5 h-3.5 text-zinc-500 group-hover/addline:text-[#E5B85C]" />
                                      <span>Add item...</span>
                                    </button>
                                  </li>
                                </ul>
                              )}
                              <EditedBy edit={edits.get(t.id)} now={now} />
                            </div>
                          </td>

                          <td className="py-2.5 px-3 w-44 min-w-[165px] font-mono text-zinc-300 whitespace-nowrap border-r border-[#383A44] align-middle">
                            <div className="relative flex items-center">
                              {!t.time && (
                                <Clock className="w-3 h-3 text-zinc-500 absolute left-2 pointer-events-none" />
                              )}
                              <input
                                type="text"
                                value={t.time || ''}
                                onChange={(e) => handleUpdateTime(t.id, e.target.value)}
                                placeholder="Set time"
                                className={`text-xs font-mono tabular-nums text-zinc-200 bg-transparent hover:bg-[#1B1C20] focus:bg-[#1B1C20] focus:outline-hidden focus:ring-1 focus:ring-[#E5B85C] rounded-lg py-1 w-full min-w-[150px] placeholder:font-sans placeholder:text-zinc-500 ${
                                  !t.time ? 'pl-6 pr-2' : 'px-2'
                                }`}
                                title="Click to edit time"
                              />
                            </div>
                          </td>

                          {isListing ? (
                            <>
                              <td className="py-2.5 px-2 text-center whitespace-nowrap w-24 border-r border-[#383A44] align-middle">
                                <div className="inline-flex items-center border border-[#3E404C] rounded-lg bg-[#18191D] overflow-hidden">
                                  <button
                                    type="button"
                                    onClick={() => handleAdjustCount(t.id, 'listingsCount', -1)}
                                    className="w-6 h-6 bg-[#1B1C20] hover:bg-[#25262C] text-zinc-300 font-bold text-xs flex items-center justify-center transition-colors cursor-pointer"
                                    title="Decrease (-1)"
                                  >
                                    −
                                  </button>
                                  <input
                                    type="number"
                                    min={0}
                                    value={t.listingsCount ?? 0}
                                    onChange={(e) =>
                                      handleSetCount(t.id, 'listingsCount', parseInt(e.target.value, 10))
                                    }
                                    className="w-9 text-center font-mono tabular-nums font-bold text-zinc-100 text-xs bg-[#141416] py-0.5 border-x border-[#3E404C] focus:outline-hidden focus:bg-[#1F2026]"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleAdjustCount(t.id, 'listingsCount', 1)}
                                    className="w-6 h-6 bg-gradient-to-b from-[#E5B85C] via-[#CCA43B] to-[#B5891C] hover:brightness-105 text-zinc-950 font-bold text-xs flex items-center justify-center transition-all cursor-pointer"
                                    title="Increase (+1)"
                                  >
                                    +
                                  </button>
                                </div>
                              </td>
                              <td className="py-2.5 px-2 text-center whitespace-nowrap w-24 border-r border-[#383A44] align-middle">
                                <div className="inline-flex items-center border border-[#3E404C] rounded-lg bg-[#18191D] overflow-hidden">
                                  <button
                                    type="button"
                                    onClick={() => handleAdjustCount(t.id, 'inquiriesCount', -1)}
                                    className="w-6 h-6 bg-[#1B1C20] hover:bg-[#25262C] text-zinc-300 font-bold text-xs flex items-center justify-center transition-colors cursor-pointer"
                                    title="Decrease (-1)"
                                  >
                                    −
                                  </button>
                                  <input
                                    type="number"
                                    min={0}
                                    value={t.inquiriesCount ?? 0}
                                    onChange={(e) =>
                                      handleSetCount(t.id, 'inquiriesCount', parseInt(e.target.value, 10))
                                    }
                                    className="w-9 text-center font-mono tabular-nums font-bold text-zinc-100 text-xs bg-[#141416] py-0.5 border-x border-[#3E404C] focus:outline-hidden focus:bg-[#1F2026]"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleAdjustCount(t.id, 'inquiriesCount', 1)}
                                    className="w-6 h-6 bg-gradient-to-b from-[#E5B85C] via-[#CCA43B] to-[#B5891C] hover:brightness-105 text-zinc-950 font-bold text-xs flex items-center justify-center transition-all cursor-pointer"
                                    title="Increase (+1)"
                                  >
                                    +
                                  </button>
                                </div>
                              </td>
                            </>
                          ) : blankRowSpan > 0 ? (
                            <td
                              colSpan={2}
                              rowSpan={blankRowSpan}
                              className={`border-r border-[#383A44] bg-[#141416] ${
                                blankReachesGroupBottom ? 'border-b-2 border-b-[#E5B85C]/65' : 'border-b border-b-[#343640]'
                              }`}
                            ></td>
                          ) : null}

                          <td className="py-2.5 px-2 text-center whitespace-nowrap w-32 align-middle font-sans">
                            <select
                              value={t.status || 'In progress'}
                              onChange={(e) => handleUpdateStatus(t.id, e.target.value as TaskStatus)}
                              className={`text-[11px] font-semibold px-3 py-1 rounded-full border cursor-pointer focus:outline-hidden transition-colors ${
                                t.status === 'Completed'
                                  ? 'bg-emerald-950/60 text-emerald-300 border-emerald-500/45'
                                  : t.status === 'Blocked'
                                  ? 'bg-rose-950/60 text-rose-300 border-rose-500/45'
                                  : 'bg-[#E5B85C]/15 text-[#E5B85C] border-[#E5B85C]/45'
                              }`}
                            >
                              <option value="In progress" className="bg-[#141416] text-zinc-100">In progress</option>
                              <option value="Blocked" className="bg-[#141416] text-zinc-100">Blocked</option>
                              <option value="Completed" className="bg-[#141416] text-zinc-100">Completed</option>
                            </select>
                          </td>
                        </tr>
                      );
                    })}

                    <tr
                      key={`${group.groupKey}-add-task-row`}
                      className="bg-[#141416] transition-colors border-b-2 border-b-[#E5B85C]/65"
                    >
                      <td className="py-2 px-4 border-r border-[#383A44] font-sans">
                        <div className="flex items-start gap-2">
                          <span className="text-[#E5B85C] font-bold leading-6">•</span>
                          <textarea
                            ref={(el) => {
                              addTextareaRefs.current[group.groupKey] = el;
                            }}
                            rows={1}
                            placeholder="Add Task..."
                            value={newTaskInputs[group.groupKey] || ''}
                            onChange={(e) => {
                              setNewTaskInputs((prev) => ({
                                ...prev,
                                [group.groupKey]: e.target.value,
                              }));
                              autoResize(e.target);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                                e.preventDefault();
                                const text = newTaskInputs[group.groupKey] || '';
                                if (!text.trim()) return;
                                handleAddTaskForPerson(group.person, group.day, text);
                                setNewTaskInputs((prev) => ({ ...prev, [group.groupKey]: '' }));
                                e.currentTarget.style.height = 'auto';
                              }
                            }}
                            style={!(newTaskInputs[group.groupKey]) ? { height: 'auto' } : undefined}
                            className="flex-1 text-xs px-2 py-1 rounded-lg border border-transparent hover:border-[#E5B85C]/40 focus:border-[#E5B85C] focus:bg-[#1B1C20] bg-transparent text-zinc-100 placeholder:text-zinc-500 focus:outline-hidden resize-none overflow-hidden leading-5"
                          />
                          {(newTaskInputs[group.groupKey] || '').trim() && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleInsertChecklistLineInNewTask(group.groupKey)}
                                className="px-2 py-1 text-[11px] font-medium bg-[#1B1C20] hover:bg-[#25262C] text-zinc-200 border border-[#383A44] rounded-lg transition-colors cursor-pointer"
                                title="Add checklist item line (☐)"
                              >
                                + ☐
                              </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const text = newTaskInputs[group.groupKey] || '';
                                    if (!text.trim()) return;
                                    handleAddTaskForPerson(group.person, group.day, text);
                                    setNewTaskInputs((prev) => ({ ...prev, [group.groupKey]: '' }));
                                  }}
                                  className="px-2.5 py-1 text-[11px] font-bold bg-gradient-to-r from-[#F7E192] via-[#E5B85C] to-[#C29720] hover:brightness-105 text-zinc-950 ring-1 ring-[#E5B85C]/45 rounded-lg transition-all flex items-center gap-1 cursor-pointer shadow-2xs"
                                >
                                  <Plus className="w-3 h-3 text-zinc-950 stroke-[2.25]" />
                                  <span>Add</span>
                                </button>
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="border-r border-[#383A44]"></td>
                      {(group.tasks.length === 0 ||
                        isListingRow(group.tasks[group.tasks.length - 1], group)) && (
                        <td colSpan={2} className="border-r border-[#383A44]"></td>
                      )}
                      <td></td>
                    </tr>
                  </React.Fragment>
                );
              })
            ) : (
              <tr>
                <td colSpan={6} className="py-12 text-center text-zinc-400">
                  <div className="max-w-md mx-auto space-y-1">
                    <p className="font-display font-semibold text-zinc-200 text-xs">
                      No interns logged for {MONTH_NAMES[selectedMonth - 1]} {selectedDay !== 'all' ? `Day ${selectedDay}, ` : ''}{selectedYear}.
                    </p>
                    <p className="text-[11px] text-zinc-500">
                      Use <strong>Add Intern (Present in Office)</strong> above to add interns.
                    </p>
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="bg-[#0F1013] px-4 py-2.5 border-t-[2px] border-[#E5B85C]/80 flex flex-col sm:flex-row items-center justify-between text-xs text-zinc-300 font-mono tabular-nums gap-1">
        <div>
          Total: <strong className="text-white">{visibleTasks.length}</strong> tasks ({groupedTasks.length} {groupedTasks.length === 1 ? 'intern' : 'interns'})
        </div>
        <div className="flex items-center gap-4">
          <span>
            Listings:{' '}
            <strong className="text-[#E5B85C]">
              {visibleTasks.reduce((a, b) => a + (b.listingsCount || 0), 0)}
            </strong>
          </span>
          <span className="text-zinc-600" aria-hidden="true">|</span>
          <span>
            Inquiries:{' '}
            <strong className="text-[#E5B85C]">
              {visibleTasks.reduce((a, b) => a + (b.inquiriesCount || 0), 0)}
            </strong>
          </span>
        </div>
      </div>

      {pendingRemoveGroup && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm overscroll-contain flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingRemoveGroup(null);
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="remove-intern-modal-title"
        >
          <div className="rounded-[18px] border border-[#E5B85C]/55 bg-[#1B1C20] p-[3px] shadow-[0_24px_64px_rgba(0,0,0,0.75)] max-w-md w-full text-zinc-100">
            <div className="bg-[#141416] rounded-[14px] border border-[#32343E] overflow-hidden">
              <div className="h-[3px] w-full bg-gradient-to-r from-[#8A640D] via-[#E5B85C] to-[#8A640D]" />
              <div className="p-4 sm:p-5 space-y-3 text-xs">
                <div
                  id="remove-intern-modal-title"
                  className="font-display font-bold text-sm sm:text-base text-white"
                >
                  Remove Intern?
                </div>
                <p className="text-zinc-300 leading-relaxed">
                  Are you sure you want to remove{' '}
                  <strong className="text-[#E5B85C]">{pendingRemoveGroup.person}</strong> from the
                  list? All tasks will be deleted.
                </p>
                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    ref={cancelRemoveBtnRef}
                    type="button"
                    autoFocus
                    onClick={() => setPendingRemoveGroup(null)}
                    className="px-4 py-1.5 rounded-lg bg-[#1B1C20] hover:bg-[#25262C] text-zinc-200 border border-[#383A44] focus:outline-hidden focus:ring-2 focus:ring-[#E5B85C]/50 font-semibold cursor-pointer transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleRemovePersonFromDay(
                        pendingRemoveGroup.person,
                        pendingRemoveGroup.year,
                        pendingRemoveGroup.month,
                        pendingRemoveGroup.day
                      );
                      setPendingRemoveGroup(null);
                    }}
                    className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer transition-colors shadow-xs"
                  >
                    Remove
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {pendingRemoveTask && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm overscroll-contain flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingRemoveTask(null);
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="remove-task-modal-title"
        >
          <div className="rounded-[18px] border border-[#E5B85C]/55 bg-[#1B1C20] p-[3px] shadow-[0_24px_64px_rgba(0,0,0,0.75)] max-w-md w-full text-zinc-100">
            <div className="bg-[#141416] rounded-[14px] border border-[#32343E] overflow-hidden">
              <div className="h-[3px] w-full bg-gradient-to-r from-[#8A640D] via-[#E5B85C] to-[#8A640D]" />
              <div className="p-4 sm:p-5 space-y-3 text-xs">
                <div id="remove-task-modal-title" className="font-display font-bold text-sm sm:text-base text-white">
                  Remove Task?
                </div>
                <p className="text-zinc-300 leading-relaxed">
                  Remove <strong className="text-[#E5B85C] whitespace-pre-line">{pendingRemoveTask.task}</strong> from{' '}
                  <strong className="text-[#E5B85C]">{pendingRemoveTask.person}</strong>'s list? What was logged on it
                  (listings, inquiries, time, checklist and status) is deleted with it.
                </p>
                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    ref={cancelRemoveBtnRef}
                    type="button"
                    autoFocus
                    onClick={() => setPendingRemoveTask(null)}
                    className="px-4 py-1.5 rounded-lg bg-[#1B1C20] hover:bg-[#25262C] text-zinc-200 border border-[#383A44] focus:outline-hidden focus:ring-2 focus:ring-[#E5B85C]/50 font-semibold cursor-pointer transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleRemoveTask(pendingRemoveTask.id);
                      setPendingRemoveTask(null);
                    }}
                    className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer transition-colors shadow-xs"
                  >
                    Remove
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
