import React, { useState } from 'react';
import { X, UserPlus, CheckCircle2, Shield } from 'lucide-react';
import { TeamMember, Department } from '../types';

interface AddMemberModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAddMember: (member: Omit<TeamMember, 'id'>) => void;
}

const AVATAR_COLORS = [
  'bg-blue-600',
  'bg-emerald-600',
  'bg-purple-600',
  'bg-amber-600',
  'bg-rose-600',
  'bg-teal-600',
  'bg-indigo-600',
  'bg-cyan-600',
  'bg-orange-600',
];

export const AddMemberModal: React.FC<AddMemberModalProps> = ({
  isOpen,
  onClose,
  onAddMember,
}) => {
  const [name, setName] = useState('');
  const [prefix, setPrefix] = useState<'SIR' | 'MA\'AM' | 'MR.' | 'MS.'>('SIR');
  const [role, setRole] = useState('Marketing Intern');
  const [department, setDepartment] = useState<Department>('Marketing');
  const [isIntern, setIsIntern] = useState(true);
  const [accounts, setAccounts] = useState('');

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const assignedAccounts = accounts
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean);

    const randomColor = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];

    onAddMember({
      name: name.trim(),
      prefix,
      role: role.trim() || 'Intern',
      department,
      isIntern,
      avatarColor: randomColor,
      assignedAccounts: assignedAccounts.length > 0 ? assignedAccounts : undefined,
      isCustom: true,
    });

    setName('');
    setRole('Marketing Intern');
    setAccounts('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-xl shadow-2xl max-w-md w-full border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-900 text-white">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
              <UserPlus className="w-4 h-4 text-emerald-400" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white tracking-tight">
                Add Team Member / Intern
              </h2>
              <p className="text-xs text-slate-300">
                Walang limit — add any new intern or staff member anytime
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

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs text-slate-700">
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block font-semibold text-slate-900 mb-1">Prefix</label>
              <select
                value={prefix}
                onChange={(e) => setPrefix(e.target.value as any)}
                className="w-full px-2.5 py-1.5 rounded bg-white border border-slate-200 text-slate-900 focus:outline-hidden focus:ring-1 focus:ring-slate-900 font-medium"
              >
                <option value="SIR">SIR</option>
                <option value="MA'AM">MA'AM</option>
                <option value="MR.">MR.</option>
                <option value="MS.">MS.</option>
              </select>
            </div>

            <div className="col-span-2">
              <label className="block font-semibold text-slate-900 mb-1">Full Name / Nickname</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Prince, Joshua, Sarah"
                required
                className="w-full px-2.5 py-1.5 rounded bg-white border border-slate-200 text-slate-900 focus:outline-hidden focus:ring-1 focus:ring-slate-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-900 mb-1">Department</label>
              <select
                value={department}
                onChange={(e) => setDepartment(e.target.value as Department)}
                className="w-full px-2.5 py-1.5 rounded bg-white border border-slate-200 text-slate-900 focus:outline-hidden focus:ring-1 focus:ring-slate-900 font-medium"
              >
                <option value="Marketing">Marketing</option>
                <option value="IT">IT</option>
                <option value="Admin & HR">Admin & HR</option>
                <option value="Operations">Operations</option>
                <option value="Executive">Executive</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-900 mb-1">Role Title</label>
              <input
                type="text"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                placeholder="e.g. IT Intern, Marketing Associate"
                required
                className="w-full px-2.5 py-1.5 rounded bg-white border border-slate-200 text-slate-900 focus:outline-hidden focus:ring-1 focus:ring-slate-900"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-900 mb-1">
              Assigned FB/Viber Accounts (Optional)
            </label>
            <input
              type="text"
              value={accounts}
              onChange={(e) => setAccounts(e.target.value)}
              placeholder="e.g. Clint Legazpi, Nathan Chua (comma-separated)"
              className="w-full px-2.5 py-1.5 rounded bg-white border border-slate-200 text-slate-900 focus:outline-hidden focus:ring-1 focus:ring-slate-900"
            />
          </div>

          <div className="flex items-center gap-2 pt-1">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isIntern}
                onChange={(e) => setIsIntern(e.target.checked)}
                className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
              />
              <span className="font-medium text-slate-800">Is this person an intern?</span>
            </label>
          </div>

          <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded bg-slate-900 hover:bg-slate-800 text-white font-semibold flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>Add Member</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
