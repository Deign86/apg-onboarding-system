import React, { useState } from 'react';
import {
  Sparkles,
  Car,
  Building,
  CreditCard,
  Clock,
  HeartHandshake,
  Plus,
  CheckCircle2,
  Users,
  MapPin,
  Check
} from 'lucide-react';
import { CleaningDuty, OcularVisit, TeamMember, TaskStatus } from '../types';

interface OperationsBoardProps {
  cleaners: CleaningDuty[];
  onToggleCleaningDuty: (id: string) => void;
  oculars: OcularVisit[];
  onToggleOcular: (id: string) => void;
  onAddOcular: (ocular: Omit<OcularVisit, 'id'>) => void;
  members: TeamMember[];
  selectedDate: string;
}

export const OperationsBoard: React.FC<OperationsBoardProps> = ({
  cleaners,
  onToggleCleaningDuty,
  oculars,
  onToggleOcular,
  onAddOcular,
  members,
  selectedDate,
}) => {
  const [showOcularForm, setShowOcularForm] = useState<boolean>(false);
  const [newProperty, setNewProperty] = useState<string>('');
  const [newLocation, setNewLocation] = useState<string>('');
  const [newClient, setNewClient] = useState<string>('');
  const [newTime, setNewTime] = useState<string>('2:00 PM');
  const [newAssignees, setNewAssignees] = useState<string[]>([]);
  const [newNotes, setNewNotes] = useState<string>('');

  const handleCreateOcular = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProperty || !newLocation) return;

    onAddOcular({
      date: selectedDate,
      property: newProperty.trim(),
      location: newLocation.trim(),
      clientName: newClient.trim() || undefined,
      time: newTime.trim(),
      status: 'In progress',
      assignedMemberIds: newAssignees,
      notes: newNotes.trim() || undefined,
    });

    setNewProperty('');
    setNewLocation('');
    setNewClient('');
    setNewNotes('');
    setNewAssignees([]);
    setShowOcularForm(false);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-amber-700 uppercase tracking-wider">
              Office Logistics & Coordination
            </span>
            <span className="text-xs text-slate-400">·</span>
            <span className="text-xs text-slate-500 font-mono">{selectedDate}</span>
          </div>
          <h2 className="text-lg font-bold text-slate-900 mt-0.5">
            Operations & Office Duties Board
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Centralized coordination for cleaning rotations, property ocular visits, banking runs, and HR wellness activities.
          </p>
        </div>

        <button
          onClick={() => setShowOcularForm(!showOcularForm)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-xs transition-colors shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Schedule Ocular Visit</span>
        </button>
      </div>

      {showOcularForm && (
        <form onSubmit={handleCreateOcular} className="bg-slate-50 border border-slate-200 rounded-xl p-5 text-xs text-slate-700 space-y-4 shadow-sm">
          <div className="flex items-center justify-between pb-2 border-b border-slate-200">
            <h3 className="font-bold text-slate-900 flex items-center gap-2">
              <Car className="w-4 h-4 text-slate-600" />
              Schedule New Property Ocular Visit
            </h3>
            <button
              type="button"
              onClick={() => setShowOcularForm(false)}
              className="text-slate-400 hover:text-slate-700"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-slate-900 mb-1">
                Property / Size
              </label>
              <input
                type="text"
                value={newProperty}
                onChange={(e) => setNewProperty(e.target.value)}
                placeholder="e.g. 1,200 sqm Warehouse"
                required
                className="w-full text-xs px-2.5 py-1.5 rounded bg-white border border-slate-200 text-slate-900 focus:outline-hidden focus:ring-1 focus:ring-slate-900"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-900 mb-1">
                Location
              </label>
              <input
                type="text"
                value={newLocation}
                onChange={(e) => setNewLocation(e.target.value)}
                placeholder="e.g. Novaliches, Quezon City"
                required
                className="w-full text-xs px-2.5 py-1.5 rounded bg-white border border-slate-200 text-slate-900 focus:outline-hidden focus:ring-1 focus:ring-slate-900"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-900 mb-1">
                Client / Company Name
              </label>
              <input
                type="text"
                value={newClient}
                onChange={(e) => setNewClient(e.target.value)}
                placeholder="e.g. Mr. Tan / Logistics Corp"
                className="w-full text-xs px-2.5 py-1.5 rounded bg-white border border-slate-200 text-slate-900 focus:outline-hidden focus:ring-1 focus:ring-slate-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-900 mb-1">
                Time of Inspection
              </label>
              <input
                type="text"
                value={newTime}
                onChange={(e) => setNewTime(e.target.value)}
                placeholder="e.g. 1:30 PM - 3:00 PM"
                className="w-full text-xs font-mono px-2.5 py-1.5 rounded bg-white border border-slate-200 text-slate-900 focus:outline-hidden focus:ring-1 focus:ring-slate-900"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-900 mb-1">
                Notes / Special Requirements
              </label>
              <input
                type="text"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                placeholder="e.g. Bring LOI form, check 40ft container access"
                className="w-full text-xs px-2.5 py-1.5 rounded bg-white border border-slate-200 text-slate-900 focus:outline-hidden focus:ring-1 focus:ring-slate-900"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-900 mb-1">
              Assigned Associates & Interns
            </label>
            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-1.5 bg-white border border-slate-200 rounded">
              {members.map((m) => {
                const isSelected = newAssignees.includes(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      if (isSelected) {
                        setNewAssignees(newAssignees.filter((id) => id !== m.id));
                      } else {
                        setNewAssignees([...newAssignees, m.id]);
                      }
                    }}
                    className={`text-xs px-2 py-0.5 rounded transition-colors ${
                      isSelected
                        ? 'bg-slate-900 text-white font-medium'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {m.name}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowOcularForm(false)}
              className="px-3 py-1.5 rounded bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded bg-slate-900 hover:bg-slate-800 text-white font-semibold"
            >
              Schedule Ocular
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
          <div className="p-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                Daily Cleaners Duty Rotation
              </span>
              <span className="text-xs text-slate-400">·</span>
              <span className="text-xs text-slate-500">Monitored by Admin</span>
            </div>
            <span className="text-xs font-mono font-semibold text-slate-600 tabular-nums">
              {cleaners.filter((c) => c.status === 'Completed').length}/{cleaners.length} Complete
            </span>
          </div>

          <div className="p-4 divide-y divide-slate-100 space-y-3">
            {cleaners.map((c) => {
              const isDone = c.status === 'Completed';
              const assignedNames = c.assignedMemberIds
                .map((id) => members.find((m) => m.id === id)?.name || id)
                .join(', ');

              return (
                <div key={c.id} className="pt-3 first:pt-0 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <button
                      type="button"
                      onClick={() => onToggleCleaningDuty(c.id)}
                      className={`w-5 h-5 rounded mt-0.5 flex items-center justify-center transition-colors shrink-0 ${
                        isDone
                          ? 'bg-emerald-600 text-white'
                          : 'border border-slate-300 text-transparent hover:border-slate-400'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                    </button>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          {c.groupName}: {c.area}
                        </span>
                      </div>
                      <div className="text-xs text-slate-600 mt-0.5">
                        <span className="font-medium text-slate-500">Assigned:</span> {assignedNames}
                      </div>
                      {c.notes && (
                        <div className="text-xs text-slate-400 mt-0.5 italic">
                          "{c.notes}"
                        </div>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onToggleCleaningDuty(c.id)}
                    className={`text-xs px-2 py-1 rounded font-medium transition-colors shrink-0 ${
                      isDone
                        ? 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                        : 'text-slate-600 bg-slate-100 hover:bg-slate-200'
                    }`}
                  >
                    {isDone ? 'Completed' : 'Mark Done'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
          <div className="p-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Car className="w-4 h-4 text-slate-600" />
              <span className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                Property Ocular Site Inspections
              </span>
            </div>
            <span className="text-xs font-mono font-semibold text-slate-600 tabular-nums">
              {oculars.length} Scheduled
            </span>
          </div>

          <div className="p-4 divide-y divide-slate-100 space-y-3">
            {oculars.map((oc) => {
              const isDone = oc.status === 'Completed';
              const assigneeNames = oc.assignedMemberIds
                .map((id) => members.find((m) => m.id === id)?.name || id)
                .join(', ');

              return (
                <div key={oc.id} className="pt-3 first:pt-0 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <button
                      type="button"
                      onClick={() => onToggleOcular(oc.id)}
                      className={`w-5 h-5 rounded mt-0.5 flex items-center justify-center transition-colors shrink-0 ${
                        isDone
                          ? 'bg-emerald-600 text-white'
                          : 'border border-slate-300 text-transparent hover:border-slate-400'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                    </button>
                    <div>
                      <div className="text-xs font-bold text-slate-900">
                        {oc.property} · <span className="font-normal text-slate-500">{oc.location}</span>
                      </div>
                      <div className="text-xs text-slate-600 mt-0.5">
                        {oc.clientName && <span>Client: <strong>{oc.clientName}</strong> · </span>}
                        <span>Time: <strong className="font-mono">{oc.time}</strong></span>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Accompanying: {assigneeNames || 'Pending assignment'}
                      </div>
                      {oc.notes && (
                        <div className="text-xs text-slate-400 mt-0.5 italic">
                          "{oc.notes}"
                        </div>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onToggleOcular(oc.id)}
                    className={`text-xs px-2 py-1 rounded font-medium transition-colors shrink-0 ${
                      isDone
                        ? 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                        : 'text-amber-700 bg-amber-50 hover:bg-amber-100'
                    }`}
                  >
                    {oc.status}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
          <div className="flex items-center gap-2 mb-2 pb-2 border-b border-slate-100">
            <CreditCard className="w-4 h-4 text-emerald-600" />
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
              Bank Runs & Cheque Deposits
            </h4>
          </div>
          <p className="text-xs text-slate-600 mb-2">
            Routine daily runs handled by Ma'am Noeme, Ma'am Maricon, and Sir Frederik:
          </p>
          <ul className="text-xs text-slate-500 space-y-1">
            <li>• <strong>BPI (West Tower 5th Flr):</strong> Cheque deposit & encashment</li>
            <li>• <strong>AUB:</strong> Passbook update & rental cheques</li>
            <li>• <strong>Security Bank & Chinabank:</strong> Account verifications</li>
          </ul>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
          <div className="flex items-center gap-2 mb-2 pb-2 border-b border-slate-100">
            <Clock className="w-4 h-4 text-blue-600" />
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
              DTR & Attendance Sync
            </h4>
          </div>
          <p className="text-xs text-slate-600 mb-2">
            Handled by Ma'am Melanie, Ma'am Sophia, and Ma'am Lhoize:
          </p>
          <ul className="text-xs text-slate-500 space-y-1">
            <li>• Cross-check physical manual DTR cards with RFID biometric kiosk</li>
            <li>• Verify early-outs, undertime, and approved excuse letters</li>
            <li>• Bi-monthly intern allowance & payslip computation</li>
          </ul>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
          <div className="flex items-center gap-2 mb-2 pb-2 border-b border-slate-100">
            <HeartHandshake className="w-4 h-4 text-rose-600" />
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
              "A Safe Space to Share"
            </h4>
          </div>
          <p className="text-xs text-slate-600 mb-2">
            Weekly mental health check-in facilitated by the HR Associate interns:
          </p>
          <ul className="text-xs text-slate-500 space-y-1">
            <li>• Anonymous question draw & heartfelt peer advice</li>
            <li>• Group prayer for company leadership (Sir Mark & team)</li>
            <li>• Promotes strong morale and stress reduction</li>
          </ul>
        </div>
      </div>
    </div>
  );
};
