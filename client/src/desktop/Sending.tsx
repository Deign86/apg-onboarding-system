import { useEffect, useState } from 'react';
import { SENDING_EVENT } from '../sending.ts';
import './sending.css';

/** A file usually goes up well within this; only a slow one is worth a word. */
const SLOW_MS = 4_000;

/** Says that a file is still going up, and why the rest of the page waits: requests run one at a time (server/system.ts). */
export function Sending() {
  const [part, setPart] = useState<number | null>(null);
  const [slow, setSlow] = useState(false);
  const going = part !== null;

  useEffect(() => {
    const hear = (event: Event) => setPart((event as CustomEvent<number | null>).detail);
    window.addEventListener(SENDING_EVENT, hear);
    return () => window.removeEventListener(SENDING_EVENT, hear);
  }, []);

  useEffect(() => {
    if (!going) return;
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [going]);

  return (
    <div role="status" className="sending-place">
      {going && slow ? (
        <p className="sending">
          <strong>Still sending the file: {Math.floor(part * 100)}%</strong>
          The internet is slow. Everything else on this page waits until it is in, so keep it open.
        </p>
      ) : null}
    </div>
  );
}
