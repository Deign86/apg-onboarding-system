import { type FormEvent, useId, useState } from 'react';
import { type InternRecord, addDaysIso, formatDateShort, formatHours, hoursProgress, todayIso } from '@apg/shared';
import { api, errorMessage } from '../api.ts';
import { Dialog } from '../components/Dialog.tsx';
import { lastDayChange, undoEnding } from '../lastDay.ts';
import { useSheetFeed } from '../sheetHours.ts';
import { useToast } from '../toasts.tsx';

interface Props {
  record: InternRecord;
  /** `complete`: the internship is being marked Completed too. `lastDay`: only the last day is set, or cleared. */
  mode: 'complete' | 'lastDay';
  onRecord: (record: InternRecord) => void;
  onClose: () => void;
}

/**
 * Whether an intern still comes in, and their last day when they do not. Asked apart from Completed, since the required
 * hours are a minimum: interns stay on past them until their semester ends, or for a co-intern who is not done yet.
 * Nothing is chosen to begin with, as one answer stops their attendance card.
 */
export function LastDayDialog({ record, mode, onRecord, onClose }: Props) {
  const toast = useToast();
  const formId = useId();
  const today = todayIso();
  const [staying, setStaying] = useState<boolean | null>(mode === 'lastDay' ? false : null);
  const [lastDay, setLastDay] = useState(record.lastDay ?? today);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // The tracker shares hours only once it also reads last days, so only then does a last day stop a card.
  const card = useSheetFeed() !== null;
  const first = record.profile.firstName || 'this intern';
  const progress = hoursProgress({ ...record.profile, hoursAsOf: record.hoursAsOf });
  // Someone Incomplete or Terminated has left, or leaves on a day HR knows; only the others may be staying on.
  const mayStay = mode === 'complete' || record.profile.outcome === 'completed' || !record.profile.outcome;
  const change = lastDayChange(record, { complete: mode === 'complete', staying: staying === true, lastDay }, today);
  const extra = Math.round((progress.rendered - progress.required) * 100) / 100;

  function choose(stays: boolean) {
    setStaying(stays);
    setError('');
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (staying === null) return setError(`Choose whether ${first} is still coming in.`);
    if (!staying && !lastDay) return setError('Enter their last day.');
    setBusy(true);
    setError('');
    const before = undoEnding(record);
    const put = (body: object) => api<InternRecord>(`/interns/${record.id}`, { method: 'PATCH', body });
    try {
      onRecord(await put(change));
      const said = staying
        ? `${record.fullName} is ${mode === 'complete' ? 'marked Completed and ' : ''}still coming in.`
        : change.archived
          ? `${record.fullName} is ${mode === 'complete' ? 'marked Completed and ' : ''}moved to Past interns.`
          : `${record.fullName}'s last day is ${formatDateShort(lastDay)}.`;
      toast(said, 'success', {
        action: {
          label: 'Undo',
          onClick: async () => {
            try {
              onRecord(await put(before));
            } catch (undoError) {
              toast(errorMessage(undoError), 'error');
            }
          },
        },
      });
      onClose();
    } catch (saveError) {
      setError(errorMessage(saveError));
      setBusy(false);
    }
  }

  const day = (
    <div className="field last-day-field">
      <label htmlFor={`${formId}-day`}>Last day</label>
      <input id={`${formId}-day`} className="input" type="date" value={lastDay} min={record.profile.startDate ?? undefined} max={addDaysIso(today, 366)} onChange={(event) => setLastDay(event.target.value)} />
      <span className="field-hint">
        {lastDay > today
          ? `The record ${record.archived ? 'goes back to' : 'stays in'} Current interns until then, and their hours keep counting.`
          : change.archived
            ? 'The record moves to Past interns. Nothing is deleted.'
            : ''}
        {card ? ' Their attendance card stops working after this day.' : ''}
      </span>
    </div>
  );

  return (
    <Dialog
      title={mode === 'complete' ? `Mark ${first}'s internship as Completed?` : `${first}'s last day`}
      description={
        progress.done
          ? `${formatHours(progress.rendered)} hours rendered, ${extra > 0 ? `${formatHours(extra)} past` : 'just at'} the ${formatHours(progress.required)} required.`
          : `${formatHours(progress.rendered)}${progress.required ? ` of ${formatHours(progress.required)}` : ''} hours rendered.`
      }
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" data-dismiss onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" form={formId} className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : mode === 'complete' ? 'Mark Completed' : 'Save'}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={save} noValidate>
        {mayStay ? (
          <fieldset className="role-choice">
            <legend>Is {first} still coming in?</legend>
            <label className={`role-option${staying === true ? ' is-selected' : ''}`}>
              <input type="radio" name="still-coming" checked={staying === true} onChange={() => choose(true)} />
              <span>
                <strong>Yes, they&apos;re staying on</strong>
                <span>Their hours keep counting{card ? ' and their attendance card keeps working' : ''} until you set a last day.</span>
              </span>
            </label>
            <label className={`role-option${staying === false ? ' is-selected' : ''}`}>
              <input type="radio" name="still-coming" checked={staying === false} onChange={() => choose(false)} />
              <span>
                <strong>No, they have a last day</strong>
              </span>
            </label>
            {staying === false ? day : null}
          </fieldset>
        ) : (
          day
        )}
        {error ? (
          <p className="field-error" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}
