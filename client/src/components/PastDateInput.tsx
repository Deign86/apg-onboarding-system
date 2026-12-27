import { useEffect, useRef, useState } from 'react';
import { formatDateLong, todayIso } from '@apg/shared';
import { useToast } from '../toasts.tsx';

/** Years before this are a year half typed ("0026"), not a day something came in. */
const EARLIEST = '2000-01-01';

/**
 * A day that has come, saved by itself. The browser gives a whole, valid date after nearly every digit typed over
 * another (typing 12 passes through 1), so a typed date is saved only when the person leaves the box or presses Enter;
 * Escape puts the saved one back. A day picked from the calendar is saved at once.
 */
export function PastDateInput({ value, label, title, disabled, onSave }: {
  value: string | null | undefined;
  label: string;
  title?: string;
  disabled?: boolean;
  onSave: (day: string) => Promise<void>;
}) {
  const saved = value ?? '';
  const toast = useToast();
  const [day, setDay] = useState(saved);
  const typing = useRef(false);
  const [saving, setSaving] = useState(false);
  const latest = useRef(saved);
  latest.current = saved;
  useEffect(() => setDay(saved), [saved]);

  async function save(next: string) {
    typing.current = false;
    if (saving || next === saved) return;
    const wrong = !next ? 'That date was not complete' : next > todayIso() ? 'That day has not come yet' : next < EARLIEST ? 'Check the year of that date' : null;
    if (wrong) {
      setDay(saved);
      toast(`${wrong}, so ${saved ? `it is still ${formatDateLong(saved)}` : 'no date was saved'}.`, 'error');
      return;
    }
    setSaving(true);
    try {
      await onSave(next);
    } finally {
      setSaving(false);
      // What was saved, or what is still there when it was not.
      setDay(latest.current);
    }
  }

  return (
    <input
      type="date"
      className="copy-date"
      required
      value={day}
      min={EARLIEST}
      max={todayIso()}
      disabled={disabled}
      // Not disabled, which would take the keyboard's place on the page away.
      readOnly={saving}
      aria-label={label}
      title={title}
      onKeyDown={(event) => {
        if (event.key === 'Enter') void save(event.currentTarget.value);
        else if (event.key === 'Escape') {
          typing.current = false;
          setDay(saved);
        } else if (event.key !== 'Tab') typing.current = true;
      }}
      onChange={(event) => {
        setDay(event.target.value);
        if (!typing.current && event.target.value) void save(event.target.value);
      }}
      onBlur={(event) => void save(event.currentTarget.value)}
    />
  );
}
