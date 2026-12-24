import { ChevronRight, CircleCheck, Upload } from 'lucide-react';
import { type ReactNode, useRef, useState } from 'react';
import { type DtrImportReport, type DtrImportRow, formatDateShort, formatHours } from '@apg/shared';
import { api, errorMessage } from '../api.ts';
import { inDesktopApp } from '../place.ts';
import { HelpTip } from '../components/HelpTip.tsx';
import { clearLoadCache } from '../components/ui.tsx';
import { Link } from '../router.tsx';
import { useToast } from '../toasts.tsx';
import './sheetImport.css';

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** A section that opens and closes, with its count in the heading. */
function Section({ title, count, open = false, tone, children }: { title: string; count: number; open?: boolean; tone?: 'warning'; children: ReactNode }) {
  if (!count) return null;
  return (
    <details className={`sheet-section${tone ? ` is-${tone}` : ''}`} open={open}>
      <summary>
        <ChevronRight aria-hidden className="sheet-section-chevron" />
        <span>{title}</span>
        <span className="sheet-section-count tabular">{count}</span>
      </summary>
      <div className="sheet-section-body">{children}</div>
    </details>
  );
}

/** "Tab · Juan Dela Cruz → Juan A. Dela Cruz here", linked to the record. */
function TabName({ row }: { row: DtrImportRow }) {
  const other = row.existingName && row.existingName !== row.name;
  return (
    <span className="sheet-row-name">
      <span className="sheet-row-where">Tab</span>
      {row.internId ? <Link to={`/interns/${row.internId}`}>{row.tab.trim()}</Link> : <strong>{row.tab.trim()}</strong>}
      {other ? <span className="sheet-row-id">{row.matchedBy === 'similar' ? `close to ${row.existingName} here` : `${row.existingName} here`}</span> : null}
      {row.archived ? <span className="sheet-row-id">archived</span> : null}
    </span>
  );
}

function Problems({ items, quiet = false }: { items: string[]; quiet?: boolean }) {
  if (!items.length) return null;
  return (
    <ul className={`sheet-problems${quiet ? ' is-quiet' : ''}`}>
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

const sheetHours = (row: DtrImportRow) =>
  `${formatHours(row.hours)} hours over ${plural(row.days, 'day')}${row.lastDay ? `, last on ${formatDateShort(row.lastDay)}` : ''}.`;

/**
 * Admins only: bring in the hours rendered from HR's INTERN DTR sheet (the Google Sheet, one tab per intern,
 * downloaded as .xlsx). The file is read once to show what would happen, and again when HR presses Import.
 */
export function DtrImportPanel() {
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<DtrImportReport | null>(null);
  const [busy, setBusy] = useState<'read' | 'import' | null>(null);
  const [error, setError] = useState('');

  async function send(chosen: File, apply: boolean) {
    setBusy(apply ? 'import' : 'read');
    setError('');
    const form = new FormData();
    form.append('sheet', chosen);
    try {
      const result = await api<DtrImportReport>(apply ? '/import/dtr' : '/import/dtr/preview', { method: 'POST', form });
      setReport(result);
      if (apply) {
        clearLoadCache();
        toast(`Imported the INTERN DTR sheet: ${plural(result.totals.update, 'intern')} updated.`);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const applied = report?.applied ?? false;
  const rows = report?.rows ?? [];
  const review = rows.filter((row) => row.status === 'review');
  const updates = rows.filter((row) => row.status === 'update');
  const same = rows.filter((row) => row.status === 'same');
  const toCheck = rows.filter((row) => row.status !== 'review' && row.problems.length);

  return (
    <section className="panel sheet-import" aria-labelledby="dtr-import-heading">
      <div className="panel-head">
        <h2 id="dtr-import-heading">
          INTERN DTR sheet: hours
          <HelpTip label="About importing the INTERN DTR sheet" align="end">
            The Google Sheet with one tab per intern, named with their name. The hours rendered are the tab&apos;s day rows
            added up (days after today are left out), past the required hours too; TOTAL HOURS gives the required hours
            when the intern has none here. Tabs are matched to interns by name, so check the close spellings. An intern
            at 0 hours gets the sheet&apos;s hours; one with hours gets them only when the sheet is newer and has more.
            The hours are counted as of the last day with hours in the sheet.{inDesktopApp() ? null : ' A backup is saved before importing.'}
          </HelpTip>
        </h2>
        <button type="button" className="btn btn-outline btn-small" onClick={() => inputRef.current?.click()} disabled={busy !== null}>
          <Upload aria-hidden />
          {busy === 'read' ? 'Reading…' : 'Choose the sheet'}
        </button>
        <input
          ref={inputRef}
          type="file"
          hidden
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(event) => {
            const chosen = event.target.files?.[0];
            event.target.value = '';
            if (!chosen) return;
            setFile(chosen);
            setReport(null);
            void send(chosen, false);
          }}
        />
      </div>

      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}

      {!report && !error ? (
        <p className="import-idle">
          In Google Sheets, open the INTERN DTR sheet and choose File → Download → Microsoft Excel (.xlsx), then choose that
          file here. You see what will happen before anything is saved.
        </p>
      ) : null}

      {report ? (
        <>
          {applied ? (
            <div className="notice is-success sheet-done" role="status">
              <CircleCheck aria-hidden />
              <span>
                <strong>Imported.</strong> {plural(report.totals.update, 'intern')} updated.
                {report.backup ? (
                  <>
                    {' '}
                    Backup saved first: <span className="sheet-path">{report.backup}</span>
                  </>
                ) : null}
              </span>
            </div>
          ) : null}

          <p className="import-summary">
            <strong>
              {report.totals.update} {applied ? 'updated' : 'to update'}
            </strong>
            <span>·</span>
            <strong>{report.totals.same} already up to date</strong>
            {report.totals.review ? (
              <>
                <span>·</span>
                <strong className="is-warning">
                  {report.totals.review} {applied ? 'not imported' : report.totals.review === 1 ? 'needs a look' : 'need a look'}
                </strong>
              </>
            ) : null}
          </p>
          <p className="field-hint sheet-note">
            {report.asOf ? `Hours as of ${formatDateShort(report.asOf)}, the last day with hours in the sheet.` : 'No hours in the sheet yet.'}
            {report.skippedTabs.length ? ` Tabs left out: ${report.skippedTabs.map((tab) => `${tab.name} (${tab.reason.toLowerCase()})`).join(', ')}.` : ''}
          </p>

          <div className="sheet-sections">
            <Section title={applied ? 'Not imported' : 'Need a look: these are not imported'} count={review.length} open tone="warning">
              <ul className="sheet-rows">
                {review.map((row) => (
                  <li key={row.tab}>
                    <TabName row={row} />
                    <span className="sheet-row-detail">{sheetHours(row)}</span>
                    <Problems items={row.problems} />
                  </li>
                ))}
              </ul>
              <p className="field-hint">Fix these in the sheet and import again, or set their hours by hand.</p>
            </Section>

            <Section title={applied ? 'Updated' : 'To update'} count={updates.length} open={!applied}>
              <ul className="sheet-rows">
                {updates.map((row) => (
                  <li key={row.tab}>
                    <TabName row={row} />
                    <span className="sheet-row-detail">
                      {applied ? 'Filled in' : 'Fills in'}: {row.fills.join('; ')}.
                    </span>
                    <Problems items={row.differences} quiet />
                  </li>
                ))}
              </ul>
            </Section>

            <Section title="Totals to check in the sheet" count={toCheck.length}>
              <ul className="sheet-rows">
                {toCheck.map((row) => (
                  <li key={row.tab}>
                    <TabName row={row} />
                    <Problems items={row.problems} />
                  </li>
                ))}
              </ul>
            </Section>

            <Section title="Already up to date" count={same.length}>
              <ul className="sheet-rows">
                {same.map((row) => (
                  <li key={row.tab}>
                    <TabName row={row} />
                    <span className="sheet-row-detail">{sheetHours(row)}</span>
                    <Problems items={row.differences} quiet />
                  </li>
                ))}
              </ul>
            </Section>
          </div>

          {applied ? null : (
            <div className="panel-save sheet-save">
              <span className="sheet-save-note">{inDesktopApp() ? null : 'A backup is saved first.'}</span>
              <button type="button" className="btn btn-text" onClick={() => setReport(null)} disabled={busy !== null}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={() => file && void send(file, true)} disabled={busy !== null || !updates.length}>
                {busy === 'import' ? 'Importing…' : updates.length ? `Import ${plural(updates.length, 'intern')}` : 'Nothing to import'}
              </button>
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}
