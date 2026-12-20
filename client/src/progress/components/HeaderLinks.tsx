import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { ChevronDown, Cloud, CloudUpload, LayoutGrid, LogOut, TriangleAlert } from 'lucide-react';
import { getState, signOut, subscribe, words, type SyncState } from '../services/sync';

/**
 * The top right of the header, the same as in APG Onboard and APG Certify (components/ui.tsx AppFrame): the Systems
 * icon, then the signed-in name with a menu holding Sign out. Before them, the one thing only this app has: whether
 * the records are saved. Problems that need a choice show in the card at the bottom (ProgressGate's SyncBar).
 */
export function HeaderLinks() {
  const s = useSyncExternalStore(subscribe, getState);
  return (
    <div className="ml-auto flex shrink-0 items-center gap-1">
      <SaveStatus save={s.save} interns={s.interns} live={s.live} />
      <a
        href={words().systems}
        className="inline-grid h-8 w-8 place-items-center rounded-full text-[#aaa79e] transition-colors hover:bg-[#c6a254]/10 hover:text-[#e1c477] focus-visible:bg-[#c6a254]/10 focus-visible:text-[#e1c477] focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-[#e1c477]"
        aria-label="Systems: choose APG Onboard, APG Certify or APG Daily Progress"
        title="Systems: APG Onboard, APG Certify or APG Daily Progress"
      >
        <LayoutGrid className="h-[17px] w-[17px]" aria-hidden />
      </a>
      <span className="ml-1.5 border-l border-[#c6a254]/22 pl-2.5">
        <AccountMenu name={s.user} />
      </span>
    </div>
  );
}

function SaveStatus({ save, interns, live }: Pick<SyncState, 'save' | 'interns' | 'live'>) {
  const from = [
    live ? "Live: other computers' changes show here as they are made." : '',
    interns.kind === 'merged' ? `${interns.count} interns from ${words().internsFrom}` : '',
  ]
    .filter(Boolean)
    .join(' ') || undefined;
  const label = (text: string) => <span className="sr-only sm:not-sr-only">{text}</span>;
  return (
    <span
      role="status"
      aria-live="polite"
      title={from}
      className="mr-2 inline-flex items-center gap-1.5 text-xs font-medium tabular-nums text-[#9a968c]"
    >
      {save.kind === 'saved' && (
        <>
          <Cloud className="h-4 w-4 shrink-0 text-[#c6a254]" aria-hidden />
          {label(`${live ? 'Live · ' : ''}${save.at ? `Saved at ${save.at}` : 'Up to date'}`)}
        </>
      )}
      {(save.kind === 'waiting' || save.kind === 'saving') && (
        <>
          <CloudUpload className="h-4 w-4 shrink-0 text-[#c6a254]" aria-hidden />
          {label('Saving…')}
        </>
      )}
      {(save.kind === 'sign-in' || save.kind === 'failed' || save.kind === 'conflict') && (
        <>
          <TriangleAlert className="h-4 w-4 shrink-0 text-[#efaa92]" aria-hidden />
          <span className="text-[#efaa92]">{label('Not saved')}</span>
        </>
      )}
    </span>
  );
}

/** The signed-in name; its menu has Sign out. Arrow keys move, Esc or a click outside closes (as components/MoreMenu). */
function AccountMenu({ name }: { name: string }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    wrapRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent) {
        if (event.key !== 'Escape') return;
        setOpen(false);
        buttonRef.current?.focus();
        return;
      }
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  return (
    <div className="relative inline-flex" ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md pl-2.5 pr-2 text-xs font-medium text-[#f6f2e9] transition-colors hover:bg-[#c6a254]/10 hover:text-[#e1c477] focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-[#e1c477] aria-expanded:bg-[#c6a254]/10 aria-expanded:text-[#e1c477]"
      >
        <span className="max-w-[40vw] truncate">{name || 'Account'}</span>
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-[#c6a254] transition-transform duration-200 ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open && (
        <div
          role="menu"
          id={menuId}
          className="absolute right-0 top-[calc(100%+6px)] z-[70] grid min-w-[220px] rounded-lg border border-[#66532d] bg-[#1d1c17] p-1.5 shadow-[0_18px_40px_rgba(0,0,0,0.55)] sm:min-w-[250px]"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              void signOut();
            }}
            className="flex cursor-pointer items-start gap-2.5 rounded-md px-2.5 py-2 text-left text-xs font-semibold text-[#f6f2e9] hover:bg-[#c6a254]/12 focus-visible:bg-[#c6a254]/12 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#e1c477]"
          >
            <LogOut className="mt-px h-4 w-4 shrink-0 text-[#c6a254]" aria-hidden />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
