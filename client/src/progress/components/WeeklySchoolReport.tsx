import React, { useState, useMemo, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  RotateCcw,
  Search,
  Sparkles,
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
import { Dialog } from './Dialog';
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
  const triggerRef = useRef<HTMLButtonElement>(null);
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
      if (e.key !== 'Escape') return;
      onClose();
      triggerRef.current?.focus();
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
    <div ref={containerRef} className="dpr-f relative min-w-0">
      <label htmlFor={id} className="dpr-f-l truncate">
        {label}
      </label>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        onClick={onToggle}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        className="dpr-in dpr-in-btn"
      >
        <span>
          <Calendar aria-hidden />
          <span className="truncate tabular-nums">{formatPickerTriggerDate(value)}</span>
        </span>
      </button>

      {isOpen && (
        <div className={`dpr-pop ${align === 'right' ? 'dpr-pop--end' : 'dpr-pop--start'}`} role="dialog" aria-label={label}>
          <div className="dpr-cal-h">
            <button
              type="button"
              className="dpr-cal-nav"
              onClick={handlePrevMonth}
              disabled={viewYear <= 2025 && viewMonth === 0}
              aria-label="Previous month"
            >
              <ChevronLeft aria-hidden />
            </button>
            <span className="flex items-center gap-1 min-w-0">
              <select
                aria-label="Month"
                value={viewMonth}
                onChange={(e) => setViewMonth(Number(e.target.value))}
                className="dpr-in dpr-in--xs"
              >
                {MONTH_NAMES.map((mName, mIdx) => (
                  <option key={mName} value={mIdx}>
                    {mName}
                  </option>
                ))}
              </select>
              <select
                aria-label="Year"
                value={viewYear}
                onChange={(e) => setViewYear(Number(e.target.value))}
                className="dpr-in dpr-in--xs tabular-nums"
              >
                {pickerYearOptions.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </span>
            <button type="button" className="dpr-cal-nav" onClick={handleNextMonth} aria-label="Next month">
              <ChevronRight aria-hidden />
            </button>
          </div>

          <div className="dpr-cal-grid">
            {CALENDAR_HEADER_LABELS.map((dayLbl, idx) => (
              <span key={dayLbl} className={`dpr-cal-wd${idx === 0 || idx === 6 ? ' we' : ''}`} aria-hidden>
                {dayLbl}
              </span>
            ))}
            {Array.from({ length: firstDayOfMonth }).map((_, idx) => (
              <span key={`empty-${idx}`} aria-hidden />
            ))}
            {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((dayNum) => {
              const dateObj = new Date(viewYear, viewMonth, dayNum);
              const dow = dateObj.getDay();
              const isWeekend = dow === 0 || dow === 6;
              const iso = toIsoDate(dateObj);
              const isRealToday = iso === toIsoDate(new Date());
              const isBeforeMin = Boolean(minDate && iso < minDate);
              const isDisabled = isWeekend || isBeforeMin;
              const isSelected = iso === value;
              const isInRange = Boolean(!isWeekend && rangeStart && rangeEnd && iso >= rangeStart && iso <= rangeEnd);
              const hasTasks = !isWeekend && taskDateSet.has(iso);
              const dayLabel = `${WEEKDAY_SHORT_LABELS[dow]}, ${MONTH_NAMES[viewMonth]} ${dayNum}, ${viewYear}${
                isRealToday ? ' (today)' : ''
              }${isWeekend ? ': not an office day' : isBeforeMin ? ': before the start date' : hasTasks ? ': tasks logged' : ''}`;

              return (
                <button
                  key={iso}
                  type="button"
                  disabled={isDisabled}
                  aria-pressed={isSelected}
                  aria-label={dayLabel}
                  title={dayLabel}
                  onClick={() => {
                    if (isDisabled) return;
                    onSelect(iso);
                    onClose();
                    triggerRef.current?.focus();
                  }}
                  className={[
                    'dpr-cal-d',
                    isWeekend ? 'we' : '',
                    hasTasks ? 'logged' : '',
                    isRealToday ? 'today' : '',
                    isInRange && !isSelected ? 'inweek' : '',
                    isSelected ? 'on' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  {dayNum}
                </button>
              );
            })}
          </div>

          <div className="dpr-cal-f">
            <span className="dpr-cal-key">
              <i aria-hidden />
              Tasks logged
            </span>
            <span className="dpr-cal-key">Mon–Fri only</span>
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
  const internToggleRef = useRef<HTMLButtonElement | null>(null);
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
    <Dialog
      title="Weekly school report"
      description="What an intern did each office day, for their school. Change any day before you download it."
      size="full"
      onClose={onClose}
      bodyClassName="is-split"
      initialFocus="#modal-school-start"
      escapeBlocked={isInternDropdownOpen || openPicker !== null}
      footerStart={
        <span className="truncate">
          <strong>{selectedIntern || '—'}</strong>
          {formattedPeriodRange ? ` · ${formattedPeriodRange}` : ''} ·{' '}
          {reportMode === 'weekly'
            ? 'whole-week summary'
            : `${filledDaysCount} of ${reportRows.length} day${reportRows.length === 1 ? '' : 's'} filled in`}
        </span>
      }
      footer={
        <>
          <button type="button" className="dpr-btn dpr-btn-outline" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="dpr-btn dpr-btn-outline"
            onClick={handleDownloadDocx}
            disabled={reportRows.length === 0 || isExportingDocx}
          >
            <FileText aria-hidden />
            {isExportingDocx ? 'Making the file…' : 'Download Word'}
          </button>
          <button
            type="button"
            className="dpr-btn dpr-btn-primary"
            onClick={handleDownloadPdf}
            disabled={reportRows.length === 0}
          >
            <Download aria-hidden />
            Download PDF
          </button>
        </>
      }
    >
      <div className="dpr-panel">
        <div className="grid grid-cols-2 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)] lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_auto] gap-3 items-end">
          <div ref={internDropdownRef} className="dpr-f relative col-span-2 sm:col-span-1">
            <label htmlFor="modal-school-intern" className="dpr-f-l">
              Intern
            </label>
            <div className="dpr-in dpr-combo" data-open={isInternDropdownOpen || undefined}>
              <Search aria-hidden />
              <input
                ref={internInputRef}
                id="modal-school-intern"
                type="text"
                role="combobox"
                aria-expanded={isInternDropdownOpen}
                aria-controls="modal-school-intern-list"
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
                    }
                  }
                }}
                placeholder="Pick an intern, or type a name or Emp. No."
              />
              <button
                ref={internToggleRef}
                type="button"
                className="dpr-icon-btn"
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
                title="Show the active interns"
                aria-label="Show the active interns"
              >
                <ChevronDown
                  aria-hidden
                  className={`transition-transform duration-150 ${isInternDropdownOpen ? 'rotate-180' : ''}`}
                />
              </button>
            </div>

            {isInternDropdownOpen && (
              <div className="dpr-pop dpr-pop--fill" id="modal-school-intern-list" role="listbox" aria-label="Active interns">
                <div className="dpr-pop-h">
                  <span>
                    Active interns <span className="tabular-nums">{filteredActiveInterns.length}</span>
                  </span>
                  <span>Enter picks the first</span>
                </div>
                <div className="dpr-opts">
                  {filteredActiveInterns.length > 0 ? (
                    filteredActiveInterns.map((name) => {
                      const profile = findInternProfile(internDirectory, name);
                      const empNo = (profile?.employee_no || employeeNumbers[name] || '').trim();
                      const formattedEmp = empNo ? formatInternApgId(parseInternApgId(profile).year, empNo) : '';
                      const isCurrent = name === selectedIntern;

                      return (
                        <button
                          key={name}
                          type="button"
                          role="option"
                          aria-selected={isCurrent}
                          className={`dpr-opt${isCurrent ? ' on' : ''}`}
                          onClick={() => {
                            setSelectedIntern(name);
                            setIsInternDropdownOpen(false);
                            setIsTypingInternSearch(false);
                            setInternSearchQuery('');
                            setFeedback(null);
                            internToggleRef.current?.focus();
                          }}
                        >
                          <span className="min-w-0">
                            <span className="dpr-opt-t">{name}</span>
                            {profile?.full_name && <span className="dpr-opt-s">{profile.full_name}</span>}
                          </span>
                          {formattedEmp && <span className="dpr-opt-n">{formattedEmp}</span>}
                        </button>
                      );
                    })
                  ) : (
                    <p className="dpr-opts-none">No active intern matches “{internSearchQuery}”.</p>
                  )}
                </div>
              </div>
            )}
          </div>

          <WeekdayDatePicker
            id="modal-school-start"
            label="Start (Mon–Fri)"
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
                const friday = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate() + Math.max(0, daysUntilFri));
                setEndDate(toIsoDate(friday));
              }
              setFeedback(null);
            }}
            align="left"
          />

          <WeekdayDatePicker
            id="modal-school-end"
            label="End (Mon–Fri)"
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

          <div className="dpr-f col-span-2 sm:col-span-3 lg:col-span-1">
            <span className="dpr-f-l" id="modal-school-mode">
              Report as
            </span>
            <div className="dpr-seg dpr-seg--view" role="group" aria-labelledby="modal-school-mode">
              <button
                type="button"
                aria-pressed={reportMode === 'daily'}
                onClick={() => {
                  setReportMode('daily');
                  setFeedback(null);
                }}
              >
                Each day
              </button>
              <button
                type="button"
                aria-pressed={reportMode === 'weekly'}
                onClick={() => {
                  setReportMode('weekly');
                  setFeedback(null);
                }}
              >
                Whole week
              </button>
            </div>
          </div>
        </div>

        <div className="dpr-panel-f">
          <div className="dpr-who">
            <strong>{selectedFullName}</strong>
            {selectedProfile?.role && <span className="dpr-pill">{selectedProfile.role}</span>}
            {selectedFormattedEmpNo && <span className="dpr-who-n">{selectedFormattedEmpNo}</span>}
            {(weeklyTotals.listings > 0 || weeklyTotals.inquiries > 0) && (
              <span className="dpr-who-q">
                {weeklyTotals.listings} listing{weeklyTotals.listings === 1 ? '' : 's'} · {weeklyTotals.inquiries}{' '}
                inquir{weeklyTotals.inquiries === 1 ? 'y' : 'ies'} this period
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {reportMode === 'daily' ? (
              <>
                <button
                  type="button"
                  className="dpr-btn dpr-btn-outline dpr-btn-sm"
                  onClick={handleConvertAllToParagraph}
                  disabled={filledDaysCount === 0}
                  title="Turn each day's bullet list into a short paragraph"
                >
                  <Sparkles aria-hidden />
                  Bullets to paragraphs
                </button>
                <button
                  type="button"
                  className="dpr-icon-btn"
                  onClick={handleResetToBullets}
                  title="Back to each day's logged bullets"
                  aria-label="Back to each day's logged bullets"
                >
                  <RotateCcw aria-hidden />
                </button>
              </>
            ) : (
              <button
                type="button"
                className="dpr-btn dpr-btn-outline dpr-btn-sm"
                onClick={handleRegenerateWeeklySummary}
                disabled={allWeekTasks.length === 0}
                title="Write the summary again from the week's tasks"
              >
                <Sparkles aria-hidden />
                Write the summary again
              </button>
            )}
          </div>
        </div>
      </div>

      {feedback && (
        <p className="dpr-ok" role="status">
          <Check aria-hidden />
          {feedback}
        </p>
      )}

      {reportMode === 'daily' ? (
        <div className="dpr-sheet">
          <div className="md:hidden">
            {reportRows.length > 0 ? (
              reportRows.map((row) => (
                <div key={`m-sr-${row.dateKey}`} className="dpr-sheet-card">
                  <div className="dpr-sheet-card-h">
                    <strong>{row.formattedDate}</strong>
                    <span>{row.dayName}</span>
                  </div>
                  <AutoResizeTextarea
                    value={getActivityText(row)}
                    onChange={(val) => handleActivityChange(row.dateKey, val)}
                    placeholder="Nothing logged. Type what they did…"
                    className="dpr-in dpr-area"
                  />
                </div>
              ))
            ) : (
              <p className="dpr-sheet-none">Pick a start and an end day to see what they did.</p>
            )}
          </div>

          <table className="dpr-table hidden md:table">
            <thead>
              <tr>
                <th className="w-40">Date</th>
                <th className="w-28">Day</th>
                <th>What they did</th>
              </tr>
            </thead>
            <tbody>
              {reportRows.length > 0 ? (
                reportRows.map((row) => (
                  <tr key={row.dateKey}>
                    <td className="dpr-table-k">{row.formattedDate}</td>
                    <td className="dpr-table-q">{row.dayName}</td>
                    <td>
                      <AutoResizeTextarea
                        value={getActivityText(row)}
                        onChange={(val) => handleActivityChange(row.dateKey, val)}
                        placeholder="Nothing logged. Type what they did…"
                        className="dpr-in dpr-area"
                      />
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={3} className="dpr-sheet-none">
                    Pick a start and an end day to see what they did.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="dpr-sheet">
          <table className="dpr-table dpr-table--stack">
            <thead>
              <tr>
                <th className="w-56">Week</th>
                <th>What they did this week</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="dpr-table-k">
                  {formattedPeriodRange || '—'}
                  <span className="dpr-table-s">
                    {reportRows.length} office day{reportRows.length === 1 ? '' : 's'} · {filledDaysCount} filled in
                  </span>
                </td>
                <td>
                  <AutoResizeTextarea
                    value={weeklySummaryText}
                    onChange={handleWeeklySummaryChange}
                    placeholder="Nothing logged this week. Write a short summary of the week…"
                    className="dpr-in dpr-area dpr-area--tall"
                  />
                  <p className="dpr-table-s">Change the summary as you like before you download it.</p>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </Dialog>
  );
};
