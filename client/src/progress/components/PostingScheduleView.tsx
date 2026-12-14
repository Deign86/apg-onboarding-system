import React, { useState } from 'react';
import {
  Clock,
  CheckCircle2,
  Circle,
  Copy,
  Check,
  Flame,
  Tag,
  Share2,
  Users,
  Building
} from 'lucide-react';
import { PostingScheduleSlot, TeamMember } from '../types';
import { COMMON_HOT_LISTINGS } from '../data/initialData';

interface PostingScheduleViewProps {
  schedule: PostingScheduleSlot[];
  onToggleSlot: (id: string) => void;
  currentUser: TeamMember;
}

export const PostingScheduleView: React.FC<PostingScheduleViewProps> = ({
  schedule,
  onToggleSlot,
  currentUser,
}) => {
  const [selectedTeam, setSelectedTeam] = useState<'ALL' | 'WAREHOUSE' | 'COMMERCIAL' | 'OFFICE'>('ALL');
  const [copiedCaption, setCopiedCaption] = useState<string | null>(null);

  const teams = [
    { key: 'ALL', label: 'All Teams' },
    { key: 'WAREHOUSE', label: 'Warehouse Team' },
    { key: 'COMMERCIAL', label: 'Commercial Space Team' },
    { key: 'OFFICE', label: 'Office Space Team' },
  ] as const;

  const filteredSchedule = schedule.filter((s) => {
    if (selectedTeam === 'ALL') return true;
    if (selectedTeam === 'WAREHOUSE') return s.team === 'WAREHOUSE TEAM';
    if (selectedTeam === 'COMMERCIAL') return s.team === 'COMMERCIAL SPACE TEAM';
    if (selectedTeam === 'OFFICE') return s.team === 'OFFICE SPACE TEAM';
    return true;
  });

  const handleCopyListing = (listing: string) => {
    const text = `📢 FOR LEASE / AVAILABLE PROPERTY\n🏢 ${listing}\n\n📍 Inquire with Alpha Premier Realty Brokerage\n💼 Direct Clients & Licensed Brokers Welcome!\n📞 Send PM for viewing & complete details.`;
    navigator.clipboard.writeText(text);
    setCopiedCaption(listing);
    setTimeout(() => setCopiedCaption(null), 2000);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-amber-700 uppercase tracking-wider">
              Section 3 · Daily Posting & Group Joining
            </span>
            <span className="text-xs text-slate-400">·</span>
            <span className="text-xs text-slate-500">Scheduled Operations</span>
          </div>
          <h2 className="text-lg font-bold text-slate-900 mt-0.5">
            Team Posting & Group Timetable
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Synchronized social group posting hours to maximize lead generation algorithms across Warehouse, Commercial, and Office teams.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
          {teams.map((t) => (
            <button
              key={t.key}
              onClick={() => setSelectedTeam(t.key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                selectedTeam === t.key
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {(['WAREHOUSE TEAM', 'COMMERCIAL SPACE TEAM', 'OFFICE SPACE TEAM'] as const).map((tm) => {
          if (selectedTeam !== 'ALL') {
            if (selectedTeam === 'WAREHOUSE' && tm !== 'WAREHOUSE TEAM') return null;
            if (selectedTeam === 'COMMERCIAL' && tm !== 'COMMERCIAL SPACE TEAM') return null;
            if (selectedTeam === 'OFFICE' && tm !== 'OFFICE SPACE TEAM') return null;
          }

          const slots = schedule.filter((s) => s.team === tm);
          const completedCount = slots.filter((s) => s.status === 'Completed').length;
          const totalCount = slots.length;

          return (
            <div key={tm} className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs flex flex-col">
              <div className="p-4 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                    {tm}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {completedCount} of {totalCount} slots checked in
                  </p>
                </div>
                <div className="w-8 h-8 rounded-full bg-slate-200/70 flex items-center justify-center font-mono text-xs font-bold text-slate-700 tabular-nums">
                  {Math.round((completedCount / (totalCount || 1)) * 100)}%
                </div>
              </div>

              <div className="p-3 divide-y divide-slate-100 flex-1">
                {slots.map((s) => {
                  const isDone = s.status === 'Completed';
                  return (
                    <div
                      key={s.id}
                      className="py-2.5 px-2 flex items-center justify-between gap-3 hover:bg-slate-50/60 rounded-md transition-colors"
                    >
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => onToggleSlot(s.id)}
                          className={`w-5 h-5 rounded flex items-center justify-center transition-colors ${
                            isDone
                              ? 'bg-emerald-600 text-white'
                              : 'border border-slate-300 text-transparent hover:border-slate-400'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                        </button>
                        <div>
                          <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                            <span className="font-mono tabular-nums">{s.time}</span>
                            <span className="text-slate-400">·</span>
                            <span className={s.type === 'Posting' ? 'text-blue-700' : 'text-purple-700'}>
                              {s.type} in Groups
                            </span>
                          </div>
                          {s.completedBy && (
                            <div className="text-xs text-slate-400">
                              Logged by {s.completedBy}
                            </div>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onToggleSlot(s.id)}
                        className={`text-xs px-2 py-1 rounded font-medium transition-colors ${
                          isDone
                            ? 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                            : 'text-slate-600 bg-slate-100 hover:bg-slate-200'
                        }`}
                      >
                        {isDone ? 'Done' : 'Check In'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center">
              <Flame className="w-4 h-4 text-amber-600" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Hot Listings Quick-Copy Deck
              </h3>
              <p className="text-xs text-slate-500">
                1-click copy formatted property captions to paste into Facebook Groups, Marketplace, or Viber
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {COMMON_HOT_LISTINGS.map((listing) => {
            const isCopied = copiedCaption === listing;
            return (
              <div
                key={listing}
                className="p-3 bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-lg flex items-center justify-between gap-2 transition-colors"
              >
                <div className="truncate">
                  <div className="text-xs font-semibold text-slate-900 truncate">
                    {listing}
                  </div>
                  <div className="text-xs text-slate-500">
                    Click copy for posting caption
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleCopyListing(listing)}
                  className={`p-1.5 rounded-md text-xs font-medium transition-colors shrink-0 flex items-center gap-1 ${
                    isCopied
                      ? 'bg-emerald-600 text-white'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                  title="Copy ready-to-post caption"
                >
                  {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span className="text-xs">{isCopied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
