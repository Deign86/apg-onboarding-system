import React, { useState, useEffect } from 'react';
import {
  FileText,
  Copy,
  Check,
  Printer,
  Download,
  Sparkles,
  Calendar,
  User,
  Share2,
  Settings2,
  CheckCircle2,
  Send,
  Edit3,
  RotateCcw,
  Eye
} from 'lucide-react';
import { TaskItem, TeamMember, PostingScheduleSlot, DailyReportConfig } from '../types';

interface DailyReportGeneratorProps {
  selectedDate: string;
  tasks: TaskItem[];
  members: TeamMember[];
  schedule: PostingScheduleSlot[];
  currentUser: TeamMember;
}

export const DailyReportGenerator: React.FC<DailyReportGeneratorProps> = ({
  selectedDate,
  tasks,
  members,
  schedule,
  currentUser,
}) => {
  const [config, setConfig] = useState<DailyReportConfig>({
    date: selectedDate,
    remindersText: 'Below are the tasks we need to accomplish for today.',
    preparedByName: currentUser.name,
    preparedByTitle: currentUser.role,
    preparedByPrefix: currentUser.prefix,
    includeGroupTasks: true,
    includePostingTimetable: true,
  });

  const [activeViewMode, setActiveViewMode] = useState<'preview' | 'live-editor'>('preview');
  const [copyState, setCopyState] = useState<'idle' | 'official' | 'viber' | 'edited'>('idle');
  const [showConfig, setShowConfig] = useState<boolean>(false);

  const [liveReportText, setLiveReportText] = useState<string>('');
  const [isManuallyEdited, setIsManuallyEdited] = useState<boolean>(false);

  const formatDateDisplay = (dateStr: string) => {
    try {
      const [year, month, day] = dateStr.split('-');
      const d = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
      return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    } catch {
      return dateStr;
    }
  };

  const formattedDate = formatDateDisplay(selectedDate);

  const individualTasks = tasks.filter((t) => !t.isGroupTask);
  const groupTasks = tasks.filter((t) => t.isGroupTask);

  const tasksByMember = members
    .map((member) => {
      const memberTasks = individualTasks.filter((t) => t.memberId === member.id);
      return { member, tasks: memberTasks };
    })
    .filter((group) => group.tasks.length > 0);

  const generateOfficialPlainText = () => {
    let out = `Daily Progress Report\n${formattedDate}\n\n`;
    out += `REMINDERS\n\t${config.remindersText}\n\n\n`;

    out += `1. INDIVIDUAL TASKS\n\n`;
    out += `ASSIGNED PERSON\n\tTASKS\n\tTIME\n\tSTATUS\n`;

    tasksByMember.forEach(({ member, tasks: mTasks }) => {
      out += `\t${member.name}\n`;
      mTasks.forEach((t) => {
        out += `\t* ${t.title}\n`;
        if (t.listingsCount !== undefined || t.inquiriesCount !== undefined) {
          const parts: string[] = [];
          if (t.listingsCount && t.listingsCount > 0) parts.push(`${t.listingsCount} listing${t.listingsCount > 1 ? 's' : ''}`);
          if (t.inquiriesCount && t.inquiriesCount > 0) parts.push(`${t.inquiriesCount} inquir${t.inquiriesCount > 1 ? 'ies' : 'y'}`);
          if (parts.length > 0) {
            out += `\t${parts.join(', ')}\n`;
          }
        }
        if (t.details && t.details.length > 0) {
          t.details.forEach((d) => {
            out += `\t* ${d}\n`;
          });
        }
        out += `\n`;
        if (t.time) {
          out += `\t${t.time}\n`;
        }
        out += `\t${t.status}\n`;
      });
      out += `\n`;
    });

    if (config.includeGroupTasks) {
      out += `\n2. GROUP TASKS\n\n`;
      out += `ASSIGNED PERSONS\n\tTASKS\n\tTIME\n\tSTATUS\n`;
      if (groupTasks.length > 0) {
        groupTasks.forEach((gt) => {
          const names = gt.groupMembers && gt.groupMembers.length > 0
            ? gt.groupMembers.join(', ')
            : members.find((m) => m.id === gt.memberId)?.name || 'Team';
          out += `\t${names}\n`;
          out += `\t* ${gt.title}\n`;
          if (gt.time) out += `\t${gt.time}\n`;
          out += `\t${gt.status}\n\n`;
        });
      } else {
        out += `\t-\n\tIn progress\n\n`;
      }
    }

    if (config.includePostingTimetable) {
      out += `\n3. POSTING & JOINING\n\n`;
      out += `ASSIGNED TEAM\n\tTASKS\n\tSTATUS\n\n`;

      const teams = ['WAREHOUSE TEAM', 'COMMERCIAL SPACE TEAM', 'OFFICE SPACE TEAM'] as const;
      teams.forEach((tm) => {
        out += `${tm}\n`;
        const postSlots = schedule.filter((s) => s.team === tm && s.type === 'Posting');
        const joinSlots = schedule.filter((s) => s.team === tm && s.type === 'Joining');

        if (postSlots.length > 0) {
          out += `\tTime of Posting in Groups\n`;
          postSlots.forEach((s) => {
            out += `\t${s.time}\n\t${s.status}\n`;
          });
        }
        if (joinSlots.length > 0) {
          out += `\tTime of Joining in Groups\n`;
          joinSlots.forEach((s) => {
            out += `\t${s.time}\n\t${s.status}\n`;
          });
        }
        out += `\n`;
      });
      out += `\tALL\n\tFIND NEW CLIENT AND NEW LISTING\n\tIn progress\n\n`;
    }

    out += `\n\nPrepared By:\n\n`;
    out += `${config.preparedByPrefix} ${config.preparedByName.toUpperCase()}\n`;
    out += `${config.preparedByTitle}\n`;

    return out;
  };

  const generateViberText = () => {
    let out = `🏢 *ALPHA PREMIER GROUP*\n📋 *Daily Progress Report — ${formattedDate}*\n\n`;
    out += `📢 *REMINDERS:* ${config.remindersText}\n\n`;
    out += `━━━━━━━━━━━━━━━━━━━━━\n`;
    out += `👥 *INDIVIDUAL PROGRESS*\n\n`;

    tasksByMember.forEach(({ member, tasks: mTasks }) => {
      out += `*${member.prefix} ${member.name.toUpperCase()}* (${member.role})\n`;
      mTasks.forEach((t) => {
        const icon = t.status === 'Completed' ? '✅' : t.status === 'In progress' ? '⏳' : '⚪';
        out += `${icon} ${t.title}`;
        if (t.listingsCount || t.inquiriesCount) {
          const stats = [];
          if (t.listingsCount) stats.push(`${t.listingsCount} listing(s)`);
          if (t.inquiriesCount) stats.push(`${t.inquiriesCount} inquiry(s)`);
          out += ` [${stats.join(', ')}]`;
        }
        if (t.time) out += ` (${t.time})`;
        out += `\n`;

        if (t.details && t.details.length > 0) {
          t.details.slice(0, 5).forEach((d) => {
            out += `   • ${d}\n`;
          });
          if (t.details.length > 5) {
            out += `   • ...and ${t.details.length - 5} more\n`;
          }
        }
      });
      out += `\n`;
    });

    if (groupTasks.length > 0) {
      out += `━━━━━━━━━━━━━━━━━━━━━\n`;
      out += `🤝 *GROUP TASKS*\n`;
      groupTasks.forEach((gt) => {
        const names = gt.groupMembers?.join(', ') || 'Team';
        out += `• ${names}: ${gt.title} [${gt.status}]\n`;
      });
      out += `\n`;
    }

    out += `━━━━━━━━━━━━━━━━━━━━━\n`;
    out += `✍️ *Prepared By:* ${config.preparedByPrefix} ${config.preparedByName.toUpperCase()} (${config.preparedByTitle})\n`;
    return out;
  };

  useEffect(() => {
    if (!isManuallyEdited) {
      setLiveReportText(generateOfficialPlainText());
    }
  }, [tasks, config, members, schedule, isManuallyEdited]);

  const handleResetToAuto = () => {
    setLiveReportText(generateOfficialPlainText());
    setIsManuallyEdited(false);
  };

  const copyToClipboard = (type: 'official' | 'viber' | 'edited') => {
    let text = '';
    if (type === 'viber') {
      text = generateViberText();
    } else if (type === 'edited') {
      text = liveReportText;
    } else {
      text = generateOfficialPlainText();
    }

    navigator.clipboard.writeText(text);
    setCopyState(type);
    setTimeout(() => setCopyState('idle'), 2500);
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-6">
      <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-amber-700 uppercase tracking-wider">
              Automated DPR Engine
            </span>
            <span className="text-xs text-slate-400">·</span>
            <span className="text-xs text-slate-500 font-mono">{formattedDate}</span>
          </div>
          <h2 className="text-lg font-bold text-slate-900 mt-0.5">
            Daily Progress Report (DPR)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Compiled automatically from {tasks.length} tasks across {tasksByMember.length} members. Full free-form editing allowed!
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center p-1 bg-slate-100 rounded-lg">
            <button
              onClick={() => setActiveViewMode('preview')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                activeViewMode === 'preview'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Table Preview</span>
            </button>
            <button
              onClick={() => {
                if (!liveReportText) setLiveReportText(generateOfficialPlainText());
                setActiveViewMode('live-editor');
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                activeViewMode === 'live-editor'
                  ? 'bg-white text-slate-900 shadow-xs text-blue-700'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Live Doc Editor</span>
            </button>
          </div>

          <button
            onClick={() => setShowConfig(!showConfig)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
          >
            <Settings2 className="w-3.5 h-3.5" />
            <span>Customize</span>
          </button>

          <button
            onClick={() => copyToClipboard('viber')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-purple-700 bg-purple-50 hover:bg-purple-100 border border-purple-200 rounded-lg transition-colors"
            title="Formatted with bolding and emojis for Viber or Messenger GC"
          >
            {copyState === 'viber' ? <Check className="w-3.5 h-3.5 text-purple-600" /> : <Send className="w-3.5 h-3.5 text-purple-600" />}
            <span>{copyState === 'viber' ? 'Copied for Viber!' : 'Copy for Viber'}</span>
          </button>

          <button
            onClick={() => copyToClipboard(activeViewMode === 'live-editor' ? 'edited' : 'official')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-xs transition-colors"
            title="Exact plain-text format matching historical APG Daily Progress Report"
          >
            {copyState === 'official' || copyState === 'edited' ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            <span>{copyState === 'official' || copyState === 'edited' ? 'Report Copied!' : 'Copy Official Text'}</span>
          </button>

          <button
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print</span>
          </button>
        </div>
      </div>

      {showConfig && (
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 sm:p-5 text-xs text-slate-700 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-200">
            <span className="font-bold text-slate-900 flex items-center gap-1.5">
              <Settings2 className="w-4 h-4 text-slate-500" />
              Report Header & Sign-off Configuration
            </span>
            <button
              onClick={() => setShowConfig(false)}
              className="text-slate-400 hover:text-slate-700"
            >
              Close
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-slate-900 mb-1">
                Prepared By Name
              </label>
              <select
                value={config.preparedByName}
                onChange={(e) => {
                  const found = members.find((m) => m.name === e.target.value);
                  if (found) {
                    setConfig({
                      ...config,
                      preparedByName: found.name,
                      preparedByPrefix: found.prefix,
                      preparedByTitle: found.role,
                    });
                  }
                }}
                className="w-full text-xs px-2.5 py-1.5 rounded bg-white border border-slate-200 text-slate-800 focus:outline-hidden focus:ring-1 focus:ring-slate-900 font-medium"
              >
                {members.map((m) => (
                  <option key={m.id} value={m.name}>
                    {m.prefix} {m.name} ({m.role})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-900 mb-1">
                Honorific Prefix
              </label>
              <select
                value={config.preparedByPrefix}
                onChange={(e) => setConfig({ ...config, preparedByPrefix: e.target.value })}
                className="w-full text-xs px-2.5 py-1.5 rounded bg-white border border-slate-200 text-slate-800 focus:outline-hidden focus:ring-1 focus:ring-slate-900"
              >
                <option value="SIR">SIR</option>
                <option value="MA'AM">MA'AM</option>
                <option value="MR.">MR.</option>
                <option value="MS.">MS.</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-900 mb-1">
                Sign-off Title
              </label>
              <input
                type="text"
                value={config.preparedByTitle}
                onChange={(e) => setConfig({ ...config, preparedByTitle: e.target.value })}
                className="w-full text-xs px-2.5 py-1.5 rounded bg-white border border-slate-200 text-slate-800 focus:outline-hidden focus:ring-1 focus:ring-slate-900"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-900 mb-1">
              Daily Reminders Note
            </label>
            <input
              type="text"
              value={config.remindersText}
              onChange={(e) => setConfig({ ...config, remindersText: e.target.value })}
              className="w-full text-xs px-2.5 py-1.5 rounded bg-white border border-slate-200 text-slate-800 focus:outline-hidden focus:ring-1 focus:ring-slate-900"
            />
          </div>

          <div className="flex flex-wrap items-center gap-6 pt-1">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={config.includeGroupTasks}
                onChange={(e) => setConfig({ ...config, includeGroupTasks: e.target.checked })}
                className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
              />
              <span className="font-medium text-slate-800">Include Section 2: Group Tasks</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={config.includePostingTimetable}
                onChange={(e) => setConfig({ ...config, includePostingTimetable: e.target.checked })}
                className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
              />
              <span className="font-medium text-slate-800">Include Section 3: Posting & Joining Timetable</span>
            </label>
          </div>
        </div>
      )}

      {activeViewMode === 'live-editor' && (
        <div className="bg-white border border-slate-300 rounded-xl shadow-sm p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
            <div className="flex items-center gap-2">
              <Edit3 className="w-4 h-4 text-blue-600" />
              <span className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                Live Document Canvas (Direct Edit Mode)
              </span>
              {isManuallyEdited && (
                <span className="text-[10px] bg-amber-100 text-amber-800 px-2 py-0.5 rounded font-mono font-semibold">
                  Manually Modified
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={handleResetToAuto}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors"
                title="Reset this text to the freshly auto-compiled database version"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset to Auto-Compiled</span>
              </button>

              <button
                onClick={() => copyToClipboard('edited')}
                className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold bg-slate-900 text-white rounded hover:bg-slate-800 transition-colors shadow-2xs"
              >
                {copyState === 'edited' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>Copy This Edited Version</span>
              </button>
            </div>
          </div>

          <p className="text-xs text-slate-500">
            Kayo-kayo lang ang mag-eedit dito freely. You can add extra bullets, edit notes, change names or times directly before sending to management or chat groups.
          </p>

          <textarea
            value={liveReportText}
            onChange={(e) => {
              setLiveReportText(e.target.value);
              setIsManuallyEdited(true);
            }}
            rows={22}
            className="w-full text-xs font-mono p-4 rounded-lg bg-slate-50 border border-slate-300 text-slate-900 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-slate-900 leading-relaxed resize-y"
            placeholder="Type or paste your daily progress report here..."
          />

          <div className="flex items-center justify-between text-xs text-slate-400 font-mono">
            <span>Characters: {liveReportText.length} · Words: {liveReportText.trim() ? liveReportText.trim().split(/\s+/).length : 0}</span>
            <span>Ready for copy & paste to Viber, Messenger, Google Docs, or Email</span>
          </div>
        </div>
      )}

      {activeViewMode === 'preview' && (
        <div className="bg-white border border-slate-300 rounded-xl shadow-sm p-6 sm:p-10 font-sans print:border-none print:shadow-none print:p-0">
          <div className="border-b border-slate-200 pb-4 mb-6">
            <div className="flex items-start justify-between">
              <div>
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
                  Daily Progress Report
                </h1>
                <p className="text-sm font-semibold text-slate-600 mt-1">
                  {formattedDate}
                </p>
              </div>
              <div className="text-right">
                <span className="text-xs font-mono uppercase tracking-widest text-slate-400">
                  ALPHA PREMIER GROUP
                </span>
                <p className="text-xs text-slate-500">
                  Official Operations Dispatch
                </p>
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-100">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                REMINDERS
              </h2>
              <p className="text-xs text-slate-600 mt-1 pl-4">
                {config.remindersText}
              </p>
            </div>
          </div>

          <div className="mb-8">
            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-3">
              1. INDIVIDUAL TASKS
            </h2>

            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3 w-40">ASSIGNED PERSON</th>
                    <th className="py-2.5 px-3">TASKS</th>
                    <th className="py-2.5 px-3 w-28">TIME</th>
                    <th className="py-2.5 px-3 w-28">STATUS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tasksByMember.map(({ member, tasks: mTasks }) => (
                    <tr key={member.id} className="hover:bg-slate-50/60 align-top">
                      <td className="py-3 px-3 font-semibold text-slate-900 whitespace-nowrap bg-slate-50/30">
                        <div>
                          <span>{member.name}</span>
                          <div className="text-xs font-normal text-slate-400">
                            {member.role}
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-3">
                        <div className="space-y-2">
                          {mTasks.map((t) => (
                            <div key={t.id} className="text-slate-800">
                              <div className="font-medium">• {t.title}</div>
                              {(t.listingsCount || t.inquiriesCount) && (
                                <div className="text-xs text-amber-700 font-semibold pl-3 font-mono">
                                  {[
                                    t.listingsCount ? `${t.listingsCount} listing${t.listingsCount > 1 ? 's' : ''}` : null,
                                    t.inquiriesCount ? `${t.inquiriesCount} inquir${t.inquiriesCount > 1 ? 'ies' : 'y'}` : null,
                                  ]
                                    .filter(Boolean)
                                    .join(', ')}
                                </div>
                              )}
                              {t.details && t.details.length > 0 && (
                                <ul className="pl-4 mt-1 space-y-0.5 text-xs text-slate-600">
                                  {t.details.map((d, dIdx) => (
                                    <li key={dIdx} className="leading-snug">
                                      * {d}
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          ))}
                        </div>
                      </td>

                      <td className="py-3 px-3 text-slate-600 font-mono text-xs">
                        {mTasks.map((t) => (
                          <div key={t.id} className="h-6 flex items-center">
                            {t.time || '—'}
                          </div>
                        ))}
                      </td>

                      <td className="py-3 px-3">
                        {mTasks.map((t) => (
                          <div key={t.id} className="h-6 flex items-center">
                            <span
                              className={`text-xs font-semibold ${
                                t.status === 'Completed'
                                  ? 'text-emerald-700'
                                  : t.status === 'In progress'
                                  ? 'text-amber-700'
                                  : 'text-slate-500'
                              }`}
                            >
                              {t.status}
                            </span>
                          </div>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {config.includeGroupTasks && (
            <div className="mb-8">
              <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-3">
                2. GROUP TASKS
              </h2>

              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3 w-48">ASSIGNED PERSONS</th>
                      <th className="py-2.5 px-3">TASKS</th>
                      <th className="py-2.5 px-3 w-28">TIME</th>
                      <th className="py-2.5 px-3 w-28">STATUS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {groupTasks.length > 0 ? (
                      groupTasks.map((gt) => (
                        <tr key={gt.id} className="hover:bg-slate-50/60 align-top">
                          <td className="py-3 px-3 font-semibold text-slate-900">
                            {gt.groupMembers?.join(', ') || 'Team Members'}
                          </td>
                          <td className="py-3 px-3 text-slate-800 font-medium">
                            • {gt.title}
                            {gt.details && (
                              <ul className="pl-4 mt-1 space-y-0.5 text-xs text-slate-600">
                                {gt.details.map((d, i) => (
                                  <li key={i}>* {d}</li>
                                ))}
                              </ul>
                            )}
                          </td>
                          <td className="py-3 px-3 text-slate-600 font-mono text-xs">
                            {gt.time || '—'}
                          </td>
                          <td className="py-3 px-3">
                            <span
                              className={`text-xs font-semibold ${
                                gt.status === 'Completed'
                                  ? 'text-emerald-700'
                                  : gt.status === 'In progress'
                                  ? 'text-amber-700'
                                  : 'text-slate-500'
                              }`}
                            >
                              {gt.status}
                            </span>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={4} className="py-4 px-3 text-slate-400 text-center italic">
                          No separate group tasks logged for this date.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {config.includePostingTimetable && (
            <div className="mb-8">
              <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-3">
                3. POSTING & JOINING TIMETABLES
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {(['WAREHOUSE TEAM', 'COMMERCIAL SPACE TEAM', 'OFFICE SPACE TEAM'] as const).map((tm) => {
                  const teamSlots = schedule.filter((s) => s.team === tm);
                  return (
                    <div key={tm} className="border border-slate-200 rounded-lg p-3 bg-slate-50/50">
                      <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide border-b border-slate-200 pb-1.5 mb-2">
                        {tm}
                      </h3>
                      <div className="space-y-1.5 text-xs">
                        {teamSlots.map((s) => (
                          <div key={s.id} className="flex items-center justify-between text-xs py-0.5">
                            <span className="text-slate-600">
                              {s.type} ({s.time})
                            </span>
                            <span
                              className={`font-semibold ${
                                s.status === 'Completed'
                                  ? 'text-emerald-700'
                                  : s.status === 'In progress'
                                  ? 'text-amber-700'
                                  : 'text-slate-400'
                              }`}
                            >
                              {s.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="pt-6 border-t border-slate-200">
            <div className="w-64">
              <div className="text-xs text-slate-500 mb-2">Prepared By:</div>
              <div className="text-sm font-bold text-slate-900 tracking-wide uppercase">
                {config.preparedByPrefix} {config.preparedByName}
              </div>
              <div className="text-xs text-slate-600">
                {config.preparedByTitle}
              </div>
              <div className="text-xs text-slate-400 font-mono mt-0.5">
                Alpha Premier Realty & Management
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
