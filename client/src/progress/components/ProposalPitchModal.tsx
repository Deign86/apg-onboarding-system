import React, { useState } from 'react';
import {
  X,
  Sparkles,
  Clock,
  CheckCircle2,
  TrendingUp,
  FileText,
  Users,
  ShieldCheck,
  ArrowRight,
  Download,
  Copy,
  Check
} from 'lucide-react';

interface ProposalPitchModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ProposalPitchModal: React.FC<ProposalPitchModalProps> = ({ isOpen, onClose }) => {
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const handleCopyPitch = () => {
    const pitchText = `
PROPOSAL: APG AUTOMATED DAILY TASK & REPORTING SYSTEM
To: Sir Mark Anthony (CEO), Ma'am Jean (HR Head), Ma'am Bea (Operations Lead)
From: Office Operations & Productivity Team

EXECUTIVE SUMMARY:
We are proposing the implementation of the "APG Daily Progress & Operations Hub" to modernize our daily reporting workflow, eliminate manual document compilation, and boost overall team productivity.

CURRENT WORKFLOW PAIN POINTS:
1. Manual End-of-Day Bottleneck: Every evening, 1 assigned intern/associate (Sir Fred, Sir Khemuel, Ma'am Bianca) spends 45–60 minutes collecting, reviewing, and manually re-typing 20+ individual team members' tasks into Google Docs.
2. Unstandardized Inquiries & Listings: Counts (e.g. "1 listing, 2 inquiries") are typed as freeform text bullets, making it difficult to track leads or calculate total team output.
3. Ad-Hoc Group Timetables: Posting & joining times (Warehouse 9/11/1/3, Commercial 10/12/2/4, Office 8/10:30/2:30/3:30) rely on manual reminders.
4. Logistics & Cleaning Coordination: Cleaning duties, bank errands (cheque deposits at BPI/AUB), parcel pickups, and DTR/payroll sync lack real-time visibility.

PROPOSED SYSTEM FEATURES:
1. 15-Second Task Logging: Each associate/intern logs their tasks, listings, and inquiries directly from their workstation.
2. 1-Click Automated DPR Generation: Compiles the exact official APG Daily Progress Report format instantly, ready for printing, Viber sharing, or archiving.
3. Live Posting Schedule & Hot Listing Deck: Real-time countdown to posting windows with 1-click captions.
4. Unified Operations Board: Tracks cleaners duty, bank runs, ocular visits, and DTR payroll verifications.
5. Team Productivity Dashboard: Real-time metrics showing total listings found, inquiries answered, and daily completion rates.

PROJECTED RETURN ON INVESTMENT:
• Time Saved: ~15 to 20 hours per week across the entire office.
• Zero Delays: DPR is ready at 5:00 PM with 100% accuracy.
• Lead Visibility: Zero lost listings or unattended client inquiries.
    `.trim();

    navigator.clipboard.writeText(pitchText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6">
      <div className="bg-white rounded-xl shadow-2xl max-w-4xl w-full max-h-[90vh] flex flex-col border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-900 text-white shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center border border-amber-400/30">
              <Sparkles className="w-4 h-4 text-amber-400" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white tracking-tight">
                System Proposal & Pitch Deck
              </h2>
              <p className="text-xs text-slate-300">
                Ready-to-present proposal for Sir Mark, Ma'am Jean, and Ma'am Bea
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6 text-slate-700 text-sm">
          <div className="bg-gradient-to-br from-amber-50 to-orange-50 border border-amber-200/80 rounded-xl p-5">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-amber-800">
                  Proposal Document · Alpha Premier Group
                </span>
                <h3 className="text-lg font-bold text-slate-900 mt-1">
                  Automating APG's Daily Progress Reporting & Task Tracking
                </h3>
                <p className="text-xs text-slate-600 mt-1 max-w-2xl">
                  Transforming our daily text-based reporting routine into a streamlined, automated operations hub that saves 15+ hours weekly and elevates accountability.
                </p>
              </div>
              <button
                onClick={handleCopyPitch}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shadow-xs"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                <span>{copied ? 'Pitch Copied!' : 'Copy Pitch Summary'}</span>
              </button>
            </div>
          </div>

          <div>
            <h4 className="text-sm font-bold text-slate-900 mb-3 flex items-center gap-2">
              <Clock className="w-4 h-4 text-slate-500" />
              <span>Current Reality vs. Proposed Automated System</span>
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-rose-50/60 border border-rose-200 rounded-lg p-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-rose-800 uppercase tracking-wide">
                    Current Manual Workflow
                  </span>
                  <span className="text-xs text-rose-600 font-mono">45–60 min / day</span>
                </div>
                <ul className="space-y-2 text-xs text-slate-600">
                  <li className="flex items-start gap-2">
                    <span className="text-rose-500 font-bold">✕</span>
                    <span><strong>Manual Compilation:</strong> One person (Sir Fred / Sir Khemuel / Ma'am Bianca) collects and pastes 20+ updates manually into Google Docs every night.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-rose-500 font-bold">✕</span>
                    <span><strong>Unstandardized Tracking:</strong> Listings and inquiries are typed as freeform text (e.g. "1 listing, 2 inquiries"), easily missed or lost.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-rose-500 font-bold">✕</span>
                    <span><strong>Scattered Schedules:</strong> Posting windows for Warehouse, Commercial, and Office teams are tracked on personal memory.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-rose-500 font-bold">✕</span>
                    <span><strong>Operational Blindspots:</strong> Cleaners assignments, bank cheque runs, and DTR vs payroll cross-checks require verbal follow-ups.</span>
                  </li>
                </ul>
              </div>

              <div className="bg-emerald-50/60 border border-emerald-200 rounded-lg p-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-emerald-800 uppercase tracking-wide">
                    With APG Operations Hub
                  </span>
                  <span className="text-xs text-emerald-600 font-mono font-bold">Instant (1-Click)</span>
                </div>
                <ul className="space-y-2 text-xs text-slate-600">
                  <li className="flex items-start gap-2">
                    <span className="text-emerald-600 font-bold">✓</span>
                    <span><strong>15-Second Direct Logging:</strong> Each intern/associate logs tasks, property links, and counts from their own PC during the workday.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-emerald-600 font-bold">✓</span>
                    <span><strong>Automated DPR Generation:</strong> Compiles the exact official APG format automatically in seconds—ready for Viber, Print, or Docs.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-emerald-600 font-bold">✓</span>
                    <span><strong>Live Timetable & Hot Tags:</strong> Warehouse, Commercial, and Office teams get slot check-offs and quick property copy tags.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-emerald-600 font-bold">✓</span>
                    <span><strong>Integrated Logistics Board:</strong> Full visibility on daily cleaners duty, BPI/AUB bank deposits, parcels, and DTR verification.</span>
                  </li>
                </ul>
              </div>
            </div>
          </div>

          <div>
            <h4 className="text-sm font-bold text-slate-900 mb-3 flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-slate-500" />
              <span>Core Benefits for Management & Staff</span>
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="w-7 h-7 rounded bg-blue-100 text-blue-700 flex items-center justify-center mb-2 font-bold text-xs">
                  01
                </div>
                <h5 className="font-semibold text-slate-900 text-xs mb-1">Time Recovery</h5>
                <p className="text-xs text-slate-500">
                  Saves 15–20 hours weekly across team leads and interns, redirecting energy toward client inquiries and property closings.
                </p>
              </div>

              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="w-7 h-7 rounded bg-amber-100 text-amber-700 flex items-center justify-center mb-2 font-bold text-xs">
                  02
                </div>
                <h5 className="font-semibold text-slate-900 text-xs mb-1">Real-Time Metrics</h5>
                <p className="text-xs text-slate-500">
                  Live counters on total daily listings found, inquiries handled, and posting volume per associate without end-of-day guessing.
                </p>
              </div>

              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="w-7 h-7 rounded bg-purple-100 text-purple-700 flex items-center justify-center mb-2 font-bold text-xs">
                  03
                </div>
                <h5 className="font-semibold text-slate-900 text-xs mb-1">Total Accountability</h5>
                <p className="text-xs text-slate-500">
                  Clear ownership of office duties: cleaning rotations, parcel pickups, cheque encashments, and DTR payroll adjustments.
                </p>
              </div>
            </div>
          </div>

          <div className="bg-slate-900 text-white rounded-lg p-5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-amber-400 mb-2">
              How to Propose this to Sir Mark and Ma'am Jean
            </h4>
            <div className="space-y-3 text-xs text-slate-300">
              <p>
                <strong>Step 1 — Show the DPR Generator in Action:</strong> Switch to the <em>Generate DPR</em> tab in this system, click "Copy Official Format" or "Print / Export PDF". Show them that it produces the <strong>exact same report</strong> they currently read, but created with zero manual retyping.
              </p>
              <p>
                <strong>Step 2 — Highlight the Listing & Inquiry Metrics:</strong> Point to the live counters showing how many listings and inquiries were logged today. Sir Mark will appreciate that no prospective client inquiry is lost between Viber and Google Docs.
              </p>
              <p>
                <strong>Step 3 — Propose a 1-Week Pilot:</strong> Suggest running this system in parallel with the current doc for 5 working days. The time savings for whoever is "Prepared By" will be immediately obvious on Day 1.
              </p>
            </div>
          </div>
        </div>

        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
          <span className="text-xs text-slate-500">
            Alpha Premier Group · Internal Operations Modernization
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors"
            >
              Close
            </button>
            <button
              onClick={() => {
                handleCopyPitch();
              }}
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors flex items-center gap-1.5"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy Pitch Notes'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
