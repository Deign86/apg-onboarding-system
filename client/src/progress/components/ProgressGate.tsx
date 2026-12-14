import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Cloud, CloudUpload, LayoutGrid, LogIn, LogOut, TriangleAlert, Users } from 'lucide-react';
import { appUrl } from '../../apps.ts';
import alphaLogo from '../alpha-logo.png';
import {
  choose,
  getState,
  hasUnsavedChanges,
  reloadFromServer,
  retryOpen,
  saveNow,
  signInAgain,
  signInAndOpen,
  signOut,
  start,
  startRecords,
  subscribe,
} from '../services/serverSync';

const savedWhen = (iso?: string): string =>
  iso
    ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
    : '';

const byWhom = (savedBy?: string, savedAt?: string): string =>
  [savedBy ? `by ${savedBy}` : '', savedAt ? `on ${savedWhen(savedAt)}` : ''].filter(Boolean).join(' ');

const goldButton =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#E5B85C] px-4 text-sm font-semibold text-zinc-950 hover:bg-[#F5DC86] cursor-pointer disabled:opacity-60';
const plainButton =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-[#2A2B30] px-4 text-sm font-semibold text-zinc-200 hover:border-[#E5B85C] cursor-pointer';
const field =
  'w-full min-h-11 rounded-lg border border-[#2A2B30] bg-[#0F1013] px-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-hidden focus:border-[#E5B85C]';

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="apg-dpr-root min-h-dvh bg-[#0F1013] text-zinc-100 flex items-center justify-center p-4">
      <section aria-labelledby="gate-title" className="w-full max-w-md rounded-2xl border border-[#E5B85C]/45 bg-[#141416] p-6 space-y-4">
        <img src={alphaLogo} alt="Alpha Premier Group" className="h-10 w-auto" />
        <h1 id="gate-title" className="font-display text-lg font-bold text-[#E5B85C]">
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

/** Email and password of the HR account, the same one APG Onboard and APG Certify use. */
function SignInForm({ onSubmit, label }: { onSubmit: (email: string, password: string) => void; label: string }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(email.trim(), password);
      }}
    >
      <label className="block space-y-1 text-sm text-zinc-300">
        <span>Email</span>
        <input className={field} type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label className="block space-y-1 text-sm text-zinc-300">
        <span>Password</span>
        <input className={field} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      <button type="submit" className={goldButton}>
        <LogIn className="h-4 w-4" aria-hidden /> {label}
      </button>
    </form>
  );
}

/** The save status, where the interns came from, and the way back to the other systems, over the app. */
function SyncBar() {
  const s = useSyncExternalStore(subscribe, getState);
  const save = s.save;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-3 left-3 z-[60] flex max-w-[calc(100vw-1.5rem)] flex-wrap items-center gap-2 rounded-xl border border-[#2A2B30] bg-[#141416]/95 px-3 py-2 text-xs text-zinc-200 shadow-lg"
    >
      {save.kind === 'saved' && (
        <span className="inline-flex items-center gap-1.5">
          <Cloud className="h-4 w-4 text-[#E5B85C]" aria-hidden />
          {save.at ? `Saved at ${save.at}` : 'Up to date'}
        </span>
      )}
      {(save.kind === 'waiting' || save.kind === 'saving') && (
        <span className="inline-flex items-center gap-1.5">
          <CloudUpload className="h-4 w-4 text-[#E5B85C]" aria-hidden />
          Saving…
        </span>
      )}
      {save.kind === 'sign-in' && (
        <div className="w-72 space-y-2">
          <span>Not saved: your sign-in ran out. Sign in again to save.</span>
          <SignInForm label="Sign in and save" onSubmit={(email, password) => void signInAgain(email, password)} />
        </div>
      )}
      {save.kind === 'failed' && (
        <>
          <span className="inline-flex items-center gap-1.5">
            <TriangleAlert className="h-4 w-4 text-red-300" aria-hidden />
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
            <TriangleAlert className="h-4 w-4 text-[#E5B85C]" aria-hidden />
            Not saved: the records were changed {byWhom(save.savedBy, save.savedAt) || 'elsewhere'} since this page opened them.
          </span>
          <button type="button" className={goldButton} onClick={reloadFromServer}>
            Open the saved records
          </button>
          <button type="button" className={plainButton} onClick={() => void saveNow(true)}>
            Replace them with mine
          </button>
        </>
      )}
      {s.interns.kind === 'merged' && (
        <span className="inline-flex items-center gap-1.5 text-zinc-400">
          <Users className="h-4 w-4" aria-hidden />
          {s.interns.count} interns from APG Onboard
        </span>
      )}
      {s.interns.kind === 'unavailable' && (
        <span className="inline-flex items-center gap-1.5 text-zinc-400" title={s.interns.error}>
          <Users className="h-4 w-4" aria-hidden />
          APG Onboard's interns did not load; type names for now.
        </span>
      )}
      <a href={appUrl('onboard', '/systems')} className="inline-flex min-h-11 items-center gap-1.5 px-1 text-[#E5B85C] underline">
        <LayoutGrid className="h-4 w-4" aria-hidden /> Systems
      </a>
      <button type="button" className="inline-flex min-h-11 items-center gap-1.5 px-1 text-zinc-300 hover:text-white cursor-pointer" onClick={() => void signOut()}>
        <LogOut className="h-4 w-4" aria-hidden /> Sign out{s.user ? ` ${s.user}` : ''}
      </button>
    </div>
  );
}

/**
 * Shows the app only once its records are open from this app's server, and keeps them saved there. Sign-in is the HR
 * account of APG Onboard and APG Certify.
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
    return (
      <Panel title="Opening the records">
        <p role="status" className="text-sm text-zinc-300">
          Opening the Daily Progress Report…
        </p>
      </Panel>
    );
  }

  if (phase.kind === 'failed') {
    return (
      <Panel title="The records did not open">
        <Problem>{phase.error}</Problem>
        <button type="button" className={goldButton} onClick={retryOpen}>
          Try again
        </button>
      </Panel>
    );
  }

  if (phase.kind === 'first-run') {
    return (
      <Panel title="No records yet">
        <p className="text-sm text-zinc-300">
          Start from a backup file of the Daily Progress Report (a .json file), or start with no records. The interns come
          from APG Onboard either way.
        </p>
        {phase.error && <Problem>{phase.error}</Problem>}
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
        <div className="flex flex-wrap gap-2">
          <button type="button" className={goldButton} onClick={() => fileInput.current?.click()}>
            Choose a backup file
          </button>
          <button type="button" className={plainButton} onClick={() => void startRecords(null)}>
            Start with no records
          </button>
        </div>
      </Panel>
    );
  }

  if (phase.kind === 'choose') {
    return (
      <Panel title="Two versions of the records">
        <p className="text-sm text-zinc-300">
          This browser has changes that were not saved, and the saved records were changed {byWhom(phase.savedBy, phase.savedAt) || 'elsewhere'}{' '}
          since. Keep one of them.
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={goldButton} onClick={() => void choose('server')}>
            Keep the saved records
          </button>
          <button type="button" className={plainButton} onClick={() => void choose('mine')}>
            Keep this browser&apos;s changes
          </button>
        </div>
      </Panel>
    );
  }

  return (
    <Panel title="APG Daily Progress">
      {phase.setupRequired ? (
        <p className="text-sm text-zinc-300">
          There is no HR account yet. Set up the first one in{' '}
          <a className="text-[#E5B85C] underline" href={appUrl('onboard', '/')}>
            APG Onboard
          </a>
          , then sign in here with it.
        </p>
      ) : (
        <p className="text-sm text-zinc-300">Sign in with your HR account, the same one as APG Onboard and APG Certify.</p>
      )}
      {phase.error && <Problem>{phase.error}</Problem>}
      <SignInForm label="Sign in" onSubmit={(email, password) => void signInAndOpen(email, password)} />
    </Panel>
  );
}
