/**
 * APG Intern Systems, the desktop app: a Keystone account signs in once, then picks a system, each with its records in
 * Keystone's Firebase (docs/DESKTOP.md). Each system opens at its own address in the one page (main.tsx): APG Daily
 * Progress here at /progress, APG Onboard at /onboard and APG Certify at /certify.
 */
import { useEffect, useState } from 'react';
import { ArrowRight, CalendarCheck, FileText, ListChecks, LogIn, LogOut, type LucideIcon } from 'lucide-react';
import App from '../progress/App.tsx';
import { ProgressGate } from '../progress/components/ProgressGate';
import apgMark from '../assets/apg-mark.png';
import onboardIcon from '../assets/onboard-icon.png';
import certifyIcon from '../assets/certify-icon.png';
import progressIcon from '../assets/progress-icon.png';
import { GateNote, GatePanel, GateProblem } from '../components/Gate';
import { Splash } from '../components/Splash';
import { insideKeystone, ROOT } from '../place';
import { configured, resetPassword, signedIn, signIn, signOut } from './cloud';
import '../fonts.css';
import './launcher.css';

/** The page the address names: the chooser, or Daily Progress. */
const route = (): 'systems' | 'progress' => (window.location.pathname.slice(ROOT.length).replace(/\/+$/, '') === '/progress' ? 'progress' : 'systems');

function SignIn({ onSignedIn, error: given }: { onSignedIn: (name: string) => void; error?: string }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(given ?? '');
  const [sent, setSent] = useState('');

  return (
    <GatePanel kicker="APG Intern Systems" title="Sign in" sub="Use your Keystone account.">
      {error && <GateProblem>{error}</GateProblem>}
      {sent && <GateNote>{sent}</GateNote>}
      <form
        className="gate-form"
        onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          setError('');
          setSent('');
          signIn(email.trim(), password).then(onSignedIn, (e: Error) => {
            setError(e.message);
            setBusy(false);
          });
        }}
      >
        <label className="gate-label">
          <span>Email</span>
          <input className="gate-input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="gate-label">
          <span>Password</span>
          <input
            className="gate-input"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <div className="gate-actions">
          <button type="submit" className="gate-button" disabled={busy}>
            <LogIn aria-hidden /> {busy ? 'Signing in…' : 'Sign in'}
          </button>
          <button
            type="button"
            className="gate-link"
            onClick={() => {
              setError('');
              setSent('');
              if (!email.trim()) {
                setError('Type your email first, then choose “Forgot your password?”');
                return;
              }
              resetPassword(email.trim()).then(
                () => setSent(`If ${email.trim()} has a Keystone account, a link to set a new password is on its way there.`),
                (e: Error) => setError(e.message),
              );
            }}
          >
            Forgot your password?
          </button>
        </div>
      </form>
    </GatePanel>
  );
}

interface System {
  /** The name without "APG", as the tile and its link say it. */
  name: string;
  icon: string;
  text: string;
  /** Where it opens in this app. */
  open: string;
}

/** Opened every day, so it leads the chooser, with what it holds. */
const DAILY_PROGRESS: System & { points: [LucideIcon, string][] } = {
  name: 'Daily Progress',
  icon: progressIcon,
  text: "Each day's tasks, listings and inquiries per intern, and the progress, school and turnover reports.",
  open: '/progress',
  points: [
    [ListChecks, 'Tasks, listings and inquiries each day'],
    [CalendarCheck, 'Progress report for a day, week or month'],
    [FileText, 'Weekly school report and turnover'],
  ],
};

const OTHER_SYSTEMS: System[] = [
  {
    name: 'Onboard',
    icon: onboardIcon,
    text: "Each intern's requirements, OJT hours, APG IDs and Google reviews.",
    open: '/onboard',
  },
  {
    name: 'Certify',
    icon: certifyIcon,
    text: 'Certificates of Completion, monthly and event awards, from saved templates.',
    open: '/certify',
  },
];

function greeting(hour = new Date().getHours()): string {
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

/** "Mark Anthony Santos" → "MS": the first and last words' first letters. */
function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const last = words.length > 1 ? words[words.length - 1][0] : '';
  return `${words[0][0]}${last}`.toUpperCase();
}

/** The chooser: Daily Progress large, with today's date; Onboard and Certify beside it (launcher.css). */
function Systems({ name }: { name: string }) {
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  return (
    <div className="launcher">
      <header className="launcher-bar">
        <span className="launcher-brand">
          <img src={apgMark} alt="Alpha Premier Group" />
          APG Intern Systems
        </span>
        <span className="launcher-account">
          <span className="launcher-initials" aria-hidden>
            {initials(name)}
          </span>
          <span>{name}</span>
          <button type="button" className="launcher-signout" onClick={() => void signOut().then(() => window.location.reload())}>
            <LogOut aria-hidden /> Sign out
          </button>
        </span>
      </header>
      <main className="launcher-main">
        <div className="launcher-content">
          <div className="launcher-heading">
            <span className="launcher-kicker">{greeting()}</span>
            <h1>Choose a system</h1>
            <p className="launcher-sub">Every computer with this app opens the same records.</p>
          </div>
          <div className="launcher-grid">
            <a href={DAILY_PROGRESS.open} className="launcher-tile launcher-featured">
              <span className="launcher-head">
                <img src={DAILY_PROGRESS.icon} alt="" />
                <span className="launcher-head-text">
                  <span className="launcher-date">{today}</span>
                  <span className="launcher-name">{DAILY_PROGRESS.name}</span>
                </span>
              </span>
              <span className="launcher-text">{DAILY_PROGRESS.text}</span>
              <ul className="launcher-points">
                {DAILY_PROGRESS.points.map(([Icon, point]) => (
                  <li key={point}>
                    <span className="launcher-point-icon" aria-hidden>
                      <Icon />
                    </span>
                    {point}
                  </li>
                ))}
              </ul>
              <span className="launcher-cta">
                Open {DAILY_PROGRESS.name} <ArrowRight aria-hidden />
              </span>
            </a>
            <div className="launcher-side">
              {OTHER_SYSTEMS.map((system) => (
                <a key={system.name} href={system.open} className="launcher-tile">
                  <span className="launcher-head">
                    <img src={system.icon} alt="" />
                    <span className="launcher-name">{system.name}</span>
                  </span>
                  <span className="launcher-text">{system.text}</span>
                  <span className="launcher-more">
                    Open {system.name} <ArrowRight aria-hidden />
                  </span>
                </a>
              ))}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

export function Shell() {
  // Moving between the chooser and a system opens the page afresh (links, not in-page moves), so a system's records
  // are opened and saved by that system alone. Leaving Daily Progress with changes not saved yet asks first.
  const [page] = useState(route);
  const [who, setWho] = useState<{ kind: 'checking' } | { kind: 'unreached'; error: string } | { kind: 'out'; error?: string } | { kind: 'in'; name: string }>({ kind: 'checking' });

  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (!configured() || route() === 'progress') return;
    signedIn().then(
      (answer) => setWho(answer.user === null ? { kind: 'out', error: answer.error } : { kind: 'in', name: answer.user }),
      (e: Error) => setWho({ kind: 'unreached', error: e.message }),
    );
  }, [tries]);

  if (!configured()) {
    return (
      <GatePanel kicker="APG Intern Systems" title="The records can't open">
        <GateProblem>This build names no Firebase project, so it cannot open APG&apos;s records. Build it with the VITE_FIREBASE_* variables set.</GateProblem>
      </GatePanel>
    );
  }

  // Daily Progress signs in by itself, with the sign-in kept on this computer.
  if (page === 'progress') {
    return (
      <ProgressGate>
        <App />
      </ProgressGate>
    );
  }

  // Keystone's menu takes the chooser's place.
  if (insideKeystone()) {
    window.location.replace('/');
    return <Splash message="One moment…" />;
  }

  if (who.kind === 'checking') return <Splash message="Checking your sign-in…" />;
  if (who.kind === 'unreached') {
    return (
      <GatePanel kicker="APG Intern Systems" title="The records did not open">
        <GateProblem>{who.error}</GateProblem>
        <div className="gate-actions">
          <button
            type="button"
            className="gate-button"
            onClick={() => {
              setWho({ kind: 'checking' });
              setTries((n) => n + 1);
            }}
          >
            Try again
          </button>
        </div>
      </GatePanel>
    );
  }
  if (who.kind === 'out') return <SignIn error={who.error} onSignedIn={(name) => setWho({ kind: 'in', name })} />;
  return <Systems name={who.name} />;
}
