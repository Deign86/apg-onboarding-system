import { useEffect, useState } from 'react';
import apgMark from '../assets/apg-mark.png';
import '../fonts.css';
import '../splash.css';

/** One turn of the ring, as splash.css turns it. */
const TURN_MS = 1400;

/**
 * The screen shown while something opens: the APG mark in a turning gold ring, what is opening and what it waits for
 * (splash.css). The desktop app shows the mark and ring from its first paint (desktop.html); each screen after that
 * starts its ring where the page's clock has it, so the ring keeps turning instead of jumping back.
 */
export function Splash({ title = 'APG Intern Systems', message }: { title?: string; message: string }) {
  const [ringDelay] = useState(() => `-${Math.round(performance.now() % TURN_MS)}ms`);

  useEffect(() => {
    // Once the first words have faded in, later screens on this page show theirs at once.
    const timer = window.setTimeout(() => document.documentElement.classList.add('splash-shown'), 600);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className="splash" data-opening>
      <div className="splash-body">
        <div className="splash-mark">
          <span className="splash-ring" style={{ animationDelay: ringDelay }} aria-hidden />
          <img src={apgMark} alt="" />
        </div>
        <div className="splash-words" role="status">
          <span className="splash-title">{title}</span>
          <span className="splash-message">{message}</span>
        </div>
      </div>
    </div>
  );
}
