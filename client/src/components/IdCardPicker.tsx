import { IdCard as IdCardIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { type InternSummary, formatDateShort } from '@apg/shared';
import { api } from '../api.ts';
import { type CardsLeft, type IdCard, cardDay, cardName, cardsLeft, idCardReader } from '../idCards.ts';

/** How many cards show before "Show all". */
const SHOWN = 6;

interface Props {
  /** The card the form was filled in from. */
  picked: IdCard | null;
  onPick: (card: IdCard | null) => void;
  /** Opens the record of an intern who is here without their number. */
  onOpen: (internId: number) => void;
}

/**
 * The people with an ID card who are not in Onboard yet, over the Add intern form: picking one fills in their name,
 * employee ID and role. A help, not a gate: while it loads, and when it cannot, the form works as it always has.
 */
export function IdCardPicker({ picked, onPick, onOpen }: Props) {
  const [read] = useState(idCardReader);
  const [left, setLeft] = useState<CardsLeft | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const [all, setAll] = useState(false);

  useEffect(() => {
    if (!read) return;
    const controller = new AbortController();
    setFailed(false);
    Promise.all([read(), api<InternSummary[]>('/interns', { signal: controller.signal })]).then(
      ([cards, interns]) => {
        if (!controller.signal.aborted) setLeft(cardsLeft(cards, interns));
      },
      () => {
        if (!controller.signal.aborted) setFailed(true);
      },
    );
    return () => controller.abort();
  }, [read, tries]);

  if (!read) return null;
  const shown = left ? (all ? left.toAdd : left.toAdd.slice(0, SHOWN)) : [];
  return (
    <section className="id-cards" aria-labelledby="id-cards-title" aria-busy={!left && !failed}>
      <h3 id="id-cards-title" className="section-label">
        Has an ID card, not in Onboard yet
      </h3>
      {failed ? (
        <p className="field-hint">
          Couldn't load the ID cards. You can still type the details in.{' '}
          <button type="button" className="btn btn-text" onClick={() => setTries((count) => count + 1)}>
            Retry
          </button>
        </p>
      ) : !left ? (
        <div className="id-card-list" aria-hidden="true">
          <span className="id-card-tile is-loading" />
        </div>
      ) : left.toAdd.length ? (
        <>
          <ul className="id-card-list">
            {shown.map((card) => (
              <li key={card.employeeId}>
                <button type="button" className="id-card-tile" aria-pressed={picked?.employeeId === card.employeeId} onClick={() => onPick(card)}>
                  <IdCardIcon aria-hidden />
                  <span>
                    <strong>{cardName(card)}</strong>
                    <span>{[card.employeeId, card.role].filter(Boolean).join(' · ')}</span>
                    {cardDay(card) ? <span>Card made {formatDateShort(cardDay(card))}</span> : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {left.toAdd.length > shown.length ? (
            <button type="button" className="btn btn-text" onClick={() => setAll(true)}>
              Show all {left.toAdd.length}
            </button>
          ) : null}
        </>
      ) : (
        <p className="field-hint">Every intern with an ID card is in Onboard.</p>
      )}
      {left?.withoutId.map(({ card, intern }) => (
        <p key={card.employeeId} className="field-hint">
          {intern.fullName} is in Onboard without their employee ID, {card.employeeId}.{' '}
          <button type="button" className="btn btn-text" onClick={() => onOpen(intern.id)}>
            Open the record
          </button>
        </p>
      ))}
      <p className="id-cards-said" role="status">
        {picked ? (
          <>
            Filled in from {cardName(picked)}'s ID card. You can still change it.{' '}
            <button type="button" className="btn btn-text" onClick={() => onPick(null)}>
              Clear
            </button>
          </>
        ) : null}
      </p>
    </section>
  );
}
