import { useEffect } from 'react';
import { type InternSummary, sheetReport, trackerQuiet } from '@apg/shared';
import { api, errorMessage } from '../api.ts';
import { HelpTip } from '../components/HelpTip.tsx';
import { LoadFailed, formatTimestamp, useLoad } from '../components/ui.tsx';
import { useRouter } from '../router.tsx';
import { HOURS_CAME_IN_EVENT, useSheetFeed } from '../sheetHours.ts';
import { useToast } from '../toasts.tsx';

/** In Settings: how interns' hours follow the INTERN DTR sheet, and the interns HR has to look at. */
export function SheetHoursPanel() {
  const feed = useSheetFeed();
  const { navigate } = useRouter();
  const toast = useToast();
  const { result, reload } = useLoad((signal) => api<InternSummary[]>('/interns', { signal }), [], 'interns');
  useEffect(() => {
    window.addEventListener(HOURS_CAME_IN_EVENT, reload);
    return () => window.removeEventListener(HOURS_CAME_IN_EVENT, reload);
  }, [reload]);
  if (!feed) return null;
  const report = result.state === 'ready' ? sheetReport(result.data, feed.sheets) : null;
  const quiet = trackerQuiet(feed.checkedAt);

  async function rightAsIs(id: number, extra: number) {
    try {
      await api(`/interns/${id}/hours/extra`, { method: 'POST', body: { extra } });
      reload();
    } catch (error) {
      toast(errorMessage(error), 'error');
    }
  }

  return (
    <section className="panel" aria-labelledby="sheet-hours-heading">
      <div className="panel-head">
        <h2 id="sheet-hours-heading">
          Hours from the sheet
          <HelpTip label="About hours from the sheet">
            The attendance tracker fills in the INTERN DTR sheet, reads each tab&apos;s COMPLETED HOURS back with HR&apos;s corrections, and sends it
            here by employee ID. Hours typed with Update hours stay as typed until you let them follow the sheet again.
          </HelpTip>
        </h2>
        <span className={`status ${quiet ? 'is-warning' : 'is-success'}`}>{quiet ? 'No recent update' : 'On'}</span>
      </div>
      {result.state === 'failed' ? <LoadFailed error={result.error} onRetry={reload} /> : null}
      {report ? (
        <>
          <p className="field-hint">
            <strong className="sheet-hours-count tabular">
              {report.current} of {report.following}
            </strong>{' '}
            interns still coming in have the sheet&apos;s hours.{' '}
            {quiet ?? (feed.checkedAt ? `The sheet was last read ${formatTimestamp(feed.checkedAt)}.` : null)}
            {report.byHand.length ? ` Set by hand: ${report.byHand.map((intern) => intern.fullName).join(', ')}.` : ''}
          </p>
          {report.look.length ? (
            <>
              <h3 className="section-label">Needs a look</h3>
              <ul className="sheet-looks">
                {report.look.map(({ intern, says, extra }) => (
                  <li key={intern.id}>
                    <span>
                      <strong>{intern.fullName}</strong>
                      <span>{says}</span>
                    </span>
                    {extra !== null ? (
                      <button type="button" className="btn btn-text btn-small" onClick={() => void rightAsIs(intern.id, extra)} aria-label={`${intern.fullName}: that's right`}>
                        That&apos;s right
                      </button>
                    ) : null}
                    <button type="button" className="btn btn-text btn-small" onClick={() => navigate(`/interns/${intern.id}?tab=hours`)} aria-label={`Open ${intern.fullName}`}>
                      Open
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
