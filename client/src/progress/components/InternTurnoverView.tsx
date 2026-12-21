import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import {
  Bold,
  Check,
  ChevronDown,
  Download,
  FileText,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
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
  VerticalAlign,
  WidthType,
} from 'docx';
import {
  InternProfile,
  InternTurnoverDocument,
  TaskRecord,
  TurnoverRow,
} from '../types';
import {
  findInternProfile,
  formatInternApgId,
  parseInternApgId,
} from '../data/internDirectory';
import { compileInternTurnover } from '../utils/turnoverCompiler';
import { ConfirmDialog, Dialog } from './Dialog';
import {
  loadInternTurnovers,
  queryTasksByInternHistory,
  saveInternTurnoverAtomic,
} from '../services/storage';

interface InternTurnoverViewProps {
  isOpen: boolean;
  onClose: () => void;
  tasks: TaskRecord[];
  internRoster: string[];
  pastInactiveInterns: string[];
  employeeNumbers: Record<string, string>;
  internDirectory?: InternProfile[];
}

interface TextSegment {
  text: string;
  bold: boolean;
}

function makeUid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function parseBoldSegments(line: string): TextSegment[] {
  if (!line) return [];
  const segments: TextSegment[] = [];
  const regex = /\*\*(.+?)\*\*/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ text: line.slice(lastIndex, match.index), bold: false });
    }
    if (match[1]) {
      segments.push({ text: match[1], bold: true });
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < line.length) {
    segments.push({ text: line.slice(lastIndex), bold: false });
  }
  return segments;
}

function stripBoldMarkup(text: string): string {
  return text.replace(/\*\*(.+?)\*\*/g, '$1');
}

function hydrateEditableElement(el: HTMLDivElement, value: string): void {
  el.replaceChildren();
  if (!value) return;

  const lines = value.split(/\r?\n/);
  lines.forEach((line, idx) => {
    if (idx > 0) {
      el.appendChild(document.createElement('br'));
    }
    const segments = parseBoldSegments(line);
    segments.forEach((seg) => {
      if (seg.bold) {
        const strong = document.createElement('strong');
        strong.textContent = seg.text;
        el.appendChild(strong);
      } else {
        el.appendChild(document.createTextNode(seg.text));
      }
    });
  });
}

function serializeEditableElement(root: HTMLDivElement): string {
  const plainCheck = (root.textContent || '').replace(/\u200B/g, '');
  if (!plainCheck.trim() && !plainCheck.includes('\n')) {
    return '';
  }

  const lines: TextSegment[][] = [[]];
  const pushLine = () => {
    lines.push([]);
  };
  const pushText = (text: string, bold: boolean) => {
    if (!text) return;
    const current = lines[lines.length - 1];
    const prev = current[current.length - 1];
    if (prev && prev.bold === bold) {
      prev.text += text;
    } else {
      current.push({ text, bold });
    }
  };

  const isSoleBrElement = (el: HTMLElement): boolean =>
    el.childNodes.length === 1 && el.firstChild?.nodeName === 'BR';

  const walk = (node: Node, inBold: boolean, isRoot = false) => {
    const children = Array.from(node.childNodes);
    children.forEach((child, idx) => {
      if (child.nodeType === Node.TEXT_NODE) {
        const cleaned = (child.textContent || '')
          .replace(/\r/g, '')
          .replace(/\u00A0/g, ' ')
          .replace(/\u200B/g, '');
        const parts = cleaned.split('\n');
        parts.forEach((part, pIdx) => {
          if (pIdx > 0) pushLine();
          pushText(part, inBold);
        });
        return;
      }

      if (child.nodeType !== Node.ELEMENT_NODE) return;
      const el = child as HTMLElement;
      const tag = el.tagName;

      if (tag === 'BR') {
        const isTrailingSentinel = isRoot && idx === children.length - 1;
        if (!isTrailingSentinel) {
          pushLine();
        }
        return;
      }

      const isBlock = tag === 'DIV' || tag === 'P' || tag === 'LI';
      const styleWeight = el.style?.fontWeight || '';
      const boldTag =
        tag === 'B' ||
        tag === 'STRONG' ||
        styleWeight === 'bold' ||
        Number(styleWeight) >= 600;

      if (isBlock) {
        const currentLine = lines[lines.length - 1];
        if (currentLine.length > 0 || idx > 0) {
          pushLine();
        }
        if (isSoleBrElement(el)) {
          return;
        }
        walk(el, inBold || boldTag, false);
        return;
      }

      walk(el, inBold || boldTag, false);
    });
  };

  walk(root, false, true);

  return lines
    .map((segs) =>
      segs
        .map((seg) => {
          if (!seg.bold) return seg.text;
          const m = seg.text.match(/^(\s*)([\s\S]*?)(\s*)$/);
          if (!m || !m[2]) return seg.text;
          return `${m[1]}**${m[2]}**${m[3]}`;
        })
        .join('')
    )
    .join('\n');
}

function normalizeRow(row: TurnoverRow): TurnoverRow {
  const filledDetails = (row.subDetails || []).filter(
    (sd) => sd.label.trim() && sd.value.trim()
  );
  if (filledDetails.length === 0) {
    return {
      id: row.id,
      jobTask: row.jobTask || '',
      turnoverTo: row.turnoverTo || '',
    };
  }
  const detailLines = filledDetails.map(
    (sd) => `**${sd.label.trim().replace(/:+$/, '')}:** ${sd.value.trim()}`
  );
  const base = (row.jobTask || '').trim();
  return {
    id: row.id,
    jobTask: base ? `${base}\n\n${detailLines.join('\n')}` : detailLines.join('\n'),
    turnoverTo: row.turnoverTo || '',
  };
}

interface RichJobTaskEditorProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
}

const RichJobTaskEditor: React.FC<RichJobTaskEditorProps> = ({
  value,
  onChange,
  placeholder,
  ariaLabel,
}) => {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const isFocusedRef = useRef<boolean>(false);
  const [isFocused, setIsFocused] = useState<boolean>(false);
  const [isBoldActive, setIsBoldActive] = useState<boolean>(false);

  useLayoutEffect(() => {
    const el = editorRef.current;
    if (!el || isFocusedRef.current) return;
    hydrateEditableElement(el, value);
  }, [value]);

  const refreshBoldState = () => {
    try {
      setIsBoldActive(document.queryCommandState('bold'));
    } catch {
      setIsBoldActive(false);
    }
  };

  const handleInput = () => {
    const el = editorRef.current;
    if (!el) return;
    const serialized = serializeEditableElement(el);
    onChange(serialized);
    refreshBoldState();
  };

  const handleToggleBold = () => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    document.execCommand('bold', false);
    handleInput();
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const plain = e.clipboardData.getData('text/plain');
    document.execCommand('insertText', false, plain);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      handleToggleBold();
    }
  };

  const isEmpty = !value.trim();

  return (
    <div className="relative">
      {isEmpty && placeholder && (
        <div
          aria-hidden="true"
          className="pointer-events-none select-none absolute inset-0 px-1.5 py-1 text-[13px] sm:text-sm leading-relaxed text-(--quiet-dim)"
        >
          {placeholder}
        </div>
      )}

      {isFocused && (
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            handleToggleBold();
          }}
          title="Bold selected text (Ctrl+B)"
          aria-label="Toggle bold text"
          className={`absolute -top-2.5 -right-1 z-10 inline-flex items-center justify-center w-6 h-6 rounded-md border text-xs font-bold shadow-xs transition-colors cursor-pointer ${
            isBoldActive
              ? 'bg-(--fill-gold) text-[#11100c] border-(--gold)'
              : 'bg-(--surface) text-(--ink) border-(--line-soft) hover:bg-(--surface-hover) hover:border-(--gold)'
          }`}
        >
          <Bold className="w-3 h-3 stroke-[2.5]" />
        </button>
      )}

      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={ariaLabel}
        onFocus={() => {
          isFocusedRef.current = true;
          setIsFocused(true);
          refreshBoldState();
        }}
        onBlur={() => {
          isFocusedRef.current = false;
          setIsFocused(false);
          const el = editorRef.current;
          if (el) {
            const clean = serializeEditableElement(el);
            onChange(clean);
            hydrateEditableElement(el, clean);
          }
        }}
        onInput={handleInput}
        onKeyUp={refreshBoldState}
        onMouseUp={refreshBoldState}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        className="w-full min-h-[28px] px-1.5 py-1 -mx-1.5 rounded-md text-[13px] sm:text-sm leading-relaxed text-(--ink) text-justify whitespace-pre-wrap break-words hover:bg-(--surface) focus:bg-(--surface) focus:outline-hidden focus:ring-1 focus:ring-(--gold) transition-colors"
      />
    </div>
  );
};

interface CenteredAutoGrowProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
}

const CenteredAutoGrow: React.FC<CenteredAutoGrowProps> = ({
  value,
  onChange,
  placeholder,
  ariaLabel,
}) => {
  const ref = useRef<HTMLTextAreaElement | null>(null);

  const syncHeight = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  };

  useLayoutEffect(() => {
    syncHeight();
  }, [value]);

  useEffect(() => {
    const handleResize = () => syncHeight();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      aria-label={ariaLabel}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onInput={syncHeight}
      className="w-full overflow-hidden resize-none bg-transparent text-center text-[13px] sm:text-sm font-medium leading-relaxed text-(--ink) rounded-md px-2 py-1 hover:bg-(--surface) focus:bg-(--surface) focus:outline-hidden focus:ring-1 focus:ring-(--gold) placeholder:text-(--quiet-dim) print:placeholder:text-transparent transition-colors"
    />
  );
};

function formatSavedTimestamp(iso: string): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    return d.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function sanitizeFilePart(name: string): string {
  return (name || 'INTERN')
    .trim()
    .replace(/[^a-zA-Z0-9\s_-]/g, '')
    .replace(/\s+/g, ' ');
}

function buildInternFilePrefix(
  internKey: string,
  employeeNumbers: Record<string, string>,
  internDirectory: InternProfile[] = []
): string {
  const profile = findInternProfile(internDirectory, internKey);
  const displayName = (profile?.display_name || internKey || 'INTERN').trim().toUpperCase();
  const rawEmpNo =
    profile?.employee_no ||
    employeeNumbers[displayName] ||
    employeeNumbers[internKey.trim().toUpperCase()] ||
    '';
  const empNo = rawEmpNo.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const safeName = sanitizeFilePart(displayName).toUpperCase();
  return empNo ? `${empNo}-${safeName}` : safeName;
}

interface PdfWordToken {
  text: string;
  bold: boolean;
  width: number;
}

interface PdfVisualLine {
  tokens: PdfWordToken[];
  isLastInParagraph: boolean;
  isBlank: boolean;
}

function layoutJustifiedRichLines(
  doc: jsPDF,
  rawText: string,
  maxW: number,
  fontSize: number
): PdfVisualLine[] {
  doc.setFontSize(fontSize);
  doc.setFont('helvetica', 'normal');
  const baseSpaceW = doc.getTextWidth(' ');

  const paragraphs = (rawText || '').split(/\r?\n/);
  const visualLines: PdfVisualLine[] = [];

  for (const para of paragraphs) {
    if (!para.trim()) {
      visualLines.push({ tokens: [], isLastInParagraph: true, isBlank: true });
      continue;
    }

    const segments = parseBoldSegments(para);
    const words: PdfWordToken[] = [];

    for (const seg of segments) {
      doc.setFont('helvetica', seg.bold ? 'bold' : 'normal');
      const rawWords = seg.text.split(/\s+/).filter(Boolean);
      for (const w of rawWords) {
        const wWidth = doc.getTextWidth(w);
        if (wWidth <= maxW) {
          words.push({ text: w, bold: seg.bold, width: wWidth });
        } else {
          const chunks = doc.splitTextToSize(w, maxW) as string[];
          for (const chunk of chunks) {
            words.push({ text: chunk, bold: seg.bold, width: doc.getTextWidth(chunk) });
          }
        }
      }
    }

    const wrappedPara: PdfWordToken[][] = [];
    let currentLine: PdfWordToken[] = [];
    let currentWidth = 0;

    for (const token of words) {
      const needed = currentLine.length === 0 ? token.width : baseSpaceW + token.width;
      if (currentLine.length > 0 && currentWidth + needed > maxW) {
        wrappedPara.push(currentLine);
        currentLine = [token];
        currentWidth = token.width;
      } else {
        currentLine.push(token);
        currentWidth += needed;
      }
    }
    if (currentLine.length > 0) {
      wrappedPara.push(currentLine);
    }

    wrappedPara.forEach((tokens, idx) => {
      visualLines.push({
        tokens,
        isLastInParagraph: idx === wrappedPara.length - 1,
        isBlank: false,
      });
    });
  }

  return visualLines;
}

function drawJustifiedRichLinesInPdf(
  doc: jsPDF,
  visualLines: PdfVisualLine[],
  x: number,
  y: number,
  maxW: number,
  fontSize: number,
  lineHeight: number
): void {
  doc.setFontSize(fontSize);
  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'normal');
  const baseSpaceW = doc.getTextWidth(' ');

  let cursorY = y + fontSize * 0.78;

  for (const line of visualLines) {
    if (line.isBlank || line.tokens.length === 0) {
      cursorY += lineHeight;
      continue;
    }

    const totalWordWidth = line.tokens.reduce((sum, t) => sum + t.width, 0);
    const gaps = line.tokens.length - 1;
    const shouldJustify = !line.isLastInParagraph && gaps > 0;
    const gapWidth = shouldJustify
      ? Math.min(baseSpaceW * 3.2, (maxW - totalWordWidth) / gaps)
      : baseSpaceW;

    let cursorX = x;
    line.tokens.forEach((token, tIdx) => {
      doc.setFont('helvetica', token.bold ? 'bold' : 'normal');
      doc.text(token.text, cursorX, cursorY);
      cursorX += token.width + (tIdx < gaps ? gapWidth : 0);
    });
    cursorY += lineHeight;
  }
}

export const InternTurnoverView: React.FC<InternTurnoverViewProps> = ({
  isOpen,
  onClose,
  tasks,
  internRoster,
  pastInactiveInterns,
  employeeNumbers,
  internDirectory = [],
}) => {
  const activeInterns = useMemo(
    () =>
      Array.from(new Set(internRoster.map((n) => n.trim().toUpperCase()).filter(Boolean))).sort(
        (a, b) => a.localeCompare(b)
      ),
    [internRoster]
  );

  const archivedInterns = useMemo(() => {
    const activeSet = new Set(activeInterns);
    return Array.from(
      new Set(
        pastInactiveInterns
          .map((n) => n.trim().toUpperCase())
          .filter((n) => n && n !== 'GROUP TASK' && !activeSet.has(n))
      )
    ).sort((a, b) => a.localeCompare(b));
  }, [activeInterns, pastInactiveInterns]);

  const [savedTurnovers, setSavedTurnovers] = useState<Record<string, InternTurnoverDocument>>(
    () => loadInternTurnovers()
  );

  const [selectedIntern, setSelectedIntern] = useState<string>(
    () => activeInterns[0] || ''
  );
  const [isInternDropdownOpen, setIsInternDropdownOpen] = useState<boolean>(false);
  const [internSearchQuery, setInternSearchQuery] = useState<string>('');
  const [isTypingInternSearch, setIsTypingInternSearch] = useState<boolean>(false);
  const internDropdownRef = useRef<HTMLDivElement | null>(null);
  const internInputRef = useRef<HTMLInputElement | null>(null);
  const internToggleRef = useRef<HTMLButtonElement | null>(null);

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

  const selectedFormattedEmpNo = useMemo(() => {
    const rawEmp = (
      selectedProfile?.employee_no ||
      (selectedIntern ? employeeNumbers[selectedIntern.trim().toUpperCase()] : '') ||
      ''
    ).trim();
    if (!rawEmp) return '';
    const { year } = parseInternApgId(selectedProfile);
    return formatInternApgId(year, rawEmp);
  }, [selectedProfile, selectedIntern, employeeNumbers]);

  const findSavedTurnoverForIntern = (
    map: Record<string, InternTurnoverDocument>,
    internKey: string
  ): InternTurnoverDocument | undefined => {
    const clean = internKey.trim().toUpperCase();
    if (map[clean]) return map[clean];
    const profile = findInternProfile(internDirectory, clean);
    if (profile) {
      if (map[profile.display_name.trim().toUpperCase()]) {
        return map[profile.display_name.trim().toUpperCase()];
      }
      if (map[profile.employee_no.trim().toUpperCase()]) {
        return map[profile.employee_no.trim().toUpperCase()];
      }
      const byEmpNo = Object.values(map).find(
        (doc) =>
          doc.employeeNo &&
          doc.employeeNo.trim().toUpperCase() === profile.employee_no.trim().toUpperCase()
      );
      if (byEmpNo) return byEmpNo;
    }
    return undefined;
  };

  const [fullName, setFullName] = useState<string>('');
  const [role, setRole] = useState<string>('');
  const [rows, setRows] = useState<TurnoverRow[]>([]);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [confirmRecompile, setConfirmRecompile] = useState<boolean>(false);
  const [confirmDiscard, setConfirmDiscard] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<'docx' | 'pdf' | null>(null);


  const compiledMeta = useMemo(() => {
    if (!isOpen || !selectedIntern) return null;
    const internLogs = queryTasksByInternHistory(
      selectedProfile?.employee_no,
      selectedProfile?.display_name || selectedIntern
    );
    const sourceLogs = internLogs.length > 0 ? internLogs : tasks;
    return compileInternTurnover(selectedIntern, sourceLogs, internDirectory);
  }, [isOpen, selectedIntern, selectedProfile, tasks, internDirectory]);

  useEffect(() => {
    if (!isOpen) return;

    const latestSaved = loadInternTurnovers();
    setSavedTurnovers(latestSaved);

    const validIntern =
      selectedIntern && activeInterns.includes(selectedIntern)
        ? selectedIntern
        : activeInterns[0] || '';

    if (validIntern !== selectedIntern) {
      setSelectedIntern(validIntern);
      return;
    }

    if (!validIntern) {
      setFullName('');
      setRole('');
      setRows([]);
      setHasUnsavedChanges(false);
      return;
    }

    const profile = findInternProfile(internDirectory, validIntern);
    const saved = findSavedTurnoverForIntern(latestSaved, validIntern);
    if (saved) {
      const upperSavedName = saved.fullName.trim().toUpperCase();
      const isOutdatedCanonicalName =
        upperSavedName === validIntern.trim().toUpperCase() ||
        [
          'KIZZIAH ISHI DE GUERTO',
          'LORRAINE ISABEL CABIGON',
          'NARCISO LONTOC',
          'MARGAUX ZYANN DELAOG',
        ].includes(upperSavedName);
      setFullName(
        isOutdatedCanonicalName && profile?.full_name
          ? profile.full_name
          : saved.fullName || profile?.full_name || validIntern
      );
      setRole(saved.role || profile?.role || compiledMeta?.role || 'Intern Associate');
      setRows(saved.rows.map(normalizeRow));
      setHasUnsavedChanges(false);
    } else if (compiledMeta) {
      setFullName(profile?.full_name || compiledMeta.fullName);
      setRole(profile?.role || compiledMeta.role);
      setRows(compiledMeta.rows);
      setHasUnsavedChanges(false);
    }
    setConfirmRecompile(false);
    setIsInternDropdownOpen(false);
    setIsTypingInternSearch(false);
    setInternSearchQuery('');
    setSaveFeedback(null);
  }, [selectedIntern, isOpen, internDirectory]);

  const activeSavedDoc = selectedIntern
    ? findSavedTurnoverForIntern(savedTurnovers, selectedIntern)
    : undefined;

  const markDirty = () => {
    setHasUnsavedChanges(true);
    setSaveFeedback(null);
  };

  const handleUpdateJobTask = (rowId: string, value: string) => {
    setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, jobTask: value } : r)));
    markDirty();
  };

  const handleUpdateTurnoverTo = (rowId: string, value: string) => {
    setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, turnoverTo: value } : r)));
    markDirty();
  };

  const handleAddRow = () => {
    const newRow: TurnoverRow = {
      id: makeUid('tr'),
      jobTask: '',
      turnoverTo: '',
    };
    setRows((prev) => [...prev, newRow]);
    markDirty();
  };

  const handleDeleteRow = (rowId: string) => {
    setRows((prev) => prev.filter((r) => r.id !== rowId));
    markDirty();
  };

  const handleSaveTurnover = () => {
    if (!selectedIntern) return;
    const cleanRows: TurnoverRow[] = rows.map((r) => ({
      id: r.id,
      jobTask: r.jobTask,
      turnoverTo: r.turnoverTo,
    }));
    const empKey =
      selectedProfile?.employee_no || employeeNumbers[selectedIntern] || undefined;
    const doc: InternTurnoverDocument = {
      internKey: selectedIntern,
      employeeNo: empKey,
      fullName: fullName.trim() || selectedProfile?.full_name || selectedIntern,
      role: role.trim() || selectedProfile?.role || 'Intern Associate',
      rows: cleanRows,
      updatedAt: new Date().toISOString(),
      isSavedDraft: true,
    };
    const nextMap = {
      ...savedTurnovers,
      [selectedIntern]: doc,
      ...(empKey ? { [empKey.trim().toUpperCase()]: doc } : {}),
    };
    setSavedTurnovers(nextMap);
    const savedOk = saveInternTurnoverAtomic(doc, internDirectory);
    if (savedOk) {
      setHasUnsavedChanges(false);
      setSaveFeedback('Turnover saved');
      window.setTimeout(() => setSaveFeedback(null), 2600);
    } else {
      setSaveFeedback('Unable to save to browser storage');
    }
  };

  const handleRecompileFromLogs = () => {
    if (!selectedIntern) return;
    const internLogs = queryTasksByInternHistory(
      selectedProfile?.employee_no,
      selectedProfile?.display_name || selectedIntern
    );
    const sourceLogs = internLogs.length > 0 ? internLogs : tasks;
    const fresh = compileInternTurnover(selectedIntern, sourceLogs, internDirectory);
    setFullName(selectedProfile?.full_name || fresh.fullName);
    setRole(selectedProfile?.role || fresh.role);
    setRows(fresh.rows);
    setHasUnsavedChanges(true);
    setConfirmRecompile(false);
    setSaveFeedback('Re-compiled from historical logs — click Save Turnover to store');
  };

  const handleDownloadDocx = async () => {
    if (!selectedIntern) return;
    setIsExporting('docx');

    try {
      const displayName = (fullName || selectedIntern).trim();
      const displayRole = (role || 'Intern Associate').trim();

      const blackBorder = {
        style: BorderStyle.SINGLE,
        size: 8,
        color: '000000',
      };
      const cellBorders = {
        top: blackBorder,
        bottom: blackBorder,
        left: blackBorder,
        right: blackBorder,
      };
      const cellMargins = { top: 150, bottom: 150, left: 200, right: 200 };

      const headerTitleTable = new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            cantSplit: true,
            children: [
              new TableCell({
                width: { size: 100, type: WidthType.PERCENTAGE },
                borders: {
                  top: blackBorder,
                  left: blackBorder,
                  right: blackBorder,
                  bottom: blackBorder,
                },
                margins: { top: 180, bottom: 180, left: 200, right: 200 },
                shading: { fill: 'FBF8EE', type: ShadingType.CLEAR },
                verticalAlign: VerticalAlign.CENTER,
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { after: 60 },
                    children: [
                      new TextRun({
                        text: displayName,
                        bold: true,
                        size: 28,
                        font: 'Calibri',
                        color: '000000',
                      }),
                    ],
                  }),
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { after: 0 },
                    children: [
                      new TextRun({
                        text: displayRole,
                        bold: true,
                        size: 22,
                        font: 'Calibri',
                        color: '111111',
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
        ],
      });

      const columnHeaderRow = new TableRow({
        tableHeader: true,
        children: [
          new TableCell({
            width: { size: 50, type: WidthType.PERCENTAGE },
            borders: cellBorders,
            margins: cellMargins,
            shading: { fill: 'F3F4F6', type: ShadingType.CLEAR },
            verticalAlign: VerticalAlign.CENTER,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    text: 'JOB TASKS',
                    bold: true,
                    size: 22,
                    font: 'Calibri',
                    color: '000000',
                  }),
                ],
              }),
            ],
          }),
          new TableCell({
            width: { size: 50, type: WidthType.PERCENTAGE },
            borders: cellBorders,
            margins: cellMargins,
            shading: { fill: 'F3F4F6', type: ShadingType.CLEAR },
            verticalAlign: VerticalAlign.CENTER,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    text: 'TURNOVER',
                    bold: true,
                    size: 22,
                    font: 'Calibri',
                    color: '000000',
                  }),
                ],
              }),
            ],
          }),
        ],
      });

      const dataRows = rows.map((row) => {
        const rawLines = (row.jobTask || '').split(/\r?\n/);
        const leftParagraphs: Paragraph[] = rawLines.map((line, idx) => {
          const segments = parseBoldSegments(line);
          const trimmedPlain = stripBoldMarkup(line).trim();
          const isBareUrl = /^https?:\/\/\S+$/i.test(trimmedPlain);

          return new Paragraph({
            alignment: isBareUrl ? AlignmentType.LEFT : AlignmentType.JUSTIFIED,
            spacing: {
              after: idx === rawLines.length - 1 ? 0 : 60,
              line: 276,
            },
            children:
              segments.length > 0
                ? segments.map(
                  (seg) =>
                    new TextRun({
                      text: seg.text,
                      bold: seg.bold,
                      size: 21,
                      font: 'Calibri',
                      color: '000000',
                    })
                )
                : [new TextRun({ text: '', size: 21, font: 'Calibri' })],
          });
        });

        if (leftParagraphs.length === 0) {
          leftParagraphs.push(
            new Paragraph({ alignment: AlignmentType.JUSTIFIED, text: '' })
          );
        }

        const rightLines = (row.turnoverTo || '').trim()
          ? row.turnoverTo.trim().split(/\r?\n/)
          : [''];
        const rightParagraphs = rightLines.map(
          (line, idx) =>
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { after: idx === rightLines.length - 1 ? 0 : 40, line: 276 },
              children: [
                new TextRun({
                  text: line,
                  size: 21,
                  font: 'Calibri',
                  color: '000000',
                }),
              ],
            })
        );

        return new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: 50, type: WidthType.PERCENTAGE },
              borders: cellBorders,
              margins: cellMargins,
              verticalAlign: VerticalAlign.TOP,
              children: leftParagraphs,
            }),
            new TableCell({
              width: { size: 50, type: WidthType.PERCENTAGE },
              borders: cellBorders,
              margins: cellMargins,
              verticalAlign: VerticalAlign.CENTER,
              children: rightParagraphs,
            }),
          ],
        });
      });

      const wordDoc = new Document({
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
                spacing: { after: 40 },
                children: [
                  new TextRun({
                    text: 'ALPHA PREMIER GROUP OF COMPANIES',
                    bold: true,
                    size: 22,
                    font: 'Calibri',
                    color: '8A650C',
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { after: 220 },
                children: [
                  new TextRun({
                    text: 'INTERN TURNOVER DOCUMENT',
                    bold: true,
                    size: 26,
                    font: 'Calibri',
                    color: '000000',
                  }),
                ],
              }),
              headerTitleTable,
              new Paragraph({
                spacing: { before: 0, after: 0, line: 20 },
                children: [new TextRun({ text: '', size: 2 })],
              }),
              new Table({
                width: { size: 100, type: WidthType.PERCENTAGE },
                rows: [columnHeaderRow, ...dataRows],
              }),
            ],
          },
        ],
      });

      const blob = await Packer.toBlob(wordDoc);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const filePrefix = buildInternFilePrefix(selectedIntern, employeeNumbers, internDirectory);
      const docxFilename = `${filePrefix}-Turnover.docx`;
      a.href = url;
      a.download = docxFilename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setSaveFeedback(`Downloaded ${docxFilename}`);
      window.setTimeout(() => setSaveFeedback(null), 2600);
    } finally {
      setIsExporting(null);
    }
  };

  const handleDownloadPdf = () => {
    if (!selectedIntern) return;
    setIsExporting('pdf');

    try {
      const displayName = (fullName || selectedIntern).trim();
      const displayRole = (role || 'Intern Associate').trim();

      const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
      const pageWidth = doc.internal.pageSize.getWidth();
      const marginX = 42;
      const tableWidth = pageWidth - marginX * 2;
      const colWidth = tableWidth / 2;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(138, 101, 12);
      doc.text('ALPHA PREMIER GROUP OF COMPANIES', pageWidth / 2, 40, { align: 'center' });

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.setTextColor(0, 0, 0);
      doc.text('INTERN TURNOVER DOCUMENT', pageWidth / 2, 58, { align: 'center' });

      const titleBoxY = 72;
      const titleBoxHeight = 46;
      doc.setFillColor(251, 248, 238);
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.75);
      doc.rect(marginX, titleBoxY, tableWidth, titleBoxHeight, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11.5);
      doc.setTextColor(0, 0, 0);
      doc.text(displayName, pageWidth / 2, titleBoxY + 19, { align: 'center' });

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(35, 35, 35);
      doc.text(displayRole, pageWidth / 2, titleBoxY + 35, { align: 'center' });

      const padX = 11;
      const padTop = 10;
      const padBottom = 11;
      const bodyFontSize = 9.5;
      const bodyLineHeight = 13;
      const textMaxW = colWidth - padX * 2;

      const precomputedLayouts = rows.map((row) => {
        const rawTask = (row.jobTask || '').trim();
        const visualLines = rawTask
          ? layoutJustifiedRichLines(doc, rawTask, textMaxW, bodyFontSize)
          : [];
        const lineCount = Math.max(1, visualLines.length);
        const exactHeight = padTop + lineCount * bodyLineHeight + padBottom;
        return { visualLines, exactHeight };
      });

      const tableBody = rows.map((row) => [
        '',
        (row.turnoverTo || '').trim(),
      ]);

      autoTable(doc, {
        startY: titleBoxY + titleBoxHeight,
        margin: { left: marginX, right: marginX, top: 44, bottom: 44 },
        theme: 'grid',
        showHead: 'everyPage',
        rowPageBreak: 'avoid',
        styles: {
          font: 'helvetica',
          fontSize: bodyFontSize,
          cellPadding: { top: padTop, right: padX, bottom: padBottom, left: padX },
          lineColor: [0, 0, 0],
          lineWidth: 0.75,
          textColor: [0, 0, 0],
          valign: 'top',
          overflow: 'linebreak',
        },
        head: [
          [
            {
              content: 'JOB TASKS',
              styles: {
                halign: 'center',
                valign: 'middle',
                fontStyle: 'bold',
                fontSize: 10,
                fillColor: [243, 244, 246],
                textColor: [0, 0, 0],
                cellPadding: { top: 8, right: 10, bottom: 8, left: 10 },
              },
            },
            {
              content: 'TURNOVER',
              styles: {
                halign: 'center',
                valign: 'middle',
                fontStyle: 'bold',
                fontSize: 10,
                fillColor: [243, 244, 246],
                textColor: [0, 0, 0],
                cellPadding: { top: 8, right: 10, bottom: 8, left: 10 },
              },
            },
          ],
        ],
        body: tableBody,
        columnStyles: {
          0: { cellWidth: colWidth, valign: 'top' },
          1: { cellWidth: colWidth, halign: 'center', valign: 'middle' },
        },
        didParseCell: (data) => {
          if (data.section === 'body' && data.column.index === 0) {
            const layout = precomputedLayouts[data.row.index];
            if (layout) {
              data.cell.styles.minCellHeight = layout.exactHeight;
            }
          }
        },
        didDrawCell: (data) => {
          if (data.section === 'body' && data.column.index === 0) {
            const layout = precomputedLayouts[data.row.index];
            if (!layout || layout.visualLines.length === 0) return;
            drawJustifiedRichLinesInPdf(
              doc,
              layout.visualLines,
              data.cell.x + padX,
              data.cell.y + padTop,
              data.cell.width - padX * 2,
              bodyFontSize,
              bodyLineHeight
            );
          }
        },
      });

      const filePrefix = buildInternFilePrefix(selectedIntern, employeeNumbers, internDirectory);
      const pdfFilename = `${filePrefix}-Turnover.pdf`;
      doc.save(pdfFilename);
      setSaveFeedback(`Downloaded ${pdfFilename}`);
      window.setTimeout(() => setSaveFeedback(null), 2600);
    } finally {
      setIsExporting(null);
    }
  };

  if (!isOpen) return null;

  // Closing drops what isn't saved: ask first, as APG Onboard's forms do.
  const requestClose = () => {
    if (hasUnsavedChanges) setConfirmDiscard(true);
    else onClose();
  };

  return (
    <Dialog
      title="Intern turnover"
      description="The work an intern hands over, built from the tasks they logged. Change it, save it, then download it."
      size="full"
      onClose={requestClose}
      bodyClassName="is-split"
      initialFocus={selectedIntern ? '#turnover-full-name' : undefined}
      escapeBlocked={isInternDropdownOpen}
      footerStart={
        <span className="truncate">
          <strong>{selectedIntern || '—'}</strong> · {compiledMeta?.dateRangeLabel || 'No logs'} · {rows.length} task
          {rows.length === 1 ? '' : 's'}
        </span>
      }
      footer={
        <>
          <button type="button" className="dpr-btn dpr-btn-outline" onClick={requestClose}>
            Close
          </button>
          <button
            type="button"
            className="dpr-btn dpr-btn-outline"
            onClick={handleSaveTurnover}
            disabled={!selectedIntern}
          >
            {saveFeedback === 'Turnover saved' ? <Check aria-hidden /> : <Save aria-hidden />}
            {saveFeedback === 'Turnover saved' ? 'Saved' : 'Save turnover'}
          </button>
          <button
            type="button"
            className="dpr-btn dpr-btn-outline"
            onClick={handleDownloadDocx}
            disabled={!selectedIntern || isExporting !== null}
          >
            <FileText aria-hidden />
            {isExporting === 'docx' ? 'Making the file…' : 'Download Word'}
          </button>
          <button
            type="button"
            className="dpr-btn dpr-btn-primary"
            onClick={handleDownloadPdf}
            disabled={!selectedIntern || isExporting !== null}
          >
            <Download aria-hidden />
            {isExporting === 'pdf' ? 'Making the file…' : 'Download PDF'}
          </button>
        </>
      }
    >
      <div className="dpr-panel">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.2fr)_minmax(0,1fr)_auto] gap-3 items-end">
          <div ref={internDropdownRef} className="dpr-f relative">
            <label htmlFor="modal-turnover-intern" className="dpr-f-l">
              Intern
            </label>
            <div className="dpr-in dpr-combo" data-open={isInternDropdownOpen || undefined}>
              <Search aria-hidden />
              <input
                ref={internInputRef}
                id="modal-turnover-intern"
                type="text"
                role="combobox"
                aria-expanded={isInternDropdownOpen}
                aria-controls="modal-turnover-intern-list"
                autoComplete="off"
                value={isTypingInternSearch ? internSearchQuery : selectedIntern}
                onFocus={(e) => {
                  setIsInternDropdownOpen(true);
                  e.currentTarget.select();
                }}
                onClick={(e) => {
                  setIsInternDropdownOpen(true);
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
              <div className="dpr-pop dpr-pop--fill" id="modal-turnover-intern-list" role="listbox" aria-label="Active interns">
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
                      const isSaved = Boolean(findSavedTurnoverForIntern(savedTurnovers, name));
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
                            internToggleRef.current?.focus();
                          }}
                        >
                          <span className="min-w-0">
                            <span className="dpr-opt-t">
                              {name}
                              {isSaved && <span className="dpr-saved">Saved</span>}
                            </span>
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

          {selectedIntern && (
            <>
              <label className="dpr-f">
                <span className="dpr-f-l">Full name</span>
                <input
                  id="turnover-full-name"
                  type="text"
                  className="dpr-in"
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    markDirty();
                  }}
                  placeholder="The intern's full name"
                />
              </label>
              <label className="dpr-f">
                <span className="dpr-f-l">Role</span>
                <input
                  type="text"
                  className="dpr-in"
                  value={role}
                  onChange={(e) => {
                    setRole(e.target.value);
                    markDirty();
                  }}
                  placeholder="Intern Associate"
                />
              </label>
            </>
          )}

          <button
            type="button"
            className="dpr-btn dpr-btn-outline"
            onClick={() => {
              if (activeSavedDoc || hasUnsavedChanges) {
                setConfirmRecompile(true);
              } else {
                handleRecompileFromLogs();
              }
            }}
            disabled={!selectedIntern}
            title="Read the intern's logged tasks again and rebuild the list of what they hand over"
          >
            <RotateCcw aria-hidden />
            Rebuild from logs
          </button>
        </div>

        {(selectedFormattedEmpNo || compiledMeta) && (
          <div className="dpr-panel-f">
            <div className="dpr-who">
              {selectedFormattedEmpNo && <span className="dpr-who-n">{selectedFormattedEmpNo}</span>}
              {compiledMeta && (
                <>
                  <span className={selectedFormattedEmpNo ? 'dpr-who-q' : ''}>{compiledMeta.dateRangeLabel}</span>
                  <span className="dpr-who-q">
                    {compiledMeta.totalLogsScanned} log{compiledMeta.totalLogsScanned === 1 ? '' : 's'} read
                  </span>
                </>
              )}
            </div>
            {hasUnsavedChanges ? (
              <span className="dpr-state is-dirty">Not saved yet</span>
            ) : activeSavedDoc ? (
              <span className="dpr-state is-saved">
                <Check aria-hidden />
                Saved {formatSavedTimestamp(activeSavedDoc.updatedAt)}
              </span>
            ) : (
              <span className="dpr-state">Built from the logs</span>
            )}
          </div>
        )}
      </div>

      {saveFeedback && (
        <p className="dpr-ok" role="status">
          <Check aria-hidden />
          {saveFeedback}
        </p>
      )}

      <div className="dpr-sheet dpr-sheet--doc">
        {selectedIntern ? (
          <>
            <div className="sm:hidden">
              {rows.length > 0 ? (
                rows.map((row, rowIndex) => (
                  <div key={`m-tr-${row.id}`} className="dpr-sheet-card">
                    <div className="dpr-sheet-card-h">
                      <strong>Task {rowIndex + 1}</strong>
                      <button
                        type="button"
                        className="dpr-icon-btn danger"
                        onClick={() => handleDeleteRow(row.id)}
                        title="Remove this task"
                        aria-label={`Remove task ${rowIndex + 1}`}
                      >
                        <Trash2 aria-hidden />
                      </button>
                    </div>
                    <RichJobTaskEditor
                      value={row.jobTask}
                      onChange={(val) => handleUpdateJobTask(row.id, val)}
                      placeholder="What they did. Enter adds a line for links or notes…"
                      ariaLabel={`Job task ${rowIndex + 1}`}
                    />
                    <label className="dpr-f">
                      <span className="dpr-f-l">Handed over to</span>
                      <CenteredAutoGrow
                        value={row.turnoverTo}
                        onChange={(val) => handleUpdateTurnoverTo(row.id, val)}
                        placeholder="A name…"
                        ariaLabel={`Who task ${rowIndex + 1} is handed over to`}
                      />
                    </label>
                  </div>
                ))
              ) : (
                <p className="dpr-sheet-none">No tasks yet. Add one below.</p>
              )}
            </div>

            <table className="dpr-doc hidden sm:table">
              <colgroup>
                <col className="w-1/2" />
                <col className="w-1/2" />
              </colgroup>
              <thead>
                <tr>
                  <th>Job tasks</th>
                  <th>Turnover</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, rowIndex) => (
                  <tr key={row.id} className="group">
                    <td>
                      <RichJobTaskEditor
                        value={row.jobTask}
                        onChange={(val) => handleUpdateJobTask(row.id, val)}
                        placeholder="What they did. Enter adds a line for links or notes…"
                        ariaLabel={`Job task ${rowIndex + 1}`}
                      />
                    </td>
                    <td className="dpr-doc-to">
                      <CenteredAutoGrow
                        value={row.turnoverTo}
                        onChange={(val) => handleUpdateTurnoverTo(row.id, val)}
                        placeholder="A name…"
                        ariaLabel={`Who task ${rowIndex + 1} is handed over to`}
                      />
                      <button
                        type="button"
                        className="dpr-icon-btn danger dpr-doc-x"
                        onClick={() => handleDeleteRow(row.id)}
                        title="Remove this task"
                        aria-label={`Remove task ${rowIndex + 1}`}
                      >
                        <Trash2 aria-hidden />
                      </button>
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={2} className="dpr-sheet-none">
                      No tasks yet. Add one below.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>

            <div className="dpr-doc-f">
              <button type="button" className="dpr-btn dpr-btn-text" onClick={handleAddRow}>
                <Plus aria-hidden />
                Add a task
              </button>
              <span>Enter inside a task adds a line for links or notes · Ctrl+B makes text bold</span>
            </div>
          </>
        ) : (
          <div className="dpr-sheet-none">
            <p className="text-(--ink-soft) font-semibold">No interns yet</p>
            <p>Add interns in the Daily Report to build their turnover.</p>
          </div>
        )}
      </div>

      {confirmRecompile && (
        <ConfirmDialog
          title="Rebuild from the logs?"
          confirmLabel="Rebuild from logs"
          onClose={() => setConfirmRecompile(false)}
          onConfirm={handleRecompileFromLogs}
        >
          <p>
            The tasks, name and role are read again from <strong>{selectedIntern}</strong>&apos;s logs. What you changed
            here is replaced.
          </p>
        </ConfirmDialog>
      )}

      {confirmDiscard && (
        <ConfirmDialog
          title="Close without saving?"
          confirmLabel="Close without saving"
          cancelLabel="Keep editing"
          onClose={() => setConfirmDiscard(false)}
          onConfirm={() => {
            setConfirmDiscard(false);
            onClose();
          }}
        >
          <p>You changed this turnover without saving it. If you close it now, your changes are lost.</p>
        </ConfirmDialog>
      )}
    </Dialog>
  );
};
