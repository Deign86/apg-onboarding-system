import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Archive,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Plus,
  Download,
  FileText,
  FileUp,
  GraduationCap,
  RotateCw,
  Search,
  Trash2,
  X,
  Users,
  UserPlus,
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable, { RowInput } from 'jspdf-autotable';
import { InternProfile, InternStatus, TaskRecord, TaskStatus } from './types';
import { MONTH_NAMES } from './data/defaultTasks';
import {
  findInternProfile,
  formatInternApgId,
  formatTitleCaseName,
  getFirstName,
  getNextNumericEmployeeNo,
  isLegacyOrBelow90EmployeeNo,
  parseInternApgId,
} from './data/internDirectory';
import { DayReport } from './components/DayReport';
import { displayName, groupByPerson } from './utils/dayReport';
import { WeeklySchoolReportModal } from './components/WeeklySchoolReport';
import { InternTurnoverView } from './components/InternTurnoverView';
import progressIcon from '../assets/progress-icon.png';
import { KeystoneBar } from '../components/KeystoneBar';
import { insideKeystone } from '../place';
import { HeaderLinks } from './components/HeaderLinks';
import { excusedOn, useExcused } from '../excused';
import { shareToday } from './services/sync';
import { GoogleDocImportDialog } from './components/GoogleDocImportDialog';
import { ConfirmDialog, Dialog } from './components/Dialog';
import {
  batchDeleteTaskRows,
  batchUpsertTaskRows,
  deleteTaskRow,
  getAvailableTaskYears,
  incrementTaskCountAtomic,
  loadInternDirectory,
  onRemoteChanges,
  patchTaskRow,
  queryTasksByDateRange,
  queryTasksByInternHistory,
  queryTasksByMonth,
  saveInternDirectory,
  upsertTaskRow,
} from './services/storage';

export interface DailyProgressAppProps {
  className?: string;
}

/** The calendars' weekday heads, Sunday first. */
const CALENDAR_WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

const checkAllDetails = (details?: string[]): string[] | undefined => {
  if (!details || details.length === 0) return details;
  return details.map((d) =>
    d.startsWith('[x] ') || d.startsWith('[X] ') ? d : `[x] ${d}`
  );
};

const uncheckAllDetails = (details?: string[]): string[] | undefined => {
  if (!details || details.length === 0) return details;
  return details.map((d) => d.replace(/^\[[xX]\]\s*/, ''));
};

/** The interns the page lists: not the old employee numbers, and not the names that were never interns. */
const showInDirectory = (p: InternProfile): boolean => {
  if (isLegacyOrBelow90EmployeeNo(p)) return false;
  const up = p.display_name.trim().toUpperCase();
  return up !== "MA'AM JEAN" && up !== 'MAAM JEAN' && up !== 'CRIS' && up !== 'GROUP TASK';
};

export function DailyProgressApp({ className = '' }: DailyProgressAppProps = {}) {
  const [realTimeNow, setRealTimeNow] = useState<Date>(() => new Date());

  const todayYear = realTimeNow.getFullYear();
  const todayMonth = realTimeNow.getMonth() + 1;
  const todayDay = realTimeNow.getDate();

  const [selectedYear, setSelectedYear] = useState<number>(() => new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(() => new Date().getMonth() + 1);
  const [selectedDay, setSelectedDay] = useState<number | 'all'>(() => new Date().getDate());

  useEffect(() => {
    const timer = window.setInterval(() => {
      const current = new Date();
      setRealTimeNow((prev) => {
        const prevY = prev.getFullYear();
        const prevM = prev.getMonth() + 1;
        const prevD = prev.getDate();
        const nextY = current.getFullYear();
        const nextM = current.getMonth() + 1;
        const nextD = current.getDate();
        if (prevY !== nextY || prevM !== nextM || prevD !== nextD) {
          setSelectedYear((sy) => (sy === prevY ? nextY : sy));
          setSelectedMonth((sm) => (sm === prevM ? nextM : sm));
          setSelectedDay((sd) => (sd === prevD ? nextD : sd));
          setEntryDay((ed) => (ed === prevD ? nextD : ed));
          return current;
        }
        return prev;
      });
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const [tasks, setTasks] = useState<TaskRecord[]>(() => {
    const now = new Date();
    return queryTasksByMonth(now.getFullYear(), now.getMonth() + 1);
  });

  useEffect(() => {
    setTasks(queryTasksByMonth(selectedYear, selectedMonth));
  }, [selectedYear, selectedMonth]);

  // Changes saved on other computers, as they come in (services/liveSync.ts).
  useEffect(
    () =>
      onRemoteChanges(() => {
        setTasks(queryTasksByMonth(selectedYear, selectedMonth));
        setInternDirectory((prev) => {
          const next = loadInternDirectory().filter(showInDirectory);
          return JSON.stringify(next) === JSON.stringify(prev) ? prev : next;
        });
      }),
    [selectedYear, selectedMonth]
  );

  const [isSchoolReportOpen, setIsSchoolReportOpen] = useState<boolean>(false);
  const [isDocImportOpen, setIsDocImportOpen] = useState<boolean>(false);

  const [isTurnoverViewOpen, setIsTurnoverViewOpen] = useState<boolean>(false);

  const [searchQuery, setSearchQuery] = useState<string>('');

  const [newPersonName, setNewPersonName] = useState<string>('');
  const [entryDay, setEntryDay] = useState<number>(() => new Date().getDate());
  const [selectedInternsToAdd, setSelectedInternsToAdd] = useState<string[]>([]);
  const [isInternPickerOpen, setIsInternPickerOpen] = useState<boolean>(false);
  const [confirmRemovePickerName, setConfirmRemovePickerName] = useState<string | null>(null);
  const internPickerRef = useRef<HTMLDivElement | null>(null);

  const [isCalendarOpen, setIsCalendarOpen] = useState<boolean>(false);
  const calendarPopoverRef = useRef<HTMLDivElement | null>(null);
  const calendarTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!isCalendarOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        calendarPopoverRef.current &&
        !calendarPopoverRef.current.contains(event.target as Node)
      ) {
        setIsCalendarOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsCalendarOpen(false);
        calendarTriggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isCalendarOpen]);

  // A day picked in the calendar closes it under the keyboard: focus goes back to the date, not the top of the page.
  useEffect(() => {
    if (!isCalendarOpen && document.activeElement === document.body) calendarTriggerRef.current?.focus();
  }, [isCalendarOpen]);

  useEffect(() => {
    if (!isInternPickerOpen) {
      setConfirmRemovePickerName(null);
      return;
    }
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        internPickerRef.current &&
        !internPickerRef.current.contains(event.target as Node)
      ) {
        setIsInternPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isInternPickerOpen]);

  const [internDirectory, setInternDirectory] = useState<InternProfile[]>(() =>
    loadInternDirectory().filter(showInDirectory)
  );

  useEffect(() => {
    saveInternDirectory(internDirectory, 450);
  }, [internDirectory]);

  useEffect(() => {
    const profileByEmpNo = new Map<string, InternProfile>();
    internDirectory.forEach((p) => {
      const empKey = p.employee_no.trim().toUpperCase();
      if (empKey) profileByEmpNo.set(empKey, p);
    });

    const needsTaskRevert = tasks.some((t) => {
      if (!t.employeeNo) return false;
      const empUpper = t.employeeNo.trim().toUpperCase();
      if (empUpper.startsWith('LEGACY-')) return true;
      const matched = profileByEmpNo.get(empUpper);
      return Boolean(
        matched && t.assignedPerson.trim().toUpperCase() !== matched.display_name.trim().toUpperCase()
      );
    });

    if (needsTaskRevert) {
      setTasks((prev) =>
        prev.map((t) => {
          if (!t.employeeNo) return t;
          const empUpper = t.employeeNo.trim().toUpperCase();
          if (empUpper.startsWith('LEGACY-')) {
            const matched = findInternProfile(internDirectory, t.assignedPerson);
            return { ...t, employeeNo: matched?.employee_no };
          }
          const matched = profileByEmpNo.get(empUpper);
          if (
            matched &&
            t.assignedPerson.trim().toUpperCase() !== matched.display_name.trim().toUpperCase()
          ) {
            // Saved too, so the record says the name the page shows.
            const listedName = matched.display_name.trim().toUpperCase();
            patchTaskRow(t.id, { assignedPerson: listedName }, 600);
            return { ...t, assignedPerson: listedName };
          }
          return t;
        })
      );
    }
  }, [tasks, internDirectory]);

  const internRoster = useMemo(
    () =>
      internDirectory
        .filter((p) => p.status === 'Active')
        .map((p) => p.display_name.trim().toUpperCase())
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b)),
    [internDirectory]
  );

  /** Every employee number on the intern list: a day's intern with one has their name from the list. */
  const listedEmployeeNos = useMemo(
    () =>
      new Set(
        internDirectory.map((p) => p.employee_no.trim().toUpperCase()).filter(Boolean)
      ),
    [internDirectory]
  );

  const pastInactiveInterns = useMemo(() => {
    const activeSet = new Set(internRoster);
    const pastSet = new Set<string>();
    internDirectory
      .filter((p) => p.status === 'Completed')
      .forEach((p) => {
        const clean = p.display_name.trim().toUpperCase();
        if (clean && !activeSet.has(clean)) pastSet.add(clean);
      });
    tasks.forEach((t) => {
      const clean = t.assignedPerson.trim().toUpperCase();
      if (clean && clean !== 'GROUP TASK' && !activeSet.has(clean)) pastSet.add(clean);
    });
    return Array.from(pastSet).sort((a, b) => a.localeCompare(b));
  }, [internDirectory, internRoster, tasks]);

  const employeeNumbers = useMemo<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    internDirectory.forEach((p) => {
      map[p.display_name.trim().toUpperCase()] = p.employee_no.trim();
    });
    return map;
  }, [internDirectory]);

  const [isManageRosterOpen, setIsManageRosterOpen] = useState<boolean>(false);
  const [newRosterInput, setNewRosterInput] = useState<string>('');
  const [newRosterFullName, setNewRosterFullName] = useState<string>('');
  const [newRosterRole, setNewRosterRole] = useState<string>('');
  const [newRosterYear, setNewRosterYear] = useState<string>(() =>
    String(new Date().getFullYear())
  );
  const [newRosterEmpNo, setNewRosterEmpNo] = useState<string>('');
  const [manageSearchQuery, setManageSearchQuery] = useState<string>('');
  const [manageStatusTab, setManageStatusTab] = useState<'Active' | 'Completed'>('Active');
  const [rosterFeedback, setRosterFeedback] = useState<string | null>(null);
  const [pendingRosterAction, setPendingRosterAction] = useState<{
    type: 'complete' | 'delete';
    profile: InternProfile;
  } | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState<string>('');

  const [newTaskInputs, setNewTaskInputs] = useState<Record<string, string>>({});

  const [isExportOpen, setIsExportOpen] = useState<boolean>(false);
  const [downloadScope, setDownloadScope] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [downloadYear, setDownloadYear] = useState<number>(() => new Date().getFullYear());
  const [downloadMonth, setDownloadMonth] = useState<number>(() => new Date().getMonth() + 1);
  const [downloadDay, setDownloadDay] = useState<number>(() => new Date().getDate());
  const [downloadWeekIdx, setDownloadWeekIdx] = useState<number>(0);
  const [downloadFeedback, setDownloadFeedback] = useState<string | null>(null);
  const [isDownloadCalendarOpen, setIsDownloadCalendarOpen] = useState<boolean>(false);
  const [hoveredDownloadWeekIdx, setHoveredDownloadWeekIdx] = useState<number | null>(null);
  const downloadCalendarRef = useRef<HTMLDivElement | null>(null);
  const downloadTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!isDownloadCalendarOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        downloadCalendarRef.current &&
        !downloadCalendarRef.current.contains(event.target as Node)
      ) {
        setIsDownloadCalendarOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isDownloadCalendarOpen]);

  useEffect(() => {
    if (!isDownloadCalendarOpen && document.activeElement === document.body) downloadTriggerRef.current?.focus();
  }, [isDownloadCalendarOpen]);

  const closeDownload = () => {
    setIsDownloadCalendarOpen(false);
    setIsExportOpen(false);
  };

  const WEEKDAY_NAMES_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const WEEKDAY_NAMES_FULL = [
    'Sunday',
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
  ];

  const totalDaysInSelectedMonth = useMemo(() => {
    return new Date(selectedYear, selectedMonth, 0).getDate();
  }, [selectedYear, selectedMonth]);

  const calendarDays = useMemo(() => {
    const countsByDay = new Uint16Array(32);
    for (const t of tasks) {
      if (t.year === selectedYear && t.month === selectedMonth && t.day >= 1 && t.day <= 31) {
        countsByDay[t.day]++;
      }
    }

    const list = [];
    for (let d = 1; d <= totalDaysInSelectedMonth; d++) {
      const dateObj = new Date(selectedYear, selectedMonth - 1, d);
      const dayOfWeek = dateObj.getDay();
      const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

      list.push({
        day: d,
        dayOfWeek,
        dayName: WEEKDAY_NAMES_SHORT[dayOfWeek],
        dayFullName: WEEKDAY_NAMES_FULL[dayOfWeek],
        isWeekend,
        taskCount: countsByDay[d],
      });
    }
    return list;
  }, [selectedYear, selectedMonth, totalDaysInSelectedMonth, tasks]);

  const activeTargetDay = useMemo(() => {
    if (selectedDay !== 'all') return selectedDay;
    return entryDay;
  }, [selectedDay, entryDay]);

  const isViewingToday =
    selectedYear === todayYear && selectedMonth === todayMonth && selectedDay === todayDay;

  /** The calendar's month before or after (the records start in 2025); the day shown stays inside it. */
  const shiftCalendarMonth = (delta: number) => {
    const next = new Date(selectedYear, selectedMonth - 1 + delta, 1);
    if (next.getFullYear() < 2025) return;
    const nextYear = next.getFullYear();
    const nextMonth = next.getMonth() + 1;
    setSelectedYear(nextYear);
    setSelectedMonth(nextMonth);
    if (selectedDay !== 'all') {
      const maxD = new Date(nextYear, nextMonth, 0).getDate();
      if (selectedDay > maxD) {
        setSelectedDay(maxD);
        setEntryDay(maxD);
      }
    }
  };

  /** The day before or after the one shown (the records start in 2025). */
  const shiftDay = (delta: number) => {
    if (selectedDay === 'all') return;
    const next = new Date(selectedYear, selectedMonth - 1, selectedDay + delta);
    if (next.getFullYear() < 2025) return;
    setSelectedYear(next.getFullYear());
    setSelectedMonth(next.getMonth() + 1);
    setSelectedDay(next.getDate());
    setEntryDay(next.getDate());
    setIsCalendarOpen(false);
  };

  const availableYears = useMemo(() => {
    const baseYears = getAvailableTaskYears(todayYear);
    const yearSet = new Set<number>(baseYears);
    for (let y = 2025; y <= todayYear; y++) {
      yearSet.add(y);
    }
    if (selectedYear >= 2025) yearSet.add(selectedYear);
    if (downloadYear >= 2025) yearSet.add(downloadYear);
    tasks.forEach((t) => {
      if (t.year >= 2025) yearSet.add(t.year);
    });
    return Array.from(yearSet).sort((a, b) => b - a);
  }, [todayYear, selectedYear, downloadYear, tasks]);

  /** The day's records (or the month's, for All days), by day, then name: DayReport searches and filters them. */
  const scopeTasks = useMemo(() => {
    return tasks
      .filter((t) => t.year === selectedYear && t.month === selectedMonth)
      .filter((t) => (selectedDay === 'all' ? true : t.day === selectedDay))
      .sort((a, b) => {
        if (a.day !== b.day) return a.day - b.day;
        return a.assignedPerson.trim().toUpperCase().localeCompare(b.assignedPerson.trim().toUpperCase());
      });
  }, [tasks, selectedYear, selectedMonth, selectedDay]);

  const scopeGroups = useMemo(() => groupByPerson(scopeTasks), [scopeTasks]);

  // Keystone's Home says how many are in today; a burst of changes is told once.
  useEffect(() => {
    if (!isViewingToday || !internRoster.length) return;
    const date = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-${String(selectedDay).padStart(2, '0')}`;
    const timer = setTimeout(() => shareToday(date, scopeGroups.length, internRoster.length), 1500);
    return () => clearTimeout(timer);
  }, [isViewingToday, selectedYear, selectedMonth, selectedDay, scopeGroups.length, internRoster.length]);

  // Interns HR excused on the day shown, from Keystone's excuse letters, who are not on the day's list.
  const excused = useExcused();
  const excusedHere = useMemo(() => {
    if (selectedDay === 'all' || !excused.length) return [];
    const date = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-${String(selectedDay).padStart(2, '0')}`;
    return internDirectory.flatMap((p) => {
      const entry = p.status === 'Completed' ? null : excusedOn(excused, { employeeId: p.user_id, fullName: p.full_name }, date);
      return entry ? [{ name: p.display_name, half: entry.half }] : [];
    });
  }, [excused, internDirectory, selectedYear, selectedMonth, selectedDay]);

  const monthStats = useMemo(() => {
    const monthTasks = tasks.filter((t) => t.year === selectedYear && t.month === selectedMonth);
    const inProgress = monthTasks.filter((t) => t.status === 'In progress').length;
    const blocked = monthTasks.filter((t) => t.status === 'Blocked').length;
    const completed = monthTasks.filter((t) => t.status === 'Completed').length;
    const listings = monthTasks.reduce((acc, t) => acc + (t.listingsCount || 0), 0);
    const inquiries = monthTasks.reduce((acc, t) => acc + (t.inquiriesCount || 0), 0);

    const listingsByPerson = new Map<string, number>();
    const inquiriesByPerson = new Map<string, number>();

    for (const t of monthTasks) {
      const person = t.assignedPerson.trim().toUpperCase();
      if (!person || person === 'GROUP TASK') continue;
      const l = t.listingsCount || 0;
      const i = t.inquiriesCount || 0;
      if (l > 0) {
        listingsByPerson.set(person, (listingsByPerson.get(person) || 0) + l);
      }
      if (i > 0) {
        inquiriesByPerson.set(person, (inquiriesByPerson.get(person) || 0) + i);
      }
    }

    let maxListings = 0;
    for (const val of listingsByPerson.values()) {
      if (val > maxListings) maxListings = val;
    }
    const topListers =
      maxListings > 0
        ? Array.from(listingsByPerson.entries())
            .filter(([, val]) => val === maxListings)
            .map(([name]) => name)
            .sort((a, b) => a.localeCompare(b))
        : [];

    let maxInquiries = 0;
    for (const val of inquiriesByPerson.values()) {
      if (val > maxInquiries) maxInquiries = val;
    }
    const topInquirers =
      maxInquiries > 0
        ? Array.from(inquiriesByPerson.entries())
            .filter(([, val]) => val === maxInquiries)
            .map(([name]) => name)
            .sort((a, b) => a.localeCompare(b))
        : [];

    return {
      total: monthTasks.length,
      inProgress,
      blocked,
      completed,
      listings,
      inquiries,
      topListers,
      maxListings,
      topInquirers,
      maxInquiries,
      topListerLabel: topListers.length > 0 ? `${topListers.join(', ')} (${maxListings})` : '—',
      topInquirerLabel: topInquirers.length > 0 ? `${topInquirers.join(', ')} (${maxInquiries})` : '—',
    };
  }, [tasks, selectedYear, selectedMonth]);

  const presentOnTargetDaySet = useMemo(() => {
    const set = new Set<string>();
    tasks.forEach((t) => {
      if (
        t.year === selectedYear &&
        t.month === selectedMonth &&
        t.day === activeTargetDay
      ) {
        set.add(t.assignedPerson.trim().toUpperCase());
      }
    });
    return set;
  }, [tasks, selectedYear, selectedMonth, activeTargetDay]);

  useEffect(() => {
    setSelectedInternsToAdd([]);
    setConfirmRemovePickerName(null);
    if (selectedDay === 'all') {
      setIsInternPickerOpen(false);
    }
  }, [selectedYear, selectedMonth, selectedDay, activeTargetDay]);

  const selectableRosterInterns = useMemo(() => {
    return internRoster.filter(
      (name) => !presentOnTargetDaySet.has(name.trim().toUpperCase())
    );
  }, [internRoster, presentOnTargetDaySet]);

  const filteredRosterForPicker = useMemo(() => {
    const q = newPersonName.trim().toUpperCase();
    if (!q) return internRoster;
    return internRoster.filter((name) => name.toUpperCase().includes(q));
  }, [internRoster, newPersonName]);

  const toggleInternSelection = (name: string) => {
    const clean = name.trim().toUpperCase();
    if (!clean || presentOnTargetDaySet.has(clean)) return;
    setSelectedInternsToAdd((prev) =>
      prev.includes(clean) ? prev.filter((item) => item !== clean) : [...prev, clean]
    );
  };

  const handleAddPersons = (personNames: string[]) => {
    const formattedM = String(selectedMonth).padStart(2, '0');
    const formattedD = String(activeTargetDay).padStart(2, '0');
    const existingSet = new Set(presentOnTargetDaySet);
    const seenInBatch = new Set<string>();
    const newRecords: TaskRecord[] = [];
    const now = Date.now();

    personNames.forEach((rawName, idx) => {
      const cleanName = rawName.trim().toUpperCase();
      if (!cleanName || existingSet.has(cleanName) || seenInBatch.has(cleanName)) {
        return;
      }
      seenInBatch.add(cleanName);
      const profile = findInternProfile(internDirectory, cleanName);
      newRecords.push({
        id: `task-${now}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        year: selectedYear,
        month: selectedMonth,
        day: activeTargetDay,
        date: `${selectedYear}-${formattedM}-${formattedD}`,
        assignedPerson: cleanName,
        employeeNo: profile?.employee_no,
        task: 'Look for listing and inquiries',
        time: '',
        listingsCount: 0,
        inquiriesCount: 0,
        status: 'In progress',
        details: [],
      });
    });

    if (newRecords.length > 0) {
      batchUpsertTaskRows(newRecords, 200);
      setTasks((prev) => [...newRecords, ...prev]);
    }
    setSelectedInternsToAdd([]);
    setNewPersonName('');
    setIsInternPickerOpen(false);
  };

  const handleAddTaskForPerson = useCallback(
    (personName: string, day: number, rawText: string = '') => {
      const cleanName = personName.trim().toUpperCase();
      if (!cleanName) return;

      const lines = rawText.split('\n').map((l) => l.trim()).filter(Boolean);
      const taskTitle =
        lines.length > 0 ? lines[0].replace(/^[•\-*]\s*/, '') : rawText.trim() || 'New task';
      const initialDetails =
        lines.length > 1
          ? lines
              .slice(1)
              .map((l) => l.replace(/^(?:☐|☑|\[\s?\]|[-*•])\s*/, '').trim())
              .filter(Boolean)
          : [];

      const formattedM = String(selectedMonth).padStart(2, '0');
      const formattedD = String(day).padStart(2, '0');
      const newId = `task-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const profile = findInternProfile(internDirectory, cleanName);

      const newTaskRecord: TaskRecord = {
        id: newId,
        year: selectedYear,
        month: selectedMonth,
        day: day,
        date: `${selectedYear}-${formattedM}-${formattedD}`,
        assignedPerson: cleanName,
        employeeNo: profile?.employee_no,
        task: taskTitle,
        time: '',
        listingsCount: 0,
        inquiriesCount: 0,
        status: 'In progress',
        details: initialDetails,
      };

      upsertTaskRow(newTaskRecord, 250);
      setTasks((prev) => [...prev, newTaskRecord]);
      if (!rawText.trim()) {
        setEditingId(newId);
        setEditingText('');
      }
    },
    [selectedYear, selectedMonth, internDirectory]
  );

  const handleUpdatePersonName = useCallback(
    (oldName: string, newName: string, day: number) => {
      const cleanNew = newName.toUpperCase();
      const cleanOld = oldName.trim().toUpperCase();
      const matchedProfile = findInternProfile(internDirectory, cleanNew);
      setTasks((prev) =>
        prev.map((t) => {
          if (
            t.year === selectedYear &&
            t.month === selectedMonth &&
            t.day === day &&
            t.assignedPerson.trim().toUpperCase() === cleanOld
          ) {
            const nextEmpNo = matchedProfile?.employee_no ?? t.employeeNo;
            patchTaskRow(t.id, { assignedPerson: cleanNew, employeeNo: nextEmpNo }, 600);
            return { ...t, assignedPerson: cleanNew, employeeNo: nextEmpNo };
          }
          return t;
        })
      );
    },
    [selectedYear, selectedMonth, internDirectory]
  );

  const handleAddPersonSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedDay === 'all') return;
    if (selectedInternsToAdd.length > 0) {
      handleAddPersons(selectedInternsToAdd);
    } else if (newPersonName.trim()) {
      handleAddPersons([newPersonName]);
    }
  };

  const handleAddInternToRoster = (
    fullNameInput: string,
    empNoInput?: string,
    roleInput?: string,
    yearInput?: string
  ) => {
    const trimmedFullName = (fullNameInput || '').trim();
    const cleanDisplay = getFirstName(trimmedFullName);
    if (!cleanDisplay) return;

    const cleanYear = (yearInput || '2026').replace(/\D/g, '').slice(0, 4) || '2026';
    const cleanEmpNo = (empNoInput || '')
      .trim()
      .replace(/^APG-\d{1,4}-/i, '')
      .replace(/[^a-zA-Z0-9_-]/g, '');

    const existing = internDirectory.find(
      (p) =>
        (cleanEmpNo && p.employee_no.trim().toUpperCase() === cleanEmpNo.toUpperCase()) ||
        p.full_name.trim().toUpperCase() === trimmedFullName.toUpperCase() ||
        p.display_name.trim().toUpperCase() === trimmedFullName.toUpperCase()
    );
    if (existing && existing.status === 'Active') {
      setRosterFeedback(`${existing.full_name} (${existing.display_name}) is already in the active intern directory.`);
      setTimeout(() => setRosterFeedback(null), 3000);
      return;
    }

    if (existing && existing.status === 'Completed') {
      const resolvedEmpNo = cleanEmpNo || existing.employee_no;
      const existingYear = parseInternApgId(existing).year;
      const resolvedYear = yearInput?.trim() ? cleanYear : existingYear;
      const formattedUserId = formatInternApgId(resolvedYear, resolvedEmpNo);
      const resolvedFullName = trimmedFullName || existing.full_name;
      setInternDirectory((prev) =>
        prev.map((p) =>
          p === existing
            ? {
                ...p,
                status: 'Active',
                employee_no: resolvedEmpNo,
                user_id: formattedUserId,
                full_name: resolvedFullName,
                role: (roleInput || '').trim() || p.role,
              }
            : p
        )
      );
      setRosterFeedback(`Restored ${resolvedFullName} (${formattedUserId}) to the active intern directory.`);
    } else {
      const assignedEmpNo = cleanEmpNo || getNextNumericEmployeeNo(internDirectory);
      const formattedUserId = formatInternApgId(cleanYear, assignedEmpNo);
      const newProfile: InternProfile = {
        employee_no: assignedEmpNo,
        user_id: formattedUserId,
        display_name: cleanDisplay,
        full_name: trimmedFullName || formatTitleCaseName(cleanDisplay),
        role: (roleInput || '').trim() || 'Intern Associate',
        status: 'Active',
        source: 'custom',
      };
      setInternDirectory((prev) => [...prev, newProfile]);
      setRosterFeedback(
        `Added ${newProfile.full_name} (${formattedUserId} · Display Name: ${cleanDisplay}) to the active intern directory.`
      );
    }

    setNewRosterInput('');
    setNewRosterFullName('');
    setNewRosterRole('');
    setNewRosterYear(String(todayYear));
    setNewRosterEmpNo('');
    setTimeout(() => setRosterFeedback(null), 3500);
  };

  const handleUpdateInternApgYear = (targetIndex: number, rawYear: string) => {
    const current = internDirectory[targetIndex];
    // APG Onboard's interns take their ID from Onboard.
    if (!current || current.source === 'onboard') return;
    const cleanYear = rawYear.replace(/\D/g, '').slice(0, 4);
    setInternDirectory((prev) =>
      prev.map((p, idx) =>
        idx === targetIndex
          ? {
              ...p,
              user_id: `APG-${cleanYear}-${p.employee_no}`,
            }
          : p
      )
    );
  };

  const handleUpdateInternProfileField = (
    targetIndex: number,
    field: keyof InternProfile,
    rawValue: string
  ) => {
    const current = internDirectory[targetIndex];
    if (!current) return;
    // APG Onboard's interns take their name, role and ID from Onboard, which would put back an edit made here.
    if (current.source === 'onboard' && field !== 'status') return;

    if (field === 'full_name') {
      if (current.source === 'custom') {
        const oldDisplay = current.display_name.trim().toUpperCase();
        const derivedFirst = getFirstName(rawValue) || oldDisplay;
        const empNoUpper = current.employee_no.trim().toUpperCase();

        setInternDirectory((prev) =>
          prev.map((p, idx) =>
            idx === targetIndex
              ? {
                  ...p,
                  full_name: rawValue,
                  display_name: derivedFirst,
                }
              : p
          )
        );

        if (derivedFirst && oldDisplay && derivedFirst !== oldDisplay) {
          setTasks((prevTasks) =>
            prevTasks.map((t) => {
              const matchByEmp =
                Boolean(empNoUpper) &&
                Boolean(t.employeeNo) &&
                t.employeeNo!.trim().toUpperCase() === empNoUpper;
              const matchByName = t.assignedPerson.trim().toUpperCase() === oldDisplay;
              if (matchByEmp || matchByName) {
                patchTaskRow(
                  t.id,
                  { assignedPerson: derivedFirst, employeeNo: current.employee_no },
                  600
                );
                return {
                  ...t,
                  assignedPerson: derivedFirst,
                  employeeNo: current.employee_no,
                };
              }
              return t;
            })
          );
        }
      } else {
        setInternDirectory((prev) =>
          prev.map((p, idx) => (idx === targetIndex ? { ...p, full_name: rawValue } : p))
        );
      }
      return;
    }

    if (field === 'employee_no') {
      const cleanVal = rawValue
        .replace(/^APG-\d{1,4}-/i, '')
        .replace(/[^a-zA-Z0-9_-]/g, '');
      const oldEmpNo = current.employee_no.trim().toUpperCase();
      const dispUpper = current.display_name.trim().toUpperCase();
      const { year } = parseInternApgId(current);
      setInternDirectory((prev) =>
        prev.map((p, idx) =>
          idx === targetIndex
            ? {
                ...p,
                employee_no: cleanVal,
                user_id: `APG-${year}-${cleanVal}`,
              }
            : p
        )
      );
      if (cleanVal) {
        setTasks((prevTasks) =>
          prevTasks.map((t) => {
            const matchByEmp =
              Boolean(oldEmpNo) &&
              Boolean(t.employeeNo) &&
              t.employeeNo!.trim().toUpperCase() === oldEmpNo;
            const matchByName = t.assignedPerson.trim().toUpperCase() === dispUpper;
            if (matchByEmp || matchByName) {
              patchTaskRow(t.id, { employeeNo: cleanVal }, 600);
              return { ...t, employeeNo: cleanVal };
            }
            return t;
          })
        );
      }
      return;
    }

    if (field === 'status') {
      if (current.status === 'Completed') {
        return;
      }
      const nextStatus: InternStatus = rawValue === 'Active' ? 'Active' : 'Completed';
      setInternDirectory((prev) =>
        prev.map((p, idx) =>
          idx === targetIndex ? { ...p, status: nextStatus, ...(nextStatus === 'Completed' ? { archived_by: 'here' as const } : {}) } : p
        )
      );
      if (nextStatus === 'Completed') {
        setRosterFeedback(
          `Moved ${current.display_name} to Archived Interns. All previous records remain saved.`
        );
        setTimeout(() => setRosterFeedback(null), 3500);
      }
      return;
    }

    setInternDirectory((prev) =>
      prev.map((p, idx) => (idx === targetIndex ? { ...p, [field]: rawValue } : p))
    );
  };

  const handleArchiveIntern = (nameOrEmpNo: string) => {
    const clean = nameOrEmpNo.trim().toUpperCase();
    setInternDirectory((prev) =>
      prev.map((p) =>
        p.display_name.trim().toUpperCase() === clean ||
        p.employee_no.trim().toUpperCase() === clean
          ? { ...p, status: 'Completed', archived_by: 'here' }
          : p
      )
    );
    setRosterFeedback(
      `Moved ${clean} to Archived Interns. All previous records remain saved.`
    );
    setTimeout(() => setRosterFeedback(null), 4000);
  };

  const handleRestoreIntern = (nameOrEmpNo: string) => {
    const clean = nameOrEmpNo.trim().toUpperCase();
    setInternDirectory((prev) =>
      prev.map((p) =>
        p.display_name.trim().toUpperCase() === clean ||
        p.employee_no.trim().toUpperCase() === clean
          ? { ...p, status: 'Active' }
          : p
      )
    );
    setRosterFeedback(`Restored ${clean} to Active Interns.`);
    setTimeout(() => setRosterFeedback(null), 3000);
  };

  const handleDeleteCustomIntern = (empNoOrName: string) => {
    const clean = empNoOrName.trim().toUpperCase();
    setInternDirectory((prev) =>
      prev.filter(
        (p) =>
          p.employee_no.trim().toUpperCase() !== clean &&
          p.display_name.trim().toUpperCase() !== clean
      )
    );
    setRosterFeedback(`Deleted ${clean} from the intern directory.`);
    setTimeout(() => setRosterFeedback(null), 3500);
  };

  const handleUpdatePerson = useCallback((taskId: string, newName: string) => {
    const clean = newName.toUpperCase();
    patchTaskRow(taskId, { assignedPerson: clean }, 600);
    setTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, assignedPerson: clean } : t))
    );
  }, []);

  const handleUpdateTime = useCallback((taskId: string, newTime: string) => {
    patchTaskRow(taskId, { time: newTime }, 600);
    setTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, time: newTime } : t))
    );
  }, []);

  const handleSetCount = useCallback(
    (taskId: string, field: 'listingsCount' | 'inquiriesCount', val: number) => {
      const safeVal = isNaN(val) ? 0 : Math.max(0, val);
      patchTaskRow(taskId, { [field]: safeVal }, 550);
      setTasks((prev) =>
        prev.map((t) => (t.id === taskId ? { ...t, [field]: safeVal } : t))
      );
    },
    []
  );

  const handleAdjustCount = useCallback(
    (taskId: string, field: 'listingsCount' | 'inquiriesCount', delta: number) => {
      incrementTaskCountAtomic(taskId, field, delta, 400);
      setTasks((prev) =>
        prev.map((t) => {
          if (t.id !== taskId) return t;
          const current = t[field] || 0;
          return { ...t, [field]: Math.max(0, current + delta) };
        })
      );
    },
    []
  );

  const handleUpdateStatus = useCallback((taskId: string, status: TaskStatus) => {
    setTasks((prev) =>
      prev.map((t) => {
        if (t.id !== taskId) return t;
        if (t.details && t.details.length > 0) {
          const nextDetails =
            status === 'Completed'
              ? checkAllDetails(t.details)
              : uncheckAllDetails(t.details);
          patchTaskRow(taskId, { status, details: nextDetails }, 200);
          return {
            ...t,
            status,
            details: nextDetails,
          };
        }
        patchTaskRow(taskId, { status }, 200);
        return { ...t, status };
      })
    );
  }, []);

  const hasPersonLoggedWork = useCallback(
    (personName: string, year: number, month: number, day: number) => {
      const clean = personName.trim().toUpperCase();
      const personDayTasks = tasks.filter(
        (t) =>
          t.year === year &&
          t.month === month &&
          t.day === day &&
          t.assignedPerson.trim().toUpperCase() === clean
      );
      if (personDayTasks.length === 0) return false;
      if (personDayTasks.length > 1) return true;
      const only = personDayTasks[0];
      const lower = only.task.toLowerCase();
      const isDefaultListing =
        /\blook(?:ing)?\s+for\b/.test(lower) &&
        (lower.includes('listing') || lower.includes('inquir'));
      if (!isDefaultListing) return true;
      if ((only.listingsCount || 0) > 0 || (only.inquiriesCount || 0) > 0) return true;
      if (only.details && only.details.length > 0) return true;
      if (only.status === 'Completed') return true;
      return false;
    },
    [tasks]
  );

  const handleRemovePersonFromDay = useCallback(
    (personName: string, year: number, month: number, day: number) => {
      const clean = personName.trim().toUpperCase();
      setTasks((prev) => {
        const idsToRemove: string[] = [];
        const remaining = prev.filter((t) => {
          const matches =
            t.year === year &&
            t.month === month &&
            t.day === day &&
            t.assignedPerson.trim().toUpperCase() === clean;
          if (matches) idsToRemove.push(t.id);
          return !matches;
        });
        if (idsToRemove.length > 0) {
          batchDeleteTaskRows(idsToRemove, 150);
        }
        return remaining;
      });
      setConfirmRemovePickerName((prev) => (prev === clean ? null : prev));
    },
    []
  );

  /** One task row off the day's list (DayReport asks first when work was logged on it). */
  const handleRemoveTask = useCallback((taskId: string) => {
    deleteTaskRow(taskId, 150);
    setTasks((prev) => prev.filter((t) => t.id !== taskId));
    setEditingId((prev) => (prev === taskId ? null : prev));
  }, []);

  const handleSaveInlineEdit = useCallback(
    (taskId: string) => {
      if (!editingText.trim()) {
        setEditingId(null);
        return;
      }
      const nextText = editingText.trim();
      patchTaskRow(taskId, { task: nextText }, 150);
      setTasks((prev) =>
        prev.map((t) => (t.id === taskId ? { ...t, task: nextText } : t))
      );
      setEditingId(null);
    },
    [editingText]
  );

  const handleAddDetailBullet = useCallback((taskId: string, text: string) => {
    if (!text.trim()) return;
    const lines = text
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    setTasks((prev) =>
      prev.map((t) => {
        if (t.id !== taskId) return t;
        const nextDetails = [...(t.details || []), ...lines];
        patchTaskRow(taskId, { details: nextDetails }, 300);
        return { ...t, details: nextDetails };
      })
    );
  }, []);

  const handleToggleDetailItem = useCallback((taskId: string, index: number) => {
    setTasks((prev) =>
      prev.map((t) => {
        if (t.id !== taskId) return t;
        const details = t.details || [];
        const updated = details.map((d, i) => {
          if (i !== index) return d;
          if (d.startsWith('[x] ') || d.startsWith('[X] ')) {
            return d.replace(/^\[[xX]\]\s*/, '');
          } else {
            return `[x] ${d}`;
          }
        });
        patchTaskRow(taskId, { details: updated }, 250);
        return { ...t, details: updated };
      })
    );
  }, []);

  const handleEditDetailItem = useCallback(
    (taskId: string, index: number, newText: string) => {
      setTasks((prev) =>
        prev.map((t) => {
          if (t.id !== taskId) return t;
          const details = t.details || [];
          const updated = details.map((d, i) => {
            if (i !== index) return d;
            const isDone = d.startsWith('[x] ') || d.startsWith('[X] ');
            const trimmed = newText.trim();
            return isDone ? `[x] ${trimmed}` : trimmed;
          });
          patchTaskRow(taskId, { details: updated }, 550);
          return { ...t, details: updated };
        })
      );
    },
    []
  );

  const handleUpdateDetails = useCallback((taskId: string, newDetails: string[]) => {
    patchTaskRow(taskId, { details: newDetails }, 450);
    setTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, details: newDetails } : t))
    );
  }, []);

  const handleRemoveDetailBullet = useCallback((taskId: string, index: number) => {
    setTasks((prev) =>
      prev.map((t) => {
        if (t.id !== taskId) return t;
        const details = t.details || [];
        const nextDetails = details.filter((_, i) => i !== index);
        patchTaskRow(taskId, { details: nextDetails }, 250);
        return { ...t, details: nextDetails };
      })
    );
  }, []);

  const buildWeekdaysForMonth = useCallback(
    (year: number, month: number) => {
      const monthRows =
        year === selectedYear && month === selectedMonth
          ? tasks
          : queryTasksByMonth(year, month);
      const countsByDay = new Uint16Array(32);
      for (const t of monthRows) {
        if (t.day >= 1 && t.day <= 31) countsByDay[t.day]++;
      }

      const totalDays = new Date(year, month, 0).getDate();
      const list: { day: number; dayName: string; taskCount: number }[] = [];
      for (let d = 1; d <= totalDays; d++) {
        const dow = new Date(year, month - 1, d).getDay();
        if (dow === 0 || dow === 6) continue;
        list.push({
          day: d,
          dayName: WEEKDAY_NAMES_SHORT[dow],
          taskCount: countsByDay[d],
        });
      }
      return list;
    },
    [selectedYear, selectedMonth, tasks]
  );

  const buildWorkweeksForMonth = (year: number, month: number) => {
    const weeks: {
      label: string;
      periodLabel: string;
      shortButtonLabel: string;
      startTs: number;
      endTs: number;
    }[] = [];

    let currentStart = new Date(year, month - 1, 1);
    while (currentStart.getDay() === 0 || currentStart.getDay() === 6) {
      currentStart = new Date(
        currentStart.getFullYear(),
        currentStart.getMonth(),
        currentStart.getDate() + 1
      );
    }

    while (currentStart.getMonth() === month - 1) {
      const daysUntilFri = 5 - currentStart.getDay();
      const weekEnd = new Date(
        currentStart.getFullYear(),
        currentStart.getMonth(),
        currentStart.getDate() + daysUntilFri
      );

      const sm = MONTH_NAMES[currentStart.getMonth()];
      const smShort = sm.slice(0, 3);
      const sd = currentStart.getDate();
      const sy = currentStart.getFullYear();

      const em = MONTH_NAMES[weekEnd.getMonth()];
      const emShort = em.slice(0, 3);
      const ed = weekEnd.getDate();
      const ey = weekEnd.getFullYear();

      let rangeShort = '';
      let periodLabel = '';
      let shortButtonLabel = '';
      if (sy !== ey) {
        rangeShort = `${sm} ${sd}, ${sy} – ${em} ${ed}, ${ey}`;
        periodLabel = rangeShort;
        shortButtonLabel = `${smShort} ${sd}, ${sy} – ${emShort} ${ed}, ${ey}`;
      } else if (sm !== em) {
        rangeShort = `${sm} ${sd} – ${em} ${ed}`;
        periodLabel = `${sm} ${sd} – ${em} ${ed}, ${sy}`;
        shortButtonLabel = `${smShort} ${sd} – ${emShort} ${ed}, ${sy}`;
      } else if (sd === ed) {
        rangeShort = `${sm} ${sd}`;
        periodLabel = `${sm} ${sd}, ${sy}`;
        shortButtonLabel = `${smShort} ${sd}, ${sy}`;
      } else {
        rangeShort = `${sm} ${sd}–${ed}`;
        periodLabel = `${sm} ${sd}–${ed}, ${sy}`;
        shortButtonLabel = `${smShort} ${sd}–${ed}, ${sy}`;
      }

      weeks.push({
        label: `Week ${weeks.length + 1} (${rangeShort})`,
        periodLabel,
        shortButtonLabel,
        startTs: new Date(sy, currentStart.getMonth(), sd).getTime(),
        endTs: new Date(ey, weekEnd.getMonth(), ed).getTime(),
      });

      currentStart = new Date(ey, weekEnd.getMonth(), ed + 3);
    }

    return weeks;
  };

  const downloadWeekdayDays = useMemo(
    () => buildWeekdaysForMonth(downloadYear, downloadMonth),
    [downloadYear, downloadMonth, tasks]
  );

  const downloadCalendarWeeks = useMemo(
    () => buildWorkweeksForMonth(downloadYear, downloadMonth),
    [downloadYear, downloadMonth]
  );

  const handleDownloadPeriodChange = (nextYear: number, nextMonth: number) => {
    setDownloadYear(nextYear);
    setDownloadMonth(nextMonth);
    const nextWeekdays = buildWeekdaysForMonth(nextYear, nextMonth);
    const nextWeeks = buildWorkweeksForMonth(nextYear, nextMonth);
    const preferredDay =
      nextWeekdays.find((d) => d.taskCount > 0)?.day ??
      nextWeekdays[0]?.day ??
      1;
    setDownloadDay(preferredDay);

    const preferredTs = new Date(nextYear, nextMonth - 1, preferredDay).getTime();
    const matchingWeek = nextWeeks.findIndex(
      (w) => preferredTs >= w.startTs && preferredTs <= w.endTs
    );
    setDownloadWeekIdx(matchingWeek >= 0 ? matchingWeek : 0);
    setDownloadFeedback(null);
  };

  const openDownloadModal = () => {
    const weekdays = buildWeekdaysForMonth(selectedYear, selectedMonth);
    const weeks = buildWorkweeksForMonth(selectedYear, selectedMonth);
    const targetD = selectedDay !== 'all' ? selectedDay : entryDay;
    const clampedDay = Math.min(targetD, totalDaysInSelectedMonth);
    const matchingWeekday =
      weekdays.find((d) => d.day === clampedDay)?.day ??
      weekdays.find((d) => d.day > clampedDay)?.day ??
      weekdays[weekdays.length - 1]?.day ??
      1;

    setDownloadYear(selectedYear);
    setDownloadMonth(selectedMonth);
    setDownloadDay(matchingWeekday);
    const targetTs = new Date(selectedYear, selectedMonth - 1, matchingWeekday).getTime();
    const matchingWeek = weeks.findIndex(
      (w) => targetTs >= w.startTs && targetTs <= w.endTs
    );
    setDownloadWeekIdx(matchingWeek >= 0 ? matchingWeek : 0);
    setDownloadScope(selectedDay === 'all' ? 'monthly' : 'daily');
    setDownloadFeedback(null);
    setIsDownloadCalendarOpen(false);
    setIsExportOpen(true);
  };

  const scopedDownloadData = useMemo(() => {
    const monthName = MONTH_NAMES[downloadMonth - 1];
    const totalDaysInDownloadMonth = new Date(downloadYear, downloadMonth, 0).getDate();
    const firstWeekday = downloadWeekdayDays[0]?.day ?? 1;
    const lastWeekday =
      downloadWeekdayDays[downloadWeekdayDays.length - 1]?.day ?? totalDaysInDownloadMonth;

    const safeWeekIdx = Math.min(downloadWeekIdx, Math.max(0, downloadCalendarWeeks.length - 1));
    const safeWeek = downloadCalendarWeeks[safeWeekIdx] || {
      label: 'Week 1',
      periodLabel: `${monthName} ${firstWeekday}–${lastWeekday}, ${downloadYear}`,
      startTs: new Date(downloadYear, downloadMonth - 1, firstWeekday).getTime(),
      endTs: new Date(downloadYear, downloadMonth - 1, lastWeekday).getTime(),
    };

    const candidateRows: TaskRecord[] =
      downloadScope === 'weekly'
        ? (() => {
            const s = new Date(safeWeek.startTs);
            const e = new Date(safeWeek.endTs);
            const sIso = `${s.getFullYear()}-${String(s.getMonth() + 1).padStart(2, '0')}-${String(s.getDate()).padStart(2, '0')}`;
            const eIso = `${e.getFullYear()}-${String(e.getMonth() + 1).padStart(2, '0')}-${String(e.getDate()).padStart(2, '0')}`;
            return queryTasksByDateRange(sIso, eIso);
          })()
        : downloadYear === selectedYear && downloadMonth === selectedMonth
        ? tasks
        : queryTasksByMonth(downloadYear, downloadMonth);

    const filtered = candidateRows
      .filter((t) => {
        const dObj = new Date(t.year, t.month - 1, t.day);
        const dow = dObj.getDay();
        if (dow === 0 || dow === 6) return false;
        if (downloadScope === 'weekly') {
          const taskTs = dObj.getTime();
          return taskTs >= safeWeek.startTs && taskTs <= safeWeek.endTs;
        }
        if (t.year !== downloadYear || t.month !== downloadMonth) return false;
        if (downloadScope === 'daily') return t.day === downloadDay;
        return true;
      })
      .sort((a, b) => {
        if (a.year !== b.year) return a.year - b.year;
        if (a.month !== b.month) return a.month - b.month;
        if (a.day !== b.day) return a.day - b.day;
        return a.assignedPerson.localeCompare(b.assignedPerson);
      });

    const uniqueDays = new Set(filtered.map((t) => `${t.year}-${t.month}-${t.day}`)).size;

    const periodLabel =
      downloadScope === 'daily'
        ? `${monthName} ${downloadDay}, ${downloadYear}`
        : downloadScope === 'weekly'
        ? safeWeek.periodLabel
        : `${monthName} ${firstWeekday}–${lastWeekday}, ${downloadYear}`;

    const monthShort = monthName.slice(0, 3);
    const exportFilename =
      downloadScope === 'daily'
        ? `APG-Daily_Progress_Report-${downloadYear}-${String(downloadMonth).padStart(2, '0')}-${String(downloadDay).padStart(2, '0')}.pdf`
        : downloadScope === 'weekly'
        ? `APG-Weekly_Progress_Report-${monthShort}_${downloadYear}_Week${safeWeekIdx + 1}.pdf`
        : `APG-Monthly_Progress_Report-${monthShort}_${downloadYear}.pdf`;

    return {
      tasks: filtered,
      activeDaysCount: uniqueDays,
      periodLabel,
      exportFilename,
    };
  }, [
    tasks,
    downloadYear,
    downloadMonth,
    downloadScope,
    downloadDay,
    downloadWeekIdx,
    downloadCalendarWeeks,
    downloadWeekdayDays,
  ]);

  const handleDownloadPdf = () => {
    const { tasks: list, periodLabel, exportFilename } = scopedDownloadData;
    if (list.length === 0) return;

    const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const marginX = 32;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(17, 24, 39);
    doc.text('ALPHA PREMIER GROUP OF COMPANIES', marginX, 38);

    doc.setFontSize(10.5);
    doc.setTextColor(154, 123, 22);
    doc.text(`DAILY PROGRESS REPORT — ${periodLabel}`, marginX, 55);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(75, 85, 99);
    doc.text(`Total Tasks: ${list.length}`, marginX, 71);

    doc.setDrawColor(212, 175, 55);
    doc.setLineWidth(1);
    doc.line(marginX, 80, pageWidth - marginX, 80);

    const dayMap = new Map<
      string,
      { year: number; month: number; day: number; personMap: Map<string, TaskRecord[]> }
    >();
    list.forEach((t) => {
      const dateKey = `${t.year}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}`;
      if (!dayMap.has(dateKey)) {
        dayMap.set(dateKey, { year: t.year, month: t.month, day: t.day, personMap: new Map() });
      }
      const personMap = dayMap.get(dateKey)!.personMap;
      const personKey = t.assignedPerson.trim().toUpperCase();
      if (!personMap.has(personKey)) personMap.set(personKey, []);
      personMap.get(personKey)!.push(t);
    });

    let cursorY = 98;

    Array.from(dayMap.values()).forEach(({ year, month, day, personMap }) => {
      const weekday = new Date(year, month - 1, day).toLocaleDateString('en-US', {
        weekday: 'long',
      });
      const dayTitle = `${MONTH_NAMES[month - 1]} ${day}, ${year} (${weekday})`;

      if (cursorY > doc.internal.pageSize.getHeight() - 100) {
        doc.addPage();
        cursorY = 40;
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(24, 24, 27);
      doc.text(dayTitle, marginX, cursorY);
      cursorY += 8;

      const bodyRows: RowInput[] = [];

      Array.from(personMap.entries()).forEach(([person, pTasks]) => {
        const sortedTasks = [...pTasks].sort((a, b) => {
          const score = (task: TaskRecord) => {
            const lower = task.task.toLowerCase();
            if (lower.includes('look for') && (lower.includes('listing') || lower.includes('inquir'))) return 3;
            if ((task.listingsCount || 0) > 0 || (task.inquiriesCount || 0) > 0) return 2;
            if (lower.includes('listing') || lower.includes('inquir')) return 1;
            return 0;
          };
          return score(b) - score(a);
        });

        sortedTasks.forEach((t, idx) => {
          const checklistLines =
            t.details && t.details.length > 0
              ? '\n' +
                t.details
                  .map((d) => {
                    const isDone = d.startsWith('[x] ') || d.startsWith('[X] ');
                    const clean = d.replace(/^\[[xX]\]\s*/, '');
                    return `  ${isDone ? '[x]' : '[ ]'} ${clean}`;
                  })
                  .join('\n')
              : '';

          const taskCell = `${t.task}${checklistLines}`;
          const timeCell = t.time || '—';

          if (idx === 0) {
            bodyRows.push([
              {
                content: person,
                rowSpan: sortedTasks.length,
                styles: { fontStyle: 'bold', fillColor: [248, 248, 250], valign: 'top' },
              },
              taskCell,
              timeCell,
              t.status,
            ]);
          } else {
            bodyRows.push([taskCell, timeCell, t.status]);
          }
        });
      });

      autoTable(doc, {
        startY: cursorY,
        margin: { left: marginX, right: marginX },
        head: [['Intern Name', 'Task Description', 'Time', 'Status']],
        body: bodyRows,
        theme: 'grid',
        headStyles: {
          fillColor: [20, 20, 24],
          textColor: [248, 226, 148],
          fontStyle: 'bold',
          fontSize: 8.5,
          halign: 'left',
        },
        styles: {
          font: 'helvetica',
          fontSize: 8.5,
          cellPadding: 5,
          textColor: [24, 24, 27],
          lineColor: [212, 212, 216],
          lineWidth: 0.5,
          valign: 'top',
          overflow: 'linebreak',
        },
        columnStyles: {
          0: { cellWidth: 82 },
          1: { cellWidth: 305 },
          2: { cellWidth: 84 },
          3: { cellWidth: 60, halign: 'center' },
        },
      });

      const docWithTable = doc as unknown as { lastAutoTable?: { finalY: number } };
      cursorY = (docWithTable.lastAutoTable?.finalY ?? cursorY + 40) + 18;
    });

    doc.save(exportFilename);
    setDownloadFeedback(`Downloaded ${exportFilename}`);
    setTimeout(() => setDownloadFeedback(null), 3500);
  };

  const pickerDayLabel =
    selectedDay === 'all'
      ? ''
      : `${calendarDays.find((c) => c.day === selectedDay)?.dayFullName || ''}, ${MONTH_NAMES[selectedMonth - 1]} ${selectedDay}`;
  const typedName = newPersonName.trim();

  /** Manage interns, and Add intern present: a list of the active interns to tick, or a name to type. */
  const dayToolbarEnd = (
    <>
      <button
        type="button"
        className="dpr-tbtn"
        onClick={() => setIsManageRosterOpen(true)}
        title="Add new interns to the directory, or archive former ones"
      >
        <Users aria-hidden />
        Manage interns
      </button>
      <div ref={internPickerRef} className="dpr-addwrap">
        <button
          type="button"
          className="dpr-tbtn line"
          aria-haspopup="dialog"
          aria-expanded={isInternPickerOpen}
          disabled={selectedDay === 'all'}
          title={selectedDay === 'all' ? 'Pick a day first' : undefined}
          onClick={() => setIsInternPickerOpen((prev) => !prev)}
        >
          <UserPlus aria-hidden />
          {isViewingToday ? 'Add intern present today' : 'Add intern present'}
        </button>
        {isInternPickerOpen && selectedDay !== 'all' && (
          <form
            className="dpr-picker"
            role="dialog"
            aria-label={`Add interns to ${pickerDayLabel}`}
            onSubmit={handleAddPersonSubmit}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setIsInternPickerOpen(false);
              }
            }}
          >
            <div className="dpr-picker-h">
              <p className="dpr-picker-t">Who came in on {pickerDayLabel}?</p>
              <label className="dpr-search">
                <Search aria-hidden />
                <span className="dpr-sr">Find an intern</span>
                <input
                  type="text"
                  autoFocus
                  autoCapitalize="characters"
                  value={newPersonName}
                  onChange={(e) => setNewPersonName(e.target.value.toUpperCase())}
                  placeholder="Find an intern, or type a name"
                />
              </label>
            </div>
            <div className="dpr-picker-bar">
              <span>
                Active interns · {selectableRosterInterns.length} not on the list yet
              </span>
              <span>
                <button
                  type="button"
                  className="dpr-link"
                  disabled={
                    selectableRosterInterns.length === 0 ||
                    selectedInternsToAdd.length === selectableRosterInterns.length
                  }
                  onClick={() =>
                    setSelectedInternsToAdd(selectableRosterInterns.map((n) => n.trim().toUpperCase()))
                  }
                >
                  Select all
                </button>
                {' · '}
                <button
                  type="button"
                  className="dpr-link"
                  disabled={selectedInternsToAdd.length === 0}
                  onClick={() => setSelectedInternsToAdd([])}
                >
                  Clear
                </button>
              </span>
            </div>
            <div className="dpr-picker-list" role="group" aria-label="Active interns">
              {filteredRosterForPicker.length > 0 ? (
                filteredRosterForPicker.map((name) => {
                  const clean = name.trim().toUpperCase();
                  const already = presentOnTargetDaySet.has(clean);
                  return (
                    <button
                      key={clean}
                      type="button"
                      role="checkbox"
                      className="dpr-pick"
                      aria-checked={already || selectedInternsToAdd.includes(clean)}
                      disabled={already}
                      title={already ? `${displayName(clean)} is already on this day's list` : undefined}
                      onClick={() => toggleInternSelection(clean)}
                    >
                      <span className="dpr-pick-box" aria-hidden="true">
                        <Check />
                      </span>
                      <span>{displayName(clean)}</span>
                    </button>
                  );
                })
              ) : (
                <div className="dpr-picker-none">
                  No active intern matches.{' '}
                  {typedName && (
                    <button type="button" className="dpr-link" onClick={() => handleAddPersons([typedName])}>
                      Add “{displayName(typedName)}” anyway
                    </button>
                  )}
                </div>
              )}
            </div>
            <div className="dpr-picker-f">
              <button type="button" className="dpr-tbtn" onClick={() => setIsInternPickerOpen(false)}>
                Cancel
              </button>
              <button
                type="submit"
                className="dpr-tbtn gold"
                disabled={selectedInternsToAdd.length === 0 && !typedName}
              >
                <Plus aria-hidden />
                {selectedInternsToAdd.length > 0
                  ? `Add ${selectedInternsToAdd.length} to the list`
                  : typedName
                  ? `Add ${displayName(typedName)}`
                  : 'Add to the list'}
              </button>
            </div>
          </form>
        )}
      </div>
    </>
  );

  // Inside Keystone the bar is every system's (components/KeystoneBar.tsx).
  const inKeystone = insideKeystone();
  const brand = (
    <span className="flex items-center gap-[13px]">
      <img src={progressIcon} alt="" className="h-[34px] w-[34px] shrink-0 object-contain" />
      <span className="dpr-wordmark">
        <span className="text-(--gold-bright)">APG</span> Daily Progress
      </span>
    </span>
  );

  return (
    <div
      className={`apg-dpr-root min-h-screen bg-(--surface-input) text-(--ink) font-sans antialiased flex flex-col relative overflow-x-clip ${className}`.trim()}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden z-0"
      >
        <div className="absolute -top-40 -left-32 w-[620px] h-[620px] rounded-full bg-[radial-gradient(circle,rgba(229,184,92,0.12)_0%,rgba(229,184,92,0.03)_50%,transparent_72%)] blur-3xl" />
        <div className="absolute top-1/3 right-[-120px] w-[560px] h-[560px] rounded-full bg-[radial-gradient(circle,rgba(229,184,92,0.10)_0%,transparent_70%)] blur-3xl" />
      </div>

      {/* The same header as APG Onboard and APG Certify (components/ui.tsx AppFrame): the app's icon and name with the
          save status, Systems and the signed-in name on the right; then the page's title and its buttons on one line,
          closed by a fading gold hairline. */}
      {inKeystone && (
        <KeystoneBar system="progress" className="dpr-shell" brand={brand}>
          <HeaderLinks />
        </KeystoneBar>
      )}
      <header className={`dpr-shell dpr-header relative z-20 ${inKeystone ? '' : 'mt-3.5'}`}>
        {/* On a phone the links wrap under the name, on the right, as Onboard's do. */}
        {!inKeystone && (
          <div className="mb-3.5 flex flex-wrap items-center gap-x-3 gap-y-2">
            {brand}
            <HeaderLinks />
          </div>
        )}

        <div data-moves>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5">
            <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 min-w-0">
              <h1 className="dpr-title mr-1.5 sm:mr-2.5">Daily Report</h1>
              <label className="dpr-field shrink-0">
                <span className="text-xs font-medium text-(--quiet) shrink-0">
                  Year
                </span>
                <select
                  aria-label="Select Year"
                  value={selectedYear}
                  onChange={(e) => {
                    const nextYear = Number(e.target.value);
                    setSelectedYear(nextYear);
                    if (selectedDay !== 'all') {
                      const maxDays = new Date(nextYear, selectedMonth, 0).getDate();
                      if (selectedDay > maxDays) {
                        setSelectedDay(maxDays);
                        setEntryDay(maxDays);
                      }
                    }
                  }}
                  className="bg-transparent font-semibold tabular-nums text-(--ink) cursor-pointer focus:outline-hidden pr-1"
                >
                  {availableYears.map((yr) => (
                    <option key={yr} value={yr} className="bg-(--surface-well) text-(--ink)">
                      {yr}
                    </option>
                  ))}
                </select>
              </label>

              {/* Its own line on a phone, so the date shows in full and the calendar opens from the left edge. The arrows
                  step a day at a time. */}
              <div className="flex items-center gap-1.5 basis-full sm:basis-auto min-w-0">
              <button
                type="button"
                onClick={() => shiftDay(-1)}
                disabled={selectedDay === 'all'}
                className="dpr-field dpr-field-icon"
                aria-label="Previous day"
                title="Previous day"
              >
                <ChevronLeft aria-hidden />
              </button>
              <div ref={calendarPopoverRef} className="relative flex-1 sm:flex-none min-w-0">
                <button
                  ref={calendarTriggerRef}
                  type="button"
                  onClick={() => setIsCalendarOpen((prev) => !prev)}
                  aria-haspopup="dialog"
                  aria-expanded={isCalendarOpen}
                  aria-label="Open calendar date picker"
                  className="dpr-field w-full sm:w-auto justify-between"
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <Calendar className="w-3.5 h-3.5 text-(--gold) shrink-0" />
                    <span className="font-semibold text-(--ink) truncate">
                      {selectedDay === 'all' ? (
                        <>
                          {MONTH_NAMES[selectedMonth - 1]}{' '}
                          <span className="text-(--gold-bright)">— All Days</span>
                        </>
                      ) : (
                        <>
                          {calendarDays.find((c) => c.day === selectedDay)?.dayFullName || ''},{' '}
                          {MONTH_NAMES[selectedMonth - 1]} {selectedDay}
                        </>
                      )}
                    </span>
                    {isViewingToday && <span className="dpr-today">Today</span>}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-(--gold) shrink-0 transition-transform duration-150 ${
                      isCalendarOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {isCalendarOpen && (
                  <div className="dpr-pop dpr-pop--start" role="dialog" aria-label="Choose a day">
                    <div className="dpr-cal-h">
                      <button
                        type="button"
                        className="dpr-cal-nav"
                        onClick={() => shiftCalendarMonth(-1)}
                        disabled={selectedYear <= 2025 && selectedMonth === 1}
                        aria-label="Previous month"
                        title="Previous month"
                      >
                        <ChevronLeft aria-hidden />
                      </button>
                      <span className="dpr-cal-t" aria-live="polite">
                        {MONTH_NAMES[selectedMonth - 1]} {selectedYear}
                      </span>
                      <button
                        type="button"
                        className="dpr-cal-nav"
                        onClick={() => shiftCalendarMonth(1)}
                        aria-label="Next month"
                        title="Next month"
                      >
                        <ChevronRight aria-hidden />
                      </button>
                    </div>

                    <div className="dpr-cal-grid">
                      {CALENDAR_WEEKDAYS.map((label, idx) => (
                        <span key={label} className={`dpr-cal-wd${idx === 0 || idx === 6 ? ' we' : ''}`} aria-hidden>
                          {label}
                        </span>
                      ))}
                      {Array.from({ length: new Date(selectedYear, selectedMonth - 1, 1).getDay() }).map((_, idx) => (
                        <span key={`gap-${idx}`} aria-hidden />
                      ))}
                      {calendarDays.map((item) => {
                        const isRealToday =
                          selectedYear === todayYear && selectedMonth === todayMonth && item.day === todayDay;
                        const isSelected = selectedDay === item.day;
                        const label = `${item.dayFullName}, ${MONTH_NAMES[selectedMonth - 1]} ${item.day}${
                          isRealToday ? ' (today)' : ''
                        }${item.taskCount > 0 ? `: ${item.taskCount} task${item.taskCount === 1 ? '' : 's'} logged` : ''}`;
                        return (
                          <button
                            key={item.day}
                            type="button"
                            aria-pressed={isSelected}
                            aria-label={label}
                            title={label}
                            onClick={() => {
                              setSelectedDay(item.day);
                              setEntryDay(item.day);
                              setIsCalendarOpen(false);
                            }}
                            className={[
                              'dpr-cal-d',
                              item.isWeekend ? 'we' : '',
                              item.taskCount > 0 ? 'logged' : '',
                              isRealToday ? 'today' : '',
                              isSelected ? 'on' : '',
                            ]
                              .filter(Boolean)
                              .join(' ')}
                          >
                            {item.day}
                          </button>
                        );
                      })}
                    </div>

                    <div className="dpr-cal-f">
                      <span className="dpr-cal-key">
                        <i aria-hidden />
                        Tasks logged
                      </span>
                      <span className="flex items-center gap-1">
                        <button
                          type="button"
                          className="dpr-btn dpr-btn-text dpr-btn-sm"
                          aria-pressed={selectedDay === 'all'}
                          onClick={() => {
                            setSelectedDay('all');
                            setIsCalendarOpen(false);
                          }}
                          title="Every day of this month"
                        >
                          All days
                        </button>
                        <button
                          type="button"
                          className="dpr-btn dpr-btn-text dpr-btn-sm"
                          onClick={() => {
                            const now = new Date();
                            setRealTimeNow(now);
                            setSelectedYear(now.getFullYear());
                            setSelectedMonth(now.getMonth() + 1);
                            setSelectedDay(now.getDate());
                            setEntryDay(now.getDate());
                            setIsCalendarOpen(false);
                          }}
                          title="Go to today"
                        >
                          Today
                        </button>
                      </span>
                    </div>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => shiftDay(1)}
                disabled={selectedDay === 'all'}
                className="dpr-field dpr-field-icon"
                aria-label="Next day"
                title="Next day"
              >
                <ChevronRight aria-hidden />
              </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={openDownloadModal} className="dpr-btn dpr-btn-primary">
                <Download aria-hidden />
                <span>Download Report</span>
              </button>

              <button
                type="button"
                onClick={() => setIsSchoolReportOpen(true)}
                className="dpr-btn dpr-btn-outline"
                title="Open Weekly School Report pop-up per intern (Word & PDF)"
              >
                <GraduationCap aria-hidden />
                <span>Weekly School Report</span>
              </button>

              <button
                type="button"
                onClick={() => setIsTurnoverViewOpen(true)}
                className="dpr-btn dpr-btn-outline"
                title="Compile, edit, and export formal intern handover turnover documents"
              >
                <ClipboardCheck aria-hidden />
                <span>Intern Turnover</span>
              </button>

              <button
                type="button"
                onClick={() => setIsDocImportOpen(true)}
                className="dpr-btn dpr-btn-outline"
                title="Bring in days from the Daily Progress Report Google Doc (its Word download)"
              >
                <FileUp aria-hidden />
                <span>Import Google Doc</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="dpr-shell relative z-10 flex-1 pt-[22px] pb-10" data-moves>
        <DayReport
          year={selectedYear}
          month={selectedMonth}
          day={selectedDay}
          isToday={isViewingToday}
          groups={scopeGroups}
          rosterCount={internRoster.length}
          excused={excusedHere}
          monthTotals={monthStats}
          searchQuery={searchQuery}
          onSearch={setSearchQuery}
          toolbarEnd={dayToolbarEnd}
          onAddIntern={() => setIsInternPickerOpen(true)}
          internChoices={internRoster}
          listedEmployeeNos={listedEmployeeNos}
          onPickDay={(d) => {
            setSelectedDay(d);
            setEntryDay(d);
          }}
          editingId={editingId}
          editingText={editingText}
          setEditingId={setEditingId}
          setEditingText={setEditingText}
          onSaveEdit={handleSaveInlineEdit}
          onAddTask={handleAddTaskForPerson}
          onRename={handleUpdatePersonName}
          onRemovePerson={handleRemovePersonFromDay}
          onRemoveTask={handleRemoveTask}
          onStatus={handleUpdateStatus}
          onTime={handleUpdateTime}
          onAdjustCount={handleAdjustCount}
          onSetCount={handleSetCount}
          onUpdateDetails={handleUpdateDetails}
          onToggleItem={handleToggleDetailItem}
          onRemoveItem={handleRemoveDetailBullet}
          newTaskInputs={newTaskInputs}
          setNewTaskInputs={setNewTaskInputs}
        />
      </main>

      <InternTurnoverView
        isOpen={isTurnoverViewOpen}
        onClose={() => setIsTurnoverViewOpen(false)}
        tasks={tasks}
        internRoster={internRoster}
        pastInactiveInterns={pastInactiveInterns}
        employeeNumbers={employeeNumbers}
        internDirectory={internDirectory}
      />

      <GoogleDocImportDialog
        isOpen={isDocImportOpen}
        onClose={() => setIsDocImportOpen(false)}
        internDirectory={internDirectory}
        onRecordsChanged={() => setTasks(queryTasksByMonth(selectedYear, selectedMonth))}
        onShowMonth={(year, month) => {
          setSelectedYear(year);
          setSelectedMonth(month);
          setSelectedDay('all');
        }}
      />

      <WeeklySchoolReportModal
        isOpen={isSchoolReportOpen}
        onClose={() => setIsSchoolReportOpen(false)}
        tasks={tasks}
        internRoster={internRoster}
        archivedInterns={pastInactiveInterns}
        employeeNumbers={employeeNumbers}
        internDirectory={internDirectory}
        initialYear={selectedYear}
        initialMonth={selectedMonth}
        initialDay={selectedDay}
      />

      {isExportOpen && (
        <Dialog
          title="Download progress report"
          description="A PDF of the tasks logged for a day, an office week or a month."
          onClose={closeDownload}
          bodyClassName="is-visible"
          footerStart={
            downloadFeedback ? (
              <span className="dpr-ok" role="status">
                <Check aria-hidden />
                {downloadFeedback}
              </span>
            ) : scopedDownloadData.tasks.length === 0 ? (
              <span>Nothing is logged for this period.</span>
            ) : null
          }
          footer={
            <>
              <button type="button" className="dpr-btn dpr-btn-outline" onClick={closeDownload}>
                Close
              </button>
              <button
                type="button"
                className="dpr-btn dpr-btn-primary"
                onClick={handleDownloadPdf}
                disabled={scopedDownloadData.tasks.length === 0}
              >
                <FileText aria-hidden />
                Download PDF
              </button>
            </>
          }
        >
          <div className="grid grid-cols-1 gap-4">
            <div className="dpr-f">
              <span className="dpr-f-l" id="dl-scope-label">
                Report covers
              </span>
              <div className="dpr-seg dpr-seg--view dpr-seg--fill" role="group" aria-labelledby="dl-scope-label">
                {(
                  [
                    { key: 'daily', label: 'One day' },
                    { key: 'weekly', label: 'Office week' },
                    { key: 'monthly', label: 'Whole month' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    aria-pressed={downloadScope === opt.key}
                    onClick={() => {
                      setDownloadScope(opt.key);
                      setIsDownloadCalendarOpen(false);
                      setDownloadFeedback(null);
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-3">
              <label className="dpr-f">
                <span className="dpr-f-l">Year</span>
                <select
                  className="dpr-in tabular-nums"
                  value={downloadYear}
                  onChange={(e) => handleDownloadPeriodChange(Number(e.target.value), downloadMonth)}
                >
                  {availableYears.map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
              </label>

              <div
                ref={downloadCalendarRef}
                className="dpr-f relative"
                onKeyDown={(e) => {
                  // Escape closes the calendar first, and the pop-up only on a second press.
                  if (e.key !== 'Escape' || !isDownloadCalendarOpen) return;
                  e.preventDefault();
                  e.stopPropagation();
                  setIsDownloadCalendarOpen(false);
                  downloadTriggerRef.current?.focus();
                }}
              >
                <span className="dpr-f-l" id="dl-period-label">
                  {downloadScope === 'daily'
                    ? 'Day (Mon–Fri)'
                    : downloadScope === 'weekly'
                    ? 'Office week (Mon–Fri)'
                    : 'Month'}
                </span>
                {downloadScope === 'monthly' ? (
                  <select
                    className="dpr-in"
                    aria-labelledby="dl-period-label"
                    value={downloadMonth}
                    onChange={(e) => handleDownloadPeriodChange(downloadYear, Number(e.target.value))}
                  >
                    {MONTH_NAMES.map((mName, idx) => (
                      <option key={mName} value={idx + 1}>
                        {mName}
                      </option>
                    ))}
                  </select>
                ) : (
                  (() => {
                    const safeWeekIdx = Math.min(downloadWeekIdx, Math.max(0, downloadCalendarWeeks.length - 1));
                    const activeWeek = downloadCalendarWeeks[safeWeekIdx];
                    const buttonLabel =
                      downloadScope === 'daily'
                        ? `${WEEKDAY_NAMES_FULL[new Date(downloadYear, downloadMonth - 1, downloadDay).getDay()]}, ${
                            MONTH_NAMES[downloadMonth - 1]
                          } ${downloadDay}, ${downloadYear}`
                        : activeWeek?.shortButtonLabel || `${MONTH_NAMES[downloadMonth - 1].slice(0, 3)} ${downloadYear}`;

                    const daysInMonth = new Date(downloadYear, downloadMonth, 0).getDate();
                    const firstDow = new Date(downloadYear, downloadMonth - 1, 1).getDay();
                    const taskCountByDay = new Map<number, number>();
                    downloadWeekdayDays.forEach((d) => taskCountByDay.set(d.day, d.taskCount));
                    // A weekend belongs to the office week beside it.
                    const weekIdxForDay = (dayNum: number): number => {
                      const date = new Date(downloadYear, downloadMonth - 1, dayNum);
                      const dow = date.getDay();
                      const probe =
                        dow === 0
                          ? new Date(downloadYear, downloadMonth - 1, dayNum + 1)
                          : dow === 6
                          ? new Date(downloadYear, downloadMonth - 1, dayNum - 1)
                          : date;
                      const ts = probe.getTime();
                      return downloadCalendarWeeks.findIndex((w) => ts >= w.startTs && ts <= w.endTs);
                    };
                    const highlightedWeekIdx = hoveredDownloadWeekIdx ?? safeWeekIdx;

                    const pickDay = (dayNum: number, weekIdx: number) => {
                      if (downloadScope === 'daily') {
                        setDownloadDay(dayNum);
                        const dayTs = new Date(downloadYear, downloadMonth - 1, dayNum).getTime();
                        const matchWk = downloadCalendarWeeks.findIndex((w) => dayTs >= w.startTs && dayTs <= w.endTs);
                        if (matchWk >= 0) setDownloadWeekIdx(matchWk);
                      } else {
                        setDownloadWeekIdx(weekIdx);
                        const chosenWeek = downloadCalendarWeeks[weekIdx];
                        const dayInWeek =
                          chosenWeek &&
                          downloadWeekdayDays.find((d) => {
                            const ts = new Date(downloadYear, downloadMonth - 1, d.day).getTime();
                            return ts >= chosenWeek.startTs && ts <= chosenWeek.endTs;
                          });
                        if (dayInWeek) setDownloadDay(dayInWeek.day);
                      }
                      setHoveredDownloadWeekIdx(null);
                      setDownloadFeedback(null);
                      setIsDownloadCalendarOpen(false);
                    };

                    const pickToday = () => {
                      const todayWeekdays = buildWeekdaysForMonth(todayYear, todayMonth);
                      const todayWeeks = buildWorkweeksForMonth(todayYear, todayMonth);
                      const targetWeekday =
                        todayWeekdays.find((d) => d.day === todayDay)?.day ??
                        [...todayWeekdays].reverse().find((d) => d.day <= todayDay)?.day ??
                        todayWeekdays[0]?.day ??
                        1;
                      setDownloadYear(todayYear);
                      setDownloadMonth(todayMonth);
                      setDownloadDay(targetWeekday);
                      const targetTs = new Date(todayYear, todayMonth - 1, targetWeekday).getTime();
                      const matchWk = todayWeeks.findIndex((w) => targetTs >= w.startTs && targetTs <= w.endTs);
                      setDownloadWeekIdx(matchWk >= 0 ? matchWk : 0);
                      setHoveredDownloadWeekIdx(null);
                      setDownloadFeedback(null);
                      setIsDownloadCalendarOpen(false);
                    };

                    const shiftMonth = (delta: number) => {
                      const next = new Date(downloadYear, downloadMonth - 1 + delta, 1);
                      if (next.getFullYear() < 2025) return;
                      setHoveredDownloadWeekIdx(null);
                      handleDownloadPeriodChange(next.getFullYear(), next.getMonth() + 1);
                    };

                    return (
                      <>
                        <button
                          ref={downloadTriggerRef}
                          type="button"
                          className="dpr-in dpr-in-btn"
                          aria-haspopup="dialog"
                          aria-expanded={isDownloadCalendarOpen}
                          aria-labelledby="dl-period-label dl-period-value"
                          onClick={() => {
                            setHoveredDownloadWeekIdx(null);
                            setIsDownloadCalendarOpen((prev) => !prev);
                          }}
                        >
                          <span>
                            <Calendar aria-hidden />
                            <span id="dl-period-value" className="truncate">
                              {buttonLabel}
                            </span>
                          </span>
                          <ChevronDown
                            aria-hidden
                            className={`transition-transform duration-150 ${isDownloadCalendarOpen ? 'rotate-180' : ''}`}
                          />
                        </button>

                        {isDownloadCalendarOpen && (
                          <div
                            className="dpr-pop dpr-pop--end"
                            role="dialog"
                            aria-label={downloadScope === 'daily' ? 'Choose a day' : 'Choose an office week'}
                            onMouseLeave={() => setHoveredDownloadWeekIdx(null)}
                          >
                            <div className="dpr-cal-h">
                              <button
                                type="button"
                                className="dpr-cal-nav"
                                onClick={() => shiftMonth(-1)}
                                disabled={downloadYear <= 2025 && downloadMonth === 1}
                                aria-label="Previous month"
                                title="Previous month"
                              >
                                <ChevronLeft aria-hidden />
                              </button>
                              <span className="dpr-cal-t" aria-live="polite">
                                {MONTH_NAMES[downloadMonth - 1]} {downloadYear}
                              </span>
                              <button
                                type="button"
                                className="dpr-cal-nav"
                                onClick={() => shiftMonth(1)}
                                aria-label="Next month"
                                title="Next month"
                              >
                                <ChevronRight aria-hidden />
                              </button>
                            </div>

                            <div className="dpr-cal-grid">
                              {CALENDAR_WEEKDAYS.map((label, idx) => (
                                <span key={label} className={`dpr-cal-wd${idx === 0 || idx === 6 ? ' we' : ''}`} aria-hidden>
                                  {label}
                                </span>
                              ))}
                              {Array.from({ length: firstDow }).map((_, idx) => (
                                <span key={`gap-${idx}`} aria-hidden />
                              ))}
                              {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((dayNum) => {
                                const dow = new Date(downloadYear, downloadMonth - 1, dayNum).getDay();
                                const isWeekend = dow === 0 || dow === 6;
                                const isRealToday =
                                  downloadYear === todayYear && downloadMonth === todayMonth && dayNum === todayDay;
                                const count = isWeekend ? 0 : taskCountByDay.get(dayNum) || 0;
                                const weekIdx = weekIdxForDay(dayNum);
                                const clickable = downloadScope === 'daily' ? !isWeekend : weekIdx >= 0;
                                const chosen = downloadScope === 'daily' && !isWeekend && downloadDay === dayNum;
                                const inWeek =
                                  downloadScope === 'weekly' && !isWeekend && weekIdx >= 0 && weekIdx === highlightedWeekIdx;
                                const label =
                                  downloadScope === 'weekly' && weekIdx >= 0
                                    ? `Choose ${downloadCalendarWeeks[weekIdx]?.periodLabel}`
                                    : `${WEEKDAY_NAMES_FULL[dow]}, ${MONTH_NAMES[downloadMonth - 1]} ${dayNum}${
                                        isRealToday ? ' (today)' : ''
                                      }${isWeekend ? ': not an office day' : count ? `: ${count} task${count === 1 ? '' : 's'} logged` : ''}`;
                                return (
                                  <button
                                    key={dayNum}
                                    type="button"
                                    disabled={!clickable}
                                    aria-pressed={downloadScope === 'daily' ? chosen : inWeek}
                                    aria-label={label}
                                    title={label}
                                    onMouseEnter={() => {
                                      if (downloadScope === 'weekly' && weekIdx >= 0) setHoveredDownloadWeekIdx(weekIdx);
                                    }}
                                    onClick={() => clickable && pickDay(dayNum, weekIdx)}
                                    className={[
                                      'dpr-cal-d',
                                      isWeekend ? 'we' : '',
                                      count > 0 ? 'logged' : '',
                                      isRealToday ? 'today' : '',
                                      inWeek ? 'inweek' : '',
                                      chosen ? 'on' : '',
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
                              {downloadScope === 'weekly' ? (
                                <span className="dpr-cal-key">Any day picks its Mon–Fri week.</span>
                              ) : (
                                <span className="dpr-cal-key">
                                  <i aria-hidden />
                                  Tasks logged
                                </span>
                              )}
                              <button type="button" className="dpr-btn dpr-btn-text dpr-btn-sm" onClick={pickToday}>
                                Today
                              </button>
                            </div>
                          </div>
                        )}
                      </>
                    );
                  })()
                )}
              </div>
            </div>

            <dl className="dpr-facts">
              <div>
                <dt>Period</dt>
                <dd>{scopedDownloadData.periodLabel}</dd>
              </div>
              <div>
                <dt>Tasks</dt>
                <dd>{scopedDownloadData.tasks.length}</dd>
              </div>
              <div>
                <dt>File name</dt>
                <dd title={scopedDownloadData.exportFilename}>{scopedDownloadData.exportFilename}</dd>
              </div>
            </dl>
          </div>
        </Dialog>
      )}

      {isManageRosterOpen &&
        (() => {
          const listed = internDirectory.filter((p) => !isLegacyOrBelow90EmployeeNo(p));
          const activeCount = listed.filter((p) => p.status === 'Active').length;
          const archivedCount = listed.filter((p) => p.status === 'Completed').length;
          const closeManage = () => {
            setPendingRosterAction(null);
            setIsManageRosterOpen(false);
          };
          const rowGrid = 'sm:grid-cols-[136px_minmax(0,1.2fr)_minmax(0,1.3fr)_148px]';
          const q = manageSearchQuery.trim().toLowerCase();
          const filteredInterns = internDirectory
            .map((profile, idx) => ({ profile, idx }))
            .filter(({ profile }) => {
              if (isLegacyOrBelow90EmployeeNo(profile)) return false;
              if (profile.status !== manageStatusTab) return false;
              if (!q) return true;
              const { formattedId } = parseInternApgId(profile);
              return (
                profile.employee_no.toLowerCase().includes(q) ||
                formattedId.toLowerCase().includes(q) ||
                (profile.user_id || '').toLowerCase().includes(q) ||
                getFirstName(profile.full_name).toLowerCase().includes(q) ||
                profile.display_name.toLowerCase().includes(q) ||
                profile.full_name.toLowerCase().includes(q) ||
                profile.role.toLowerCase().includes(q)
              );
            })
            .sort((a, b) => a.profile.full_name.localeCompare(b.profile.full_name));

          return (
            <Dialog
              title="Manage interns"
              description="Who can be added to a day, with their Emp. No., name and role."
              size="wide"
              onClose={closeManage}
              bodyClassName="is-split"
              footerStart={
                <span>
                  <strong>
                    {manageStatusTab === 'Active' ? `${activeCount} active` : `${archivedCount} archived`}
                  </strong>{' '}
                  {(manageStatusTab === 'Active' ? activeCount : archivedCount) === 1 ? 'intern' : 'interns'}
                </span>
              }
              footer={
                <button type="button" className="dpr-btn dpr-btn-outline" onClick={closeManage}>
                  Done
                </button>
              }
            >
              <div className="dpr-box">
                {internDirectory.some((p) => p.source === 'onboard') ? (
                  <>
                    Interns from <strong>APG Onboard</strong> take their Emp. No., full name and role from Onboard:
                    change those there. Other interns&apos; details can be edited below.
                  </>
                ) : (
                  <>Click any field below to edit an intern&apos;s details.</>
                )}{' '}
                Once an intern is <strong>archived</strong>, they can&apos;t be made active again, but all their past
                records stay saved.
              </div>

              {rosterFeedback && (
                <p className="dpr-ok" role="status">
                  <Check aria-hidden />
                  {rosterFeedback}
                </p>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAddInternToRoster(newRosterFullName, newRosterEmpNo, newRosterRole, newRosterYear);
                }}
                className={`grid grid-cols-1 ${rowGrid} items-end gap-2`}
                aria-label="Add an intern"
              >
                <div className="dpr-f">
                  <span className="dpr-f-l">Emp. No.</span>
                  <div className="dpr-in dpr-empno" title="APG-year-number. The number is given for you when left blank.">
                    <span aria-hidden>APG-</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      value={newRosterYear}
                      onChange={(e) => setNewRosterYear(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder={String(todayYear)}
                      aria-label="New intern's year"
                    />
                    <span aria-hidden>-</span>
                    <input
                      type="text"
                      value={newRosterEmpNo}
                      onChange={(e) =>
                        setNewRosterEmpNo(e.target.value.replace(/^APG-\d{1,4}-/i, '').replace(/[^a-zA-Z0-9_-]/g, ''))
                      }
                      placeholder={getNextNumericEmployeeNo(internDirectory)}
                      aria-label="New intern's employee number (given for you when left blank)"
                      className="no"
                    />
                  </div>
                </div>
                <label className="dpr-f">
                  <span className="dpr-f-l">Full name</span>
                  <input
                    type="text"
                    className="dpr-in"
                    value={newRosterFullName}
                    onChange={(e) => setNewRosterFullName(e.target.value)}
                    placeholder="Juan A. Dela Cruz"
                  />
                </label>
                <label className="dpr-f">
                  <span className="dpr-f-l">Role</span>
                  <input
                    type="text"
                    className="dpr-in"
                    value={newRosterRole}
                    onChange={(e) => setNewRosterRole(e.target.value)}
                    placeholder="IT / Marketing Associate"
                  />
                </label>
                <button type="submit" disabled={!newRosterFullName.trim()} className="dpr-btn dpr-btn-primary justify-center">
                  <Plus aria-hidden />
                  Add intern
                </button>
              </form>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <div className="dpr-seg dpr-seg--view shrink-0" role="group" aria-label="Show interns">
                  {(
                    [
                      { key: 'Active', label: 'Active', count: activeCount },
                      { key: 'Completed', label: 'Archived', count: archivedCount },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      aria-pressed={manageStatusTab === tab.key}
                      onClick={() => setManageStatusTab(tab.key)}
                    >
                      {tab.label}
                      <span className="dpr-n">{tab.count}</span>
                    </button>
                  ))}
                </div>
                <div className="dpr-in-search flex-1 min-w-0">
                  <Search aria-hidden />
                  <input
                    type="search"
                    className="dpr-in"
                    value={manageSearchQuery}
                    onChange={(e) => setManageSearchQuery(e.target.value)}
                    placeholder="Search an Emp. No. (APG-2026-104), name or role"
                    aria-label="Search interns"
                  />
                  {manageSearchQuery && (
                    <button
                      type="button"
                      className="dpr-icon-btn"
                      onClick={() => setManageSearchQuery('')}
                      aria-label="Clear the search"
                    >
                      <X aria-hidden />
                    </button>
                  )}
                </div>
              </div>

              <div className="dpr-scroll">
                <div className={`dpr-list-h hidden sm:grid ${rowGrid}`} aria-hidden>
                  <span className="text-center">Emp. No.</span>
                  <span>Full name</span>
                  <span>Role</span>
                  <span className="text-right">{manageStatusTab === 'Active' ? '' : 'Status'}</span>
                </div>

                {filteredInterns.length === 0 ? (
                  <p className="dpr-empty">
                    {q ? `No intern matches “${manageSearchQuery.trim()}”.` : manageStatusTab === 'Active' ? 'No active interns.' : 'No archived interns yet.'}
                  </p>
                ) : (
                  filteredInterns.map(({ profile, idx }) => {
                    const isActive = profile.status === 'Active';
                    // Onboard's interns show their Emp. No., name and role as text: Onboard keeps them.
                    const fromOnboard = profile.source === 'onboard';
                    const lockedTitle = 'From APG Onboard: change it there';
                    const { year: idYear } = parseInternApgId(profile);
                    const canDeleteZeroLogCustom =
                      isActive &&
                      profile.source === 'custom' &&
                      queryTasksByInternHistory(profile.employee_no, profile.display_name).length === 0;

                    return (
                      <div
                        key={`intern-row-${idx}`}
                        className={`dpr-row grid grid-cols-1 ${rowGrid}${isActive ? '' : ' is-archived'}`}
                      >
                        <div
                          className={`dpr-in dpr-in--sm dpr-empno${fromOnboard ? ' is-text' : ''}`}
                          title={`APG-${idYear}-${profile.employee_no}${fromOnboard ? ` (${lockedTitle})` : ''}`}
                        >
                          <span aria-hidden>APG-</span>
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={4}
                            value={idYear}
                            readOnly={fromOnboard}
                            onChange={(e) => handleUpdateInternApgYear(idx, e.target.value)}
                            aria-label={`Emp. No. year for ${profile.full_name}`}
                            placeholder="2026"
                          />
                          <span aria-hidden>-</span>
                          <input
                            type="text"
                            value={profile.employee_no}
                            readOnly={fromOnboard}
                            onChange={(e) => handleUpdateInternProfileField(idx, 'employee_no', e.target.value)}
                            aria-label={`Emp. No. for ${profile.full_name}`}
                            placeholder="No."
                            className={isActive ? 'no' : ''}
                          />
                        </div>
                        <input
                          type="text"
                          className={`dpr-in dpr-in--sm${fromOnboard ? ' is-text' : ''}`}
                          value={profile.full_name}
                          readOnly={fromOnboard}
                          onChange={(e) => handleUpdateInternProfileField(idx, 'full_name', e.target.value)}
                          aria-label={`Full name for ${profile.full_name}`}
                          title={`${fromOnboard ? `${lockedTitle}. ` : ''}Shown on days as ${profile.display_name}`}
                          placeholder="Full name"
                        />
                        <input
                          type="text"
                          className={`dpr-in dpr-in--sm${fromOnboard ? ' is-text' : ''}`}
                          value={profile.role}
                          readOnly={fromOnboard}
                          onChange={(e) => handleUpdateInternProfileField(idx, 'role', e.target.value)}
                          aria-label={`Role for ${profile.full_name}`}
                          title={fromOnboard ? `${profile.role} (${lockedTitle})` : profile.role || 'Role'}
                          placeholder="Role"
                        />
                        <div className="flex items-center justify-end gap-1">
                          {isActive ? (
                            <>
                              <button
                                type="button"
                                className="dpr-btn dpr-btn-outline dpr-btn-sm"
                                onClick={() => setPendingRosterAction({ type: 'complete', profile })}
                                title={`Archive ${profile.full_name}`}
                              >
                                <Archive aria-hidden />
                                Archive
                              </button>
                              {canDeleteZeroLogCustom && (
                                <button
                                  type="button"
                                  className="dpr-icon-btn danger"
                                  onClick={() => setPendingRosterAction({ type: 'delete', profile })}
                                  title={`Delete ${profile.full_name} (no tasks logged)`}
                                  aria-label={`Delete ${profile.full_name}`}
                                >
                                  <Trash2 aria-hidden />
                                </button>
                              )}
                            </>
                          ) : (
                            <span className="dpr-pill" title="An archived intern stays archived">
                              Archived
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {pendingRosterAction && (
                <ConfirmDialog
                  title={
                    pendingRosterAction.type === 'complete'
                      ? `Archive ${pendingRosterAction.profile.full_name}?`
                      : `Delete ${pendingRosterAction.profile.full_name}?`
                  }
                  tone={pendingRosterAction.type === 'delete' ? 'danger' : 'normal'}
                  confirmLabel={pendingRosterAction.type === 'complete' ? 'Archive intern' : 'Delete intern'}
                  onClose={() => setPendingRosterAction(null)}
                  onConfirm={() => {
                    const { type, profile } = pendingRosterAction;
                    if (type === 'complete') {
                      handleArchiveIntern(profile.employee_no || profile.display_name);
                    } else {
                      handleDeleteCustomIntern(profile.employee_no || profile.display_name);
                    }
                    setPendingRosterAction(null);
                  }}
                >
                  {pendingRosterAction.type === 'complete' ? (
                    <p>
                      An archived intern can&apos;t be made active again. All their past days and tasks stay saved.
                    </p>
                  ) : (
                    <p>
                      This intern has <strong>no tasks logged</strong>, so they&apos;re removed from the list for good.
                    </p>
                  )}
                </ConfirmDialog>
              )}
            </Dialog>
          );
        })()}
    </div>
  );
}

export { DailyProgressApp as App };
export default DailyProgressApp;
