import React, { useState, useMemo, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  GraduationCap,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { InternProfile, TaskRecord } from '../types';
import { MONTH_NAMES } from '../data/defaultTasks';
import {
  findInternProfile,
  formatInternApgId,
  parseInternApgId,
} from '../data/internDirectory';
import {
  convertBulletsToParagraph,
  formatTasksAsBullets,
  generateWholeWeekSummary,
} from '../utils/narrativeGenerator';
import {
  loadSchoolReportEdits,
  queryTasksByInternDateRange,
  queryTasksByInternHistory,
  saveInternSchoolReportEditAtomic,
} from '../services/storage';

interface WeeklySchoolReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  tasks: TaskRecord[];
  internRoster: string[];
  archivedInterns?: string[];
  employeeNumbers?: Record<string, string>;
  internDirectory?: InternProfile[];
  initialYear: number;
  initialMonth: number;
  initialDay: number | 'all';
}

interface SchoolReportDayRow {
  dateKey: string;
  formattedDate: string;
  dayName: string;
  loggedTasks: TaskRecord[];
  defaultBullets: string;
}

function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

const WEEKDAY_SHORT_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const CALENDAR_HEADER_LABELS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function formatPickerTriggerDate(iso: string): string {
  if (!iso) return 'Select weekday';
  const d = parseIsoDate(iso);
  const shortMonth = MONTH_NAMES[d.getMonth()]?.slice(0, 3) || '';
  const dowLabel = WEEKDAY_SHORT_LABELS[d.getDay()] || '';
  return `${shortMonth} ${d.getDate()}, ${d.getFullYear()} (${dowLabel})`;
}

function getWorkweekRange(year: number, month: number, day: number): { start: string; end: string } {
  const anchor = new Date(year, month - 1, day);
  const dow = anchor.getDay();
  let diffToMonday: number;
  if (dow === 0) {
    diffToMonday = day <= 2 ? 1 : -6;
  } else if (dow === 6) {
    diffToMonday = day === 1 ? 2 : -5;
  } else {
    diffToMonday = 1 - dow;
  }
  const monday = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + diffToMonday);
  const friday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 4);
  return {
    start: toIsoDate(monday),
    end: toIsoDate(friday),
  };
}

interface WeekdayDatePickerProps {
  id: string;
  label: string;
  value: string;
  minDate?: string;
  rangeStart?: string;
  rangeEnd?: string;
  taskDateSet: Set<string>;
  availableYears: number[];
  isOpen: boolean;
  onToggle: () => void;
  onClose: () => void;
  onSelect: (isoDate: string) => void;
  align?: 'left' | 'right';
}

const WeekdayDatePicker: React.FC<WeekdayDatePickerProps> = ({
  id,
  label,
  value,
  minDate,
  rangeStart,
  rangeEnd,
  taskDateSet,
  availableYears,
  isOpen,
  onToggle,
  onClose,
  onSelect,
  align = 'left',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const initialDate = value ? parseIsoDate(value) : new Date();
  const [viewYear, setViewYear] = useState<number>(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(initialDate.getMonth());

  const pickerYearOptions = useMemo(() => {
    const yearSet = new Set<number>(availableYears);
    const currentSysYear = new Date().getFullYear();
    for (let y = 2025; y <= Math.max(2025, currentSysYear); y++) {
      yearSet.add(y);
    }
    if (viewYear >= 2025) yearSet.add(viewYear);
    return Array.from(yearSet).sort((a, b) => b - a);
  }, [availableYears, viewYear]);

  useEffect(() => {
    if (isOpen && value) {
      const parsed = parseIsoDate(value);
      setViewYear(parsed.getFullYear());
      setViewMonth(parsed.getMonth());
    }
  }, [isOpen, value]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  const firstDayOfMonth = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      if (viewYear > 2025) {
        setViewYear((y) => y - 1);
        setViewMonth(11);
      }
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  return (
    <div ref={containerRef} className="relative w-full sm:w-[154px] shrink-0 space-y-0.5 min-w-0">
      <label
        htmlFor={id}
        className="block font-tech text-[9px] leading-tight font-bold uppercase tracking-wider text-zinc-400 truncate"
      >
        {label}
      </label>
      <button
        id={id}
        type="button"
        onClick={onToggle}
        className={`w-full h-7 inline-flex items-center justify-between gap-1.5 px-2 py-1 rounded-md border bg-[#141416] text-[11px] font-semibold text-zinc-100 cursor-pointer transition-colors ${
          isOpen
            ? 'border-[#E5B85C] ring-2 ring-[#E5B85C]/20'
            : 'border-[#2A2B30] hover:border-[#E5B85C]'
        }`}
      >
        <span className="truncate font-mono text-[11px]">{formatPickerTriggerDate(value)}</span>
        <Calendar className="w-3 h-3 text-[#E5B85C] shrink-0" />
      </button>

      {isOpen && (
        <div
          className={`absolute top-full mt-1.5 z-30 w-[268px] max-w-[calc(100vw-2.5rem)] rounded-xl bg-[#141416] border border-[#E5B85C]/45 shadow-[0_18px_46px_rgba(0,0,0,0.75)] p-3 text-zinc-100 ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          <div className="flex items-center justify-between gap-1 mb-2 pb-2 border-b border-[#2A2B30]">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="p-1 rounded-md hover:bg-[#232429] text-zinc-400 hover:text-zinc-100 cursor-pointer transition-colors shrink-0"
              aria-label="Previous month"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-1 min-w-0">
              <select
                aria-label="Select Month"
                value={viewMonth}
                onChange={(e) => setViewMonth(Number(e.target.value))}
                className="bg-[#1B1C20] border border-[#2A2B30] hover:border-[#E5B85C] rounded-md px-1.5 py-0.5 font-tech font-bold text-[10px] uppercase tracking-wider text-zinc-100 cursor-pointer focus:outline-hidden focus:border-[#E5B85C]"
              >
                {MONTH_NAMES.map((mName, mIdx) => (
                  <option key={mName} value={mIdx} className="bg-[#141416] text-zinc-100">
                    {mName}
                  </option>
                ))}
              </select>
              <select
                aria-label="Select Year"
                value={viewYear}
                onChange={(e) => setViewYear(Number(e.target.value))}
                className="bg-[#1B1C20] border border-[#2A2B30] hover:border-[#E5B85C] rounded-md px-1.5 py-0.5 font-mono font-bold text-[11px] text-[#E5B85C] cursor-pointer focus:outline-hidden focus:border-[#E5B85C]"
              >
                {pickerYearOptions.map((yr) => (
                  <option key={yr} value={yr} className="bg-[#141416] text-zinc-100">
                    {yr}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={handleNextMonth}
              className="p-1 rounded-md hover:bg-[#232429] text-zinc-400 hover:text-zinc-100 cursor-pointer transition-colors shrink-0"
              aria-label="Next month"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 mb-1 text-center">
            {CALENDAR_HEADER_LABELS.map((dayLbl, idx) => {
              const isWknd = idx === 0 || idx === 6;
              return (
                <div
                  key={dayLbl}
                  className={`text-[10px] font-bold uppercase py-0.5 ${
                    isWknd ? 'text-zinc-600' : 'text-zinc-400'
                  }`}
                >
                  {dayLbl}
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: firstDayOfMonth }).map((_, idx) => (
              <div key={`empty-${idx}`} className="h-7" />
            ))}
            {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((dayNum) => {
              const dateObj = new Date(viewYear, viewMonth, dayNum);
              const dow = dateObj.getDay();
              const isWeekend = dow === 0 || dow === 6;
              const iso = toIsoDate(dateObj);
              const todayIso = toIsoDate(new Date());
              const isRealToday = iso === todayIso;
              const isBeforeMin = Boolean(minDate && iso < minDate);
              const isDisabled = isWeekend || isBeforeMin;
              const isSelected = iso === value;
              const isInRange = Boolean(
                !isWeekend && rangeStart && rangeEnd && iso >= rangeStart && iso <= rangeEnd
              );
              const hasTasks = !isWeekend && taskDateSet.has(iso);

              return (
                <button
                  key={iso}
                  type="button"
                  disabled={isDisabled}
                  onClick={() => {
                    if (isDisabled) return;
                    onSelect(iso);
                    onClose();
                  }}
                  title={
                    isWeekend
                      ? 'Weekend — No office hours (not selectable)'
                      : isBeforeMin
                      ? 'Before Start Date'
                      : isRealToday
                      ? `Today · ${MONTH_NAMES[viewMonth]} ${dayNum}, ${viewYear}`
                      : `${MONTH_NAMES[viewMonth]} ${dayNum}, ${viewYear}`
                  }
                  className={`relative h-7 rounded-md text-[11px] font-mono flex items-center justify-center transition-all ${
                    isWeekend
                      ? 'text-zinc-600 bg-[#18191D] cursor-not-allowed line-through decoration-zinc-600'
                      : isBeforeMin
                      ? 'text-zinc-600 cursor-not-allowed'
                      : isRealToday
                      ? `bg-gradient-to-b from-[#E5B85C] to-[#B5891C] text-zinc-950 font-bold shadow-xs cursor-pointer ${
                          isSelected ? 'ring-2 ring-white' : ''
                        }`
                      : isSelected
                      ? `${
                          hasTasks || isInRange ? 'bg-[#E5B85C]/25' : 'bg-[#232429]'
                        } text-[#F5DC86] font-bold ring-2 ring-[#E5B85C] border border-[#E5B85C] cursor-pointer`
                      : hasTasks
                      ? 'bg-[#E5B85C]/15 text-[#F5DC86] font-semibold border border-[#E5B85C]/40 hover:bg-[#E5B85C]/25 cursor-pointer'
                      : isInRange
                      ? 'bg-[#E5B85C]/10 text-[#E5B85C] font-medium hover:bg-[#E5B85C]/20 cursor-pointer'
                      : 'text-zinc-300 hover:bg-[#232429] hover:text-white cursor-pointer'
                  }`}
                >
                  <span>{dayNum}</span>
                </button>
              );
            })}
          </div>

          <div className="mt-2 pt-2 border-t border-[#2A2B30] flex items-center justify-between text-[10px] text-zinc-400">
            <span>Mon – Fri office days only</span>
            <span className="text-zinc-500">Sat &amp; Sun disabled</span>
          </div>
        </div>
      )}
    </div>
  );
};

interface AutoResizeTextareaProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}

const AutoResizeTextarea: React.FC<AutoResizeTextareaProps> = ({
  value,
  onChange,
  placeholder,
  className = '',
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const adjustHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, []);

  useLayoutEffect(() => {
    adjustHeight();
  }, [value, adjustHeight]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      adjustHeight();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [adjustHeight]);

  return (
    <textarea
      ref={textareaRef}
      rows={1}
      value={value}
      onChange={(e) => {
        onChange(e.target.value);
        adjustHeight();
      }}
      placeholder={placeholder}
      className={`overflow-hidden resize-none block ${className}`}
    />
  );
};

export const WeeklySchoolReportModal: React.FC<WeeklySchoolReportModalProps> = ({
  isOpen,
  onClose,
  tasks,
  internRoster,
  archivedInterns = [],
  employeeNumbers = {},
  internDirectory = [],
  initialYear,
  initialMonth,
  initialDay,
}) => {
  const { activeInterns, pastInterns, allInterns } = useMemo(() => {
    const activeSet = new Set<string>();
    internRoster.forEach((n) => {
      const clean = n.trim().toUpperCase();
      if (clean) activeSet.add(clean);
    });

    const pastSet = new Set<string>();
    archivedInterns.forEach((n) => {
      const clean = n.trim().toUpperCase();
      if (clean && clean !== 'GROUP TASK' && !activeSet.has(clean)) pastSet.add(clean);
    });
    tasks.forEach((t) => {
      const clean = t.assignedPerson.trim().toUpperCase();
      if (clean && clean !== 'GROUP TASK' && !activeSet.has(clean)) pastSet.add(clean);
    });

    const activeList = Array.from(activeSet).sort((a, b) => a.localeCompare(b));
    const pastList = Array.from(pastSet).sort((a, b) => a.localeCompare(b));
    return {
      activeInterns: activeList,
      pastInterns: pastList,
      allInterns: [...activeList, ...pastList],
    };
  }, [internRoster, archivedInterns, tasks]);

  const [selectedIntern, setSelectedIntern] = useState<string>('');
  const [isInternDropdownOpen, setIsInternDropdownOpen] = useState<boolean>(false);
  const [internSearchQuery, setInternSearchQuery] = useState<string>('');
  const [isTypingInternSearch, setIsTypingInternSearch] = useState<boolean>(false);
  const internDropdownRef = useRef<HTMLDivElement | null>(null);
  const internInputRef = useRef<HTMLInputElement | null>(null);
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [reportMode, setReportMode] = useState<'daily' | 'weekly'>('daily');
  const [openPicker, setOpenPicker] = useState<'start' | 'end' | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isExportingDocx, setIsExportingDocx] = useState<boolean>(false);

  useEffect(() => {
    if (!isInternDropdownOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (
        internDropdownRef.current &&
        !internDropdownRef.current.contains(e.target as Node)
      ) {
        setIsInternDropdownOpen(false);
        setIsTypingInternSearch(false);
        setInternSearchQuery('');
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsInternDropdownOpen(false);
        setIsTypingInternSearch(false);
        setInternSearchQuery('');
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isInternDropdownOpen]);

  const filteredActiveInterns = useMemo(() => {
    const q = isTypingInternSearch ? internSearchQuery.trim().toLowerCase() : '';
    if (!q) return activeInterns;
    return activeInterns.filter((name) => {
      const profile = findInternProfile(internDirectory, name);
      const empNo = (profile?.employee_no || employeeNumbers[name] || '').toLowerCase();
      const formattedId = profile ? parseInternApgId(profile).formattedId.toLowerCase() : '';
      const fullName = (profile?.full_name || '').toLowerCase();
      return (
        name.toLowerCase().includes(q) ||
        fullName.includes(q) ||
        empNo.includes(q) ||
        formattedId.includes(q)
      );
    });
  }, [activeInterns, internDirectory, employeeNumbers, internSearchQuery, isTypingInternSearch]);

  const selectedProfile = useMemo(
    () => (selectedIntern ? findInternProfile(internDirectory, selectedIntern) : undefined),
    [internDirectory, selectedIntern]
  );

  const selectedFullName = useMemo(
    () => selectedProfile?.full_name?.trim() || selectedIntern || '—',
    [selectedProfile, selectedIntern]
  );

  const selectedDisplayName = useMemo(
    () => (selectedProfile?.display_name || selectedIntern || 'INTERN').trim().toUpperCase(),
    [selectedProfile, selectedIntern]
  );

  const selectedEmployeeNo = useMemo(
    () =>
      (
        selectedProfile?.employee_no ||
        employeeNumbers[selectedDisplayName] ||
        employeeNumbers[(selectedIntern || '').trim().toUpperCase()] ||
        ''
      ).trim(),
    [selectedProfile, employeeNumbers, selectedDisplayName, selectedIntern]
  );

  const selectedFormattedEmpNo = useMemo(() => {
    if (!selectedEmployeeNo) return '';
    const { year } = parseInternApgId(selectedProfile);
    return formatInternApgId(year, selectedEmployeeNo);
  }, [selectedProfile, selectedEmployeeNo]);

  const internHistoryTasks = useMemo(() => {
    if (!isOpen || !selectedIntern) return [];
    const fromRepo = queryTasksByInternHistory(selectedEmployeeNo, selectedDisplayName);
    if (fromRepo.length > 0) return fromRepo;
    const empNoUpper = selectedEmployeeNo.toUpperCase();
    return tasks.filter((t) => {
      if (empNoUpper && t.employeeNo && t.employeeNo.trim().toUpperCase() === empNoUpper) {
        return true;
      }
      return t.assignedPerson.trim().toUpperCase() === selectedDisplayName;
    });
  }, [isOpen, selectedIntern, selectedEmployeeNo, selectedDisplayName, tasks]);

  const internTaskDateSet = useMemo(() => {
    const set = new Set<string>();
    internHistoryTasks.forEach((t) => {
      const y = t.year;
      const m = String(t.month).padStart(2, '0');
      const d = String(t.day).padStart(2, '0');
      set.add(`${y}-${m}-${d}`);
    });
    return set;
  }, [internHistoryTasks]);

  const availablePickerYears = useMemo(() => {
    const currentSysYear = new Date().getFullYear();
    const maxBaseYear = Math.max(2025, currentSysYear, initialYear);
    const yearSet = new Set<number>();
    for (let y = 2025; y <= maxBaseYear; y++) {
      yearSet.add(y);
    }
    tasks.forEach((t) => {
      if (t.year >= 2025) yearSet.add(t.year);
    });
    internHistoryTasks.forEach((t) => {
      if (t.year >= 2025) yearSet.add(t.year);
    });
    if (startDate) {
      const sy = parseIsoDate(startDate).getFullYear();
      if (sy >= 2025) yearSet.add(sy);
    }
    if (endDate) {
      const ey = parseIsoDate(endDate).getFullYear();
      if (ey >= 2025) yearSet.add(ey);
    }
    return Array.from(yearSet).sort((a, b) => b - a);
  }, [initialYear, tasks, internHistoryTasks, startDate, endDate]);

  const [customActivities, setCustomActivities] = useState<Record<string, string>>(() =>
    loadSchoolReportEdits()
  );

  useEffect(() => {
    if (!isOpen) return;
    const anchorDay = initialDay === 'all' ? 1 : initialDay;
    const range = getWorkweekRange(initialYear, initialMonth, anchorDay);
    setStartDate(range.start);
    setEndDate(range.end);
    setOpenPicker(null);
    setIsInternDropdownOpen(false);
    setIsTypingInternSearch(false);
    setInternSearchQuery('');
    setFeedback(null);

    if (!selectedIntern || !activeInterns.includes(selectedIntern)) {
      const matchOnAnchor = tasks.find(
        (t) =>
          t.year === initialYear &&
          t.month === initialMonth &&
          t.day === anchorDay &&
          activeInterns.includes(t.assignedPerson.trim().toUpperCase())
      );
      setSelectedIntern(
        matchOnAnchor ? matchOnAnchor.assignedPerson.trim().toUpperCase() : activeInterns[0] || ''
      );
    }
  }, [isOpen, initialYear, initialMonth, initialDay, activeInterns, tasks, selectedIntern]);

  const reportRows = useMemo<SchoolReportDayRow[]>(() => {
    if (!isOpen || !startDate || !endDate || !selectedIntern) return [];
    const start = parseIsoDate(startDate);
    const end = parseIsoDate(endDate);
    if (start > end) return [];

    const rangeTasks = queryTasksByInternDateRange(
      selectedEmployeeNo,
      selectedDisplayName,
      startDate,
      endDate
    );
    const sourceTasks = rangeTasks.length > 0 ? rangeTasks : internHistoryTasks;

    const rows: SchoolReportDayRow[] = [];
    const cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    let safety = 0;

    while (cursor <= end && safety < 31) {
      safety++;
      const y = cursor.getFullYear();
      const m = cursor.getMonth() + 1;
      const d = cursor.getDate();
      const dow = cursor.getDay();
      const isWeekend = dow === 0 || dow === 6;

      const empNoUpper = selectedEmployeeNo.toUpperCase();
      const dayTasks = sourceTasks.filter((t) => {
        if (t.year !== y || t.month !== m || t.day !== d) return false;
        if (empNoUpper && t.employeeNo && t.employeeNo.trim().toUpperCase() === empNoUpper) {
          return true;
        }
        return t.assignedPerson.trim().toUpperCase() === selectedDisplayName;
      });

      if (!isWeekend) {
        const formattedDate = `${MONTH_NAMES[m - 1]} ${d}, ${y}`;
        const dayName = cursor.toLocaleDateString('en-US', { weekday: 'long' });
        rows.push({
          dateKey: toIsoDate(cursor),
          formattedDate,
          dayName,
          loggedTasks: dayTasks,
          defaultBullets: formatTasksAsBullets(dayTasks),
        });
      }

      cursor.setDate(cursor.getDate() + 1);
    }

    return rows;
  }, [
    isOpen,
    startDate,
    endDate,
    selectedIntern,
    selectedDisplayName,
    selectedEmployeeNo,
    internHistoryTasks,
  ]);

  const formattedPeriodRange = useMemo(() => {
    if (!startDate || !endDate) return '';
    const s = parseIsoDate(startDate);
    const e = parseIsoDate(endDate);
    const sLabel = `${MONTH_NAMES[s.getMonth()]} ${s.getDate()}, ${s.getFullYear()}`;
    const eLabel = `${MONTH_NAMES[e.getMonth()]} ${e.getDate()}, ${e.getFullYear()}`;
    return sLabel === eLabel ? sLabel : `${sLabel} – ${eLabel}`;
  }, [startDate, endDate]);

  const allWeekTasks = useMemo(
    () => reportRows.flatMap((r) => r.loggedTasks),
    [reportRows]
  );

  const weeklyTotals = useMemo(() => {
    let listings = 0;
    let inquiries = 0;
    allWeekTasks.forEach((t) => {
      listings += t.listingsCount || 0;
      inquiries += t.inquiriesCount || 0;
    });
    return { listings, inquiries };
  }, [allWeekTasks]);

  const defaultWeeklySummary = useMemo(
    () => generateWholeWeekSummary(allWeekTasks, formattedPeriodRange),
    [allWeekTasks, formattedPeriodRange]
  );

  if (!isOpen) return null;

  const empKeyPrefix = selectedEmployeeNo || selectedIntern;
  const getCellKey = (dateKey: string) => `${empKeyPrefix}::${dateKey}`;
  const getLegacyCellKey = (dateKey: string) => `${selectedIntern}::${dateKey}`;
  const weeklySummaryKey = `${empKeyPrefix}::WEEK::${startDate}::${endDate}`;
  const legacyWeeklySummaryKey = `${selectedIntern}::WEEK::${startDate}::${endDate}`;

  const getActivityText = (row: SchoolReportDayRow): string => {
    const key = getCellKey(row.dateKey);
    if (Object.prototype.hasOwnProperty.call(customActivities, key)) {
      return customActivities[key];
    }
    const legacyKey = getLegacyCellKey(row.dateKey);
    if (Object.prototype.hasOwnProperty.call(customActivities, legacyKey)) {
      return customActivities[legacyKey];
    }
    return row.defaultBullets;
  };

  const handleActivityChange = (dateKey: string, value: string) => {
    const key = getCellKey(dateKey);
    setCustomActivities((prev) => ({ ...prev, [key]: value }));
    saveInternSchoolReportEditAtomic(empKeyPrefix, key, value, 600);
  };

  const weeklySummaryText = Object.prototype.hasOwnProperty.call(
    customActivities,
    weeklySummaryKey
  )
    ? customActivities[weeklySummaryKey]
    : Object.prototype.hasOwnProperty.call(customActivities, legacyWeeklySummaryKey)
    ? customActivities[legacyWeeklySummaryKey]
    : defaultWeeklySummary;

  const handleWeeklySummaryChange = (value: string) => {
    setCustomActivities((prev) => ({ ...prev, [weeklySummaryKey]: value }));
    saveInternSchoolReportEditAtomic(empKeyPrefix, weeklySummaryKey, value, 600);
  };

  const handleRegenerateWeeklySummary = () => {
    setCustomActivities((prev) => {
      const next = { ...prev };
      delete next[weeklySummaryKey];
      delete next[legacyWeeklySummaryKey];
      return next;
    });
    saveInternSchoolReportEditAtomic(empKeyPrefix, weeklySummaryKey, null, 150);
    saveInternSchoolReportEditAtomic(empKeyPrefix, legacyWeeklySummaryKey, null, 150);
    setFeedback('Regenerated Whole Week Summary from logged daily tasks.');
    setTimeout(() => setFeedback(null), 3000);
  };

  const filledDaysCount = reportRows.filter((row) => getActivityText(row).trim().length > 0).length;

  const handleConvertAllToParagraph = () => {
    let convertedCount = 0;
    setCustomActivities((prev) => {
      const next = { ...prev };
      reportRows.forEach((row, idx) => {
        const key = getCellKey(row.dateKey);
        const legacyKey = getLegacyCellKey(row.dateKey);
        const current = Object.prototype.hasOwnProperty.call(prev, key)
          ? prev[key]
          : Object.prototype.hasOwnProperty.call(prev, legacyKey)
          ? prev[legacyKey]
          : row.defaultBullets;
        if (current.trim()) {
          const converted = convertBulletsToParagraph(current, idx);
          next[key] = converted;
          saveInternSchoolReportEditAtomic(empKeyPrefix, key, converted, 200);
          convertedCount++;
        }
      });
      return next;
    });

    if (convertedCount > 0) {
      setFeedback(
        `Converted ${convertedCount} day${convertedCount === 1 ? '' : 's'} into formal narrative paragraphs.`
      );
    } else {
      setFeedback('No logged activities found in this date range to convert.');
    }
    setTimeout(() => setFeedback(null), 3500);
  };

  const handleResetToBullets = () => {
    setCustomActivities((prev) => {
      const next = { ...prev };
      reportRows.forEach((row) => {
        const key = getCellKey(row.dateKey);
        const legacyKey = getLegacyCellKey(row.dateKey);
        delete next[key];
        delete next[legacyKey];
        saveInternSchoolReportEditAtomic(empKeyPrefix, key, null, 150);
        saveInternSchoolReportEditAtomic(empKeyPrefix, legacyKey, null, 150);
      });
      return next;
    });
    setFeedback('Restored original bullet points from Daily Progress Report.');
    setTimeout(() => setFeedback(null), 3000);
  };

  const handleDownloadPdf = () => {
    if (reportRows.length === 0) return;

    const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const marginX = 40;

    doc.setFillColor(201, 162, 39);
    doc.rect(marginX, 34, pageWidth - marginX * 2, 3, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(18, 19, 22);
    doc.text('WEEKLY INTERNSHIP ACCOMPLISHMENT REPORT', pageWidth / 2, 58, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(138, 101, 12);
    doc.text('ALPHA PREMIER GROUP OF COMPANIES', pageWidth / 2, 74, { align: 'center' });

    doc.setDrawColor(216, 193, 126);
    doc.setFillColor(255, 251, 234);
    doc.roundedRect(marginX, 88, pageWidth - marginX * 2, 46, 4, 4, 'FD');

    doc.setFontSize(9.5);
    doc.setTextColor(60, 60, 68);
    doc.setFont('helvetica', 'bold');
    doc.text('Intern Name:', marginX + 12, 106);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(18, 19, 22);
    doc.text(selectedFullName, marginX + 82, 106);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(60, 60, 68);
    doc.text('Period Covered:', marginX + 12, 124);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(18, 19, 22);
    doc.text(formattedPeriodRange, marginX + 96, 124);

    if (reportMode === 'weekly') {
      const summaryContent =
        weeklySummaryText.trim() || 'No recorded activities for the selected period.';

      autoTable(doc, {
        startY: 148,
        margin: { left: marginX, right: marginX },
        head: [['WEEK PERIOD', 'WEEKLY ACCOMPLISHMENT SUMMARY']],
        body: [[formattedPeriodRange, summaryContent]],
        theme: 'grid',
        headStyles: {
          fillColor: [18, 19, 22],
          textColor: [238, 208, 120],
          fontStyle: 'bold',
          fontSize: 9,
          halign: 'left',
          cellPadding: 8,
        },
        styles: {
          font: 'helvetica',
          fontSize: 9.5,
          cellPadding: 9,
          textColor: [24, 24, 27],
          lineColor: [212, 212, 216],
          lineWidth: 0.5,
          valign: 'top',
          overflow: 'linebreak',
        },
        columnStyles: {
          0: { cellWidth: 140, fontStyle: 'bold' },
          1: { cellWidth: pageWidth - marginX * 2 - 140 },
        },
      });
    } else {
      const bodyRows = reportRows.map((row) => [
        row.formattedDate,
        row.dayName,
        getActivityText(row).trim() || 'No recorded activities.',
      ]);

      autoTable(doc, {
        startY: 148,
        margin: { left: marginX, right: marginX },
        head: [['DATE', 'DAY', 'ACTIVITIES']],
        body: bodyRows,
        theme: 'grid',
        headStyles: {
          fillColor: [18, 19, 22],
          textColor: [238, 208, 120],
          fontStyle: 'bold',
          fontSize: 9,
          halign: 'left',
          cellPadding: 7,
        },
        styles: {
          font: 'helvetica',
          fontSize: 9,
          cellPadding: 7,
          textColor: [24, 24, 27],
          lineColor: [212, 212, 216],
          lineWidth: 0.5,
          valign: 'top',
          overflow: 'linebreak',
        },
        columnStyles: {
          0: { cellWidth: 96, fontStyle: 'bold' },
          1: { cellWidth: 74 },
          2: { cellWidth: pageWidth - marginX * 2 - 170 },
        },
      });
    }

    const docWithTable = doc as unknown as { lastAutoTable?: { finalY: number } };
    let sigY = (docWithTable.lastAutoTable?.finalY ?? 450) + 46;
    const pageHeight = doc.internal.pageSize.getHeight();
    if (sigY + 60 > pageHeight - 36) {
      doc.addPage();
      sigY = 72;
    }

    doc.setDrawColor(120, 120, 128);
    doc.setLineWidth(0.7);
    doc.line(marginX, sigY + 26, marginX + 185, sigY + 26);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(18, 19, 22);
    doc.text(selectedFullName || 'Intern Signature', marginX, sigY + 40);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 100, 108);
    doc.text('Prepared by (Student Intern)', marginX, sigY + 52);

    const rightSigX = pageWidth - marginX - 185;
    doc.line(rightSigX, sigY + 26, pageWidth - marginX, sigY + 26);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(18, 19, 22);
    doc.text('Immediate Supervisor', rightSigX, sigY + 40);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 100, 108);
    doc.text('Noted & Verified by · Alpha Premier Group', rightSigX, sigY + 52);

    const safeName = selectedDisplayName.replace(/[^A-Z0-9\s_-]/gi, '').replace(/\s+/g, ' ');
    const empNo = selectedEmployeeNo.replace(/[^A-Z0-9_-]/gi, '');
    const idPrefix = empNo ? `${empNo}-${safeName}` : safeName;
    const reportSuffix = reportMode === 'weekly' ? 'Weekly Summary' : 'Weekly Progress';
    const filename = `${idPrefix}-${reportSuffix}.pdf`;
    doc.save(filename);
    setFeedback(`Downloaded ${filename}`);
    setTimeout(() => setFeedback(null), 3500);
  };

  const handleDownloadDocx = async () => {
    if (reportRows.length === 0 || isExportingDocx) return;
    setIsExportingDocx(true);

    try {
      const tableBorder = {
        style: BorderStyle.SINGLE,
        size: 4,
        color: 'D4D4D8',
      };

      const headerCols =
        reportMode === 'weekly'
          ? [
              { label: 'WEEK PERIOD', width: 28 },
              { label: 'WEEKLY ACCOMPLISHMENT SUMMARY', width: 72 },
            ]
          : [
              { label: 'DATE', width: 20 },
              { label: 'DAY', width: 15 },
              { label: 'ACTIVITIES', width: 65 },
            ];

      const headerRow = new TableRow({
        tableHeader: true,
        children: headerCols.map(
          (col) =>
            new TableCell({
              width: { size: col.width, type: WidthType.PERCENTAGE },
              shading: { type: ShadingType.CLEAR, color: 'auto', fill: '121316' },
              margins: { top: 120, bottom: 120, left: 150, right: 150 },
              borders: {
                top: tableBorder,
                bottom: { style: BorderStyle.SINGLE, size: 12, color: 'C9A227' },
                left: tableBorder,
                right: tableBorder,
              },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: col.label,
                      bold: true,
                      color: 'EED078',
                      font: 'Calibri',
                      size: 20,
                    }),
                  ],
                }),
              ],
            })
        ),
      });

      const dataRows =
        reportMode === 'weekly'
          ? [
              new TableRow({
                children: [
                  new TableCell({
                    width: { size: 28, type: WidthType.PERCENTAGE },
                    shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'FAFAF8' },
                    margins: { top: 140, bottom: 140, left: 150, right: 150 },
                    borders: {
                      top: tableBorder,
                      bottom: tableBorder,
                      left: { style: BorderStyle.SINGLE, size: 18, color: 'C9A227' },
                      right: tableBorder,
                    },
                    children: [
                      new Paragraph({
                        children: [
                          new TextRun({
                            text: formattedPeriodRange,
                            bold: true,
                            font: 'Calibri',
                            size: 20,
                            color: '18181B',
                          }),
                        ],
                      }),
                    ],
                  }),
                  new TableCell({
                    width: { size: 72, type: WidthType.PERCENTAGE },
                    margins: { top: 140, bottom: 140, left: 150, right: 150 },
                    borders: {
                      top: tableBorder,
                      bottom: tableBorder,
                      left: tableBorder,
                      right: tableBorder,
                    },
                    children: (
                      weeklySummaryText.trim() ||
                      'No recorded activities for the selected period.'
                    )
                      .split('\n')
                      .map(
                        (line) =>
                          new Paragraph({
                            spacing: { after: 80 },
                            children: [
                              new TextRun({
                                text: line,
                                font: 'Calibri',
                                size: 20,
                                color: '18181B',
                              }),
                            ],
                          })
                      ),
                  }),
                ],
              }),
            ]
          : reportRows.map((row) => {
              const activityText = getActivityText(row).trim() || 'No recorded activities.';
              const activityParagraphs = activityText.split('\n').map(
                (line) =>
                  new Paragraph({
                    spacing: { after: 60 },
                    children: [
                      new TextRun({
                        text: line,
                        font: 'Calibri',
                        size: 20,
                        color: '18181B',
                      }),
                    ],
                  })
              );

              return new TableRow({
                children: [
                  new TableCell({
                    width: { size: 20, type: WidthType.PERCENTAGE },
                    shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'FAFAF8' },
                    margins: { top: 110, bottom: 110, left: 150, right: 150 },
                    borders: {
                      top: tableBorder,
                      bottom: tableBorder,
                      left: { style: BorderStyle.SINGLE, size: 18, color: 'C9A227' },
                      right: tableBorder,
                    },
                    children: [
                      new Paragraph({
                        children: [
                          new TextRun({
                            text: row.formattedDate,
                            bold: true,
                            font: 'Calibri',
                            size: 20,
                            color: '18181B',
                          }),
                        ],
                      }),
                    ],
                  }),
                  new TableCell({
                    width: { size: 15, type: WidthType.PERCENTAGE },
                    margins: { top: 110, bottom: 110, left: 150, right: 150 },
                    borders: {
                      top: tableBorder,
                      bottom: tableBorder,
                      left: tableBorder,
                      right: tableBorder,
                    },
                    children: [
                      new Paragraph({
                        children: [
                          new TextRun({
                            text: row.dayName,
                            font: 'Calibri',
                            size: 20,
                            color: '27272A',
                          }),
                        ],
                      }),
                    ],
                  }),
                  new TableCell({
                    width: { size: 65, type: WidthType.PERCENTAGE },
                    margins: { top: 110, bottom: 110, left: 150, right: 150 },
                    borders: {
                      top: tableBorder,
                      bottom: tableBorder,
                      left: tableBorder,
                      right: tableBorder,
                    },
                    children: activityParagraphs,
                  }),
                ],
              });
            });

      const doc = new Document({
        sections: [
          {
            properties: {
              page: {
                margin: { top: 900, right: 900, bottom: 900, left: 900 },
              },
            },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { after: 60 },
                children: [
                  new TextRun({
                    text: 'WEEKLY INTERNSHIP ACCOMPLISHMENT REPORT',
                    bold: true,
                    font: 'Calibri',
                    size: 28,
                    color: '121316',
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { after: 240 },
                children: [
                  new TextRun({
                    text: 'ALPHA PREMIER GROUP OF COMPANIES',
                    bold: true,
                    font: 'Calibri',
                    size: 20,
                    color: '8A650C',
                  }),
                ],
              }),
              new Paragraph({
                spacing: { after: 60 },
                children: [
                  new TextRun({ text: 'Intern Name: ', bold: true, font: 'Calibri', size: 21 }),
                  new TextRun({ text: selectedFullName, font: 'Calibri', size: 21 }),
                ],
              }),
              new Paragraph({
                spacing: { after: 220 },
                children: [
                  new TextRun({ text: 'Period Covered: ', bold: true, font: 'Calibri', size: 21 }),
                  new TextRun({ text: formattedPeriodRange, font: 'Calibri', size: 21 }),
                ],
              }),
              new Table({
                width: { size: 100, type: WidthType.PERCENTAGE },
                rows: [headerRow, ...dataRows],
              }),
              new Paragraph({ spacing: { before: 480, after: 40 }, children: [] }),
              new Table({
                width: { size: 100, type: WidthType.PERCENTAGE },
                borders: {
                  top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
                  bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
                  left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
                  right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
                  insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
                  insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
                },
                rows: [
                  new TableRow({
                    children: [
                      new TableCell({
                        width: { size: 50, type: WidthType.PERCENTAGE },
                        children: [
                          new Paragraph({
                            spacing: { after: 40 },
                            children: [
                              new TextRun({
                                text: '______________________________',
                                font: 'Calibri',
                                size: 20,
                                color: '71717A',
                              }),
                            ],
                          }),
                          new Paragraph({
                            children: [
                              new TextRun({
                                text: selectedFullName || 'Student Intern',
                                bold: true,
                                font: 'Calibri',
                                size: 20,
                              }),
                            ],
                          }),
                          new Paragraph({
                            children: [
                              new TextRun({
                                text: 'Prepared by (Student Intern)',
                                font: 'Calibri',
                                size: 18,
                                color: '71717A',
                              }),
                            ],
                          }),
                        ],
                      }),
                      new TableCell({
                        width: { size: 50, type: WidthType.PERCENTAGE },
                        children: [
                          new Paragraph({
                            alignment: AlignmentType.RIGHT,
                            spacing: { after: 40 },
                            children: [
                              new TextRun({
                                text: '______________________________',
                                font: 'Calibri',
                                size: 20,
                                color: '71717A',
                              }),
                            ],
                          }),
                          new Paragraph({
                            alignment: AlignmentType.RIGHT,
                            children: [
                              new TextRun({
                                text: 'Immediate Supervisor',
                                bold: true,
                                font: 'Calibri',
                                size: 20,
                              }),
                            ],
                          }),
                          new Paragraph({
                            alignment: AlignmentType.RIGHT,
                            children: [
                              new TextRun({
                                text: 'Noted & Verified by · Alpha Premier Group',
                                font: 'Calibri',
                                size: 18,
                                color: '71717A',
                              }),
                            ],
                          }),
                        ],
                      }),
                    ],
                  }),
                ],
              }),
            ],
          },
        ],
      });

      const blob = await Packer.toBlob(doc);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const safeName = selectedDisplayName.replace(/[^A-Z0-9\s_-]/gi, '').replace(/\s+/g, ' ');
      const empNo = selectedEmployeeNo.replace(/[^A-Z0-9_-]/gi, '');
      const idPrefix = empNo ? `${empNo}-${safeName}` : safeName;
      const reportSuffix = reportMode === 'weekly' ? 'Weekly Summary' : 'Weekly Progress';
      const filename = `${idPrefix}-${reportSuffix}.docx`;
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      setFeedback(`Downloaded ${filename}`);
      setTimeout(() => setFeedback(null), 3500);
    } finally {
      setIsExportingDocx(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm overscroll-contain flex items-center justify-center p-1.5 sm:p-2.5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="rounded-[16px] border border-[#E5B85C]/45 bg-[#1B1C20] p-[3px] shadow-[0_24px_64px_rgba(0,0,0,0.75)] max-w-5xl w-full text-zinc-100">
        <div className="bg-[#141416] rounded-[13px] overflow-hidden flex flex-col max-h-[96dvh] sm:max-h-[94vh]">
          <div className="h-[3px] w-full bg-gradient-to-r from-[#8A640D] via-[#E5B85C] to-[#8A640D] shrink-0" />

          <div className="px-3 sm:px-4 py-2 bg-[#0F1013] border-b border-[#E5B85C]/45 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-6 h-6 rounded-md bg-gradient-to-br from-[#F7E192] to-[#C29720] text-zinc-950 flex items-center justify-center shrink-0">
                <GraduationCap className="w-3.5 h-3.5 stroke-[2.25]" />
              </div>
              <span className="font-tech font-bold text-[11px] sm:text-xs tracking-wider text-[#E5B85C] uppercase truncate">
                WEEKLY SCHOOL REPORT
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="text-zinc-400 hover:text-white cursor-pointer transition-colors shrink-0 ml-2"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="px-2.5 sm:px-4 py-2 flex flex-col gap-1.5 text-xs overflow-hidden flex-1">
            <div className="relative z-20 bg-[#1B1C20] border border-[#2A2B30] rounded-xl px-2.5 py-2 space-y-1.5 shrink-0">
              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-end gap-1.5 sm:gap-2">
                <div
                  ref={internDropdownRef}
                  className="relative w-full sm:flex-1 sm:min-w-[190px] space-y-0.5"
                >
                  <label
                    htmlFor="modal-school-intern"
                    className="block font-tech text-[9px] leading-tight font-bold uppercase tracking-wider text-zinc-400"
                  >
                    Intern Name
                  </label>
                  <div
                    className={`flex items-stretch h-7 rounded-md border bg-[#141416] overflow-hidden transition-colors ${
                      isInternDropdownOpen
                        ? 'border-[#E5B85C] ring-2 ring-[#E5B85C]/20'
                        : 'border-[#2A2B30] hover:border-[#E5B85C]'
                    }`}
                  >
                    <input
                      ref={internInputRef}
                      id="modal-school-intern"
                      type="text"
                      autoComplete="off"
                      value={isTypingInternSearch ? internSearchQuery : selectedIntern}
                      onFocus={(e) => {
                        setIsInternDropdownOpen(true);
                        setOpenPicker(null);
                        e.currentTarget.select();
                      }}
                      onClick={(e) => {
                        setIsInternDropdownOpen(true);
                        setOpenPicker(null);
                        e.currentTarget.select();
                      }}
                      onChange={(e) => {
                        setIsTypingInternSearch(true);
                        setInternSearchQuery(e.target.value);
                        setIsInternDropdownOpen(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (filteredActiveInterns.length > 0) {
                            const chosen = filteredActiveInterns[0];
                            setSelectedIntern(chosen);
                            setIsInternDropdownOpen(false);
                            setIsTypingInternSearch(false);
                            setInternSearchQuery('');
                            setFeedback(null);
                            internInputRef.current?.blur();
                          }
                        }
                      }}
                      placeholder="Select intern or type name / Emp. No...."
                      className="flex-1 min-w-0 px-2.5 py-1 bg-transparent text-xs font-bold uppercase text-zinc-100 placeholder:normal-case placeholder:font-medium placeholder:text-zinc-500 focus:outline-hidden"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setIsInternDropdownOpen((prev) => {
                          const next = !prev;
                          if (!next) {
                            setIsTypingInternSearch(false);
                            setInternSearchQuery('');
                          }
                          return next;
                        });
                        setOpenPicker(null);
                      }}
                      className="px-2 flex items-center justify-center border-l border-[#2A2B30] bg-[#18191D] hover:bg-[#232429] text-zinc-400 hover:text-[#E5B85C] transition-colors cursor-pointer shrink-0"
                      title="Browse active interns"
                      aria-label="Toggle active interns dropdown"
                    >
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform duration-150 ${
                          isInternDropdownOpen ? 'rotate-180 text-[#E5B85C]' : ''
                        }`}
                      />
                    </button>
                  </div>

                  {isInternDropdownOpen && (
                    <div className="absolute left-0 right-0 top-full mt-1 z-40 rounded-xl border border-[#E5B85C]/45 bg-[#141416] shadow-[0_18px_46px_rgba(0,0,0,0.75)] overflow-hidden">
                      <div className="px-3 py-1.5 bg-[#1A1B1F] border-b border-[#2A2B30] flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                        <span>Active Interns ({filteredActiveInterns.length})</span>
                        <span>Click or press Enter</span>
                      </div>
                      <div className="max-h-56 overflow-y-auto p-1.5 space-y-1">
                        {filteredActiveInterns.length > 0 ? (
                          filteredActiveInterns.map((name) => {
                            const profile = findInternProfile(internDirectory, name);
                            const empNo = (
                              profile?.employee_no ||
                              employeeNumbers[name] ||
                              ''
                            ).trim();
                            const formattedEmp = empNo
                              ? formatInternApgId(parseInternApgId(profile).year, empNo)
                              : '';
                            const isCurrent = name === selectedIntern;

                            return (
                              <button
                                key={name}
                                type="button"
                                onClick={() => {
                                  setSelectedIntern(name);
                                  setIsInternDropdownOpen(false);
                                  setIsTypingInternSearch(false);
                                  setInternSearchQuery('');
                                  setFeedback(null);
                                }}
                                className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs transition-colors cursor-pointer ${
                                  isCurrent
                                    ? 'bg-[#E5B85C]/15 border border-[#E5B85C]/50 text-[#F5DC86] font-bold'
                                    : 'hover:bg-[#1E1F25] text-zinc-200 border border-transparent'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="font-bold uppercase text-zinc-100 truncate">
                                    {name}
                                  </div>
                                  {profile?.full_name && (
                                    <div className="text-[10px] text-zinc-400 font-normal truncate">
                                      {profile.full_name}
                                    </div>
                                  )}
                                </div>
                                {formattedEmp && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#1B1C20] border border-[#2A2B30] font-mono font-bold text-[10px] text-[#E5B85C] shrink-0">
                                    {formattedEmp}
                                  </span>
                                )}
                              </button>
                            );
                          })
                        ) : (
                          <div className="py-6 px-3 text-center text-xs text-zinc-500">
                            No active intern matches &ldquo;{internSearchQuery}&rdquo;.
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-1.5 sm:contents">
                  <WeekdayDatePicker
                    id="modal-school-start"
                    label="Start Date (Mon–Fri)"
                    value={startDate}
                    rangeStart={startDate}
                    rangeEnd={endDate}
                    taskDateSet={internTaskDateSet}
                    availableYears={availablePickerYears}
                    isOpen={openPicker === 'start'}
                    onToggle={() => setOpenPicker((prev) => (prev === 'start' ? null : 'start'))}
                    onClose={() => setOpenPicker((prev) => (prev === 'start' ? null : prev))}
                    onSelect={(val) => {
                      setStartDate(val);
                      if (val && endDate && val > endDate) {
                        const parsed = parseIsoDate(val);
                        const daysUntilFri = 5 - parsed.getDay();
                        const friday = new Date(
                          parsed.getFullYear(),
                          parsed.getMonth(),
                          parsed.getDate() + Math.max(0, daysUntilFri)
                        );
                        setEndDate(toIsoDate(friday));
                      }
                      setFeedback(null);
                    }}
                    align="left"
                  />

                  <WeekdayDatePicker
                    id="modal-school-end"
                    label="End Date (Mon–Fri)"
                    value={endDate}
                    minDate={startDate}
                    rangeStart={startDate}
                    rangeEnd={endDate}
                    taskDateSet={internTaskDateSet}
                    availableYears={availablePickerYears}
                    isOpen={openPicker === 'end'}
                    onToggle={() => setOpenPicker((prev) => (prev === 'end' ? null : 'end'))}
                    onClose={() => setOpenPicker((prev) => (prev === 'end' ? null : prev))}
                    onSelect={(val) => {
                      setEndDate(val);
                      setFeedback(null);
                    }}
                    align="right"
                  />
                </div>

                <div className="flex items-center gap-1 shrink-0 w-full sm:w-auto sm:ml-auto">
                  {reportMode === 'daily' ? (
                    <>
                      <button
                        type="button"
                        onClick={handleConvertAllToParagraph}
                        disabled={filledDaysCount === 0}
                        className="flex-1 sm:flex-initial h-7 inline-flex items-center justify-center gap-1.5 px-2.5 py-1 text-[11px] font-bold bg-gradient-to-b from-[#E5B85C] via-[#CCA43B] to-[#B5891C] hover:brightness-105 disabled:opacity-45 text-zinc-950 rounded-md transition-all shadow-xs ring-1 ring-[#E5B85C]/40 whitespace-nowrap cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3 text-zinc-950 shrink-0" />
                        <span className="truncate">Convert Bullets to Paragraph</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleResetToBullets}
                        className="h-7 w-7 inline-flex items-center justify-center rounded-md bg-[#141416] hover:bg-[#232429] text-zinc-400 hover:text-zinc-100 border border-[#2A2B30] transition-colors cursor-pointer shrink-0"
                        title="Reset back to original daily bullets"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={handleRegenerateWeeklySummary}
                      disabled={allWeekTasks.length === 0}
                      className="w-full sm:w-auto h-7 inline-flex items-center justify-center gap-1.5 px-2.5 py-1 text-[11px] font-bold bg-gradient-to-b from-[#E5B85C] via-[#CCA43B] to-[#B5891C] hover:brightness-105 disabled:opacity-45 text-zinc-950 rounded-md transition-all shadow-xs ring-1 ring-[#E5B85C]/40 whitespace-nowrap cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3 text-zinc-950 shrink-0" />
                      <span>Regenerate Weekly Summary</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="pt-1.5 border-t border-[#2A2B30]/90 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0 text-[11px]">
                  <span className="font-tech text-[9px] font-bold uppercase tracking-wider text-zinc-400">
                    Full Name:
                  </span>
                  <span className="font-display font-bold text-xs text-zinc-100 truncate">
                    {selectedFullName}
                  </span>
                  {selectedProfile?.role && (
                    <span className="text-[10px] font-semibold text-[#E5B85C] bg-[#141416] border border-[#E5B85C]/40 px-2 py-0.2 rounded-full">
                      {selectedProfile.role}
                    </span>
                  )}
                  {selectedFormattedEmpNo && (
                    <span className="inline-flex items-center gap-1 ml-0.5">
                      <span className="font-tech text-[9px] font-bold uppercase tracking-wider text-zinc-400">
                        Emp. No.:
                      </span>
                      <span className="px-1.5 py-0.2 rounded bg-[#141416] border border-[#E5B85C]/45 text-[#E5B85C] font-mono font-bold text-[10px]">
                        {selectedFormattedEmpNo}
                      </span>
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 ml-auto">
                  {(weeklyTotals.listings > 0 || weeklyTotals.inquiries > 0) && (
                    <span className="px-2 py-0.5 rounded bg-[#141416] border border-[#E5B85C]/40 font-semibold text-[10px] text-[#E5B85C] whitespace-nowrap">
                      Week Totals: {weeklyTotals.listings} Listing{weeklyTotals.listings === 1 ? '' : 's'} · {weeklyTotals.inquiries} Inquir{weeklyTotals.inquiries === 1 ? 'y' : 'ies'}
                    </span>
                  )}

                  <div className="inline-flex items-center p-0.5 rounded-md bg-[#141416] border border-[#2A2B30]">
                    <button
                      type="button"
                      onClick={() => {
                        setReportMode('daily');
                        setFeedback(null);
                      }}
                      className={`px-2 py-0.5 rounded text-[10px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                        reportMode === 'daily'
                          ? 'bg-[#E5B85C] text-zinc-950 shadow-2xs'
                          : 'text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      Daily Breakdown (Mon–Fri)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setReportMode('weekly');
                        setFeedback(null);
                      }}
                      className={`px-2 py-0.5 rounded text-[10px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                        reportMode === 'weekly'
                          ? 'bg-[#E5B85C] text-zinc-950 shadow-2xs'
                          : 'text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      Whole Week Summary
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {feedback && (
              <div className="bg-emerald-950/60 text-emerald-300 border border-emerald-500/40 px-3 py-1.5 rounded-lg text-center font-semibold shrink-0">
                ✓ {feedback}
              </div>
            )}

            {reportMode === 'daily' ? (
              <div className="border border-[#2A2B30] rounded-xl overflow-hidden flex-1 flex flex-col min-h-[180px] bg-[#141416]">
                <div className="md:hidden overflow-y-auto flex-1 divide-y divide-[#26272C] bg-[#141416]">
                  {reportRows.length > 0 ? (
                    reportRows.map((row) => {
                      const textValue = getActivityText(row);
                      return (
                        <div key={`m-sr-${row.dateKey}`} className="bg-[#141416]">
                          <div className="px-3 py-2 bg-[#18191D] border-b border-[#26272C] shadow-[inset_3px_0_0_#E5B85C] flex items-center justify-between gap-2">
                            <span className="font-sans font-bold text-zinc-100 text-xs">
                              {row.formattedDate}
                            </span>
                            <span className="text-[11px] font-semibold text-[#E5B85C] bg-[#1B1C20] border border-[#E5B85C]/40 px-2 py-0.5 rounded-full">
                              {row.dayName}
                            </span>
                          </div>
                          <div className="p-2.5">
                            <AutoResizeTextarea
                              value={textValue}
                              onChange={(val) => handleActivityChange(row.dateKey, val)}
                              placeholder="No tasks logged. Tap to type activities..."
                              className="w-full min-h-[44px] text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-500 bg-[#1B1C20] focus:bg-[#1E1F25] border border-[#2A2B30] focus:border-[#E5B85C] focus:ring-2 focus:ring-[#E5B85C]/20 rounded-lg px-2.5 py-2 focus:outline-hidden transition-colors"
                            />
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="py-10 px-4 text-center text-zinc-500 text-xs">
                      Select a valid Start Date and End Date to preview activities.
                    </div>
                  )}
                </div>

                <div className="hidden md:block overflow-y-auto overflow-x-auto flex-1">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="sticky top-0 z-10">
                      <tr className="bg-[#0F1013] text-[#E5B85C] font-tech font-bold text-[10px] uppercase tracking-wider border-b-[2px] border-[#E5B85C]/65">
                        <th className="py-2.5 px-3.5 w-36 min-w-[130px] border-r border-white/10">
                          DATE
                        </th>
                        <th className="py-2.5 px-3 w-28 min-w-[100px] border-r border-white/10">
                          DAY
                        </th>
                        <th className="py-2.5 px-3.5 min-w-[300px]">
                          ACTIVITIES
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {reportRows.length > 0 ? (
                        reportRows.map((row) => {
                          const textValue = getActivityText(row);

                          return (
                            <tr
                              key={row.dateKey}
                              className="bg-[#141416] align-top border-b border-[#24252A] last:border-b-0"
                            >
                              <td className="py-3 pl-3.5 pr-2.5 font-sans font-bold text-zinc-100 shadow-[inset_3px_0_0_#E5B85C] border-r border-[#24252A] bg-[#18191D] whitespace-nowrap">
                                {row.formattedDate}
                              </td>
                              <td className="py-3 px-3 font-semibold text-zinc-300 border-r border-[#24252A] bg-[#141416] whitespace-nowrap">
                                {row.dayName}
                              </td>
                              <td className="py-2 px-3 bg-[#141416]">
                                <AutoResizeTextarea
                                  value={textValue}
                                  onChange={(val) => handleActivityChange(row.dateKey, val)}
                                  placeholder="No tasks logged. Click to type activities..."
                                  className="w-full min-h-[38px] text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-500 bg-[#1B1C20] hover:bg-[#1F2026] focus:bg-[#1F2026] border border-[#2A2B30] focus:border-[#E5B85C] focus:ring-2 focus:ring-[#E5B85C]/20 rounded-lg px-2.5 py-1.5 focus:outline-hidden transition-colors"
                                />
                              </td>
                            </tr>
                          );
                        })
                      ) : (
                        <tr>
                          <td colSpan={3} className="py-10 text-center text-zinc-500 text-xs">
                            Select a valid Start Date and End Date to preview activities.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="border border-[#2A2B30] rounded-xl overflow-hidden flex-1 flex flex-col min-h-[180px] bg-[#141416]">
                <div className="md:hidden overflow-y-auto flex-1 bg-[#141416]">
                  <div className="px-3.5 py-2.5 bg-[#18191D] border-b border-[#26272C] shadow-[inset_3px_0_0_#E5B85C] space-y-0.5">
                    <div className="font-tech text-[10px] font-bold uppercase tracking-wider text-[#E5B85C]">
                      Week Period
                    </div>
                    <div className="font-sans font-bold text-zinc-100 text-xs">
                      {formattedPeriodRange || '—'}
                    </div>
                    <div className="text-[11px] text-zinc-400">
                      {reportRows.length} office day{reportRows.length === 1 ? '' : 's'} (Mon–Fri) · {filledDaysCount} with entries
                    </div>
                  </div>
                  <div className="p-3 space-y-1.5">
                    <div className="font-tech text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                      Weekly Accomplishment Summary
                    </div>
                    <AutoResizeTextarea
                      value={weeklySummaryText}
                      onChange={handleWeeklySummaryChange}
                      placeholder="No tasks logged in this week range. Tap to write a weekly summary paragraph..."
                      className="w-full min-h-[90px] text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-500 bg-[#1B1C20] border border-[#2A2B30] focus:border-[#E5B85C] focus:ring-2 focus:ring-[#E5B85C]/20 rounded-lg px-3 py-2.5 focus:outline-hidden transition-colors"
                    />
                    <p className="text-[11px] text-zinc-400">
                      You can directly edit this combined weekly narrative paragraph before downloading Word (.docx) or PDF.
                    </p>
                  </div>
                </div>

                <div className="hidden md:block overflow-y-auto overflow-x-auto flex-1">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="sticky top-0 z-10">
                      <tr className="bg-[#0F1013] text-[#E5B85C] font-tech font-bold text-[10px] uppercase tracking-wider border-b-[2px] border-[#E5B85C]/65">
                        <th className="py-2.5 px-4 w-56 min-w-[200px] border-r border-white/10">
                          WEEK PERIOD
                        </th>
                        <th className="py-2.5 px-4 min-w-[340px]">
                          WEEKLY ACCOMPLISHMENT SUMMARY
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="bg-[#141416] align-top">
                        <td className="py-4 pl-4 pr-3 shadow-[inset_3px_0_0_#E5B85C] border-r border-[#24252A] bg-[#18191D] space-y-2">
                          <div className="font-sans font-bold text-zinc-100 leading-snug">
                            {formattedPeriodRange || '—'}
                          </div>
                          <div className="text-[11px] text-zinc-400">
                            {reportRows.length} office day{reportRows.length === 1 ? '' : 's'} (Mon–Fri) · {filledDaysCount} with entries
                          </div>
                        </td>
                        <td className="py-3 px-4 bg-[#141416]">
                          <AutoResizeTextarea
                            value={weeklySummaryText}
                            onChange={handleWeeklySummaryChange}
                            placeholder="No tasks logged in this week range. Click to write a weekly summary paragraph..."
                            className="w-full min-h-[72px] text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-500 bg-[#1B1C20] hover:bg-[#1F2026] focus:bg-[#1F2026] border border-[#2A2B30] focus:border-[#E5B85C] focus:ring-2 focus:ring-[#E5B85C]/20 rounded-lg px-3 py-2.5 focus:outline-hidden transition-colors"
                          />
                          <p className="mt-1.5 text-[11px] text-zinc-400">
                            You can directly edit this combined weekly narrative paragraph before downloading Word (.docx) or PDF.
                          </p>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="pt-2 border-t border-[#2A2B30] flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-between gap-2 shrink-0">
              <span className="text-[11px] text-zinc-400 truncate">
                {selectedIntern || '—'} · <strong className="text-zinc-200">{formattedPeriodRange}</strong> ·{' '}
                {reportMode === 'weekly'
                  ? 'Whole Week Summary'
                  : `${filledDaysCount}/${reportRows.length} days with entries`}
              </span>

              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 sm:ml-auto">
                <button
                  type="button"
                  onClick={handleDownloadDocx}
                  disabled={reportRows.length === 0 || isExportingDocx}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[11px] sm:text-xs font-bold bg-[#1B1C20] hover:bg-[#25262C] disabled:opacity-45 text-[#E5B85C] border border-[#E5B85C]/45 rounded-lg transition-all cursor-pointer shadow-xs"
                >
                  <FileText className="w-3.5 h-3.5 text-[#E5B85C] shrink-0" />
                  <span className="truncate">{isExportingDocx ? 'Generating...' : 'Download Word (.docx)'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={reportRows.length === 0}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[11px] sm:text-xs font-bold bg-gradient-to-r from-[#F7E192] via-[#E5B85C] to-[#C29720] hover:brightness-105 disabled:opacity-45 text-zinc-950 rounded-lg transition-all cursor-pointer shadow-xs ring-1 ring-[#E5B85C]/45"
                >
                  <Download className="w-3.5 h-3.5 text-zinc-950 stroke-[2.25] shrink-0" />
                  <span className="truncate">Download PDF</span>
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  className="col-span-2 sm:col-span-1 px-3.5 py-1.5 rounded-lg bg-[#1B1C20] hover:bg-[#25262C] text-zinc-200 border border-[#2A2B30] font-semibold text-xs cursor-pointer transition-colors"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
