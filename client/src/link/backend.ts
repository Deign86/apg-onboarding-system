import { doc, getDoc, serverTimestamp, setDoc, collection } from 'firebase/firestore';
import { ref, uploadBytes } from 'firebase/storage';
import { MAX_PHOTO_PAGES, MAX_UPLOAD_BYTES, type SubmissionView } from '@apg/shared';
import { INBOX, type InboxFile, LINKS, type LinkDocument, expectedView, inboxRoute, intakePath } from '../internLink.ts';
import { cloud } from './cloud.ts';

/**
 * The intern link page's answers to Onboard's submit screens (pages/Submit.tsx asks `/api/submit/<token>/…` as it asks
 * the office server). What the link shows comes from its document in Keystone's Firebase; what the intern sends goes to
 * the link's inbox, with its files, for HR's app to take in (internLink.ts). Until it does, the page shows the change as
 * Onboard would make it, kept on this phone, so a reload still shows it.
 */

const GONE = 'This link has expired or was turned off. Ask APG HR for a new link.';
const KINDS: Record<string, string> = { pdf: 'application/pdf', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

interface Waiting {
  id: string;
  view: SubmissionView;
}

const storeKey = (token: string) => `apg-intern-link:${token}`;

function waitingOf(token: string): Waiting[] {
  try {
    return (JSON.parse(localStorage.getItem(storeKey(token)) ?? '[]') as Waiting[]) ?? [];
  } catch {
    return [];
  }
}

function keepWaiting(token: string, waiting: Waiting[]): void {
  try {
    if (waiting.length) localStorage.setItem(storeKey(token), JSON.stringify(waiting));
    else localStorage.removeItem(storeKey(token));
  } catch {
    // A phone that keeps nothing still shows HR's answer once it is in.
  }
}

/** Something HR's app could not take in, for the page to say (main.tsx shows it). */
export const REFUSED_EVENT = 'apg:link-refused';

const json = (status: number, body: unknown) => Response.json(body, { status });

/** The link's view: HR's latest, or what this phone sent since, until HR's app has taken it in. */
async function currentView(token: string): Promise<SubmissionView | null> {
  let found;
  try {
    found = await getDoc(doc(cloud().company, LINKS, token));
  } catch {
    return null;
  }
  if (!found.exists()) return null;
  const link = found.data() as LinkDocument;
  if (link.expiresAt.toMillis() <= Date.now()) return null;
  const received = new Set(link.received ?? []);
  const refused = link.refused ?? {};
  const waiting: Waiting[] = [];
  for (const item of waitingOf(token)) {
    if (refused[item.id]) window.dispatchEvent(new CustomEvent(REFUSED_EVENT, { detail: refused[item.id] }));
    else if (!received.has(item.id)) waiting.push(item);
  }
  keepWaiting(token, waiting);
  return waiting.length ? waiting[waiting.length - 1].view : (JSON.parse(link.view) as SubmissionView);
}

function extension(file: File): string | null {
  const byType = Object.entries(KINDS).find(([, type]) => type === file.type)?.[0];
  if (byType) return byType;
  const named = /\.([a-z]+)$/i.exec(file.name)?.[1]?.toLowerCase();
  return named === 'jpeg' ? 'jpg' : named && KINDS[named] ? named : null;
}

async function send(token: string, method: string, path: string, request: Request): Promise<Response> {
  const route = inboxRoute(token, method, path);
  if (!route) return json(404, { error: 'Not found.' });
  const view = await currentView(token);
  if (!view) return json(410, { error: GONE });

  const { company, storage } = cloud();
  const item = doc(collection(company, LINKS, token, INBOX));
  let body: Record<string, unknown> = {};
  const files: InboxFile[] = [];
  const type = request.headers.get('content-type') ?? '';
  if (type.includes('multipart/form-data')) {
    const form = await request.formData();
    const chosen: { field: InboxFile['field']; file: File }[] = [];
    for (const [name, value] of form.entries()) {
      if (typeof value === 'string') body[name] = value;
      else if (name === 'file' || name === 'photos' || name === 'screenshot') chosen.push({ field: name, file: value });
    }
    if (chosen.length > MAX_PHOTO_PAGES) return json(400, { error: `Send at most ${MAX_PHOTO_PAGES} pages at a time.` });
    for (const { field, file } of chosen) {
      const ext = extension(file);
      if (!ext) {
        const word = /\.docx?$/i.test(file.name);
        return json(400, { error: word ? 'A Word file can’t be sent here. Save it as a PDF, then send the PDF.' : 'Send a PDF or a picture (JPG, PNG or WebP).' });
      }
      if (file.size === 0) return json(400, { error: 'That file is empty.' });
      if (file.size > MAX_UPLOAD_BYTES) return json(413, { error: 'That file is larger than 15 MB. Send a smaller one.' });
      const path = intakePath(token, `${item.id}-${files.length + 1}.${ext}`);
      try {
        await uploadBytes(ref(storage, path), file, { contentType: KINDS[ext] });
      } catch {
        return json(503, { error: "Couldn't send the file. Check the connection and try again." });
      }
      files.push({ field, name: file.name.slice(0, 140), type: KINDS[ext], path });
    }
  } else {
    const text = await request.text();
    body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  }
  // The intern signed in with the address on their record, so it is the one sent (the page shows it read-only).
  if (route.kind === 'profile' && 'email' in body) body.email = view.profile.email;
  const sentBody = JSON.stringify(body);
  if (sentBody.length > 20_000) return json(413, { error: 'That is too long to send.' });

  try {
    await setDoc(item, { kind: route.kind, path, body: sentBody, files, at: serverTimestamp() });
  } catch {
    return json(503, { error: "Couldn't send this. Check the connection and try again." });
  }
  const next = expectedView(view, { kind: route.kind, part: route.part, body, fileNames: files.map((file) => file.name) }, new Date().toISOString());
  keepWaiting(token, [...waitingOf(token), { id: item.id, view: next }]);
  return json(200, next);
}

/** Answers the submit screens' requests in the page; anything else goes out as usual. */
export function answerLinkRequests(): void {
  const outside = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    // Only the address is read first: Firebase streams some requests' bodies, which a copied Request would refuse.
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    const found = /^\/api(\/submit\/([A-Za-z0-9_-]{20,64})(?:\/.*)?)$/.exec(url.pathname);
    if (url.origin !== window.location.origin || !found) return outside(input, init);
    const request = new Request(input instanceof Request ? input : url, init);
    const [, path, token] = found;
    if (request.method === 'GET' && path === `/submit/${token}`) {
      const view = await currentView(token);
      return view ? json(200, view) : json(410, { error: GONE });
    }
    return send(token, request.method, path, request);
  };
}
