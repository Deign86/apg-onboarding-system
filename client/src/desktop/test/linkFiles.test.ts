import { describe, expect, it, vi } from 'vitest';
import { ACCEPT_ATTRIBUTE, ACCEPT_DESCRIPTION, REQUIREMENTS } from '@apg/shared';
import { internAccepts } from '../../internLink.ts';

// The files an intern sends for a requirement from the intern link page (src/link): it asks for what Keystone takes.

const TOKEN = 'UWsijRrMciIPmAjXj0OiZC68qxWrMDDm';

vi.mock('../../link/cloud.ts', () => ({ cloud: () => ({ company: {}, storage: {} }) }));
vi.mock('firebase/firestore', () => ({
  collection: () => ({}),
  doc: () => ({ id: 'abcdefghij0123456789' }),
  getDoc: async () => ({ exists: () => true, data: () => ({ expiresAt: { toMillis: () => Date.now() + 60_000 }, view: JSON.stringify({ requirements: [], profile: {} }) }) }),
  serverTimestamp: () => null,
  setDoc: async () => undefined,
}));
vi.mock('firebase/storage', () => ({ ref: () => ({}), uploadBytes: async () => undefined }));

describe('a CV from the intern link page', () => {
  it('is asked for as a PDF or a picture there, and as Word too on the office server', () => {
    const cv = REQUIREMENTS.find((item) => item.key === 'resume')!;
    expect(ACCEPT_DESCRIPTION[internAccepts(cv.accepts, true)]).toBe('PDF, JPG or PNG');
    expect(ACCEPT_ATTRIBUTE[internAccepts(cv.accepts, true)]).not.toContain('doc');
    expect(ACCEPT_DESCRIPTION[internAccepts(cv.accepts, false)]).toContain('Word');
    expect(cv.hint).not.toContain('Word');
  });

  it('says what to do when a Word file is chosen all the same', async () => {
    const page = { location: { href: 'https://links.test/', origin: 'https://links.test' }, fetch: (async () => new Response()) as typeof fetch };
    vi.stubGlobal('window', page);
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
    const { answerLinkRequests } = await import('../../link/backend.ts');
    answerLinkRequests();
    const form = new FormData();
    form.append('file', new File(['x'], 'CV Ana.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
    const answer = await page.fetch(`https://links.test/api/submit/${TOKEN}/requirements/resume/file`, { method: 'PUT', body: form });
    expect(answer.status).toBe(400);
    expect(((await answer.json()) as { error: string }).error).toBe('A Word file can’t be sent here. Save it as a PDF, then send the PDF.');
    vi.unstubAllGlobals();
  });
});
