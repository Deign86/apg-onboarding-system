import { ArrowRight, Award, CalendarCheck, ClipboardCheck, FileText, IdCard, Layers, Link2, ListChecks, LogOut, type LucideIcon, Trophy } from 'lucide-react';
import { useEffect } from 'react';
import { type AppKey, appUrl } from '../apps.ts';
import { APP_ICONS, Brand } from '../components/ui.tsx';
import { Link } from '../router.tsx';
import { useSession } from '../session.tsx';

const SYSTEMS: { key: AppKey; name: string; text: string; points: [LucideIcon, string][] }[] = [
  {
    key: 'onboard',
    name: 'APG Onboard',
    text: 'Onboarding records for every intern.',
    points: [
      [ClipboardCheck, 'Requirements: scanned and physical copies'],
      [IdCard, 'OJT hours and APG IDs'],
      [Link2, 'Private intern links with a QR code'],
    ],
  },
  {
    key: 'certify',
    name: 'APG Certify',
    text: "Certificates from APG's own designs.",
    points: [
      [Award, 'Certificates of Completion'],
      [Trophy, 'Monthly and event awards'],
      [Layers, 'Group recognition and saved templates'],
    ],
  },
  {
    key: 'progress',
    name: 'APG Daily Progress',
    text: "The interns' daily work, from Onboard's interns.",
    points: [
      [ListChecks, 'Tasks, listings and inquiries each day'],
      [CalendarCheck, 'Progress report for a day, week or month'],
      [FileText, 'Weekly school report and turnover'],
    ],
  },
];

function greeting(): string {
  const hour = new Date().getHours();
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

/**
 * After signing in once, HR picks a system here. They are separate systems at their own addresses that share the
 * HR accounts, so the ones not open here are links to their addresses; the sign-in carries over.
 */
export function SystemsPage({ app }: { app: AppKey }) {
  const { user, signOut } = useSession();
  useEffect(() => {
    document.title = 'Choose a system · Alpha Premier';
  }, []);

  return (
    <div className="auth-page systems-page">
      <div className="systems">
        <Brand app="company" name="Alpha Premier" sub="HR systems" />
        <span className="systems-kicker">{greeting()}</span>
        <h1>Choose a system</h1>
        <p className="systems-sub">
          Signed in as <strong>{user.name}</strong>. One sign-in opens all three.
        </p>
        <div className="systems-grid">
          {SYSTEMS.map((system) => {
            const body = (
              <>
                <span className="system-head">
                  <img src={APP_ICONS[system.key]} alt="" />
                  <span className="system-name">{system.name}</span>
                </span>
                <span className="system-text">{system.text}</span>
                <ul>
                  {system.points.map(([Icon, point]) => (
                    <li key={point}>
                      <span className="system-point-icon" aria-hidden>
                        <Icon />
                      </span>
                      {point}
                    </li>
                  ))}
                </ul>
                <span className="system-open">
                  Open {system.name.replace('APG ', '')}
                  <span className="system-arrow" aria-hidden>
                    <ArrowRight />
                  </span>
                </span>
              </>
            );
            return system.key === app ? (
              <Link key={system.key} to="/" className={`system-card is-${system.key}`}>
                {body}
              </Link>
            ) : (
              <a key={system.key} href={appUrl(system.key, '/')} className={`system-card is-${system.key}`}>
                {body}
              </a>
            );
          })}
        </div>
        <button type="button" className="btn btn-text btn-small systems-signout" onClick={() => void signOut()}>
          <LogOut aria-hidden />
          Sign out
        </button>
      </div>
    </div>
  );
}
