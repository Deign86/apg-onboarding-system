import { useEffect, useState } from 'react';
import { Undo2, X } from 'lucide-react';
import type { TaskRecord } from '../types';

/** How long a removal can be taken back. It waits while the notice is pointed at or has the focus. */
const SHOW_MS = 15_000;

const plainButton =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold cursor-pointer';

/** What was just removed, and the way back. Tasks removed one after the other are put back together. */
export function RemovedNotice({ removed, onUndo, onDismiss }: { removed: readonly TaskRecord[]; onUndo: () => void; onDismiss: () => void }) {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!removed.length || held) return;
    const timer = window.setTimeout(onDismiss, SHOW_MS);
    return () => window.clearTimeout(timer);
  }, [removed, held, onDismiss]);
  useEffect(() => {
    if (!removed.length) setHeld(false);
  }, [removed.length]);

  const what = removed.length === 1 ? 'Task removed' : `${removed.length} tasks removed`;
  return (
    <div role="status" aria-live="polite" className="fixed inset-x-3 bottom-20 z-[55] flex justify-center pointer-events-none sm:bottom-4">
      {removed.length > 0 && (
        <div
          className="pointer-events-auto flex max-w-full items-center gap-2 rounded-xl border border-(--line) bg-(--surface-raised) py-1.5 pl-4 pr-1.5 text-sm text-(--ink) shadow-lg"
          onPointerEnter={() => setHeld(true)}
          onPointerLeave={() => setHeld(false)}
          onFocus={() => setHeld(true)}
          onBlur={() => setHeld(false)}
        >
          <span className="truncate">{what}</span>
          <button type="button" className={`${plainButton} text-(--gold-bright) hover:bg-(--surface-input)`} onClick={onUndo}>
            <Undo2 className="h-4 w-4" aria-hidden />
            Undo
          </button>
          <button type="button" className={`${plainButton} px-2 text-(--muted) hover:text-(--ink)`} aria-label="Dismiss" onClick={onDismiss}>
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
      )}
    </div>
  );
}
