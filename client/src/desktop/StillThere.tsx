import { useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import '../fonts.css';
import './stillThere.css';

/**
 * "Still there?", over whichever system is open and whatever pop-up it has up: the browser's own modal dialog, which
 * nothing on the page covers and which keeps the keys to itself.
 */
function StillThere({ left, onStay, onLeave }: { left: number | null; onStay: () => void; onLeave: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const stay = useRef<HTMLButtonElement>(null);
  const up = left !== null;
  useEffect(() => {
    const dialog = box.current;
    if (!dialog) return;
    if (up && !dialog.open) {
      dialog.showModal();
      // The safe answer has the focus, so a key pressed by reflex keeps the page open.
      stay.current?.focus();
    } else if (!up && dialog.open) dialog.close();
  }, [up]);
  const seconds = Math.max(1, Math.ceil((left ?? 0) / 1000));
  return (
    <dialog
      ref={box}
      role="alertdialog"
      className="still-there"
      aria-labelledby="still-there-title"
      aria-describedby="still-there-why"
      onCancel={(event) => {
        event.preventDefault();
        onStay();
      }}
    >
      <h2 id="still-there-title">Still there?</h2>
      <p id="still-there-why">
        This page has not been used for a while. It signs out in {seconds} second{seconds === 1 ? '' : 's'} to keep APG&apos;s records safe.
      </p>
      <div className="still-there-actions">
        <button type="button" data-leaves onClick={onLeave}>
          Sign out now
        </button>
        <button ref={stay} type="button" className="is-main" onClick={onStay}>
          Stay signed in
        </button>
      </div>
    </dialog>
  );
}

/** The question, ready on the page: call it with how long is left to show it, or with null to take it down. */
export function stillThere(onStay: () => void, onLeave: () => void): (left: number | null) => void {
  const place = document.createElement('div');
  place.style.display = 'contents';
  document.body.append(place);
  const root = createRoot(place);
  return (left) => flushSync(() => root.render(<StillThere left={left} onStay={onStay} onLeave={onLeave} />));
}
