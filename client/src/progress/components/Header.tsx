import React from 'react';
import { TeamMember } from '../types';
import {
  Building2,
  Calendar,
  CheckSquare,
  FileText,
  Clock,
  Sparkles,
  BarChart3,
  Briefcase,
  Plus,
  UserCheck
} from 'lucide-react';

interface HeaderProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  selectedDate: string;
  setSelectedDate: (date: string) => void;
  currentUser: TeamMember;
  setCurrentUser: (member: TeamMember) => void;
  members: TeamMember[];
  onOpenTaskModal: () => void;
  onOpenPitchModal: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  setActiveTab,
  selectedDate,
  setSelectedDate,
  currentUser,
  setCurrentUser,
  members,
  onOpenTaskModal,
  onOpenPitchModal,
}) => {
  return (
    <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-xs">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 gap-6">
          <div className="flex items-center gap-3 shrink-0">
            <div className="w-9 h-9 rounded-lg bg-slate-900 flex items-center justify-center text-amber-400 font-bold text-lg shadow-xs">
              <Building2 className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <span className="text-base font-bold text-slate-900 tracking-tight whitespace-nowrap">
                Alpha Premier Group
              </span>
              <span className="hidden sm:inline-block ml-2 text-xs text-slate-500 font-medium">
                Operations & Progress Hub
              </span>
            </div>
          </div>

          <nav className="hidden md:flex items-center gap-1 text-sm font-medium">
            <button
              onClick={() => setActiveTab('tracker')}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'tracker'
                  ? 'bg-slate-100 text-slate-900 font-semibold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <CheckSquare className="w-4 h-4" />
              <span>Daily Tasks</span>
            </button>

            <button
              onClick={() => setActiveTab('generator')}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'generator'
                  ? 'bg-slate-100 text-slate-900 font-semibold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <FileText className="w-4 h-4" />
              <span>Generate DPR</span>
            </button>

            <button
              onClick={() => setActiveTab('timetable')}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'timetable'
                  ? 'bg-slate-100 text-slate-900 font-semibold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <Clock className="w-4 h-4" />
              <span>Posting Schedule</span>
            </button>

            <button
              onClick={() => setActiveTab('operations')}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'operations'
                  ? 'bg-slate-100 text-slate-900 font-semibold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <Briefcase className="w-4 h-4" />
              <span>Operations & Cleaners</span>
            </button>

            <button
              onClick={() => setActiveTab('productivity')}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'productivity'
                  ? 'bg-slate-100 text-slate-900 font-semibold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              <span>Productivity</span>
            </button>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              onClick={onOpenPitchModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors whitespace-nowrap"
              title="View the proposal pitch deck to present to management"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-600" />
              <span className="hidden sm:inline">System Proposal</span>
              <span className="sm:hidden">Pitch</span>
            </button>

            <button
              onClick={onOpenTaskModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-xs transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Log Task</span>
            </button>
          </div>
        </div>
      </div>

      <div className="bg-slate-50 border-t border-slate-100 px-4 sm:px-6 lg:px-8 py-2">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 font-medium flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              Report Date:
            </span>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="text-xs font-mono font-medium px-2 py-1 rounded bg-white border border-slate-200 text-slate-800 focus:outline-hidden focus:ring-1 focus:ring-slate-900"
            />
            <span className="text-xs text-slate-400 hidden lg:inline">· Alpha Premier Realty Brokerage Hub</span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 font-medium flex items-center gap-1">
              <UserCheck className="w-3.5 h-3.5 text-slate-400" />
              Working as:
            </span>
            <select
              value={currentUser.id}
              onChange={(e) => {
                const found = members.find((m) => m.id === e.target.value);
                if (found) setCurrentUser(found);
              }}
              className="text-xs font-medium px-2 py-1 rounded bg-white border border-slate-200 text-slate-800 focus:outline-hidden focus:ring-1 focus:ring-slate-900 cursor-pointer"
            >
              <optgroup label="Marketing Team">
                {members.filter(m => m.department === 'Marketing').map(m => (
                  <option key={m.id} value={m.id}>
                    {m.prefix} {m.name} ({m.role})
                  </option>
                ))}
              </optgroup>
              <optgroup label="IT Team">
                {members.filter(m => m.department === 'IT').map(m => (
                  <option key={m.id} value={m.id}>
                    {m.prefix} {m.name} ({m.role})
                  </option>
                ))}
              </optgroup>
              <optgroup label="Admin & HR Team">
                {members.filter(m => m.department === 'Admin & HR').map(m => (
                  <option key={m.id} value={m.id}>
                    {m.prefix} {m.name} ({m.role})
                  </option>
                ))}
              </optgroup>
              <optgroup label="Executive">
                {members.filter(m => m.department === 'Executive').map(m => (
                  <option key={m.id} value={m.id}>
                    {m.prefix} {m.name} ({m.role})
                  </option>
                ))}
              </optgroup>
            </select>
          </div>
        </div>

        <div className="md:hidden flex items-center justify-between gap-1 mt-2 overflow-x-auto pb-1 pt-1 border-t border-slate-200/60">
          {[
            { id: 'tracker', label: 'Tasks', icon: CheckSquare },
            { id: 'generator', label: 'DPR', icon: FileText },
            { id: 'timetable', label: 'Schedule', icon: Clock },
            { id: 'operations', label: 'Operations', icon: Briefcase },
            { id: 'productivity', label: 'Stats', icon: BarChart3 },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`flex items-center gap-1 px-2.5 py-1 text-xs rounded font-medium whitespace-nowrap shrink-0 ${
                  activeTab === item.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-200/50'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </header>
  );
};
