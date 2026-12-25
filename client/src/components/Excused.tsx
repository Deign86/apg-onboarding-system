import { formatDateShort, todayIso } from '@apg/shared';
import { excusedLabel, excusedOn, useExcused } from '../excused.ts';
import { insideKeystone } from '../place.ts';

/** "Excused today" beside an intern whose excuse letter HR approved in Keystone; nothing on any other day. */
export function ExcusedTag(intern: { employeeId: string; fullName: string }) {
  const entry = excusedOn(useExcused(), intern, todayIso());
  return entry ? <span className="excused-tag">{excusedLabel(entry)}</span> : null;
}

/** On OJT details: the day off, and the letter's number for whoever may read it in Keystone. Never the reason. */
export function ExcusedNotice(intern: { employeeId: string; fullName: string }) {
  const entry = excusedOn(useExcused(), intern, todayIso());
  if (!entry) return null;
  const days = entry.from === entry.to ? formatDateShort(entry.from) : `${formatDateShort(entry.from)} to ${formatDateShort(entry.to)}`;
  return (
    <p className="excused-notice">
      <strong>
        {excusedLabel(entry)}, {days}
      </strong>
      <span>Approved by HR in Keystone, {entry.no}. The reason stays on the letter.</span>
      {insideKeystone() ? (
        <a className="btn btn-outline btn-small" href="/#excuses">
          Open Excuse Letters
        </a>
      ) : null}
    </p>
  );
}
