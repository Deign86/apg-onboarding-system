import { FirebaseError } from 'firebase/app';
import { isSignInWithEmailLink, onAuthStateChanged, sendSignInLinkToEmail, signInWithEmailLink, signOut, updatePassword } from 'firebase/auth';
import { type DocumentReference, doc, getDoc } from 'firebase/firestore';
import { CircleAlert, LogOut, Mail, MailCheck } from 'lucide-react';
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { Brand } from '../components/ui.tsx';
import { LINKS } from '../internLink.ts';
import { signInAs } from '../place.ts';
import '../pages/submit.css';
import './link.css';
import { cloud } from './cloud.ts';

/**
 * The intern link page's sign-in. The link alone opens nothing: the intern signs in with the email address on their
 * record, from a sign-in link Firebase emails to it, and only then does Keystone's Firebase let the page read their
 * details or send anything (Keystone's firestore.rules and storage.rules check the address against the link's).
 *
 * The page never says whether an address is the one on the record: it sends the sign-in link to whatever address is
 * typed, and only the intern's own address, once signed in, opens anything.
 *
 * Anyone can make a Firebase account with a password for any address, and once its owner verifies the address with a
 * sign-in link, that password would sign in as them too. So each time the intern signs in from an emailed link, the page
 * replaces the account's password with a random one nobody knows, which also ends any other session of the account
 * (Firebase expires an account's sessions when its password changes). Keystone's rules never open a link to a
 * Keystone member, so this never touches a member's password.
 */

/** Whether the signed-in account may read this document (Keystone's rules decide). */
function readable(ref: DocumentReference): Promise<boolean> {
  return getDoc(ref).then(
    () => true,
    () => false,
  );
}

/** Whether Keystone's rules refused the signed-in account this document (not merely failed to answer). */
function refused(ref: DocumentReference): Promise<boolean> {
  return getDoc(ref).then(
    () => false,
    (failure) => failure instanceof FirebaseError && failure.code === 'permission-denied',
  );
}

/** A password nobody knows or needs: the intern signs in from emailed links only. */
function unknownPassword(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

/** The address the sign-in link was sent to, so opening it on this phone signs in without typing it again. */
const SENT_TO = 'apg-intern-link:email';

type State =
  | { kind: 'starting' }
  | { kind: 'ask'; sentTo?: string }
  | { kind: 'confirm' }
  | { kind: 'in'; email: string }
  | { kind: 'refused'; email: string }
  | { kind: 'offline'; email: string };

function remembered(): string {
  try {
    return localStorage.getItem(SENT_TO) ?? '';
  } catch {
    return '';
  }
}

function remember(email: string | null): void {
  try {
    if (email) localStorage.setItem(SENT_TO, email);
    else localStorage.removeItem(SENT_TO);
  } catch {
    // A phone that keeps nothing asks for the address again when the emailed link is opened.
  }
}

function sentence(error: unknown): string {
  const code = error instanceof FirebaseError ? error.code : '';
  if (code === 'auth/invalid-email' || code === 'auth/missing-email') return 'Type a valid email address, like juan.delacruz@gmail.com.';
  if (code === 'auth/invalid-action-code' || code === 'auth/expired-action-code') return 'That sign-in link was already used or is too old. Send yourself a new one.';
  if (code === 'auth/too-many-requests' || code === 'auth/quota-exceeded') return 'Too many tries for now. Wait a few minutes, then try again.';
  if (code === 'auth/network-request-failed') return "Couldn't connect. Check your internet connection and try again.";
  return "Something went wrong. Try again in a moment.";
}

export function SignIn({ token, children }: { token: string; children: ReactNode }) {
  const [state, setState] = useState<State>({ kind: 'starting' });
  const [email, setEmail] = useState(remembered);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  /** Finishing a sign-in from an emailed link, which the page waits for before it shows anything. */
  const finishing = useRef<Promise<void> | null>(null);

  useEffect(() => {
    const { auth, company } = cloud();
    const opening = isSignInWithEmailLink(auth, window.location.href);
    if (opening && !remembered()) setState({ kind: 'confirm' });
    else if (opening) void finish(remembered());

    return onAuthStateChanged(auth, async (user) => {
      await finishing.current;
      if (auth.currentUser !== user) return;
      if (!user?.email) {
        signInAs(null);
        if (!isSignInWithEmailLink(auth, window.location.href)) setState({ kind: 'ask' });
        return;
      }
      // Signed in: the link opens only for the address on the intern's record (and only while it is open), and the page
      // is not for Keystone members, who have their own app.
      if (await readable(doc(company, 'members', user.uid))) {
        signInAs(null);
        setState({ kind: 'refused', email: user.email });
        return;
      }
      try {
        await getDoc(doc(company, LINKS, token));
        signInAs(user.email);
        setState({ kind: 'in', email: user.email });
      } catch (failure) {
        signInAs(null);
        const code = failure instanceof FirebaseError ? failure.code : '';
        setState(code === 'permission-denied' ? { kind: 'refused', email: user.email } : { kind: 'offline', email: user.email });
      }
    });
    // Runs once per link, and again on Try again; finish reads nothing that changes between renders.
  }, [token, attempt]);

  function finish(address: string): Promise<void> {
    const run = (async () => {
      setBusy(true);
      setError(null);
      const { auth, company } = cloud();
      try {
        const { user } = await signInWithEmailLink(auth, address.trim(), window.location.href);
        remember(null);
        // The sign-in link's code is spent: keep the plain address, so a reload or a shared screenshot holds no code.
        window.history.replaceState(null, '', `/submit/${token}`);
        // Only for the account this link is for, and never a Keystone member's (a member reads their own member
        // document; nobody else does): a password set before by someone else is no longer any use.
        if ((await refused(doc(company, 'members', user.uid))) && (await readable(doc(company, LINKS, token)))) {
          await updatePassword(user, unknownPassword());
        }
      } catch (failure) {
        if (auth.currentUser) await signOut(auth).catch(() => undefined);
        setError(sentence(failure));
        setState({ kind: 'confirm' });
      } finally {
        setBusy(false);
      }
    })();
    finishing.current = run;
    return run;
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    const address = email.trim();
    if (!address) {
      setError('Type the email address you gave APG HR.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await sendSignInLinkToEmail(cloud().auth, address, { url: `${window.location.origin}/submit/${token}`, handleCodeInApp: true });
      remember(address);
      setState({ kind: 'ask', sentTo: address });
    } catch (failure) {
      setError(sentence(failure));
    } finally {
      setBusy(false);
    }
  }

  async function leave() {
    remember(null);
    signInAs(null);
    await signOut(cloud().auth);
    setState({ kind: 'ask' });
  }

  if (state.kind === 'in') {
    return (
      <>
        <div className="link-account">
          <span>
            Signed in as <strong>{state.email}</strong>
          </span>
          <button type="button" className="btn btn-text btn-small" onClick={() => void leave()}>
            <LogOut aria-hidden />
            Sign out
          </button>
        </div>
        {children}
      </>
    );
  }

  const address = (
    <form onSubmit={(event) => (state.kind === 'confirm' ? (event.preventDefault(), void finish(email)) : void send(event))} noValidate className="link-sign-in">
      <div className="field">
        <label htmlFor="link-email">Your email address</label>
        <input
          id="link-email"
          className="input"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="juan.delacruz@gmail.com"
          value={email}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? 'link-email-error' : undefined}
          onChange={(event) => setEmail(event.target.value)}
        />
        {error ? (
          <span id="link-email-error" className="field-error" role="alert">
            {error}
          </span>
        ) : null}
      </div>
      <button type="submit" className="btn btn-primary" disabled={busy}>
        {busy ? 'Working…' : state.kind === 'confirm' ? 'Sign in' : 'Email me a sign-in link'}
      </button>
    </form>
  );

  let body: ReactNode;
  if (state.kind === 'starting') {
    body = <p className="submit-loading">Loading…</p>;
  } else if (state.kind === 'ask' && state.sentTo) {
    body = (
      <Message icon={<MailCheck />} ok title="Check your email">
        <p>
          We sent a sign-in link to <strong>{state.sentTo}</strong>. Open it on this phone to see your page. If it isn't
          there in a few minutes, look in Spam, or check the address and send it again.
        </p>
        <button type="button" className="btn btn-outline" onClick={() => setState({ kind: 'ask' })}>
          Use another address
        </button>
      </Message>
    );
  } else if (state.kind === 'ask' || state.kind === 'confirm') {
    body = (
      <Message icon={<Mail />} ok title={state.kind === 'confirm' ? 'Confirm your email address' : 'Sign in to continue'}>
        <p>
          {state.kind === 'confirm'
            ? 'You opened the sign-in link on another phone or browser. Type the address it was sent to.'
            : 'Your details and papers are private. Type the email address you gave APG HR, and we will email you a link to sign in.'}
        </p>
        {address}
      </Message>
    );
  } else if (state.kind === 'refused') {
    body = (
      <Message icon={<CircleAlert />} title="This link isn't open for this address">
        <p>
          You signed in as <strong>{state.email}</strong>. The link may have expired or been turned off, or APG HR has
          another address for you. Sign in with the address you gave HR, or ask HR for a new link.
        </p>
        <button type="button" className="btn btn-primary" onClick={() => void leave()}>
          Use another address
        </button>
      </Message>
    );
  } else {
    body = (
      <Message icon={<CircleAlert />} title="Couldn't open this page">
        <p>Couldn't connect. Check your internet connection and try again.</p>
        <button type="button" className="btn btn-primary" onClick={() => setAttempt((n) => n + 1)}>
          Try again
        </button>
      </Message>
    );
  }

  return (
    <div className="submit-shell">
      <header className="submit-header">
        <Brand app="onboard" name="Alpha Premier" sub="Intern onboarding" />
      </header>
      {body}
    </div>
  );
}

function Message({ icon, title, ok, children }: { icon: ReactNode; title: string; ok?: boolean; children: ReactNode }) {
  return (
    <div className={`panel submit-panel submit-message${ok ? ' is-success' : ''}`}>
      <span className="submit-message-icon" aria-hidden>
        {icon}
      </span>
      <h1>{title}</h1>
      {children}
    </div>
  );
}
