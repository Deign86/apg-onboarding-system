import type { AuthState, ProgressIntern } from '@apg/shared';
import { HttpError } from './http.ts';

/** Onboard's sign-in cookie. The apps run on the same computer name, so the browser sends it here too. */
export const SESSION_COOKIE = 'apg_session';

const UNREACHABLE = "Can't reach APG Onboard. Sign-in and the interns come from Onboard: make sure it is running, then try again.";
const KEY_REFUSED = "APG Onboard did not accept Daily Progress's app key. Ask IT to check the bridge key on both apps.";

export interface PassedThrough {
  status: number;
  body: unknown;
  setCookies: string[];
}

/** Only the sign-in cookie goes to Onboard, not every cookie the browser has for this computer name. */
export function sessionCookieOf(header: string | undefined): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index > 0 && part.slice(0, index).trim() === SESSION_COOKIE) return `${SESSION_COOKIE}=${part.slice(index + 1).trim()}`;
  }
  return null;
}

/**
 * Talks to APG Onboard from Daily Progress's server, as Certify does: the roster with the app key, and HR sign-in,
 * passed through with the browser's sign-in cookie.
 */
export class OnboardClient {
  constructor(
    readonly baseUrl: string,
    private readonly key: () => string,
  ) {}

  private async call(path: string, init: RequestInit = {}): Promise<Response> {
    const key = this.key();
    if (!key) throw new HttpError(502, KEY_REFUSED);
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/api${path}`, {
        ...init,
        headers: { Accept: 'application/json', 'X-APG-Bridge-Key': key, ...(init.headers as Record<string, string> | undefined) },
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new HttpError(502, UNREACHABLE);
    }
    if (response.status === 401) throw new HttpError(502, KEY_REFUSED);
    return response;
  }

  private async json<T>(response: Response): Promise<T> {
    const data = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
    if (!response.ok) {
      const status = 502;
      throw new HttpError(status, data?.error ?? `APG Onboard answered with an error (${response.status}).`);
    }
    return data as T;
  }

  /** The interns the daily report logs work under: employee ID, name, role and whether still on OJT. */
  async roster(): Promise<ProgressIntern[]> {
    return this.json<ProgressIntern[]>(await this.call('/bridge/roster'));
  }

  /**
   * HR sign-in lives in Onboard: these requests go there with the browser's sign-in cookie, and the cookie Onboard
   * sets comes back to the browser. (Step 2 of the split replaces this with Keystone accounts.)
   */
  async passThrough(
    path: string,
    method: 'GET' | 'POST',
    cookieHeader: string | undefined,
    body?: unknown,
    extraHeaders: Record<string, string> = {},
  ): Promise<PassedThrough> {
    const cookie = sessionCookieOf(cookieHeader);
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/api${path}`, {
        method,
        headers: {
          Accept: 'application/json',
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...extraHeaders,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new HttpError(502, UNREACHABLE);
    }
    return {
      status: response.status,
      body: response.status === 204 ? null : await response.json().catch(() => null),
      setCookies: response.headers.getSetCookie(),
    };
  }

  /**
   * Passes a sign-in through. Onboard limits wrong passwords per browser, and every sign-in here reaches it from this
   * server, so the browser's address goes along with the app key; otherwise one person's wrong passwords would lock
   * everyone out of this sign-in.
   */
  signIn(cookieHeader: string | undefined, body: { email: unknown; password: unknown }, clientAddress: string | undefined): Promise<PassedThrough> {
    const key = this.key();
    const headers: Record<string, string> = key && clientAddress ? { 'X-APG-Bridge-Key': key, 'X-APG-Client-Address': clientAddress } : {};
    return this.passThrough('/auth/login', 'POST', cookieHeader, body, headers);
  }

  async authState(cookieHeader: string | undefined): Promise<AuthState> {
    const result = await this.passThrough('/auth/state', 'GET', cookieHeader);
    if (result.status !== 200) throw new HttpError(502, UNREACHABLE);
    return result.body as AuthState;
  }
}
