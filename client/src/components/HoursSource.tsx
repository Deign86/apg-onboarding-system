import { useState } from 'react';
import { type InternRecord, formatDateShort, formatHoursCompact, normalizeEmployeeId, stillComingIn, trackerQuiet } from '@apg/shared';
import { api, errorMessage } from '../api.ts';
import { useSheetFeed } from '../sheetHours.ts';
import { useToast } from '../toasts.tsx';

/**
 * Under an intern's hours: that they follow the INTERN DTR sheet, up to which day, or that HR set them by hand, with the
 * way back to the sheet. Nothing where the tracker shares no hours.
 */
export function HoursSource({ record, onRecord }: { record: InternRecord; onRecord: (record: InternRecord) => void }) {
  const feed = useSheetFeed();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!feed || !record.hoursSource) return null;
  const sheet = feed.sheets.find((row) => row.employeeId === normalizeEmployeeId(record.profile.employeeId));
  const quiet = trackerQuiet(feed.checkedAt);

  if (record.hoursSource === 'sheet') {
    return (
      <p className="hours-source">
        <span className={`status ${quiet && stillComingIn(record) ? 'is-warning' : 'is-success'}`}>From the hours sheet</span>
        <span>
          {record.hoursAsOf ? `Up to ${formatDateShort(record.hoursAsOf)}.` : null} {quiet && stillComingIn(record) ? quiet : null}
        </span>
      </p>
    );
  }

  async function follow() {
    setBusy(true);
    try {
      onRecord(await api<InternRecord>(`/interns/${record.id}/hours/follow`, { method: 'POST', body: { hours: sheet ?? null } }));
      toast('The hours follow the sheet again.');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <p className="hours-source">
      <span className="status is-gold">Set by hand</span>
      <span>{sheet && !sheet.problem ? `The hours sheet says ${formatHoursCompact(sheet.hours)}.` : 'They stay as typed.'}</span>
      {stillComingIn(record) ? (
        <button type="button" className="btn btn-text btn-small" onClick={() => void follow()} disabled={busy}>
          Follow the sheet again
        </button>
      ) : null}
    </p>
  );
}
