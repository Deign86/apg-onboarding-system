import React, { type ReactNode, useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import '../../fonts.css';
import './dialog.css';

/*
 * Every pop-up in APG Daily Progress, as APG Onboard's (client/src/components/Dialog.tsx): the same frame, Escape
 * closes it, Tab stays inside it, and focus returns to what opened it. Its look is dialog.css.
 */

// The page under a pop-up doesn't scroll. Pop-ups open on pop-ups and can close together, so they share one lock and
// the last to close lets the page scroll again.
let scrollLocks = 0;
let scrollBefore = { body: '', html: '' };

function lockScroll(): () => void {
  if (scrollLocks === 0) {
    scrollBefore = { body: document.body.style.overflow, html: document.documentElement.style.overflow };
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
  }
  scrollLocks += 1;
  return () => {
    scrollLocks -= 1;
    if (scrollLocks > 0) return;
    document.body.style.overflow = scrollBefore.body;
    document.documentElement.style.overflow = scrollBefore.html;
  };
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface DialogProps {
  title: ReactNode;
  /** A short line under the title. */
  description?: ReactNode;
  onClose: () => void;
  children?: ReactNode;
  /** The actions, right-aligned; the main one last. */
  footer?: ReactNode;
  /** Quiet text at the footer's start, such as what the actions cover. */
  footerStart?: ReactNode;
  size?: 'normal' | 'wide' | 'full';
  tone?: 'normal' | 'danger';
  /** Element to focus first (a selector inside the pop-up); else the first field or button inside the body. */
  initialFocus?: string;
  /** While something inside is open and closes on Escape itself (a calendar, a list), Escape leaves the pop-up open. */
  escapeBlocked?: boolean;
  bodyClassName?: string;
}

export function Dialog({
  title,
  description,
  onClose,
  children,
  footer,
  footerStart,
  size = 'normal',
  tone = 'normal',
  initialFocus,
  escapeBlocked = false,
  bodyClassName = '',
}: DialogProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const escapeBlockedRef = useRef(escapeBlocked);
  escapeBlockedRef.current = escapeBlocked;

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const node = ref.current!;
    const first =
      (initialFocus && node.querySelector<HTMLElement>(initialFocus)) ||
      bodyRef.current?.querySelector<HTMLElement>(FOCUSABLE) ||
      node.querySelector<HTMLElement>('.dpr-dlg-f button') ||
      node;
    first.focus();
    const unlockScroll = lockScroll();
    return () => {
      unlockScroll();
      if (opener?.isConnected) {
        opener.focus();
        return;
      }
      // What opened it is gone (a row archived from a confirmation): the pop-up underneath keeps the focus.
      const under = Array.from(document.querySelectorAll<HTMLElement>('.dpr-dlg')).filter((el) => el !== node);
      under[under.length - 1]?.focus();
    };
    // Focus moves in once, as the pop-up opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A button that turns itself off when pressed (a download being made), or goes away, takes the focus with it: keys
  // then go to the page and not to the pop-up. The pop-up on top still answers them.
  useEffect(() => {
    const onLostKey = (event: KeyboardEvent) => {
      const node = ref.current;
      if (!node || event.defaultPrevented || (event.key !== 'Escape' && event.key !== 'Tab')) return;
      if (event.target !== document.body && event.target !== document.documentElement) return;
      // Not one under another pop-up, nor one in a Daily Progress that another system hides (desktop/stage.tsx).
      const shown = Array.from(document.querySelectorAll<HTMLElement>('.dpr-dlg')).filter((el) => el.getClientRects().length > 0);
      if (shown[shown.length - 1] !== node) return;
      if (event.key === 'Escape') {
        if (escapeBlockedRef.current) return;
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      event.preventDefault();
      const items = Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
      (items[event.shiftKey ? items.length - 1 : 0] ?? node).focus();
    };
    document.addEventListener('keydown', onLostKey);
    return () => document.removeEventListener('keydown', onLostKey);
  }, []);

  // React's keydown, so a field or list inside that handles Escape itself (and says so) comes first, and a pop-up
  // opened from this one handles its own keys.
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const node = ref.current;
    if (!node || !node.contains(event.target as Node)) return;
    if (event.key === 'Escape') {
      if (event.defaultPrevented || escapeBlocked) return;
      event.preventDefault();
      event.stopPropagation();
      onCloseRef.current();
      return;
    }
    if (event.key !== 'Tab') return;
    const items = Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
    if (items.length === 0) return;
    const firstItem = items[0];
    const lastItem = items[items.length - 1];
    if (event.shiftKey && (document.activeElement === firstItem || document.activeElement === node)) {
      event.preventDefault();
      lastItem.focus();
    } else if (!event.shiftKey && document.activeElement === lastItem) {
      event.preventDefault();
      firstItem.focus();
    }
  };

  const classes = [
    'dpr-dlg',
    size === 'wide' ? 'is-wide' : '',
    size === 'full' ? 'is-full' : '',
    tone === 'danger' ? 'is-danger' : '',
  ]
    .filter(Boolean)
    .join(' ');

  // At the page's root, so the backdrop covers the header too and the page's button styles reach it.
  return createPortal(
    <div
      className="dpr-dlg-back"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCloseRef.current();
      }}
    >
      <div
        ref={ref}
        className={classes}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <div className="dpr-dlg-h">
          <div className="dpr-dlg-hl">
            <h2 id={titleId}>{title}</h2>
            {description ? <p>{description}</p> : null}
          </div>
          <button type="button" className="dpr-dlg-x" aria-label="Close" onClick={() => onCloseRef.current()}>
            <X aria-hidden />
          </button>
        </div>
        <div ref={bodyRef} className={`dpr-dlg-b${bodyClassName ? ` ${bodyClassName}` : ''}`}>
          {children}
        </div>
        {footer || footerStart ? (
          <div className="dpr-dlg-f">
            {footerStart ? <div className="dpr-dlg-fs">{footerStart}</div> : null}
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.querySelector('.apg-dpr-root') ?? document.body
  );
}

/** "Remove this?" before something is deleted or can't be undone: the button names the action, coral when it removes. */
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'danger',
  onConfirm,
  onClose,
}: {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'normal' | 'danger';
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      title={title}
      tone={tone}
      onClose={onClose}
      initialFocus=".dpr-dlg-f .dpr-btn-outline"
      footer={
        <>
          <button type="button" className="dpr-btn dpr-btn-outline" onClick={onClose}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`dpr-btn ${tone === 'danger' ? 'dpr-btn-danger' : 'dpr-btn-primary'}`}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <div className="dpr-dlg-msg">{children}</div>
    </Dialog>
  );
}
