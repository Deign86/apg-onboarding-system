import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Plus,
  Download,
  FileText,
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
import { TaskTable, PersonTaskGroup } from './components/TaskTable';
import { WeeklySchoolReportModal } from './components/WeeklySchoolReport';
import { InternTurnoverView } from './components/InternTurnoverView';
import dailyLogo from './daily.png';
import {
  batchDeleteTaskRows,
  batchUpsertTaskRows,
  deleteTaskRow,
  getAvailableTaskYears,
  incrementTaskCountAtomic,
  loadInternDirectory,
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

  const [isSchoolReportOpen, setIsSchoolReportOpen] = useState<boolean>(false);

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
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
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

  const [internDirectory, setInternDirectory] = useState<InternProfile[]>(() => {
    return loadInternDirectory().filter((p) => {
      if (isLegacyOrBelow90EmployeeNo(p)) return false;
      const up = p.display_name.trim().toUpperCase();
      return up !== "MA'AM JEAN" && up !== 'MAAM JEAN' && up !== 'CRIS' && up !== 'GROUP TASK';
    });
  });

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
            return { ...t, assignedPerson: matched.display_name.trim().toUpperCase() };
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

  const isAnyModalOpen =
    isSchoolReportOpen ||
    isTurnoverViewOpen ||
    isExportOpen ||
    isManageRosterOpen ||
    pendingRosterAction !== null;

  useEffect(() => {
    if (!isAnyModalOpen) {
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
      return;
    }
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
    };
  }, [isAnyModalOpen]);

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
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsDownloadCalendarOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isDownloadCalendarOpen]);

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

  const visibleTasks = useMemo(() => {
    return tasks
      .filter((t) => t.year === selectedYear && t.month === selectedMonth)
      .filter((t) => (selectedDay === 'all' ? true : t.day === selectedDay))
      .filter((t) => {
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase();
        return (
          t.assignedPerson.toLowerCase().includes(q) ||
          t.task.toLowerCase().includes(q) ||
          t.time.toLowerCase().includes(q) ||
          t.details?.some((d) => d.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        if (a.day !== b.day) return a.day - b.day;
        return a.assignedPerson.localeCompare(b.assignedPerson);
      });
  }, [tasks, selectedYear, selectedMonth, selectedDay, searchQuery]);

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
      topListerLabel: topListers.length > 0 ? `${topListers.join(', ')} (${maxListings})` : '—',
      topInquirerLabel: topInquirers.length > 0 ? `${topInquirers.join(', ')} (${maxInquiries})` : '—',
    };
  }, [tasks, selectedYear, selectedMonth]);

  interface PersonTaskGroup {
    groupKey: string;
    year: number;
    month: number;
    day: number;
    person: string;
    tasks: TaskRecord[];
  }

  const groupedTasks = useMemo<PersonTaskGroup[]>(() => {
    const groupsMap = new Map<string, PersonTaskGroup>();

    visibleTasks.forEach((task) => {
      const normalizedName = task.assignedPerson.trim().toUpperCase();
      const key = `${task.year}-${task.month}-${task.day}-${normalizedName}`;
      if (!groupsMap.has(key)) {
        groupsMap.set(key, {
          groupKey: key,
          year: task.year,
          month: task.month,
          day: task.day,
          person: normalizedName,
          tasks: [],
        });
      }
      groupsMap.get(key)!.tasks.push(task);
    });

    const groups = Array.from(groupsMap.values());
    groups.forEach((g) => {
      const score = (task: TaskRecord) => {
        const lower = task.task.toLowerCase();
        if (lower.includes('look for') && (lower.includes('listing') || lower.includes('inquir'))) return 3;
        if ((task.listingsCount || 0) > 0 || (task.inquiriesCount || 0) > 0) return 2;
        if (lower.includes('listing') || lower.includes('inquir')) return 1;
        return 0;
      };
      g.tasks.sort((a, b) => score(b) - score(a));
    });

    return groups;
  }, [visibleTasks]);

  const isListingRow = useCallback((t: TaskRecord, group: PersonTaskGroup) => {
    return group.tasks[0]?.id === t.id;
  }, []);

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
    if (!current) return;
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
        prev.map((p, idx) => (idx === targetIndex ? { ...p, status: nextStatus } : p))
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
          ? { ...p, status: 'Completed' }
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

  /** One task row off the day's list (TaskTable asks first when work was logged on it). */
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

  return (
    <div
      className={`apg-dpr-root min-h-screen bg-[#0B0B0C] text-zinc-100 font-sans antialiased flex flex-col relative overflow-x-hidden ${className}`.trim()}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden z-0"
      >
        <div className="absolute -top-40 -left-32 w-[620px] h-[620px] rounded-full bg-[radial-gradient(circle,rgba(229,184,92,0.12)_0%,rgba(229,184,92,0.03)_50%,transparent_72%)] blur-3xl" />
        <div className="absolute top-1/3 right-[-120px] w-[560px] h-[560px] rounded-full bg-[radial-gradient(circle,rgba(229,184,92,0.10)_0%,transparent_70%)] blur-3xl" />
      </div>

      <header className="relative z-20 bg-[#141416] border-b border-[#383A44] shadow-[0_8px_28px_rgba(0,0,0,0.45)]">
        <div className="h-[3px] w-full bg-gradient-to-r from-[#8F6B13] via-[#E5B85C] to-[#8F6B13]" />

        <div className="border-b border-[#32343E] bg-[#111214]">
          <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2.5 sm:py-3 flex items-center">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-[9px] sm:rounded-[10px] overflow-hidden ring-1 ring-[#E5B85C]/65 shadow-[0_2px_12px_rgba(229,184,92,0.22)] shrink-0 bg-[#1A1B1E] flex items-center justify-center">
                <img
                  src={dailyLogo}
                  alt="APG Daily Progress Report Logo"
                  className="w-full h-full object-cover"
                />
              </div>
              <h1 className="font-tech text-[13px] sm:text-[17px] font-bold tracking-[0.08em] uppercase leading-tight min-w-0 flex items-center gap-1.5 sm:gap-2 truncate">
                <span className="text-[#E5B85C]">APG</span>
                <span className="text-white">DAILY PROGRESS REPORT</span>
              </h1>
            </div>
          </div>
        </div>

        <div className="bg-[#141416]">
          <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2.5 flex flex-col lg:flex-row lg:flex-nowrap items-stretch lg:items-center justify-between gap-2.5 lg:gap-3">
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 sm:gap-2.5 text-xs min-w-0">
              <label className="inline-flex items-center gap-1.5 bg-[#1B1C20] border border-[#E5B85C]/40 hover:border-[#E5B85C] focus-within:ring-2 focus-within:ring-[#E5B85C]/25 rounded-full px-3 py-1.5 cursor-pointer shadow-2xs transition-colors shrink-0">
                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 shrink-0">
                  Year:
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
                  className="bg-transparent font-mono font-bold text-zinc-100 cursor-pointer focus:outline-hidden pr-1"
                >
                  {availableYears.map((yr) => (
                    <option key={yr} value={yr} className="bg-[#141416] text-zinc-100">
                      {yr}
                    </option>
                  ))}
                </select>
              </label>

              <div ref={calendarPopoverRef} className="relative flex-1 sm:flex-initial min-w-0">
                <button
                  type="button"
                  onClick={() => setIsCalendarOpen((prev) => !prev)}
                  aria-expanded={isCalendarOpen}
                  aria-label="Open calendar date picker"
                  className={`w-full sm:w-auto inline-flex items-center justify-between gap-2 bg-[#1B1C20] border rounded-full px-3.5 py-1.5 cursor-pointer shadow-2xs transition-all ${
                    isCalendarOpen
                      ? 'border-[#E5B85C] ring-2 ring-[#E5B85C]/25'
                      : 'border-[#E5B85C]/40 hover:border-[#E5B85C]'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <Calendar className="w-3.5 h-3.5 text-[#E5B85C] shrink-0" />
                    <span className="font-display font-bold text-zinc-100 truncate">
                      {selectedDay === 'all' ? (
                        <>
                          {MONTH_NAMES[selectedMonth - 1]}{' '}
                          <span className="text-[#E5B85C]">— All Days</span>
                        </>
                      ) : (
                        <>
                          {MONTH_NAMES[selectedMonth - 1]} {selectedDay}{' '}
                          <span className="text-[#E5B85C]">
                            ({calendarDays.find((c) => c.day === selectedDay)?.dayFullName || ''})
                          </span>
                        </>
                      )}
                    </span>
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-zinc-400 shrink-0 transition-transform duration-150 ${
                      isCalendarOpen ? 'rotate-180 text-[#E5B85C]' : ''
                    }`}
                  />
                </button>

                {isCalendarOpen && (
                  <div className="absolute left-0 top-full mt-2 z-50 w-[310px] sm:w-[332px] max-w-[calc(100vw-1.5rem)] rounded-2xl bg-[#141416] border border-[#E5B85C]/45 shadow-[0_18px_48px_rgba(0,0,0,0.65)] p-3.5 text-xs text-zinc-100">
                    <div className="flex items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-[#2A2B30]">
                      <button
                        type="button"
                        onClick={() => {
                          let nextMonth = selectedMonth - 1;
                          let nextYear = selectedYear;
                          if (nextMonth < 1) {
                            if (selectedYear > 2025) {
                              nextMonth = 12;
                              nextYear = selectedYear - 1;
                              setSelectedYear(nextYear);
                            } else {
                              nextMonth = 1;
                            }
                          }
                          setSelectedMonth(nextMonth);
                          if (selectedDay !== 'all') {
                            const maxD = new Date(nextYear, nextMonth, 0).getDate();
                            if (selectedDay > maxD) {
                              setSelectedDay(maxD);
                              setEntryDay(maxD);
                            }
                          }
                        }}
                        className="p-1.5 rounded-lg hover:bg-[#232429] text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer"
                        aria-label="Previous month"
                        title="Previous month"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>

                      <div className="flex items-center gap-1.5 font-tech font-bold text-xs uppercase tracking-wider text-zinc-100">
                        <span>{MONTH_NAMES[selectedMonth - 1]}</span>
                        <span className="text-[#E5B85C] font-mono">{selectedYear}</span>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          let nextMonth = selectedMonth + 1;
                          let nextYear = selectedYear;
                          if (nextMonth > 12) {
                            nextMonth = 1;
                            nextYear = selectedYear + 1;
                            setSelectedYear(nextYear);
                          }
                          setSelectedMonth(nextMonth);
                          if (selectedDay !== 'all') {
                            const maxD = new Date(nextYear, nextMonth, 0).getDate();
                            if (selectedDay > maxD) {
                              setSelectedDay(maxD);
                              setEntryDay(maxD);
                            }
                          }
                        }}
                        className="p-1.5 rounded-lg hover:bg-[#232429] text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer"
                        aria-label="Next month"
                        title="Next month"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-7 gap-1 mb-1.5 text-center">
                      {WEEKDAY_NAMES_SHORT.map((dayLbl, idx) => {
                        const isWknd = idx === 0 || idx === 6;
                        return (
                          <div
                            key={dayLbl}
                            className={`text-[10px] font-bold uppercase tracking-wider py-0.5 ${
                              isWknd ? 'text-zinc-600' : 'text-zinc-400'
                            }`}
                          >
                            {dayLbl}
                          </div>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-7 gap-1">
                      {Array.from({
                        length: new Date(selectedYear, selectedMonth - 1, 1).getDay(),
                      }).map((_, idx) => (
                        <div key={`cal-empty-${idx}`} className="h-8" />
                      ))}

                      {calendarDays.map((item) => {
                        const isRealToday =
                          selectedYear === todayYear &&
                          selectedMonth === todayMonth &&
                          item.day === todayDay;
                        const isSelected = selectedDay === item.day;
                        const hasLogs = item.taskCount > 0;
                        return (
                          <button
                            key={item.day}
                            type="button"
                            onClick={() => {
                              setSelectedDay(item.day);
                              setEntryDay(item.day);
                              setIsCalendarOpen(false);
                            }}
                            title={
                              isRealToday
                                ? `Today · ${MONTH_NAMES[selectedMonth - 1]} ${item.day}, ${selectedYear} (${item.dayFullName})${
                                    hasLogs
                                      ? ` · ${item.taskCount} task${item.taskCount === 1 ? '' : 's'} logged`
                                      : ''
                                  }`
                                : hasLogs
                                ? `${MONTH_NAMES[selectedMonth - 1]} ${item.day}, ${selectedYear} (${item.dayFullName}) · ${item.taskCount} task${item.taskCount === 1 ? '' : 's'} logged`
                                : `${MONTH_NAMES[selectedMonth - 1]} ${item.day}, ${selectedYear} (${item.dayFullName})`
                            }
                            className={`relative h-8 rounded-lg text-[11px] font-mono flex items-center justify-center transition-all cursor-pointer ${
                              isRealToday
                                ? `bg-gradient-to-b from-[#E5B85C] via-[#CCA43B] to-[#B5891C] text-zinc-950 font-bold shadow-xs ${
                                    isSelected
                                      ? 'ring-2 ring-white'
                                      : 'ring-1 ring-[#E5B85C]/50 hover:brightness-105'
                                  }`
                                : isSelected
                                ? `${
                                    hasLogs
                                      ? 'bg-[#E5B85C]/25 text-[#F5DC86]'
                                      : 'bg-[#232429] text-white'
                                  } font-bold ring-2 ring-[#E5B85C] border border-[#E5B85C]`
                                : hasLogs
                                ? 'bg-[#E5B85C]/15 hover:bg-[#E5B85C]/25 text-[#F5DC86] font-semibold border border-[#E5B85C]/40'
                                : item.isWeekend
                                ? 'text-zinc-600 hover:bg-[#1E1F24]'
                                : 'text-zinc-300 hover:bg-[#232429] hover:text-white'
                            }`}
                          >
                            <span className="leading-none">{item.day}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="mt-2.5 pt-2 border-t border-[#2A2B30] flex flex-wrap items-center justify-between gap-2 text-[10px] text-zinc-400">
                      <div className="flex items-center gap-3">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-[4px] bg-gradient-to-b from-[#E5B85C] to-[#B5891C] border border-[#E5B85C]/50 inline-block shrink-0" />
                          <span className="font-semibold text-zinc-200">Today</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-[4px] bg-[#E5B85C]/20 border border-[#E5B85C]/50 inline-block shrink-0" />
                          <span>Dates with logged tasks</span>
                        </span>
                      </div>
                    </div>

                    <div className="mt-2.5 pt-2.5 border-t border-[#2A2B30] flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDay('all');
                          setIsCalendarOpen(false);
                        }}
                        className={`flex-1 py-1.5 px-3 rounded-xl font-display font-bold text-[11px] transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                          selectedDay === 'all'
                            ? 'bg-[#E5B85C] text-zinc-950 border border-[#E5B85C] shadow-xs'
                            : 'bg-[#1B1C20] hover:bg-[#25262C] text-[#E5B85C] border border-[#E5B85C]/40'
                        }`}
                      >
                        <Calendar className="w-3.5 h-3.5 shrink-0" />
                        <span>All Days (Whole Month)</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const now = new Date();
                          setRealTimeNow(now);
                          const yr = now.getFullYear();
                          const mo = now.getMonth() + 1;
                          const dy = now.getDate();
                          setSelectedYear(yr);
                          setSelectedMonth(mo);
                          setSelectedDay(dy);
                          setEntryDay(dy);
                          setIsCalendarOpen(false);
                        }}
                        className={`py-1.5 px-3 rounded-xl font-bold text-[11px] border transition-colors cursor-pointer shrink-0 ${
                          selectedYear === todayYear &&
                          selectedMonth === todayMonth &&
                          selectedDay === todayDay
                            ? 'bg-gradient-to-b from-[#E5B85C] to-[#B5891C] text-zinc-950 border-[#E5B85C]/50 shadow-2xs'
                            : 'bg-[#1B1C20] hover:bg-[#25262C] text-zinc-200 border-[#2A2B30]'
                        }`}
                        title="Jump to today's real-time date"
                      >
                        Today
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={openDownloadModal}
                className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-1.5 text-[11px] sm:text-xs font-bold bg-gradient-to-b from-[#E5B85C] via-[#CCA43B] to-[#B5891C] hover:brightness-105 text-zinc-950 rounded-full transition-all duration-150 shadow-[0_3px_12px_rgba(229,184,92,0.25)] ring-1 ring-[#E5B85C]/40 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-zinc-950 stroke-[2.25] shrink-0" />
                <span>Download Report</span>
              </button>

              <button
                type="button"
                onClick={() => setIsSchoolReportOpen(true)}
                className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-1.5 text-[11px] sm:text-xs font-bold bg-[#1B1C20] hover:bg-[#25262C] text-[#E5B85C] border border-[#E5B85C]/45 rounded-full transition-all duration-150 shadow-xs whitespace-nowrap shrink-0 cursor-pointer"
                title="Open Weekly School Report pop-up per intern (Word & PDF)"
              >
                <GraduationCap className="w-3.5 h-3.5 text-[#E5B85C] shrink-0" />
                <span>Weekly School Report</span>
              </button>

              <button
                type="button"
                onClick={() => setIsTurnoverViewOpen(true)}
                className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-1.5 text-[11px] sm:text-xs font-bold bg-[#1B1C20] hover:bg-[#25262C] text-[#E5B85C] border border-[#E5B85C]/45 rounded-full transition-all duration-150 shadow-xs whitespace-nowrap shrink-0 cursor-pointer"
                title="Compile, edit, and export formal intern handover turnover documents"
              >
                <ClipboardCheck className="w-3.5 h-3.5 text-[#E5B85C] shrink-0" />
                <span>Intern Turnover</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="relative z-10 flex-1 max-w-7xl w-full mx-auto px-3 py-2.5 sm:px-6 sm:py-3.5 space-y-2.5 sm:space-y-3">
        <div className="grid grid-cols-2 lg:grid-cols-12 items-stretch gap-2.5 sm:gap-3 text-xs">
          <div className="col-span-1 lg:col-span-3 rounded-[14px] border border-[#E5B85C]/55 bg-[#1B1C20] p-[2px] shadow-[0_8px_24px_rgba(0,0,0,0.45)] flex">
            <div className="flex-1 rounded-[12px] bg-[#141416] border border-[#32343E] px-3 py-2 sm:px-3.5 sm:py-2 flex flex-col justify-between gap-1.5 min-w-0">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="w-1.5 h-3.5 rounded-full bg-gradient-to-b from-[#E5B85C] to-[#A67B13] shrink-0" />
                    <span className="font-tech text-[10px] sm:text-[11px] uppercase tracking-wider font-bold text-zinc-100 truncate">
                      Total Listings
                    </span>
                  </div>
                  <span className="text-[10px] sm:text-[11px] text-zinc-400 block pl-3 truncate leading-tight">
                    {MONTH_NAMES[selectedMonth - 1]} {selectedYear}
                  </span>
                </div>
                <div className="min-w-[38px] h-[32px] sm:min-w-[46px] sm:h-[36px] px-2 sm:px-2.5 rounded-lg sm:rounded-xl bg-[#1B1C20] border border-[#E5B85C]/60 flex items-center justify-center shrink-0">
                  <span className="text-base sm:text-xl font-display font-bold tabular-nums text-[#E5B85C] leading-none">
                    {monthStats.listings}
                  </span>
                </div>
              </div>
              <div className="pt-1.5 border-t border-[#383A44] flex items-center min-w-0">
                <span
                  className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 block pl-3 truncate leading-none"
                  title={`Top Lister (${MONTH_NAMES[selectedMonth - 1]} ${selectedYear}): ${monthStats.topListerLabel}`}
                >
                  TOP LISTER: <strong className="font-bold text-[#E5B85C]">{monthStats.topListerLabel}</strong>
                </span>
              </div>
            </div>
          </div>

          <div className="col-span-1 lg:col-span-3 rounded-[14px] border border-[#E5B85C]/55 bg-[#1B1C20] p-[2px] shadow-[0_8px_24px_rgba(0,0,0,0.45)] flex">
            <div className="flex-1 rounded-[12px] bg-[#141416] border border-[#32343E] px-3 py-2 sm:px-3.5 sm:py-2 flex flex-col justify-between gap-1.5 min-w-0">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="w-1.5 h-3.5 rounded-full bg-gradient-to-b from-[#E5B85C] to-[#A67B13] shrink-0" />
                    <span className="font-tech text-[10px] sm:text-[11px] uppercase tracking-wider font-bold text-zinc-100 truncate">
                      Total Inquiries
                    </span>
                  </div>
                  <span className="text-[10px] sm:text-[11px] text-zinc-400 block pl-3 truncate leading-tight">
                    {MONTH_NAMES[selectedMonth - 1]} {selectedYear}
                  </span>
                </div>
                <div className="min-w-[38px] h-[32px] sm:min-w-[46px] sm:h-[36px] px-2 sm:px-2.5 rounded-lg sm:rounded-xl bg-[#1B1C20] border border-[#E5B85C]/60 flex items-center justify-center shrink-0">
                  <span className="text-base sm:text-xl font-display font-bold tabular-nums text-[#E5B85C] leading-none">
                    {monthStats.inquiries}
                  </span>
                </div>
              </div>
              <div className="pt-1.5 border-t border-[#383A44] flex items-center min-w-0">
                <span
                  className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 block pl-3 truncate leading-none"
                  title={`Top Inquirer (${MONTH_NAMES[selectedMonth - 1]} ${selectedYear}): ${monthStats.topInquirerLabel}`}
                >
                  TOP INQUIRER: <strong className="font-bold text-[#E5B85C]">{monthStats.topInquirerLabel}</strong>
                </span>
              </div>
            </div>
          </div>

          <div className="col-span-2 lg:col-span-6 rounded-[14px] border border-[#E5B85C]/55 bg-[#1B1C20] p-[2px] shadow-[0_8px_24px_rgba(0,0,0,0.45)] flex">
            <div className="flex-1 rounded-[12px] bg-[#141416] border border-[#32343E] px-3 sm:px-3.5 py-2 flex flex-col justify-between gap-1.5 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="font-tech font-bold text-zinc-100 uppercase flex items-center gap-1.5 text-[10px] sm:text-[11px] tracking-wider">
                  <Users className="w-3.5 h-3.5 text-[#E5B85C] shrink-0" />
                  <span>Add Intern (Present in Office)</span>
                </span>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsManageRosterOpen(true)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[10px] sm:text-[11px] font-semibold bg-[#1B1C20] hover:bg-[#25262C] text-[#E5B85C] border border-[#E5B85C]/55 rounded-full transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer"
                    title="Manage intern directory (add new interns or archive former interns)"
                  >
                    <UserPlus className="w-3 h-3 text-[#E5B85C]" />
                    <span>Manage Interns ({internRoster.length})</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5">
                <form onSubmit={handleAddPersonSubmit} className="flex-1 flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5">
                  <div ref={internPickerRef} className="relative flex-1 min-w-0">
                    <div className="relative flex items-center">
                      <input
                        type="text"
                        autoCapitalize="characters"
                        disabled={selectedDay === 'all'}
                        value={selectedDay === 'all' ? '' : newPersonName}
                        onFocus={() => {
                          if (selectedDay !== 'all') setIsInternPickerOpen(true);
                        }}
                        onClick={() => {
                          if (selectedDay !== 'all') setIsInternPickerOpen(true);
                        }}
                        onChange={(e) => {
                          setNewPersonName(e.target.value.toUpperCase());
                          setIsInternPickerOpen(true);
                        }}
                        placeholder={
                          selectedDay === 'all'
                            ? 'Select a specific date above to add interns'
                            : selectedInternsToAdd.length > 0
                            ? `${selectedInternsToAdd.length} intern${selectedInternsToAdd.length > 1 ? 's' : ''} selected (search or click Add)`
                            : 'Select interns or type name...'
                        }
                        className={`w-full text-xs uppercase font-medium pl-3.5 py-1.5 rounded-full border border-[#3E404C] hover:border-[#E5B85C]/55 bg-[#1B1C20] focus:bg-[#1F2025] text-zinc-100 placeholder:normal-case placeholder:text-zinc-500 focus:outline-hidden focus:border-[#E5B85C] focus:ring-2 focus:ring-[#E5B85C]/20 transition-colors disabled:bg-[#18191C] disabled:text-zinc-600 disabled:cursor-not-allowed ${
                          selectedInternsToAdd.length > 0 ? 'pr-24' : 'pr-8'
                        }`}
                      />

                      <div className="absolute right-2 flex items-center gap-1">
                        {selectedDay !== 'all' && selectedInternsToAdd.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setSelectedInternsToAdd([])}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#E5B85C]/20 border border-[#E5B85C]/45 text-[#E5B85C] text-[10px] font-bold hover:bg-[#E5B85C]/30 transition-colors cursor-pointer"
                            title="Clear selected interns"
                          >
                            <span>{selectedInternsToAdd.length}</span>
                            <X className="w-2.5 h-2.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={selectedDay === 'all'}
                          onClick={() => setIsInternPickerOpen((prev) => !prev)}
                          className="p-1 text-zinc-400 hover:text-[#E5B85C] disabled:opacity-40 disabled:cursor-not-allowed rounded-full transition-colors cursor-pointer"
                          title={
                            selectedDay === 'all'
                              ? 'Select a specific date in the header first'
                              : 'Select interns from active directory'
                          }
                          aria-label="Toggle intern checklist"
                        >
                          <ChevronDown
                            className={`w-3.5 h-3.5 transition-transform duration-150 ${
                              isInternPickerOpen ? 'rotate-180 text-[#E5B85C]' : ''
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    {isInternPickerOpen && selectedDay !== 'all' && (
                      <div className="absolute left-0 right-0 top-full mt-2 z-40 w-full rounded-2xl border border-[#E5B85C]/45 bg-[#141416] shadow-[0_18px_46px_rgba(0,0,0,0.68)] overflow-hidden">
                        <div className="px-3 py-2 bg-[#1A1B1F] border-b border-[#2A2B30] flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-semibold text-zinc-300 truncate">
                            Active Interns ({selectableRosterInterns.length} available)
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={
                                selectableRosterInterns.length === 0 ||
                                selectedInternsToAdd.length === selectableRosterInterns.length
                              }
                              onClick={() =>
                                setSelectedInternsToAdd(
                                  selectableRosterInterns.map((n) => n.trim().toUpperCase())
                                )
                              }
                              className="font-bold text-[#E5B85C] hover:text-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                            >
                              Select All
                            </button>
                            <span className="text-zinc-600">|</span>
                            <button
                              type="button"
                              disabled={selectedInternsToAdd.length === 0}
                              onClick={() => setSelectedInternsToAdd([])}
                              className="font-semibold text-zinc-400 hover:text-zinc-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                            >
                              Clear
                            </button>
                          </div>
                        </div>

                        <div className="max-h-56 overflow-y-auto p-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          {filteredRosterForPicker.length > 0 ? (
                            filteredRosterForPicker.map((name) => {
                              const clean = name.trim().toUpperCase();
                              const isAlreadyPresent = presentOnTargetDaySet.has(clean);
                              const isChecked = selectedInternsToAdd.includes(clean);

                              if (isAlreadyPresent) {
                                return (
                                  <div
                                    key={clean}
                                    aria-disabled="true"
                                    title={`${clean} is already added to this day's list`}
                                    className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#232429] bg-[#18191D] text-zinc-600 text-left text-[11px] cursor-not-allowed select-none"
                                  >
                                    <span className="flex items-center gap-1.5 min-w-0">
                                      <span className="w-3.5 h-3.5 rounded flex items-center justify-center shrink-0 border bg-[#232429] border-[#2E3036] text-zinc-500">
                                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                                      </span>
                                      <span className="truncate font-medium">{clean}</span>
                                    </span>
                                  </div>
                                );
                              }

                              return (
                                <button
                                  key={clean}
                                  type="button"
                                  onClick={() => toggleInternSelection(clean)}
                                  className={`flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg border text-left text-[11px] transition-all cursor-pointer ${
                                    isChecked
                                      ? 'border-[#E5B85C] bg-[#E5B85C]/15 text-[#F5DC86] font-bold shadow-2xs'
                                      : 'border-[#2A2B30] bg-[#1B1C20] hover:border-[#E5B85C]/50 hover:bg-[#222329] text-zinc-200 font-medium'
                                  }`}
                                >
                                  <span className="flex items-center gap-1.5 min-w-0">
                                    <span
                                      className={`w-3.5 h-3.5 rounded flex items-center justify-center shrink-0 border transition-colors ${
                                        isChecked
                                          ? 'bg-[#E5B85C] border-[#E5B85C] text-zinc-950'
                                          : 'bg-[#141416] border-zinc-600'
                                      }`}
                                    >
                                      {isChecked && (
                                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                                      )}
                                    </span>
                                    <span className="truncate">{clean}</span>
                                  </span>
                                </button>
                              );
                            })
                          ) : (
                            <div className="col-span-2 py-3 text-center text-[11px] text-zinc-400">
                              No matching intern in active directory.
                              {newPersonName.trim() && (
                                <button
                                  type="button"
                                  onClick={() => handleAddPersons([newPersonName])}
                                  className="mt-1.5 mx-auto flex items-center gap-1 px-3 py-1 rounded-full bg-[#E5B85C]/15 hover:bg-[#E5B85C]/25 text-[#E5B85C] border border-[#E5B85C]/45 font-bold cursor-pointer"
                                >
                                  <Plus className="w-3 h-3" />
                                  <span>Add &ldquo;{newPersonName.trim().toUpperCase()}&rdquo;</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={
                      selectedDay === 'all' ||
                      (selectedInternsToAdd.length === 0 && !newPersonName.trim())
                    }
                    className="px-3.5 py-1.5 text-xs font-bold rounded-full transition-all duration-150 shrink-0 flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer bg-gradient-to-b from-[#E5B85C] via-[#CCA43B] to-[#B5891C] hover:brightness-105 text-zinc-950 shadow-[0_3px_12px_rgba(229,184,92,0.25)] disabled:bg-none disabled:bg-[#232429] disabled:text-zinc-500 disabled:shadow-none disabled:cursor-not-allowed"
                  >
                    <Plus className="w-3.5 h-3.5 stroke-[2.25]" />
                    <span>
                      {selectedInternsToAdd.length > 0
                        ? `Add ${selectedInternsToAdd.length} to Today's List`
                        : "Add to Today's List"}
                    </span>
                  </button>
                </form>
              </div>
            </div>
          </div>
        </div>

        <section className="rounded-[18px] border border-[#E5B85C]/55 bg-[#1B1C20] p-[3px] shadow-[0_12px_36px_rgba(0,0,0,0.5)]">
          <div className="rounded-[14px] bg-[#141416] border border-[#32343E] overflow-hidden">
            <div className="px-3.5 sm:px-4 py-2 bg-[#141416] border-b border-[#383A44] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-zinc-300">
                <span className="text-xs font-medium text-zinc-400">Viewing:</span>
                <span className="font-display font-bold text-[#E5B85C] bg-[#1B1C20] border border-[#E5B85C]/55 px-2.5 py-0.5 rounded-lg text-[11px] sm:text-xs">
                  {MONTH_NAMES[selectedMonth - 1]}{' '}
                  {selectedDay !== 'all'
                    ? `${selectedDay}, ${selectedYear} (${
                        calendarDays.find((c) => c.day === selectedDay)?.dayFullName || ''
                      })`
                    : `${selectedYear} · All Days`}
                </span>
              </div>

              <div className="relative w-full sm:w-64 md:w-72 sm:ml-auto">
                <Search className="w-3.5 h-3.5 text-[#E5B85C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search name or task..."
                  className="w-full text-xs pl-8 pr-7 py-1 rounded-full border border-[#3E404C] hover:border-[#E5B85C]/55 bg-[#1B1C20] text-zinc-100 placeholder:text-zinc-500 focus:outline-hidden focus:border-[#E5B85C] focus:ring-2 focus:ring-[#E5B85C]/20 transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                    title="Clear search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <TaskTable
              groupedTasks={groupedTasks}
              visibleTasks={visibleTasks}
              selectedDay={selectedDay}
              selectedMonth={selectedMonth}
              selectedYear={selectedYear}
              editingId={editingId}
              editingText={editingText}
              setEditingId={setEditingId}
              setEditingText={setEditingText}
              handleSaveInlineEdit={handleSaveInlineEdit}
              handleAddDetailBullet={handleAddDetailBullet}
              handleRemoveDetailBullet={handleRemoveDetailBullet}
              handleToggleDetailItem={handleToggleDetailItem}
              handleEditDetailItem={handleEditDetailItem}
              handleUpdateDetails={handleUpdateDetails}
              handleUpdateTime={handleUpdateTime}
              handleAdjustCount={handleAdjustCount}
              handleSetCount={handleSetCount}
              handleUpdateStatus={handleUpdateStatus}
              handleRemovePersonFromDay={handleRemovePersonFromDay}
              handleRemoveTask={handleRemoveTask}
              hasPersonLoggedWork={hasPersonLoggedWork}
              handleUpdatePersonName={handleUpdatePersonName}
              handleAddTaskForPerson={handleAddTaskForPerson}
              newTaskInputs={newTaskInputs}
              setNewTaskInputs={setNewTaskInputs}
              isListingRow={isListingRow}
            />
          </div>
        </section>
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
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm overscroll-contain flex items-center justify-center p-2.5 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setIsDownloadCalendarOpen(false);
              setIsExportOpen(false);
            }
          }}
        >
          <div className="rounded-[18px] border border-[#E5B85C]/45 bg-[#1B1C20] p-[3px] shadow-[0_24px_64px_rgba(0,0,0,0.75)] max-w-lg w-full text-zinc-100">
            <div className="bg-[#141416] rounded-[14px] flex flex-col">
              <div className="rounded-t-[14px] overflow-hidden shrink-0">
                <div className="h-[3px] w-full bg-gradient-to-r from-[#8A640D] via-[#E5B85C] to-[#8A640D]" />
                <div className="px-4 sm:px-5 py-3 sm:py-3.5 bg-[#0F1013] border-b border-[#E5B85C]/45 flex items-center justify-between">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#F7E192] to-[#C29720] text-zinc-950 flex items-center justify-center shrink-0">
                      <Download className="w-3.5 h-3.5 stroke-[2.25]" />
                    </div>
                    <span className="font-tech font-bold text-xs tracking-wider text-[#E5B85C] uppercase truncate">
                      Download Progress Report
                    </span>
                  </div>
                  <button
                    onClick={() => {
                      setIsDownloadCalendarOpen(false);
                      setIsExportOpen(false);
                    }}
                    className="text-zinc-400 hover:text-white cursor-pointer transition-colors shrink-0 ml-2"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="p-4 sm:p-5 space-y-3.5 text-xs">
                <div className="space-y-1.5">
                  <label className="block font-tech text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                    Select Report Coverage
                  </label>
                  <div className="grid grid-cols-3 gap-1.5 bg-[#1B1C20] border border-[#2A2B30] p-1 rounded-xl">
                    {(
                      [
                        { key: 'daily', label: 'Selected Day' },
                        { key: 'weekly', label: 'Weekly' },
                        { key: 'monthly', label: 'Monthly' },
                      ] as const
                    ).map((opt) => {
                      const active = downloadScope === opt.key;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => {
                            setDownloadScope(opt.key);
                            setIsDownloadCalendarOpen(false);
                            setDownloadFeedback(null);
                          }}
                          className={`py-2 px-1.5 sm:px-3 rounded-lg font-bold text-[11px] sm:text-xs transition-all cursor-pointer ${
                            active
                              ? 'bg-[#E5B85C] text-zinc-950 shadow-xs'
                              : 'text-zinc-400 hover:text-zinc-100 hover:bg-[#232429]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-12 gap-2.5">
                  <div className="col-span-4 bg-[#1B1C20] border border-[#2A2B30] rounded-xl px-3 py-2 flex flex-col justify-between gap-1">
                    <span className="font-tech text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                      Year
                    </span>
                    <select
                      aria-label="Download report year"
                      value={downloadYear}
                      onChange={(e) =>
                        handleDownloadPeriodChange(Number(e.target.value), downloadMonth)
                      }
                      className="w-full bg-[#141416] border border-[#2A2B30] hover:border-[#E5B85C] rounded-lg px-2 py-1.5 font-mono font-bold text-zinc-100 text-xs cursor-pointer focus:outline-hidden focus:border-[#E5B85C]"
                    >
                      {availableYears.map((yr) => (
                        <option key={yr} value={yr} className="bg-[#141416] text-zinc-100">
                          {yr}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div
                    ref={downloadCalendarRef}
                    className="col-span-8 relative bg-[#1B1C20] border border-[#2A2B30] rounded-xl px-3 py-2 flex flex-col justify-between gap-1"
                  >
                    <span className="font-tech text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                      {downloadScope === 'daily'
                        ? 'Date (Mon–Fri)'
                        : downloadScope === 'weekly'
                        ? 'Office Week (Mon–Fri)'
                        : 'Month'}
                    </span>

                    {(downloadScope === 'daily' || downloadScope === 'weekly') &&
                      (() => {
                        const safeWeekIdx = Math.min(
                          downloadWeekIdx,
                          Math.max(0, downloadCalendarWeeks.length - 1)
                        );
                        const activeWeek = downloadCalendarWeeks[safeWeekIdx];
                        const buttonLabel =
                          downloadScope === 'daily'
                            ? `${MONTH_NAMES[downloadMonth - 1]} ${downloadDay}, ${downloadYear} (${
                                WEEKDAY_NAMES_FULL[
                                  new Date(downloadYear, downloadMonth - 1, downloadDay).getDay()
                                ]
                              })`
                            : activeWeek?.shortButtonLabel ||
                              `${MONTH_NAMES[downloadMonth - 1].slice(0, 3)} ${downloadYear}`;

                        return (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setHoveredDownloadWeekIdx(null);
                                setIsDownloadCalendarOpen((prev) => !prev);
                              }}
                              className={`w-full flex items-center justify-between gap-2 bg-[#141416] border rounded-lg px-2.5 py-1.5 text-xs font-bold text-zinc-100 transition-all cursor-pointer ${
                                isDownloadCalendarOpen
                                  ? 'border-[#E5B85C] ring-2 ring-[#E5B85C]/25'
                                  : 'border-[#2A2B30] hover:border-[#E5B85C]'
                              }`}
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <Calendar className="w-3.5 h-3.5 text-[#E5B85C] shrink-0" />
                                <span className="truncate">{buttonLabel}</span>
                              </span>
                              <ChevronDown
                                className={`w-3.5 h-3.5 text-zinc-400 shrink-0 transition-transform duration-150 ${
                                  isDownloadCalendarOpen ? 'rotate-180 text-[#E5B85C]' : ''
                                }`}
                              />
                            </button>

                            {isDownloadCalendarOpen &&
                              (() => {
                                const totalDaysInDlMonth = new Date(
                                  downloadYear,
                                  downloadMonth,
                                  0
                                ).getDate();
                                const firstDow = new Date(
                                  downloadYear,
                                  downloadMonth - 1,
                                  1
                                ).getDay();
                                const taskCountByDay = new Map<number, number>();
                                downloadWeekdayDays.forEach((d) => {
                                  taskCountByDay.set(d.day, d.taskCount);
                                });

                                const POPOVER_WEEKDAYS = [
                                  'SU',
                                  'MO',
                                  'TU',
                                  'WE',
                                  'TH',
                                  'FR',
                                  'SA',
                                ];

                                const getWeekIdxForDay = (dayNum: number): number => {
                                  const dObj = new Date(downloadYear, downloadMonth - 1, dayNum);
                                  const dow = dObj.getDay();
                                  const probeDate =
                                    dow === 0
                                      ? new Date(downloadYear, downloadMonth - 1, dayNum + 1)
                                      : dow === 6
                                      ? new Date(downloadYear, downloadMonth - 1, dayNum - 1)
                                      : dObj;
                                  const probeTs = probeDate.getTime();
                                  return downloadCalendarWeeks.findIndex(
                                    (w) => probeTs >= w.startTs && probeTs <= w.endTs
                                  );
                                };

                                const effectiveHighlightedWeekIdx =
                                  hoveredDownloadWeekIdx !== null
                                    ? hoveredDownloadWeekIdx
                                    : safeWeekIdx;

                                return (
                                  <div
                                    className="absolute right-0 top-full mt-2 z-50 w-[308px] sm:w-[328px] rounded-2xl border border-[#E5B85C]/45 bg-[#141416] p-3.5 shadow-[0_18px_48px_rgba(0,0,0,0.75)] space-y-2.5 text-zinc-100"
                                    onMouseLeave={() => setHoveredDownloadWeekIdx(null)}
                                  >
                                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#2A2B30]">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          let nextM = downloadMonth - 1;
                                          let nextY = downloadYear;
                                          if (nextM < 1) {
                                            if (downloadYear > 2025) {
                                              nextM = 12;
                                              nextY = downloadYear - 1;
                                            } else {
                                              nextM = 1;
                                            }
                                          }
                                          setHoveredDownloadWeekIdx(null);
                                          handleDownloadPeriodChange(nextY, nextM);
                                        }}
                                        className="p-1.5 rounded-lg hover:bg-[#232429] text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer shrink-0"
                                        aria-label="Previous month"
                                        title="Previous month"
                                      >
                                        <ChevronLeft className="w-4 h-4" />
                                      </button>

                                      <div className="font-tech font-bold text-xs uppercase tracking-wider text-zinc-100 text-center min-w-0">
                                        {MONTH_NAMES[downloadMonth - 1]} {downloadYear}
                                      </div>

                                      <button
                                        type="button"
                                        onClick={() => {
                                          let nextM = downloadMonth + 1;
                                          let nextY = downloadYear;
                                          if (nextM > 12) {
                                            nextM = 1;
                                            nextY = downloadYear + 1;
                                          }
                                          setHoveredDownloadWeekIdx(null);
                                          handleDownloadPeriodChange(nextY, nextM);
                                        }}
                                        className="p-1.5 rounded-lg hover:bg-[#232429] text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer shrink-0"
                                        aria-label="Next month"
                                        title="Next month"
                                      >
                                        <ChevronRight className="w-4 h-4" />
                                      </button>
                                    </div>

                                    <div className="grid grid-cols-7 gap-1 text-center">
                                      {POPOVER_WEEKDAYS.map((dayLbl, idx) => {
                                        const isWknd = idx === 0 || idx === 6;
                                        return (
                                          <div
                                            key={`dl-pop-hdr-${dayLbl}`}
                                            className={`text-[10px] font-bold uppercase tracking-wider py-0.5 ${
                                              isWknd ? 'text-zinc-600' : 'text-zinc-400'
                                            }`}
                                          >
                                            {dayLbl}
                                          </div>
                                        );
                                      })}
                                    </div>

                                    <div className="grid grid-cols-7 gap-1">
                                      {Array.from({ length: firstDow }).map((_, idx) => (
                                        <div key={`dl-pop-empty-${idx}`} className="h-7" />
                                      ))}

                                      {Array.from(
                                        { length: totalDaysInDlMonth },
                                        (_, i) => i + 1
                                      ).map((dayNum) => {
                                        const dateObj = new Date(
                                          downloadYear,
                                          downloadMonth - 1,
                                          dayNum
                                        );
                                        const dow = dateObj.getDay();
                                        const isWeekend = dow === 0 || dow === 6;
                                        const dayTs = dateObj.getTime();
                                        const isRealToday =
                                          downloadYear === todayYear &&
                                          downloadMonth === todayMonth &&
                                          dayNum === todayDay;
                                        const count = taskCountByDay.get(dayNum) || 0;
                                        const hasLogs = !isWeekend && count > 0;
                                        const rowWeekIdx = getWeekIdxForDay(dayNum);

                                        const isSolidGoldSelected =
                                          downloadScope === 'daily'
                                            ? !isWeekend && downloadDay === dayNum
                                            : !isWeekend &&
                                              rowWeekIdx >= 0 &&
                                              rowWeekIdx === effectiveHighlightedWeekIdx;

                                        const isClickableInScope =
                                          downloadScope === 'daily'
                                            ? !isWeekend
                                            : rowWeekIdx >= 0;

                                        return (
                                          <button
                                            key={`dl-pop-day-${dayNum}`}
                                            type="button"
                                            disabled={!isClickableInScope}
                                            onMouseEnter={() => {
                                              if (downloadScope === 'weekly' && rowWeekIdx >= 0) {
                                                setHoveredDownloadWeekIdx(rowWeekIdx);
                                              }
                                            }}
                                            onClick={() => {
                                              if (!isClickableInScope) return;
                                              if (downloadScope === 'daily') {
                                                setDownloadDay(dayNum);
                                                const matchWk = downloadCalendarWeeks.findIndex(
                                                  (w) => dayTs >= w.startTs && dayTs <= w.endTs
                                                );
                                                if (matchWk >= 0) {
                                                  setDownloadWeekIdx(matchWk);
                                                }
                                              } else if (
                                                downloadScope === 'weekly' &&
                                                rowWeekIdx >= 0
                                              ) {
                                                setDownloadWeekIdx(rowWeekIdx);
                                                const chosenWeek =
                                                  downloadCalendarWeeks[rowWeekIdx];
                                                if (chosenWeek) {
                                                  const wkDayInMonth = downloadWeekdayDays.find(
                                                    (d) => {
                                                      const ts = new Date(
                                                        downloadYear,
                                                        downloadMonth - 1,
                                                        d.day
                                                      ).getTime();
                                                      return (
                                                        ts >= chosenWeek.startTs &&
                                                        ts <= chosenWeek.endTs
                                                      );
                                                    }
                                                  );
                                                  if (wkDayInMonth) {
                                                    setDownloadDay(wkDayInMonth.day);
                                                  }
                                                }
                                              }
                                              setHoveredDownloadWeekIdx(null);
                                              setDownloadFeedback(null);
                                              setIsDownloadCalendarOpen(false);
                                            }}
                                            title={
                                              downloadScope === 'weekly' && rowWeekIdx >= 0
                                                ? `Select ${downloadCalendarWeeks[rowWeekIdx]?.periodLabel}`
                                                : isWeekend
                                                ? 'Weekend — Mon–Fri office days only'
                                                : isRealToday
                                                ? `Today · ${MONTH_NAMES[downloadMonth - 1]} ${dayNum}, ${downloadYear}${
                                                    hasLogs
                                                      ? ` · ${count} task${count === 1 ? '' : 's'}`
                                                      : ''
                                                  }`
                                                : hasLogs
                                                ? `${MONTH_NAMES[downloadMonth - 1]} ${dayNum}, ${downloadYear} · ${count} task${
                                                    count === 1 ? '' : 's'
                                                  } logged`
                                                : `${MONTH_NAMES[downloadMonth - 1]} ${dayNum}, ${downloadYear}`
                                            }
                                            className={`h-7 rounded-lg text-[11px] font-mono flex items-center justify-center transition-all ${
                                              isWeekend
                                                ? downloadScope === 'weekly' && rowWeekIdx >= 0
                                                  ? 'text-zinc-600 cursor-pointer'
                                                  : 'text-zinc-600 cursor-not-allowed'
                                                : isSolidGoldSelected
                                                ? 'bg-gradient-to-b from-[#E5B85C] to-[#B5891C] text-zinc-950 font-bold shadow-xs cursor-pointer'
                                                : isRealToday
                                                ? `${
                                                    hasLogs ? 'bg-[#E5B85C]/20' : 'bg-[#1B1C20]'
                                                  } border-2 border-[#E5B85C] text-white font-bold cursor-pointer hover:bg-[#232429]`
                                                : hasLogs
                                                ? 'bg-[#E5B85C]/15 hover:bg-[#E5B85C]/25 text-[#F5DC86] font-semibold border border-[#E5B85C]/40 cursor-pointer'
                                                : 'text-zinc-300 hover:bg-[#232429] hover:text-white cursor-pointer'
                                            }`}
                                          >
                                            <span className="leading-none">{dayNum}</span>
                                          </button>
                                        );
                                      })}
                                    </div>

                                    <div className="pt-2 border-t border-[#2A2B30] space-y-1.5 text-[10px] text-zinc-400">
                                      <div className="flex items-center justify-between gap-2">
                                        {downloadScope === 'weekly' ? (
                                          <span className="text-[10px] text-zinc-400 font-medium">
                                            Click any day to select its Mon–Fri week
                                          </span>
                                        ) : (
                                          <div className="flex flex-wrap items-center gap-2.5">
                                            <span className="inline-flex items-center gap-1">
                                              <span className="w-2.5 h-2.5 rounded-[4px] bg-gradient-to-b from-[#E5B85C] to-[#B5891C] inline-block shrink-0" />
                                              <span className="font-semibold text-zinc-200">
                                                Selected
                                              </span>
                                            </span>
                                            <span className="inline-flex items-center gap-1">
                                              <span className="w-2.5 h-2.5 rounded-[4px] bg-[#1B1C20] border-2 border-[#E5B85C] inline-block shrink-0" />
                                              <span className="font-semibold text-zinc-200">
                                                Today
                                              </span>
                                            </span>
                                            <span className="inline-flex items-center gap-1">
                                              <span className="w-2.5 h-2.5 rounded-[4px] bg-[#E5B85C]/20 border border-[#E5B85C]/50 inline-block shrink-0" />
                                              <span>With logs</span>
                                            </span>
                                          </div>
                                        )}

                                        <button
                                          type="button"
                                          onClick={() => {
                                            const todayWeekdays = buildWeekdaysForMonth(
                                              todayYear,
                                              todayMonth
                                            );
                                            const todayWeeks = buildWorkweeksForMonth(
                                              todayYear,
                                              todayMonth
                                            );
                                            const targetWeekday =
                                              todayWeekdays.find((d) => d.day === todayDay)?.day ??
                                              [...todayWeekdays]
                                                .reverse()
                                                .find((d) => d.day <= todayDay)?.day ??
                                              todayWeekdays[0]?.day ??
                                              1;

                                            setDownloadYear(todayYear);
                                            setDownloadMonth(todayMonth);
                                            setDownloadDay(targetWeekday);
                                            const targetTs = new Date(
                                              todayYear,
                                              todayMonth - 1,
                                              targetWeekday
                                            ).getTime();
                                            const matchWk = todayWeeks.findIndex(
                                              (w) => targetTs >= w.startTs && targetTs <= w.endTs
                                            );
                                            setDownloadWeekIdx(matchWk >= 0 ? matchWk : 0);
                                            setHoveredDownloadWeekIdx(null);
                                            setDownloadFeedback(null);
                                            setIsDownloadCalendarOpen(false);
                                          }}
                                          className="px-2.5 py-1 rounded-lg bg-[#1B1C20] hover:bg-[#25262C] text-[#E5B85C] border border-[#E5B85C]/45 font-bold text-[10px] transition-colors cursor-pointer shrink-0"
                                        >
                                          Today
                                        </button>
                                      </div>
                                    </div>
                                  </div>
                                );
                              })()}
                          </>
                        );
                      })()}

                    {downloadScope === 'monthly' && (
                      <select
                        aria-label="Download report month"
                        value={downloadMonth}
                        onChange={(e) =>
                          handleDownloadPeriodChange(downloadYear, Number(e.target.value))
                        }
                        className="w-full bg-[#141416] border border-[#2A2B30] hover:border-[#E5B85C] rounded-lg px-2.5 py-1.5 font-bold text-zinc-100 text-xs cursor-pointer focus:outline-hidden focus:border-[#E5B85C]"
                      >
                        {MONTH_NAMES.map((mName, idx) => (
                          <option key={mName} value={idx + 1} className="bg-[#141416] text-zinc-100">
                            {mName}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>

                <div className="bg-[#1B1C20] border border-[#E5B85C]/35 rounded-xl p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-400 font-medium">Period Included:</span>
                    <span className="font-bold text-[#E5B85C]">
                      {scopedDownloadData.periodLabel}
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[#2A2B30]">
                    <span className="text-zinc-400 font-medium">Total Tasks:</span>
                    <span className="font-mono font-bold text-sm text-zinc-100 tabular-nums">
                      {scopedDownloadData.tasks.length}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#2A2B30]">
                    <span className="text-zinc-400 font-medium shrink-0">File Name:</span>
                    <span className="font-mono font-bold text-[11px] text-zinc-200 truncate">
                      {scopedDownloadData.exportFilename}
                    </span>
                  </div>
                </div>

                {downloadFeedback && (
                  <div className="bg-emerald-950/60 text-emerald-300 border border-emerald-500/40 px-3 py-2 rounded-xl text-center font-semibold">
                    ✓ {downloadFeedback}
                  </div>
                )}

                <div className="pt-0.5">
                  <button
                    type="button"
                    onClick={handleDownloadPdf}
                    disabled={scopedDownloadData.tasks.length === 0}
                    className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-gradient-to-r from-[#F7E192] via-[#E5B85C] to-[#C29720] hover:brightness-105 disabled:opacity-45 text-zinc-950 rounded-xl font-bold transition-all cursor-pointer shadow-[0_2px_14px_rgba(229,184,92,0.3)] ring-1 ring-[#E5B85C]/45"
                  >
                    <FileText className="w-4 h-4 text-zinc-950 stroke-[2.25]" />
                    <span>Download PDF Report</span>
                  </button>
                </div>

                <div className="text-right pt-2 border-t border-[#2A2B30]">
                  <button
                    onClick={() => {
                      setIsDownloadCalendarOpen(false);
                      setIsExportOpen(false);
                    }}
                    className="px-4 py-1.5 rounded-lg bg-[#1B1C20] hover:bg-[#25262C] text-zinc-200 border border-[#2A2B30] font-semibold cursor-pointer transition-colors"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {isManageRosterOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm overscroll-contain flex items-center justify-center p-2.5 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setPendingRosterAction(null);
              setIsManageRosterOpen(false);
            }
          }}
        >
          <div className="rounded-[18px] border border-[#E5B85C]/45 bg-[#1B1C20] p-[3px] shadow-[0_24px_64px_rgba(0,0,0,0.75)] max-w-5xl w-full text-zinc-100">
            <div className="relative bg-[#141416] rounded-[14px] overflow-hidden flex flex-col max-h-[90dvh] sm:max-h-[86vh]">
              <div className="h-[3px] w-full bg-gradient-to-r from-[#8A640D] via-[#E5B85C] to-[#8A640D] shrink-0" />
              <div className="px-4 sm:px-5 py-3 sm:py-3.5 bg-[#0F1013] border-b border-[#E5B85C]/45 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#F7E192] to-[#C29720] text-zinc-950 flex items-center justify-center shrink-0">
                    <Users className="w-3.5 h-3.5 stroke-[2.25]" />
                  </div>
                  <span className="font-tech font-bold text-xs tracking-wider text-[#E5B85C] uppercase truncate">
                    Manage Interns
                  </span>
                </div>
                <button
                  onClick={() => {
                    setPendingRosterAction(null);
                    setIsManageRosterOpen(false);
                  }}
                  className="text-zinc-400 hover:text-white cursor-pointer transition-colors shrink-0 ml-2"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="px-4 sm:px-5 pt-3.5 pb-2.5 space-y-2.5 text-xs shrink-0 border-b border-[#2A2B30] bg-[#141416]">
                <div className="bg-[#1B1C20] border border-[#2A2B30] rounded-lg px-3 py-2 text-[11px] text-zinc-300 leading-relaxed">
                  Click any field below to edit an intern&apos;s details. Once an intern is{' '}
                  <strong className="text-[#E5B85C]">Archived</strong>, they cannot be returned to{' '}
                  <strong className="text-white">Active</strong>, but all their past records stay saved.
                </div>

                {rosterFeedback && (
                  <div className="bg-[#E5B85C]/15 text-[#F5DC86] border border-[#E5B85C]/45 px-3 py-1.5 rounded-lg text-center text-xs font-medium">
                    {rosterFeedback}
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleAddInternToRoster(
                      newRosterFullName,
                      newRosterEmpNo,
                      newRosterRole,
                      newRosterYear
                    );
                  }}
                  className="grid grid-cols-1 sm:grid-cols-[132px_minmax(215px,1.2fr)_minmax(225px,1.3fr)_148px] items-center gap-2 bg-[#1B1C20] border border-[#2A2B30] p-2 rounded-xl"
                >
                  <div
                    className="flex items-center justify-center px-1.5 py-1.5 rounded-lg border border-[#2A2B30] bg-[#141416] text-[11px] font-mono font-bold tabular-nums text-zinc-100 focus-within:border-[#E5B85C]"
                    title="Emp. No. format: APG-YEAR-EMP NO. (edit Year or Emp. No.)"
                  >
                    <span className="text-zinc-500 select-none shrink-0">APG-</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      value={newRosterYear}
                      onChange={(e) => setNewRosterYear(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder={String(todayYear)}
                      aria-label="New intern year"
                      title={`Year (e.g. ${todayYear})`}
                      className="w-[30px] bg-transparent text-center text-zinc-100 placeholder:text-zinc-600 focus:outline-hidden focus:underline"
                    />
                    <span className="text-zinc-500 select-none shrink-0">-</span>
                    <input
                      type="text"
                      value={newRosterEmpNo}
                      onChange={(e) =>
                        setNewRosterEmpNo(
                          e.target.value.replace(/^APG-\d{1,4}-/i, '').replace(/[^a-zA-Z0-9_-]/g, '')
                        )
                      }
                      placeholder={getNextNumericEmployeeNo(internDirectory)}
                      aria-label="New intern employee number"
                      title="Emp. No. (auto-assigned if left blank)"
                      className="w-[30px] bg-transparent text-center text-[#E5B85C] placeholder:text-zinc-600 focus:outline-hidden focus:underline"
                    />
                  </div>
                  <input
                    type="text"
                    value={newRosterFullName}
                    onChange={(e) => setNewRosterFullName(e.target.value)}
                    placeholder="Full Name (e.g. Juan A. Dela Cruz)"
                    aria-label="New intern full name"
                    className="text-xs font-medium px-2.5 py-1.5 rounded-lg border border-[#2A2B30] bg-[#141416] text-zinc-100 placeholder:text-zinc-500 focus:outline-hidden focus:border-[#E5B85C]"
                  />
                  <input
                    type="text"
                    value={newRosterRole}
                    onChange={(e) => setNewRosterRole(e.target.value)}
                    placeholder="Role / Position (e.g. IT / Marketing Associate)"
                    aria-label="New intern role or position"
                    className="text-xs font-medium px-2.5 py-1.5 rounded-lg border border-[#2A2B30] bg-[#141416] text-zinc-100 placeholder:text-zinc-500 focus:outline-hidden focus:border-[#E5B85C]"
                  />
                  <button
                    type="submit"
                    disabled={!newRosterFullName.trim()}
                    className="justify-center px-2.5 py-1.5 text-xs font-bold text-zinc-950 bg-gradient-to-r from-[#F7E192] via-[#E5B85C] to-[#C29720] hover:brightness-105 disabled:opacity-45 rounded-lg transition-all flex items-center gap-1 whitespace-nowrap cursor-pointer shadow-[0_2px_10px_rgba(229,184,92,0.28)] ring-1 ring-[#E5B85C]/45"
                  >
                    <Plus className="w-3.5 h-3.5 text-zinc-950 stroke-[2.25] shrink-0" />
                    <span>Add Intern</span>
                  </button>
                </form>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 pt-0.5">
                  <div className="inline-flex items-center p-1 rounded-xl bg-[#1B1C20] border border-[#2A2B30] shrink-0">
                    {(
                      [
                        {
                          key: 'Active',
                          label: `Active Interns (${
                            internDirectory.filter(
                              (p) => !isLegacyOrBelow90EmployeeNo(p) && p.status === 'Active'
                            ).length
                          })`,
                        },
                        {
                          key: 'Completed',
                          label: `Archived Interns (${
                            internDirectory.filter(
                              (p) => !isLegacyOrBelow90EmployeeNo(p) && p.status === 'Completed'
                            ).length
                          })`,
                        },
                      ] as const
                    ).map((tab) => {
                      const isActiveTab = manageStatusTab === tab.key;
                      return (
                        <button
                          key={tab.key}
                          type="button"
                          onClick={() => setManageStatusTab(tab.key)}
                          className={`flex-1 sm:flex-initial px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                            isActiveTab
                              ? 'bg-[#E5B85C] text-zinc-950 shadow-xs'
                              : 'text-zinc-400 hover:text-zinc-100'
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="w-3.5 h-3.5 text-[#E5B85C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={manageSearchQuery}
                      onChange={(e) => setManageSearchQuery(e.target.value)}
                      placeholder="Search by Emp. No. (e.g. APG-2026-104), full name, or role..."
                      className="w-full text-xs pl-8 pr-8 py-1.5 rounded-xl border border-[#2A2B30] bg-[#1B1C20] focus:bg-[#202127] text-zinc-100 placeholder:text-zinc-500 focus:outline-hidden focus:border-[#E5B85C]"
                    />
                    {manageSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setManageSearchQuery('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="hidden sm:grid sm:grid-cols-[132px_minmax(215px,1.2fr)_minmax(225px,1.3fr)_148px] items-center gap-2 px-6 py-2 bg-[#0F1013] border-b border-[#E5B85C]/40 font-tech text-[10px] font-bold uppercase tracking-wider text-[#E5B85C] shrink-0">
                <span className="text-center">Emp. No.</span>
                <span>Full Name</span>
                <span>Role / Position</span>
                <span className="text-right pr-2">
                  {manageStatusTab === 'Active' ? 'Action' : 'Status'}
                </span>
              </div>

              <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-3 space-y-1.5 bg-[#101114]">
                {(() => {
                  const filteredInterns = internDirectory
                    .map((profile, idx) => ({ profile, idx }))
                    .filter(({ profile }) => {
                      if (isLegacyOrBelow90EmployeeNo(profile)) {
                        return false;
                      }
                      if (profile.status !== manageStatusTab) {
                        return false;
                      }
                      if (!manageSearchQuery.trim()) return true;
                      const q = manageSearchQuery.toLowerCase();
                      const { formattedId } = parseInternApgId(profile);
                      const firstName = getFirstName(profile.full_name).toLowerCase();
                      return (
                        profile.employee_no.toLowerCase().includes(q) ||
                        formattedId.toLowerCase().includes(q) ||
                        (profile.user_id || '').toLowerCase().includes(q) ||
                        firstName.includes(q) ||
                        profile.display_name.toLowerCase().includes(q) ||
                        profile.full_name.toLowerCase().includes(q) ||
                        profile.role.toLowerCase().includes(q)
                      );
                    })
                    .sort((a, b) => a.profile.full_name.localeCompare(b.profile.full_name));

                  if (filteredInterns.length === 0) {
                    return (
                      <div className="py-10 text-center text-xs text-zinc-400 bg-[#141416] rounded-xl border border-[#2A2B30]">
                        No interns match your current filter.
                      </div>
                    );
                  }

                  return filteredInterns.map(({ profile, idx }) => {
                    const isActive = profile.status === 'Active';
                    const { year: idYear } = parseInternApgId(profile);
                    const canDeleteZeroLogCustom =
                      isActive &&
                      profile.source === 'custom' &&
                      queryTasksByInternHistory(profile.employee_no, profile.display_name)
                        .length === 0;

                    return (
                      <div
                        key={`intern-row-${idx}`}
                        className={`grid grid-cols-1 sm:grid-cols-[132px_minmax(215px,1.2fr)_minmax(225px,1.3fr)_148px] items-center gap-2 px-2.5 py-1.5 rounded-xl border text-xs transition-colors ${
                          isActive
                            ? 'bg-[#18191D] border-[#2A2B30] hover:border-[#E5B85C]/50 text-zinc-100 shadow-2xs'
                            : 'bg-[#141518] border-[#232429] text-zinc-400'
                        }`}
                      >
                        <div
                          title={`Employee No.: APG-${idYear}-${profile.employee_no} (click Year or Emp. No. to edit)`}
                          className={`flex items-center justify-center px-1.5 py-1 text-[11px] font-mono font-bold tabular-nums rounded-lg border transition-colors ${
                            isActive
                              ? 'text-[#E5B85C] bg-[#141416] border-[#E5B85C]/45 focus-within:border-[#E5B85C]'
                              : 'text-zinc-400 bg-[#141416] border-[#2A2B30] focus-within:text-zinc-100 focus-within:border-[#E5B85C]'
                          }`}
                        >
                          <span className="text-zinc-500 select-none shrink-0">APG-</span>
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={4}
                            value={idYear}
                            onChange={(e) => handleUpdateInternApgYear(idx, e.target.value)}
                            aria-label={`ID year for ${profile.full_name}`}
                            title="Year (e.g. 2026)"
                            placeholder="2026"
                            className="w-[30px] bg-transparent text-center focus:outline-hidden focus:underline"
                          />
                          <span className="text-zinc-500 select-none shrink-0">-</span>
                          <input
                            type="text"
                            value={profile.employee_no}
                            onChange={(e) =>
                              handleUpdateInternProfileField(idx, 'employee_no', e.target.value)
                            }
                            aria-label={`Employee number for ${profile.full_name}`}
                            title="Emp. No. (Primary Unique Key)"
                            placeholder="No."
                            className="w-[30px] bg-transparent text-center focus:outline-hidden focus:underline"
                          />
                        </div>
                        <input
                          type="text"
                          value={profile.full_name}
                          onChange={(e) =>
                            handleUpdateInternProfileField(idx, 'full_name', e.target.value)
                          }
                          aria-label={`Full name for ${profile.full_name}`}
                          title={`Full Name (Display Name: ${profile.display_name})`}
                          placeholder="Full Name"
                          className="px-2.5 py-1 text-xs font-medium text-zinc-100 bg-[#141416] border border-[#2A2B30] rounded-lg focus:outline-hidden focus:border-[#E5B85C]"
                        />
                        <input
                          type="text"
                          value={profile.role}
                          onChange={(e) =>
                            handleUpdateInternProfileField(idx, 'role', e.target.value)
                          }
                          aria-label={`Role for ${profile.full_name}`}
                          title={profile.role || 'Role / Position'}
                          placeholder="Role / Position"
                          className="px-2.5 py-1 text-xs font-medium text-zinc-200 bg-[#141416] border border-[#2A2B30] rounded-lg focus:text-white focus:outline-hidden focus:border-[#E5B85C]"
                        />
                        <div className="flex items-center justify-end gap-1.5">
                          {isActive ? (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingRosterAction({ type: 'complete', profile })
                                }
                                className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1 text-[11px] font-bold rounded-lg border border-[#E5B85C]/45 bg-[#E5B85C]/15 hover:bg-[#E5B85C]/25 text-[#E5B85C] transition-colors cursor-pointer whitespace-nowrap"
                                title={`Archive ${profile.full_name}`}
                              >
                                <Check className="w-3 h-3 stroke-[2.5] shrink-0" />
                                <span>Archive</span>
                              </button>
                              {canDeleteZeroLogCustom && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPendingRosterAction({ type: 'delete', profile })
                                  }
                                  className="p-1.5 rounded-lg border border-rose-500/40 bg-rose-950/50 hover:bg-rose-900/60 text-rose-400 transition-colors cursor-pointer shrink-0"
                                  title={`Permanently delete ${profile.full_name} (0 logged tasks)`}
                                  aria-label={`Delete ${profile.full_name}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </>
                          ) : (
                            <div
                              title="Archived status is permanently locked"
                              className="w-full px-2.5 py-1 text-[11px] font-bold rounded-lg border border-[#2A2B30] bg-[#1B1C20] text-zinc-400 text-center select-none"
                            >
                              Archived
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>

              {pendingRosterAction && (
                <div
                  className="absolute inset-0 z-30 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4"
                  onClick={(e) => {
                    if (e.target === e.currentTarget) setPendingRosterAction(null);
                  }}
                >
                  <div className="bg-[#141416] rounded-2xl border border-[#E5B85C]/50 shadow-2xl max-w-md w-full overflow-hidden text-zinc-100">
                    <div className="h-[3px] w-full bg-gradient-to-r from-[#8A640D] via-[#E5B85C] to-[#8A640D]" />
                    <div className="p-4 sm:p-5 space-y-3 text-xs">
                      <div className="font-display font-bold text-sm text-white">
                        {pendingRosterAction.type === 'complete'
                          ? `Are you sure you want to archive ${pendingRosterAction.profile.full_name}?`
                          : `Delete ${pendingRosterAction.profile.full_name}?`}
                      </div>
                      <p className="text-zinc-300 leading-relaxed">
                        {pendingRosterAction.type === 'complete' ? (
                          <>
                            Once marked as <strong className="text-[#E5B85C]">Archived</strong>, they cannot be moved back to <strong className="text-white">Active</strong>. All of their past daily logs and records will remain saved.
                          </>
                        ) : (
                          <>
                            This newly added intern has <strong className="text-white">0 logged tasks</strong> and will be permanently removed from the directory.
                          </>
                        )}
                      </p>
                      <div className="pt-2 flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setPendingRosterAction(null)}
                          className="px-3.5 py-1.5 rounded-lg bg-[#1B1C20] hover:bg-[#25262C] text-zinc-200 border border-[#2A2B30] font-semibold cursor-pointer transition-colors"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const { type, profile } = pendingRosterAction;
                            if (type === 'complete') {
                              handleArchiveIntern(profile.employee_no || profile.display_name);
                            } else {
                              handleDeleteCustomIntern(
                                profile.employee_no || profile.display_name
                              );
                            }
                            setPendingRosterAction(null);
                          }}
                          className={`px-4 py-1.5 rounded-lg font-bold cursor-pointer transition-all shadow-xs ${
                            pendingRosterAction.type === 'delete'
                              ? 'bg-rose-600 hover:bg-rose-700 text-white'
                              : 'bg-gradient-to-r from-[#F7E192] via-[#E5B85C] to-[#C29720] hover:brightness-105 text-zinc-950 ring-1 ring-[#E5B85C]/45'
                          }`}
                        >
                          {pendingRosterAction.type === 'complete'
                            ? 'Archive'
                            : 'Delete Intern'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              <div className="px-4 sm:px-5 py-2.5 bg-[#141416] border-t border-[#2A2B30] flex items-center justify-between gap-2 shrink-0 text-[11px] text-zinc-400">
                <span>
                  Showing{' '}
                  <strong className="text-zinc-100">
                    {manageStatusTab === 'Active'
                      ? `${
                          internDirectory.filter(
                            (p) => !isLegacyOrBelow90EmployeeNo(p) && p.status === 'Active'
                          ).length
                        } Active`
                      : `${
                          internDirectory.filter(
                            (p) => !isLegacyOrBelow90EmployeeNo(p) && p.status === 'Completed'
                          ).length
                        } Archived`}
                  </strong>{' '}
                  interns
                </span>
                <button
                  onClick={() => {
                    setPendingRosterAction(null);
                    setIsManageRosterOpen(false);
                  }}
                  className="px-5 py-1.5 rounded-lg bg-gradient-to-r from-[#F7E192] via-[#E5B85C] to-[#C29720] hover:brightness-105 text-zinc-950 font-bold text-xs cursor-pointer transition-all shadow-[0_2px_10px_rgba(229,184,92,0.28)] ring-1 ring-[#E5B85C]/45"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export { DailyProgressApp as App };
export default DailyProgressApp;
