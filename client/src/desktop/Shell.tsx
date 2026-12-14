/**
 * APG Intern Systems, the desktop app: a Keystone account signs in once, then picks a system. APG Daily Progress opens
 * here, its records in Keystone's Firebase. APG Onboard and APG Certify still keep their records on the office
 * computer; they move into this app next (docs/DESKTOP.md).
 */
import React, { useEffect, useState } from 'react';
import { ArrowRight, LogIn, LogOut, Mail } from 'lucide-react';
import App from '../progress/App.tsx';
import { ProgressGate } from '../progress/components/ProgressGate';
import alphaLogo from '../progress/alpha-logo.png';
import onboardIcon from '../assets/onboard-icon.png';
import certifyIcon from '../assets/certify-icon.png';
import progressIcon from '../assets/progress-icon.png';
import { configured, resetPassword, signedIn, signIn, signOut } from './cloud';

const goldButton =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#E5B85C] px-4 text-sm font-semibold text-zinc-950 hover:bg-[#F5DC86] cursor-pointer disabled:opacity-60';
const plainButton =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-[#2A2B30] px-4 text-sm font-semibold text-zinc-200 hover:border-[#E5B85C] cursor-pointer';
const field =
  'w-full min-h-11 rounded-lg border border-[#2A2B30] bg-[#0F1013] px-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-hidden focus:border-[#E5B85C]';

/** The page the address names: the chooser, or Daily Progress. */
const route = (): 'systems' | 'progress' => (window.location.hash.startsWith('#/progress') ? 'progress' : 'systems');

function Panel({ title, children, wide = false }: { title: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <main className="apg-dpr-root min-h-dvh bg-[#0F1013] text-zinc-100 flex items-center justify-center p-4">
      <section
        aria-labelledby="shell-title"
        className={`w-full ${wide ? 'max-w-5xl' : 'max-w-md'} rounded-2xl border border-[#E5B85C]/45 bg-[#141416] p-6 space-y-4`}
      >
        <img src={alphaLogo} alt="Alpha Premier Group" className="h-14 w-14" />
        <h1 id="shell-title" className="font-display text-lg font-bold text-[#E5B85C]">
          {title}
        </h1>
        {children}
      </section>
    </main>
  );
}

function Problem({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-200">
      {children}
    </p>
  );
}

function SignIn({ onSignedIn, error: given }: { onSignedIn: (name: string) => void; error?: string }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(given ?? '');
  const [sent, setSent] = useState('');

  return (
    <Panel title="APG Intern Systems">
      <p className="text-sm text-zinc-300">Sign in with your Keystone account.</p>
      {error && <Problem>{error}</Problem>}
      {sent && (
        <p role="status" className="rounded-lg border border-[#E5B85C]/40 bg-[#E5B85C]/10 px-3 py-2 text-sm text-zinc-100">
          {sent}
        </p>
      )}
      <form
        className="space-y-3"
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
        <label className="block space-y-1 text-sm text-zinc-300">
          <span>Email</span>
          <input className={field} type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="block space-y-1 text-sm text-zinc-300">
          <span>Password</span>
          <input
            className={field}
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={goldButton} disabled={busy}>
            <LogIn className="h-4 w-4" aria-hidden /> {busy ? 'Signing in…' : 'Sign in'}
          </button>
          <button
            type="button"
            className={plainButton}
            onClick={() => {
              setError('');
              setSent('');
              if (!email.trim()) {
                setError('Type your email first, then choose Forgot your password.');
                return;
              }
              resetPassword(email.trim()).then(
                () => setSent(`If ${email.trim()} has a Keystone account, a link to set a new password is on its way there.`),
                (e: Error) => setError(e.message),
              );
            }}
          >
            <Mail className="h-4 w-4" aria-hidden /> Forgot your password
          </button>
        </div>
      </form>
    </Panel>
  );
}

interface System {
  name: string;
  icon: string;
  text: string;
  /** Where it opens in this app, or why it does not yet. */
  open: string | null;
}

const SYSTEMS: System[] = [
  {
    name: 'APG Daily Progress',
    icon: progressIcon,
    text: "Each day's tasks, listings and inquiries per intern, and the progress, school and turnover reports.",
    open: '#/progress',
  },
  {
    name: 'APG Onboard',
    icon: onboardIcon,
    text: "Each intern's requirements, hours and Google reviews.",
    open: null,
  },
  {
    name: 'APG Certify',
    icon: certifyIcon,
    text: 'Certificates of Completion, from templates.',
    open: null,
  },
];

function Systems({ name }: { name: string }) {
  return (
    <Panel title="Choose a system" wide>
      <p className="text-sm text-zinc-300">
        Signed in as <strong className="text-zinc-100">{name}</strong>. Every computer with this app opens the same records.
      </p>
      <ul className="grid gap-3 sm:grid-cols-3">
        {SYSTEMS.map((system) => (
          <li key={system.name} className="flex flex-col gap-3 rounded-xl border border-[#2A2B30] bg-[#0F1013] p-4">
            <span className="flex items-center gap-3">
              <img src={system.icon} alt="" className="h-10 w-10 rounded-lg" />
              <span className="font-display font-semibold text-zinc-100">{system.name}</span>
            </span>
            <span className="text-sm text-zinc-400">{system.text}</span>
            {system.open ? (
              <a href={system.open} className={`${goldButton} mt-auto`}>
                Open {system.name.replace('APG ', '')} <ArrowRight className="h-4 w-4" aria-hidden />
              </a>
            ) : (
              <span className="mt-auto text-sm text-zinc-400">Coming to this app next. Until then it opens on the office computer.</span>
            )}
          </li>
        ))}
      </ul>
      <button type="button" className={plainButton} onClick={() => void signOut().then(() => window.location.reload())}>
        <LogOut className="h-4 w-4" aria-hidden /> Sign out
      </button>
    </Panel>
  );
}

export function Shell() {
  const [page, setPage] = useState(route);
  const [who, setWho] = useState<{ kind: 'checking' } | { kind: 'out'; error?: string } | { kind: 'in'; name: string }>({ kind: 'checking' });

  useEffect(() => {
    // Moving between the chooser and a system opens the page afresh, so a system's records are opened and saved by
    // that system alone. Leaving with changes not saved yet asks first (ProgressGate).
    const moved = () => {
      if (route() !== page) window.location.reload();
    };
    window.addEventListener('hashchange', moved);
    return () => window.removeEventListener('hashchange', moved);
  }, [page]);

  useEffect(() => {
    setPage(route());
    if (!configured() || route() === 'progress') return;
    signedIn().then(
      (answer) => setWho(answer.user === null ? { kind: 'out', error: answer.error } : { kind: 'in', name: answer.user }),
      (e: Error) => setWho({ kind: 'out', error: e.message }),
    );
  }, []);

  if (!configured()) {
    return (
      <Panel title="APG Intern Systems">
        <Problem>This build names no Firebase project, so it cannot open APG&apos;s records. Build it with the VITE_FIREBASE_* variables set.</Problem>
      </Panel>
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

  if (who.kind === 'checking') {
    return (
      <Panel title="APG Intern Systems">
        <p role="status" className="text-sm text-zinc-300">
          Opening…
        </p>
      </Panel>
    );
  }
  if (who.kind === 'out') return <SignIn error={who.error} onSignedIn={(name) => setWho({ kind: 'in', name })} />;
  return <Systems name={who.name} />;
}
