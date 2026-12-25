import { useState } from 'react';
import { type InternRecord, formatDateShort, formatHoursCompact, keepsNewerHours, normalizeEmployeeId, stillComingIn, trackerQuiet } from '@apg/shared';
import { api, errorMessage } from '../api.ts';
import { useSheetFeed } from '../sheetHours.ts';
import { useToast } from '../toasts.tsx';

/**
 * Under an intern's hours: that they follow the INTERN DTR sheet, up to which day, or that HR set them by hand (or they are
 * newer than the sheet's), with the way to the sheet. Nothing where the tracker shares no hours.
 */
export function HoursSource({ record, onRecord }: { record: InternRecord; onRecord: (record: InternRecord) => void }) {
  const feed = useSheetFeed();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!feed) return null;
  const sheet = feed.sheets.find((row) => row.employeeId === normalizeEmployeeId(record.profile.employeeId));
  const { hoursSource, hoursAsOf } = record;
  const newer = sheet !== undefined && !sheet.problem && keepsNewerHours({ hoursSource, hoursAsOf, completedHours: record.profile.completedHours }, sheet);
  if (!hoursSource && !newer) return null;
  const quiet = trackerQuiet(feed.checkedAt);
  const comingIn = stillComingIn({ archived: record.archived, lastDay: record.lastDay, outcome: record.profile.outcome });

  if (record.hoursSource === 'sheet') {
    return (
      <p className="hours-source">
        <span className={`status ${quiet && comingIn ? 'is-warning' : 'is-success'}`}>From the hours sheet</span>
        <span>
          {record.hoursAsOf ? `Up to ${formatDateShort(record.hoursAsOf)}.` : null} {quiet && comingIn ? quiet : null}
        </span>
      </p>
    );
  }

  async function follow() {
    setBusy(true);
    try {
      onRecord(await api<InternRecord>(`/interns/${record.id}/hours/follow`, { method: 'POST', body: { hours: sheet ?? null } }));
      toast('The hours follow the sheet.');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <p className="hours-source">
      <span className="status is-gold">{newer ? 'Newer than the sheet' : 'Set by hand'}</span>
      <span>{sheet && !sheet.problem ? `The hours sheet says ${formatHoursCompact(sheet.hours)}.` : 'They stay as typed.'}</span>
      {comingIn ? (
        <button type="button" className="btn btn-text btn-small" onClick={() => void follow()} disabled={busy}>
          {newer ? 'Follow the sheet' : 'Follow the sheet again'}
        </button>
      ) : null}
    </p>
  );
}
