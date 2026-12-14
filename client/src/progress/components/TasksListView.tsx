import React, { useState } from 'react';
import {
  Search,
  Plus,
  CheckCircle2,
  Clock,
  AlertCircle,
  Trash2,
  UserPlus,
  Edit2,
  Check,
  X,
  CornerDownLeft,
  Building,
  MessageSquare,
  Share2
} from 'lucide-react';
import { TaskItem, TeamMember, TaskStatus, TaskCategory } from '../types';

interface TasksListViewProps {
  tasks: TaskItem[];
  members: TeamMember[];
  selectedDate: string;
  onUpdateTaskStatus: (taskId: string, newStatus: TaskStatus) => void;
  onDeleteTask: (taskId: string) => void;
  onOpenTaskModal: () => void;
  onOpenAddMember: () => void;
  onQuickAddTask: (memberId: string, title: string, category: TaskCategory) => void;
  onUpdateTask: (taskId: string, updates: Partial<TaskItem>) => void;
  onAdjustCounter: (taskId: string, field: 'listingsCount' | 'inquiriesCount', delta: number) => void;
  onAddDetail: (taskId: string, text: string) => void;
  onRemoveDetail: (taskId: string, index: number) => void;
  onUpdateDetail: (taskId: string, index: number, text: string) => void;
  onDeleteMember?: (memberId: string) => void;
}

export const TasksListView: React.FC<TasksListViewProps> = ({
  tasks,
  members,
  selectedDate,
  onUpdateTaskStatus,
  onDeleteTask,
  onOpenTaskModal,
  onOpenAddMember,
  onQuickAddTask,
  onUpdateTask,
  onAdjustCounter,
  onAddDetail,
  onRemoveDetail,
  onUpdateDetail,
  onDeleteMember,
}) => {
  const [selectedDept, setSelectedDept] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [quickInputs, setQuickInputs] = useState<Record<string, string>>({});
  const [quickCategories, setQuickCategories] = useState<Record<string, TaskCategory>>({});

  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  const [editingTitleValue, setEditingTitleValue] = useState<string>('');

  const [editingDetail, setEditingDetail] = useState<{ taskId: string; index: number; text: string } | null>(null);
  const [newDetailInputs, setNewDetailInputs] = useState<Record<string, string>>({});

  const departments = ['All', 'Marketing', 'IT', 'Admin & HR'];
  const statusOptions = ['All', 'Completed', 'In progress', 'Blocked'];

  const categoryOptions: TaskCategory[] = [
    'Social Media Posting',
    'Listings & Inquiries',
    'Drive & Catalog',
    'Ocular Visit',
    'Banking & Finance',
    'Admin & 201 Files',
    'DTR & Payroll',
    'IT & Hardware',
    'Office Logistics & Cleaning',
    'Content & Marketing Video',
    'Safe Space & Team Activity',
    'General Task',
  ];

  const handleQuickAddSubmit = (memberId: string, e: React.FormEvent) => {
    e.preventDefault();
    const text = (quickInputs[memberId] || '').trim();
    if (!text) return;
    const cat = quickCategories[memberId] || 'Social Media Posting';
    onQuickAddTask(memberId, text, cat);
    setQuickInputs((prev) => ({ ...prev, [memberId]: '' }));
  };

  const filteredTasks = tasks.filter((t) => {
    const member = members.find((m) => m.id === t.memberId);
    if (!member) return false;

    if (selectedDept !== 'All' && member.department !== selectedDept) return false;
    if (statusFilter !== 'All' && t.status !== statusFilter) return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const inTitle = t.title.toLowerCase().includes(q);
      const inMember = member.name.toLowerCase().includes(q);
      const inDetails = t.details?.some((d) => d.toLowerCase().includes(q)) || false;
      const inCategory = t.category.toLowerCase().includes(q);
      if (!inTitle && !inMember && !inDetails && !inCategory) return false;
    }

    return true;
  });

  const membersWithTasks = members
    .filter((m) => selectedDept === 'All' || m.department === selectedDept)
    .map((member) => {
      const mTasks = filteredTasks.filter((t) => t.memberId === member.id);
      return { member, tasks: mTasks };
    })
    .filter((group) => group.tasks.length > 0 || !searchQuery.trim());

  return (
    <div className="space-y-6">
      <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search person, property or task..."
            className="w-full text-xs pl-9 pr-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-1 focus:ring-slate-900 focus:bg-white"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
            {departments.map((dept) => (
              <button
                key={dept}
                onClick={() => setSelectedDept(dept)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  selectedDept === dept
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {dept}
              </button>
            ))}
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="text-xs font-medium px-2.5 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 focus:outline-hidden focus:ring-1 focus:ring-slate-900"
          >
            {statusOptions.map((st) => (
              <option key={st} value={st}>
                Status: {st}
              </option>
            ))}
          </select>

          <button
            onClick={onOpenAddMember}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            title="Walang limit: Add any new intern or team member dynamically"
          >
            <UserPlus className="w-3.5 h-3.5 text-emerald-600" />
            <span>+ Add Intern / Staff</span>
          </button>

          <button
            onClick={onOpenTaskModal}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-xs transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Full Task Dialog</span>
          </button>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between text-xs text-slate-500 px-1 gap-2">
        <div className="flex items-center gap-2">
          <span>
            Showing <strong className="text-slate-900 font-semibold">{filteredTasks.length}</strong> tasks for{' '}
            <span className="font-semibold font-mono text-slate-800">{selectedDate}</span>
          </span>
          <span className="text-slate-300">·</span>
          <span className="text-emerald-700 font-medium bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200/50">
            ✓ Direct editing enabled — no locks or limits
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span>Completed: <strong className="text-emerald-700 font-mono">{filteredTasks.filter(t => t.status === 'Completed').length}</strong></span>
          <span>In Progress: <strong className="text-amber-700 font-mono">{filteredTasks.filter(t => t.status === 'In progress').length}</strong></span>
          <span>Blocked: <strong className="text-rose-700 font-mono">{filteredTasks.filter(t => t.status === 'Blocked').length}</strong></span>
        </div>
      </div>

      {membersWithTasks.length > 0 ? (
        <div className="space-y-5">
          {membersWithTasks.map(({ member, tasks: mTasks }) => {
            if (mTasks.length === 0 && searchQuery.trim()) return null;

            return (
              <div
                key={member.id}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs hover:border-slate-300 transition-colors"
              >
                <div className="p-4 bg-slate-50/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className={`w-8 h-8 rounded-full ${member.avatarColor} text-white flex items-center justify-center font-bold text-xs shadow-xs`}>
                      {member.name.substring(0, 2).toUpperCase()}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          {member.prefix} {member.name}
                        </span>
                        <span className="text-xs text-slate-400">·</span>
                        <span className="text-xs font-medium text-slate-600">
                          {member.role}
                        </span>
                        {member.isCustom && (
                          <span className="text-[10px] bg-slate-200 text-slate-700 px-1.5 py-0.2 rounded font-medium">
                            Added
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500">
                        {member.department} {member.assignedAccounts && `· Accounts: ${member.assignedAccounts.join(', ')}`}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="text-xs font-mono font-semibold text-slate-600 tabular-nums bg-white px-2.5 py-1 rounded-md border border-slate-200 shadow-2xs">
                      {mTasks.filter((t) => t.status === 'Completed').length} / {mTasks.length} Done
                    </span>
                    {member.isCustom && onDeleteMember && (
                      <button
                        onClick={() => onDeleteMember(member.id)}
                        className="text-xs text-slate-400 hover:text-rose-600 p-1"
                        title="Remove member"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {mTasks.length > 0 ? (
                  <div className="divide-y divide-slate-100">
                    {mTasks.map((task) => (
                      <div
                        key={task.id}
                        className="p-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-start justify-between gap-3 hover:bg-slate-50/50 transition-colors group"
                      >
                        <div className="flex-1 space-y-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            {editingTitleId === task.id ? (
                              <div className="flex items-center gap-1.5 flex-1 min-w-[240px]">
                                <input
                                  type="text"
                                  value={editingTitleValue}
                                  onChange={(e) => setEditingTitleValue(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      onUpdateTask(task.id, { title: editingTitleValue.trim() });
                                      setEditingTitleId(null);
                                    } else if (e.key === 'Escape') {
                                      setEditingTitleId(null);
                                    }
                                  }}
                                  autoFocus
                                  className="text-xs font-bold text-slate-900 px-2 py-1 rounded bg-white border border-slate-300 w-full focus:outline-hidden focus:ring-1 focus:ring-slate-900"
                                />
                                <button
                                  onClick={() => {
                                    onUpdateTask(task.id, { title: editingTitleValue.trim() });
                                    setEditingTitleId(null);
                                  }}
                                  className="p-1 rounded bg-emerald-600 text-white hover:bg-emerald-700"
                                  title="Save title"
                                >
                                  <Check className="w-3 h-3" />
                                </button>
                                <button
                                  onClick={() => setEditingTitleId(null)}
                                  className="p-1 rounded bg-slate-200 text-slate-700 hover:bg-slate-300"
                                  title="Cancel"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-1.5">
                                <span
                                  onClick={() => {
                                    setEditingTitleId(task.id);
                                    setEditingTitleValue(task.title);
                                  }}
                                  className="text-xs font-bold text-slate-900 hover:text-blue-700 hover:underline cursor-pointer"
                                  title="Click to edit task title"
                                >
                                  • {task.title}
                                </span>
                                <button
                                  onClick={() => {
                                    setEditingTitleId(task.id);
                                    setEditingTitleValue(task.title);
                                  }}
                                  className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-slate-700 p-0.5 transition-opacity"
                                  title="Edit title"
                                >
                                  <Edit2 className="w-3 h-3" />
                                </button>
                              </div>
                            )}

                            {task.time && (
                              <span className="text-[11px] font-mono text-slate-500 px-1.5 py-0.5 rounded bg-slate-100">
                                {task.time}
                              </span>
                            )}

                            {task.category && (
                              <span className="text-[11px] text-slate-400">
                                ({task.category})
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-3 text-xs font-mono flex-wrap">
                            <div className="inline-flex items-center gap-1 bg-amber-50 border border-amber-200/70 rounded-md px-1.5 py-0.5">
                              <span className="text-amber-800 font-semibold mr-1">
                                {task.listingsCount ?? 0} listings
                              </span>
                              <button
                                onClick={() => onAdjustCounter(task.id, 'listingsCount', -1)}
                                className="w-4 h-4 rounded bg-white hover:bg-amber-100 text-amber-900 border border-amber-200 flex items-center justify-center font-bold text-xs leading-none"
                                title="Decrease listings"
                              >
                                -
                              </button>
                              <button
                                onClick={() => onAdjustCounter(task.id, 'listingsCount', 1)}
                                className="w-4 h-4 rounded bg-amber-600 hover:bg-amber-700 text-white flex items-center justify-center font-bold text-xs leading-none"
                                title="Increase listings (+1)"
                              >
                                +
                              </button>
                            </div>

                            <div className="inline-flex items-center gap-1 bg-blue-50 border border-blue-200/70 rounded-md px-1.5 py-0.5">
                              <span className="text-blue-800 font-semibold mr-1">
                                {task.inquiriesCount ?? 0} inquiries
                              </span>
                              <button
                                onClick={() => onAdjustCounter(task.id, 'inquiriesCount', -1)}
                                className="w-4 h-4 rounded bg-white hover:bg-blue-100 text-blue-900 border border-blue-200 flex items-center justify-center font-bold text-xs leading-none"
                                title="Decrease inquiries"
                              >
                                -
                              </button>
                              <button
                                onClick={() => onAdjustCounter(task.id, 'inquiriesCount', 1)}
                                className="w-4 h-4 rounded bg-blue-600 hover:bg-blue-700 text-white flex items-center justify-center font-bold text-xs leading-none"
                                title="Increase inquiries (+1)"
                              >
                                +
                              </button>
                            </div>
                          </div>

                          <div className="space-y-1 pl-3 text-xs text-slate-600">
                            {task.details && task.details.map((d, dIdx) => (
                              <div key={dIdx} className="flex items-center gap-2 group/bullet">
                                <span className="text-slate-400 font-mono">*</span>
                                {editingDetail?.taskId === task.id && editingDetail.index === dIdx ? (
                                  <div className="flex items-center gap-1 flex-1">
                                    <input
                                      type="text"
                                      value={editingDetail.text}
                                      onChange={(e) => setEditingDetail({ ...editingDetail, text: e.target.value })}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          onUpdateDetail(task.id, dIdx, editingDetail.text);
                                          setEditingDetail(null);
                                        } else if (e.key === 'Escape') {
                                          setEditingDetail(null);
                                        }
                                      }}
                                      autoFocus
                                      className="text-xs px-2 py-0.5 rounded bg-white border border-slate-300 w-full focus:outline-hidden focus:ring-1 focus:ring-slate-900"
                                    />
                                    <button
                                      onClick={() => {
                                        onUpdateDetail(task.id, dIdx, editingDetail.text);
                                        setEditingDetail(null);
                                      }}
                                      className="p-1 rounded bg-emerald-600 text-white hover:bg-emerald-700"
                                    >
                                      <Check className="w-3 h-3" />
                                    </button>
                                  </div>
                                ) : (
                                  <span
                                    onClick={() => setEditingDetail({ taskId: task.id, index: dIdx, text: d })}
                                    className="hover:text-slate-900 hover:underline cursor-pointer flex-1"
                                    title="Click to edit detail"
                                  >
                                    {d}
                                  </span>
                                )}

                                <button
                                  onClick={() => onRemoveDetail(task.id, dIdx)}
                                  className="opacity-0 group-hover/bullet:opacity-100 text-slate-300 hover:text-rose-600 p-0.5"
                                  title="Delete bullet"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            ))}

                            <div className="pt-1 flex items-center gap-1.5 max-w-md">
                              <input
                                type="text"
                                value={newDetailInputs[task.id] || ''}
                                onChange={(e) => setNewDetailInputs({ ...newDetailInputs, [task.id]: e.target.value })}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    const val = (newDetailInputs[task.id] || '').trim();
                                    if (val) {
                                      onAddDetail(task.id, val);
                                      setNewDetailInputs({ ...newDetailInputs, [task.id]: '' });
                                    }
                                  }
                                }}
                                placeholder="+ Add property location, account, or note..."
                                className="text-[11px] px-2 py-0.5 rounded bg-slate-50 border border-slate-200 text-slate-800 placeholder:text-slate-400 w-full focus:bg-white focus:outline-hidden focus:ring-1 focus:ring-slate-900"
                              />
                              {newDetailInputs[task.id]?.trim() && (
                                <button
                                  onClick={() => {
                                    const val = (newDetailInputs[task.id] || '').trim();
                                    if (val) {
                                      onAddDetail(task.id, val);
                                      setNewDetailInputs({ ...newDetailInputs, [task.id]: '' });
                                    }
                                  }}
                                  className="text-[11px] font-semibold bg-slate-800 text-white px-2 py-0.5 rounded hover:bg-slate-700 shrink-0"
                                >
                                  Add
                                </button>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 self-end sm:self-start mt-2 sm:mt-0">
                          <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
                            {(['Completed', 'In progress', 'Blocked'] as TaskStatus[]).map((st) => (
                              <button
                                key={st}
                                onClick={() => onUpdateTaskStatus(task.id, st)}
                                className={`px-2 py-1 text-xs font-medium rounded transition-colors ${
                                  task.status === st
                                    ? st === 'Completed'
                                      ? 'bg-emerald-600 text-white font-semibold'
                                      : st === 'In progress'
                                      ? 'bg-amber-600 text-white font-semibold'
                                      : 'bg-slate-700 text-white font-semibold'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                {st}
                              </button>
                            ))}
                          </div>

                          <button
                            onClick={() => onDeleteTask(task.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 transition-colors rounded hover:bg-slate-100"
                            title="Delete task"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-4 text-center text-xs text-slate-400 italic">
                    No tasks logged for {member.name} on this date yet.
                  </div>
                )}

                <form
                  onSubmit={(e) => handleQuickAddSubmit(member.id, e)}
                  className="p-3 bg-slate-50/50 border-t border-slate-100 flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
                >
                  <div className="flex-1 relative">
                    <input
                      type="text"
                      value={quickInputs[member.id] || ''}
                      onChange={(e) => setQuickInputs({ ...quickInputs, [member.id]: e.target.value })}
                      placeholder={`+ Type task for ${member.name} and press Enter (walang limit)...`}
                      className="w-full text-xs px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-1 focus:ring-slate-900 shadow-2xs"
                    />
                  </div>

                  <select
                    value={quickCategories[member.id] || 'Social Media Posting'}
                    onChange={(e) => setQuickCategories({ ...quickCategories, [member.id]: e.target.value as TaskCategory })}
                    className="text-xs px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 font-medium"
                  >
                    {categoryOptions.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>

                  <button
                    type="submit"
                    disabled={!(quickInputs[member.id] || '').trim()}
                    className="inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-40 rounded-lg shadow-2xs transition-colors shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Task</span>
                  </button>
                </form>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-slate-500 space-y-3">
          <AlertCircle className="w-8 h-8 text-slate-400 mx-auto" />
          <h3 className="text-sm font-bold text-slate-900">No tasks found matching filter</h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            Try adjusting your search query, selecting another department, or click "+ Add Intern / Staff" to register team members.
          </p>
          <div className="flex items-center justify-center gap-2 pt-2">
            <button
              onClick={onOpenAddMember}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg shadow-xs"
            >
              <UserPlus className="w-4 h-4 text-emerald-600" />
              <span>+ Add Intern / Staff</span>
            </button>
            <button
              onClick={onOpenTaskModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>Log Task for {selectedDate}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
