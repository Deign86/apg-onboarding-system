import React from 'react';
import {
  TrendingUp,
  Flame,
  MessageSquare,
  Share2,
  CheckCircle2,
  Award,
  Building2,
  Users
} from 'lucide-react';
import { TaskItem, TeamMember, Department } from '../types';

interface TeamProductivityViewProps {
  tasks: TaskItem[];
  members: TeamMember[];
  selectedDate: string;
}

export const TeamProductivityView: React.FC<TeamProductivityViewProps> = ({
  tasks,
  members,
  selectedDate,
}) => {
  const totalTasks = tasks.length;
  const completedTasks = tasks.filter((t) => t.status === 'Completed').length;
  const inProgressTasks = tasks.filter((t) => t.status === 'In progress').length;
  const completionRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  const totalListings = tasks.reduce((sum, t) => sum + (t.listingsCount || 0), 0);
  const totalInquiries = tasks.reduce((sum, t) => sum + (t.inquiriesCount || 0), 0);
  const totalPostingsCount = tasks
    .filter((t) => t.category === 'Social Media Posting')
    .reduce((sum, t) => sum + (t.details?.length || 1), 0);

  const departments: Department[] = ['Marketing', 'IT', 'Admin & HR'];
  const deptStats = departments.map((dept) => {
    const deptMembers = members.filter((m) => m.department === dept);
    const memberIds = deptMembers.map((m) => m.id);
    const deptTasks = tasks.filter((t) => memberIds.includes(t.memberId));
    const deptCompleted = deptTasks.filter((t) => t.status === 'Completed').length;
    const deptListings = deptTasks.reduce((s, t) => s + (t.listingsCount || 0), 0);
    const deptInquiries = deptTasks.reduce((s, t) => s + (t.inquiriesCount || 0), 0);

    return {
      name: dept,
      memberCount: deptMembers.length,
      taskCount: deptTasks.length,
      completedCount: deptCompleted,
      completionRate: deptTasks.length > 0 ? Math.round((deptCompleted / deptTasks.length) * 100) : 0,
      listings: deptListings,
      inquiries: deptInquiries,
    };
  });

  const memberPerformances = members.map((m) => {
    const mTasks = tasks.filter((t) => t.memberId === m.id);
    const listings = mTasks.reduce((s, t) => s + (t.listingsCount || 0), 0);
    const inquiries = mTasks.reduce((s, t) => s + (t.inquiriesCount || 0), 0);
    const completed = mTasks.filter((t) => t.status === 'Completed').length;
    const posts = mTasks
      .filter((t) => t.category === 'Social Media Posting')
      .reduce((s, t) => s + (t.details?.length || 1), 0);

    return {
      member: m,
      listings,
      inquiries,
      completed,
      posts,
      totalScore: listings * 3 + inquiries * 2 + posts,
    };
  });

  const topByListings = [...memberPerformances].filter((p) => p.listings > 0).sort((a, b) => b.listings - a.listings).slice(0, 5);
  const topByInquiries = [...memberPerformances].filter((p) => p.inquiries > 0).sort((a, b) => b.inquiries - a.inquiries).slice(0, 5);
  const topByPosts = [...memberPerformances].filter((p) => p.posts > 0).sort((a, b) => b.posts - a.posts).slice(0, 5);

  return (
    <div className="space-y-6">
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-amber-700 uppercase tracking-wider">
              Productivity Intelligence
            </span>
            <span className="text-xs text-slate-400">·</span>
            <span className="text-xs text-slate-500 font-mono">{selectedDate}</span>
          </div>
          <h2 className="text-lg font-bold text-slate-900 mt-0.5">
            Team Performance & Output Analytics
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Live metric rollups measuring listings discovered, client inquiries answered, and social media posting coverage.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Listings Discovered
            </span>
            <Flame className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-bold font-mono text-slate-900 tabular-nums">
            {totalListings}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            New commercial & warehouse entries
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Inquiries Handled
            </span>
            <MessageSquare className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-bold font-mono text-slate-900 tabular-nums">
            {totalInquiries}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Viber, FB & Carousell tenant chats
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Properties Posted
            </span>
            <Share2 className="w-4 h-4 text-purple-600" />
          </div>
          <div className="text-2xl font-bold font-mono text-slate-900 tabular-nums">
            {totalPostingsCount}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Across groups, albums & accounts
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Completion Rate
            </span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold font-mono text-slate-900 tabular-nums">
            {completionRate}%
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {completedTasks} completed / {inProgressTasks} in progress
          </p>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 mb-3">
          Departmental Execution Summary
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {deptStats.map((d) => (
            <div key={d.name} className="p-4 bg-slate-50 border border-slate-200/80 rounded-lg">
              <div className="flex items-center justify-between mb-2">
                <span className="font-bold text-xs text-slate-900 uppercase tracking-wide">
                  {d.name}
                </span>
                <span className="text-xs font-mono font-semibold text-slate-600">
                  {d.memberCount} Staff
                </span>
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between text-slate-600">
                  <span>Task Completion:</span>
                  <span className="font-mono font-bold text-slate-800 tabular-nums">
                    {d.completedCount}/{d.taskCount} ({d.completionRate}%)
                  </span>
                </div>

                <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                  <div
                    className="bg-slate-900 h-full rounded-full transition-all"
                    style={{ width: `${d.completionRate}%` }}
                  />
                </div>

                <div className="flex items-center justify-between text-slate-500 pt-1 border-t border-slate-200/60">
                  <span>Listings: <strong className="font-mono text-slate-700">{d.listings}</strong></span>
                  <span>Inquiries: <strong className="font-mono text-slate-700">{d.inquiries}</strong></span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
          <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-100">
            <Flame className="w-4 h-4 text-amber-600" />
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
              Top Listings Found
            </h4>
          </div>
          {topByListings.length > 0 ? (
            <div className="space-y-2 text-xs">
              {topByListings.map((p, idx) => (
                <div key={p.member.id} className="flex items-center justify-between py-1 px-2 rounded hover:bg-slate-50">
                  <div className="flex items-center gap-2 truncate">
                    <span className="font-mono text-slate-400 w-4 font-bold">{idx + 1}.</span>
                    <span className="font-semibold text-slate-800 truncate">{p.member.name}</span>
                  </div>
                  <span className="font-mono font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded tabular-nums">
                    {p.listings} listings
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-xs text-slate-400 italic py-3 text-center">
              No listings logged for this date yet.
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
          <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-100">
            <MessageSquare className="w-4 h-4 text-blue-600" />
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
              Top Inquiries Responded
            </h4>
          </div>
          {topByInquiries.length > 0 ? (
            <div className="space-y-2 text-xs">
              {topByInquiries.map((p, idx) => (
                <div key={p.member.id} className="flex items-center justify-between py-1 px-2 rounded hover:bg-slate-50">
                  <div className="flex items-center gap-2 truncate">
                    <span className="font-mono text-slate-400 w-4 font-bold">{idx + 1}.</span>
                    <span className="font-semibold text-slate-800 truncate">{p.member.name}</span>
                  </div>
                  <span className="font-mono font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded tabular-nums">
                    {p.inquiries} inquiries
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-xs text-slate-400 italic py-3 text-center">
              No inquiries logged for this date yet.
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
          <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-100">
            <Share2 className="w-4 h-4 text-purple-600" />
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
              Top Posting Volume
            </h4>
          </div>
          {topByPosts.length > 0 ? (
            <div className="space-y-2 text-xs">
              {topByPosts.map((p, idx) => (
                <div key={p.member.id} className="flex items-center justify-between py-1 px-2 rounded hover:bg-slate-50">
                  <div className="flex items-center gap-2 truncate">
                    <span className="font-mono text-slate-400 w-4 font-bold">{idx + 1}.</span>
                    <span className="font-semibold text-slate-800 truncate">{p.member.name}</span>
                  </div>
                  <span className="font-mono font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded tabular-nums">
                    {p.posts} posts
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-xs text-slate-400 italic py-3 text-center">
              No postings logged for this date yet.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
