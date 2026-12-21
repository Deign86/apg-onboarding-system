import type { ReactNode } from 'react';
import apgMark from '../assets/apg-mark.png';
import '../fonts.css';
import '../gate.css';

/**
 * A screen that asks for something before a system opens: the APG mark, what it is for (kicker), the question
 * (title) and a line under it, then the form or choices (gate.css). The desktop sign-in and APG Daily Progress's
 * screens use it; inside, `gate-form`, `gate-label`, `gate-input`, `gate-actions`, `gate-button` (with `is-plain` for
 * the second choice) and `gate-link` style what they hold.
 */
export function GatePanel({ kicker, title, sub, children }: { kicker?: string; title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <main className="gate">
      <section className="gate-card" aria-labelledby="gate-title">
        <div className="gate-head">
          <img className="gate-mark" src={apgMark} alt="Alpha Premier Group" />
          {kicker ? <span className="gate-kicker">{kicker}</span> : null}
          <h1 id="gate-title">{title}</h1>
          {sub ? <p className="gate-text">{sub}</p> : null}
        </div>
        {children}
      </section>
    </main>
  );
}

/** Why something did not work, said in the card. */
export function GateProblem({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="gate-problem">
      {children}
    </p>
  );
}

/** Something done, such as a reset link sent. */
export function GateNote({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="gate-note">
      {children}
    </p>
  );
}
