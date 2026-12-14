import React, { useState, useEffect } from 'react';
import {
  X,
  Plus,
  CheckCircle2,
  Clock,
  Building2,
  Tag,
  Users,
  Flame,
  Trash2
} from 'lucide-react';
import { TeamMember, TaskItem, TaskCategory, TaskStatus } from '../types';
import { COMMON_HOT_LISTINGS } from '../data/initialData';

interface TaskLoggerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveTask: (task: Omit<TaskItem, 'id'>) => void;
  members: TeamMember[];
  currentUser: TeamMember;
  selectedDate: string;
}

const CATEGORIES: { label: TaskCategory; icon: string }[] = [
  { label: 'Listings & Inquiries', icon: '🔍' },
  { label: 'Social Media Posting', icon: '📱' },
  { label: 'Drive & Catalog', icon: '📁' },
  { label: 'Ocular Visit', icon: '🚗' },
  { label: 'Banking & Finance', icon: '🏦' },
  { label: 'Admin & 201 Files', icon: '📋' },
  { label: 'DTR & Payroll', icon: '⏱️' },
  { label: 'IT & Hardware', icon: '💻' },
  { label: 'Office Logistics & Cleaning', icon: '🧹' },
  { label: 'Content & Marketing Video', icon: '🎬' },
  { label: 'Safe Space & Team Activity', icon: '🤝' },
  { label: 'General Task', icon: '📌' },
];

export const TaskLoggerModal: React.FC<TaskLoggerModalProps> = ({
  isOpen,
  onClose,
  onSaveTask,
  members,
  currentUser,
  selectedDate,
}) => {
  const [memberId, setMemberId] = useState<string>(currentUser.id);
  const [title, setTitle] = useState<string>('');
  const [category, setCategory] = useState<TaskCategory>('Listings & Inquiries');
  const [time, setTime] = useState<string>('');
  const [status, setStatus] = useState<TaskStatus>('Completed');
  const [listingsCount, setListingsCount] = useState<number>(0);
  const [inquiriesCount, setInquiriesCount] = useState<number>(0);
  const [detailInput, setDetailInput] = useState<string>('');
  const [details, setDetails] = useState<string[]>([]);
  const [isGroupTask, setIsGroupTask] = useState<boolean>(false);
  const [groupMembers, setGroupMembers] = useState<string[]>([]);

  useEffect(() => {
    if (isOpen) {
      setMemberId(currentUser.id);
      setTitle('');
      setCategory('Listings & Inquiries');
      setTime('');
      setStatus('Completed');
      setListingsCount(0);
      setInquiriesCount(0);
      setDetailInput('');
      setDetails([]);
      setIsGroupTask(false);
      setGroupMembers([]);
    }
  }, [isOpen, currentUser]);

  const handleCategoryChange = (newCat: TaskCategory) => {
    setCategory(newCat);
    if (!title || title.startsWith('Look for') || title.startsWith('Posting') || title.startsWith('Clean')) {
      if (newCat === 'Listings & Inquiries') {
        setTitle('Look for listings and inquiries');
      } else if (newCat === 'Social Media Posting') {
        setTitle('Posting to FB Groups & Marketplace');
      } else if (newCat === 'Office Logistics & Cleaning') {
        setTitle('Clean assigned workplace and office area');
      } else if (newCat === 'DTR & Payroll') {
        setTitle('Cross-check physical DTR and attendance system');
      } else if (newCat === 'Banking & Finance') {
        setTitle('Cheque deposit & bank run at BPI / AUB');
      } else if (newCat === 'Ocular Visit') {
        setTitle('Property Ocular Site Inspection');
      } else if (newCat === 'Drive & Catalog') {
        setTitle('Add Property Listings to Google Drive');
      }
    }
  };

  const handleAddDetail = (item: string) => {
    const trimmed = item.trim();
    if (trimmed && !details.includes(trimmed)) {
      setDetails([...details, trimmed]);
      setDetailInput('');
    }
  };

  const handleRemoveDetail = (index: number) => {
    setDetails(details.filter((_, i) => i !== index));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    onSaveTask({
      date: selectedDate,
      memberId,
      title: title.trim(),
      category,
      time: time.trim() || undefined,
      status,
      listingsCount: category === 'Listings & Inquiries' ? listingsCount : undefined,
      inquiriesCount: category === 'Listings & Inquiries' ? inquiriesCount : undefined,
      details: details.length > 0 ? details : undefined,
      isGroupTask,
      groupMembers: isGroupTask ? groupMembers : undefined,
    });

    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6">
      <div className="bg-white rounded-xl shadow-2xl max-w-2xl w-full max-h-[92vh] flex flex-col border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-900 text-white shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center">
              <Plus className="w-4 h-4 text-amber-400" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white tracking-tight">
                Log Work Task · {selectedDate}
              </h2>
              <p className="text-xs text-slate-300">
                Record your daily activity for automated Daily Progress Reporting
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5 text-xs text-slate-700">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-900 mb-1">
                Assigned Team Member
              </label>
              <select
                value={memberId}
                onChange={(e) => setMemberId(e.target.value)}
                className="w-full text-xs font-medium px-3 py-2 rounded-lg bg-white border border-slate-200 text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-slate-900"
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.prefix} {m.name} ({m.role})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-900 mb-1">
                Task Status
              </label>
              <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-lg">
                {(['Completed', 'In progress', 'Blocked'] as TaskStatus[]).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatus(st)}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                      status === st
                        ? st === 'Completed'
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : st === 'In progress'
                          ? 'bg-amber-600 text-white shadow-xs'
                          : 'bg-slate-700 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-900 mb-1.5">
              Task Category
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-36 overflow-y-auto p-1 bg-slate-50 border border-slate-200 rounded-lg">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat.label}
                  type="button"
                  onClick={() => handleCategoryChange(cat.label)}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded text-left text-xs transition-colors ${
                    category === cat.label
                      ? 'bg-slate-900 text-white font-medium'
                      : 'text-slate-700 hover:bg-slate-200/60'
                  }`}
                >
                  <span>{cat.icon}</span>
                  <span className="truncate">{cat.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-900 mb-1">
                Task Description / Title
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Look for listings and inquiries, or Posting on FB"
                required
                className="w-full text-xs px-3 py-2 rounded-lg bg-white border border-slate-200 text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-900 mb-1">
                Time (Optional)
              </label>
              <input
                type="text"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                placeholder="e.g. 9:00 AM or 1-2PM"
                className="w-full text-xs font-mono px-3 py-2 rounded-lg bg-white border border-slate-200 text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-slate-900"
              />
            </div>
          </div>

          {category === 'Listings & Inquiries' && (
            <div className="bg-amber-50/70 border border-amber-200 rounded-lg p-3 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-amber-600" />
                  Listings & Inquiries Counter
                </span>
                <span className="text-xs text-amber-700">Auto-formats in report</span>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="bg-white p-2.5 rounded-lg border border-amber-200">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-semibold text-slate-700">Listings Found</span>
                    <span className="text-sm font-bold font-mono text-amber-700 tabular-nums">
                      {listingsCount}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    {[0, 1, 2, 3, 5].map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => setListingsCount(cnt)}
                        className={`flex-1 py-1 text-xs font-mono font-medium rounded ${
                          listingsCount === cnt
                            ? 'bg-amber-600 text-white'
                            : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                        }`}
                      >
                        {cnt}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="bg-white p-2.5 rounded-lg border border-amber-200">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-semibold text-slate-700">Inquiries Handled</span>
                    <span className="text-sm font-bold font-mono text-blue-700 tabular-nums">
                      {inquiriesCount}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    {[0, 1, 2, 3, 5].map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => setInquiriesCount(cnt)}
                        className={`flex-1 py-1 text-xs font-mono font-medium rounded ${
                          inquiriesCount === cnt
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                        }`}
                      >
                        {cnt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-900">
                Detailed Bullet Points / Property Locations
              </label>
              <span className="text-xs text-slate-400">Click hot tags below or type</span>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={detailInput}
                onChange={(e) => setDetailInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddDetail(detailInput);
                  }
                }}
                placeholder="e.g. Quezon City, 1,200 Novaliches or BGC, 738 Brittany"
                className="flex-1 text-xs px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-900 focus:outline-hidden focus:ring-1 focus:ring-slate-900"
              />
              <button
                type="button"
                onClick={() => handleAddDetail(detailInput)}
                className="px-3 py-1.5 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg transition-colors shrink-0"
              >
                Add Item
              </button>
            </div>

            <div className="flex flex-wrap gap-1 pt-1">
              {COMMON_HOT_LISTINGS.slice(0, 8).map((hot) => (
                <button
                  key={hot}
                  type="button"
                  onClick={() => handleAddDetail(hot)}
                  className="text-xs px-2 py-0.5 rounded bg-slate-100 hover:bg-amber-100 text-slate-600 hover:text-amber-900 border border-slate-200/70 transition-colors"
                >
                  + {hot}
                </button>
              ))}
            </div>

            {details.length > 0 && (
              <div className="mt-2 space-y-1 p-2 bg-slate-50 border border-slate-200 rounded-lg max-h-36 overflow-y-auto">
                {details.map((d, idx) => (
                  <div key={idx} className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-white border border-slate-200/80 text-xs">
                    <span className="text-slate-800 truncate">• {d}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveDetail(idx)}
                      className="text-slate-400 hover:text-rose-600 transition-colors shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-slate-100">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isGroupTask}
                onChange={(e) => setIsGroupTask(e.target.checked)}
                className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
              />
              <span className="text-xs font-semibold text-slate-800">
                Mark as Group Task (Section 2 in official DPR)
              </span>
            </label>

            {isGroupTask && (
              <div className="mt-2 pl-6 space-y-1.5">
                <span className="text-xs text-slate-500">Co-Assigned Persons:</span>
                <div className="flex flex-wrap gap-1.5">
                  {members.map((m) => {
                    const isSelected = groupMembers.includes(m.name);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          if (isSelected) {
                            setGroupMembers(groupMembers.filter((n) => n !== m.name));
                          } else {
                            setGroupMembers([...groupMembers, m.name]);
                          }
                        }}
                        className={`text-xs px-2.5 py-1 rounded font-medium transition-colors ${
                          isSelected
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {m.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-xs transition-colors flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span>Save & Add to DPR</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
