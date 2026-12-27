import {
  INTERN_EDITABLE_FIELDS,
  INTERN_INTERNSHIP_FIELDS,
  type InternInternshipField,
  REQUIREMENTS,
  type SubmissionView,
  dayList,
  googleMapsLink,
} from '@apg/shared';

/**
 * The intern link page (src/link) and the desktop app (src/desktop/onboard/links.ts) agree on these. In the desktop app
 * no server is on the office network for an intern's phone to reach, so a link opens a page on Keystone's Firebase
 * Hosting instead, and the two meet in Keystone's Firebase:
 *
 *   keystone/apg/isys_links/{token}            what the link shows: the view Onboard's own submit route answers, the
 *                                               intern's email address, its expiry, and which of the intern's
 *                                               requests HR's app has taken in. Only the intern reads it, signed in
 *                                               with that address from an emailed link, until it expires; members
 *                                               write it.
 *   keystone/apg/isys_links/{token}/inbox/{id} a request the intern made on the page, as Onboard's submit route would
 *                                               take it. The signed-in intern adds one while the link is open; only
 *                                               members read them.
 *   keystone/apg/intake/{token}/{file}         a file sent with one (Firebase Storage): written once by the signed-in
 *                                               intern, read by members.
 *
 * Any computer with Onboard open takes each request in through Onboard's own submit routes, then removes it and its
 * files. Keystone's firestore.rules and storage.rules hold the rules (docs/adr/0071 there).
 */
export const LINKS = 'isys_links';
export const INBOX = 'inbox';

/**
 * When a request taken from a link's inbox was sent, by Firebase's clock (Keystone's rules hold `at` to it). Onboard takes
 * in what was sent before its link closed, and keeps what HR changed after.
 */
export const SENT_AT = 'X-APG-Sent-At';
export const intakePath = (token: string, name: string) => `keystone/apg/intake/${token}/${name}`;

/** A link's token: what intern_links.token holds (records.ts › internForToken checks the same). */
export const TOKEN = /^[A-Za-z0-9_-]{20,64}$/;

/**
 * The address an intern signs in with, as the link document keeps it and Keystone's rules compare it with the signed-in
 * account's: trimmed and in lower case, or null when the record has none that could receive a sign-in link.
 */
export function linkEmail(email: string | null | undefined): string | null {
  const address = String(email ?? '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(address) && address.length <= 254 ? address : null;
}

/** How many of the intern's requests the link document remembers as taken in or refused. */
export const REMEMBERED = 50;

export interface LinkDocument {
  /** The SubmissionView as JSON. */
  view: string;
  /** The intern's email address, as linkEmail writes it: the one the page signs them in with. */
  email: string;
  /** When the link stops working (a Firestore Timestamp: the rules compare it with the time of a request). */
  expiresAt: { toMillis(): number };
  updatedAt: unknown;
  /** Inbox ids HR's app has taken in, newest last. */
  received?: string[];
  /** Inbox ids HR's app could not take in, with the sentence Onboard answered. */
  refused?: Record<string, string>;
}

export type InboxKind = 'profile' | 'submit' | 'later' | 'file' | 'photos' | 'review';

export interface InboxFile {
  /** The form field Onboard's route reads it from: file, photos or screenshot. */
  field: 'file' | 'photos' | 'screenshot';
  /** The name the intern's file had. */
  name: string;
  type: string;
  /** Where it waits in Storage (intakePath). */
  path: string;
}

export interface InboxItem {
  kind: InboxKind;
  /** The submit route's address under /api, such as /submit/<token>/requirements/mou/file. */
  path: string;
  /** The JSON body, or the form's text fields as JSON. */
  body: string;
  files: InboxFile[];
  /** When Firebase took it. */
  at?: { toMillis(): number };
}

const ROUTES: { kind: InboxKind; method: string; pattern: string }[] = [
  { kind: 'profile', method: 'PATCH', pattern: '/profile' },
  { kind: 'submit', method: 'POST', pattern: '/submit' },
  { kind: 'later', method: 'PUT', pattern: '/requirements/([a-z_]{1,40})/later' },
  { kind: 'file', method: 'PUT', pattern: '/requirements/([a-z_]{1,40})/file' },
  { kind: 'photos', method: 'PUT', pattern: '/requirements/([a-z_]{1,40})/photos' },
  { kind: 'review', method: 'PUT', pattern: '/reviews/([A-Za-z0-9_-]{1,64})' },
];

/** Which of the submit routes a request is, for this link's token; null for anything else. */
export function inboxRoute(token: string, method: string, path: string): { kind: InboxKind; method: string; part: string | null } | null {
  if (!TOKEN.test(token)) return null;
  for (const route of ROUTES) {
    const found = new RegExp(`^/submit/${token}${route.pattern}$`).exec(path);
    if (found && method.toUpperCase() === route.method) return { kind: route.kind, method: route.method, part: found[1] ?? null };
  }
  return null;
}

/** The method a kind of request is sent with. */
export const methodOf = (kind: InboxKind) => ROUTES.find((route) => route.kind === kind)!.method;

/**
 * What the page shows right after the intern sends something, before HR's app takes it in: the change as Onboard
 * would make it. Onboard's answer replaces it once the request is in (or the request is refused and says why).
 */
export function expectedView(view: SubmissionView, item: { kind: InboxKind; part: string | null; body: Record<string, unknown>; fileNames: string[] }, now: string): SubmissionView {
  const next: SubmissionView = structuredClone(view);
  const changed = () => {
    if (next.submittedAt) next.changedSinceSubmit = true;
  };
  const requirement = next.requirements.find((entry) => entry.key === item.part);
  const variant = typeof item.body.variant === 'string' && item.body.variant ? item.body.variant : null;
  switch (item.kind) {
    case 'profile': {
      const profile = next.profile as Record<string, unknown>;
      for (const field of INTERN_EDITABLE_FIELDS) if (field in item.body) profile[field] = item.body[field];
      for (const field of INTERN_INTERNSHIP_FIELDS as readonly InternInternshipField[]) {
        if (!(field in item.body)) continue;
        const value = item.body[field];
        if (field === 'requiredHours') next.internship.requiredHours = Number(value) || 0;
        if (field === 'startDate') next.internship.startDate = typeof value === 'string' && value ? value : null;
        if (field === 'workDays') next.internship.workDays = dayList(Array.isArray(value) ? value.map(String) : String(value ?? '').split(','));
        if (!next.internship.pending.includes(field)) next.internship.pending.push(field);
      }
      changed();
      break;
    }
    case 'submit':
      next.submittedAt = now;
      next.changedSinceSubmit = false;
      break;
    case 'later':
      if (requirement) requirement.later = item.body.later === true;
      changed();
      break;
    case 'file':
    case 'photos':
      if (requirement) {
        const label = REQUIREMENTS.find((def) => def.key === requirement.key)?.label ?? 'Requirement';
        requirement.fileName = item.kind === 'photos' ? `${label} - ${view.firstName} (photos).pdf` : (item.fileNames[0] ?? 'file');
        requirement.uploadedAt = now;
        requirement.submitted = true;
        requirement.later = false;
        if (variant) requirement.variant = variant;
      }
      changed();
      break;
    case 'review': {
      const place = next.reviews?.places.find((entry) => entry.id === item.part);
      if (place) {
        place.status = 'sent';
        place.link = googleMapsLink(typeof item.body.link === 'string' ? item.body.link : '') ?? place.link;
        place.screenshotName = item.fileNames[0] ?? place.screenshotName;
        place.sentAt = now;
        place.note = '';
      }
      break;
    }
  }
  return next;
}
