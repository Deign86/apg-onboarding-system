import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { LogIn, TriangleAlert, Users } from 'lucide-react';
import { GatePanel, GateProblem } from '../../components/Gate';
import { Opening } from '../../components/Opening';
import { Splash } from '../../components/Splash';
import { insideKeystone } from '../../place';
import {
  choose,
  getState,
  hasUnsavedChanges,
  reloadSaved,
  retryOpen,
  saveNow,
  signInAgain,
  signInAndOpen,
  start,
  startRecords,
  subscribe,
  words,
} from '../services/sync';

const savedWhen = (iso?: string): string =>
  iso
    ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
    : '';

const byWhom = (savedBy?: string, savedAt?: string): string =>
  [savedBy ? `by ${savedBy}` : '', savedAt ? `on ${savedWhen(savedAt)}` : ''].filter(Boolean).join(' ');

const goldButton =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-(--fill-gold) px-4 text-sm font-semibold text-(--on-fill) hover:bg-(--fill-gold-bright) cursor-pointer disabled:opacity-60';
const plainButton =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-(--line) px-4 text-sm font-semibold text-(--ink-soft) hover:border-(--gold) cursor-pointer';
const field =
  'w-full min-h-11 rounded-lg border border-(--line) bg-(--surface-input) px-3 text-sm text-(--ink) placeholder:text-(--faint) focus:outline-hidden focus:border-(--gold)';

/** The classes of the sign-in form: in a gate card (gate.css), or in the small bar over the app (SyncBar). */
const FORM_LOOK = {
  gate: { form: 'gate-form', label: 'gate-label', input: 'gate-input', button: 'gate-button', actions: 'gate-actions' },
  bar: { form: 'space-y-3', label: 'block space-y-1 text-sm text-(--ink-soft)', input: field, button: goldButton, actions: '' },
};

/** Email and password of the HR account, the same one APG Onboard and APG Certify use. */
function SignInForm({ onSubmit, label, look }: { onSubmit: (email: string, password: string) => void; label: string; look: keyof typeof FORM_LOOK }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const c = FORM_LOOK[look];
  return (
    <form
      className={c.form}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(email.trim(), password);
      }}
    >
      <label className={c.label}>
        <span>Email</span>
        <input className={c.input} type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label className={c.label}>
        <span>Password</span>
        <input className={c.input} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      <div className={c.actions}>
        <button type="submit" className={c.button}>
          <LogIn className={look === 'bar' ? 'h-4 w-4' : undefined} aria-hidden /> {label}
        </button>
      </div>
    </form>
  );
}

/**
 * Over the app, only while something needs a choice: a save that did not go through, or interns that did not load.
 * The save status itself, Systems and Sign out are in the header (HeaderLinks.tsx), as in APG Onboard and APG Certify.
 */
function SyncBar() {
  const s = useSyncExternalStore(subscribe, getState);
  const save = s.save;
  const saveProblem = save.kind === 'sign-in' || save.kind === 'failed' || save.kind === 'conflict';
  if (!saveProblem && s.interns.kind !== 'unavailable') return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-3 left-3 z-[60] flex max-w-[calc(100vw-1.5rem)] flex-wrap items-center gap-2 rounded-xl border border-(--line) bg-(--surface-raised)/95 px-3 py-2 text-xs text-(--ink-soft) shadow-lg"
    >
      {save.kind === 'sign-in' && (
        <div className="w-72 space-y-2">
          <span>Not saved: your sign-in ran out. Sign in again to save.</span>
          <SignInForm look="bar" label="Sign in and save" onSubmit={(email, password) => void signInAgain(email, password)} />
        </div>
      )}
      {save.kind === 'failed' && (
        <>
          <span className="inline-flex items-center gap-1.5">
            <TriangleAlert className="h-4 w-4 text-(--danger)" aria-hidden />
            Not saved: {save.error}
          </span>
          <button type="button" className={plainButton} onClick={() => void saveNow()}>
            Try again
          </button>
        </>
      )}
      {save.kind === 'conflict' && (
        <>
          <span className="inline-flex items-center gap-1.5">
            <TriangleAlert className="h-4 w-4 text-(--gold)" aria-hidden />
            Not saved: the records were changed {byWhom(save.savedBy, save.savedAt) || 'elsewhere'} since this page opened them.
          </span>
          <button type="button" className={goldButton} onClick={reloadSaved}>
            Open the saved records
          </button>
          <button type="button" className={plainButton} onClick={() => void saveNow(true)}>
            Replace them with mine
          </button>
        </>
      )}
      {s.interns.kind === 'unavailable' && (
        <span className="inline-flex min-h-11 items-center gap-1.5 text-(--muted)" title={s.interns.error}>
          <Users className="h-4 w-4" aria-hidden />
          The interns from {words().internsFrom} did not load; type names for now.
        </span>
      )}
    </div>
  );
}

function ToKeystone() {
  useEffect(() => window.location.assign('/'), []);
  return <Splash title="Daily Progress" message="One moment…" />;
}

/**
 * Shows the app only once its records are open from where its backend keeps them, and keeps them saved there: the
 * office server behind Onboard's HR sign-in, or Keystone's Firebase behind a Keystone account (services/backend.ts).
 */
export function ProgressGate({ children }: { children: React.ReactNode }) {
  const s = useSyncExternalStore(subscribe, getState);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void start();
    const warn = (event: BeforeUnloadEvent) => {
      if (!hasUnsavedChanges()) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const phase = s.phase;
  if (phase.kind === 'ready') {
    return (
      <>
        {children}
        <SyncBar />
      </>
    );
  }

  if (phase.kind === 'checking' || phase.kind === 'opening') {
    return <Opening system="progress" title="Daily Progress" message={phase.kind === 'checking' ? 'Checking your sign-in…' : 'Opening the records…'} />;
  }

  if (phase.kind === 'failed') {
    return (
      <GatePanel kicker="Daily Progress" title="The records did not open">
        <GateProblem>{phase.error}</GateProblem>
        <div className="gate-actions">
          <button type="button" className="gate-button" onClick={retryOpen}>
            Try again
          </button>
        </div>
      </GatePanel>
    );
  }

  if (phase.kind === 'first-run') {
    return (
      <GatePanel
        kicker="Daily Progress"
        title="No records yet"
        sub={
          <>
            Start from a backup file of the Daily Progress Report (a .json file), or start with no records. The interns come from{' '}
            {words().internsFrom} either way.
          </>
        }
      >
        {phase.error && <GateProblem>{phase.error}</GateProblem>}
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          aria-label="Backup file"
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void file.text().then((text) => startRecords(text));
          }}
        />
        <div className="gate-actions">
          <button type="button" className="gate-button" onClick={() => fileInput.current?.click()}>
            Choose a backup file
          </button>
          <button type="button" className="gate-button is-plain" onClick={() => void startRecords(null)}>
            Start with no records
          </button>
        </div>
      </GatePanel>
    );
  }

  if (phase.kind === 'choose') {
    return (
      <GatePanel
        kicker="Daily Progress"
        title="Two versions of the records"
        sub={
          <>
            This browser has changes that were not saved, and the saved records were changed {byWhom(phase.savedBy, phase.savedAt) || 'elsewhere'}{' '}
            since. Keep one of them.
          </>
        }
      >
        <div className="gate-actions">
          <button type="button" className="gate-button" onClick={() => void choose('saved')}>
            Keep the saved records
          </button>
          <button type="button" className="gate-button is-plain" onClick={() => void choose('mine')}>
            Keep this browser&apos;s changes
          </button>
        </div>
      </GatePanel>
    );
  }

  // Inside Keystone, signing in is Keystone's.
  if (insideKeystone()) return <ToKeystone />;

  const setup = phase.setupRequired ? words().setup : undefined;
  return (
    <GatePanel
      kicker="Daily Progress"
      title="Sign in"
      sub={
        setup ? (
          <>
            {setup.before}
            <a href={setup.link}>{setup.linkText}</a>
            {setup.after}
          </>
        ) : (
          words().signIn
        )
      }
    >
      {phase.error && <GateProblem>{phase.error}</GateProblem>}
      <SignInForm look="gate" label="Sign in" onSubmit={(email, password) => void signInAndOpen(email, password)} />
    </GatePanel>
  );
}
