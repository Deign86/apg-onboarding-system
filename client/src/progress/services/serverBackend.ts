/**
 * The web version's records: on this app's server (progress/), beside APG Onboard's, behind the same HR sign-in as
 * Onboard and Certify. The interns come from Onboard, through the server.
 */
import { appUrl } from '../../apps.ts';
import { type Backend, ConflictError, type SavedRecords, SignedOutError } from './backend';
import type { OnboardIntern } from './storage';

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...init,
      credentials: 'same-origin',
      headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers as Record<string, string> | undefined) },
    });
  } catch {
    throw new Error("Can't reach the Daily Progress server. Check that this computer is on the office network.");
  }
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (response.ok) return body as T;
  const said = typeof body.error === 'string' ? body.error : `The server answered with an error (${response.status}).`;
  if (response.status === 401) throw new SignedOutError(said);
  if (response.status === 409) throw new ConflictError(body.savedBy as string | undefined, body.savedAt as string | undefined);
  throw new Error(said);
}

export const serverBackend: Backend = {
  async signedIn() {
    const auth = await api<{ setupRequired: boolean; user: { name: string } | null }>('/auth/state');
    return { user: auth.user?.name ?? null, setupRequired: auth.setupRequired };
  },
  async signIn(email, password) {
    const result = await api<{ user: { name: string } }>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
    return result.user?.name ?? '';
  },
  async signOut() {
    await api('/auth/logout', { method: 'POST', body: '{}' }).catch(() => undefined);
  },
  read: () => api<SavedRecords>('/records'),
  async write(backup, baseVersion, overwrite) {
    const saved = await api<{ version: number }>('/records', { method: 'PUT', body: JSON.stringify({ baseVersion, backup, overwrite }) });
    return saved.version;
  },
  interns: () => api<OnboardIntern[]>('/interns'),
  words: {
    signIn: 'Sign in with your HR account, the same one as APG Onboard and APG Certify.',
    setup: { before: 'There is no HR account yet. Set up the first one in ', link: appUrl('onboard', '/'), linkText: 'APG Onboard', after: ', then sign in here with it.' },
    internsFrom: 'APG Onboard',
    systems: appUrl('onboard', '/systems'),
  },
};
