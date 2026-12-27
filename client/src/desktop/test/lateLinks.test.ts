import { beforeEach, describe, expect, it, vi } from 'vitest';

// What an intern sends in a link's last hours, when no computer has Onboard open until after the link has closed
// (onboard/links.ts). Firestore and Storage are stand-ins: documents by their path, files by theirs.

const cloud = vi.hoisted(() => ({ docs: new Map<string, Record<string, unknown>>(), files: new Map<string, Uint8Array>() }));

vi.mock('firebase/firestore', () => {
  const docsIn = (path: string) => [...cloud.docs].filter(([at]) => at.startsWith(`${path}/`) && !at.slice(path.length + 1).includes('/'));
  const snap = (path: string) => ({ id: path.split('/').at(-1), exists: () => cloud.docs.has(path), data: () => cloud.docs.get(path) });
  const update = (path: string, change: Record<string, unknown>) => cloud.docs.set(path, { ...cloud.docs.get(path), ...change });
  return {
    Timestamp: { fromDate: (date: Date) => ({ toMillis: () => date.getTime() }) },
    collection: (from: { path: string }, ...parts: string[]) => ({ path: [from.path, ...parts].join('/') }),
    doc: (from: { path: string }, ...parts: string[]) => ({ path: [from.path, ...parts].filter(Boolean).join('/') }),
    query: (from: { path: string }) => from,
    orderBy: () => null,
    serverTimestamp: () => ({ toMillis: () => Date.now() }),
    getDocs: async (from: { path: string }) => {
      const docs = docsIn(from.path).map(([path]) => snap(path));
      return { docs, empty: docs.length === 0 };
    },
    setDoc: async (at: { path: string }, data: Record<string, unknown>) => void update(at.path, data),
    // As Firestore does, a document goes without what is under it.
    deleteDoc: async (at: { path: string }) => void cloud.docs.delete(at.path),
    onSnapshot: (from: { path: string }, hear: (all: unknown) => void) => {
      queueMicrotask(() => hear({ docs: docsIn(from.path).map(([path]) => snap(path)) }));
      return () => undefined;
    },
    runTransaction: async (_db: unknown, run: (tx: unknown) => Promise<unknown>) =>
      run({ get: async (at: { path: string }) => snap(at.path), update: (at: { path: string }, change: Record<string, unknown>) => update(at.path, change) }),
  };
});
vi.mock('firebase/storage', () => ({
  ref: (_storage: unknown, path: string) => path,
  getBytes: async (path: string) => {
    const bytes = cloud.files.get(path);
    if (!bytes) throw new Error(`No file ${path}`);
    return bytes;
  },
  deleteObject: async (path: string) => void cloud.files.delete(path),
}));
vi.mock('../cloud.ts', () => ({ open: () => ({ company: { path: 'keystone/apg' }, db: {}, storage: {} }) }));

const { InternLinks } = await import('../onboard/links.ts');
const { SENT_AT, intakePath } = await import('../../internLink.ts');

const TOKEN = 'UWsijRrMciIPmAjXj0OiZC68qxWrMDDm';
const LINK = `keystone/apg/isys_links/${TOKEN}`;
const FILE = intakePath(TOKEN, 'abcdefghij0123456789-0.pdf');

/** Onboard's database, as far as the links read it: no link is open, and this one closed lately. */
const closedLink = () => ({
  prepare: (sql: string) => ({ all: () => (sql.includes('JOIN interns') ? [] : [{ token: TOKEN, expiresAt: new Date(Date.now() - 60_000).toISOString() }]) }),
  close: () => undefined,
});

function officeComputer(answer: (request: Request) => Response) {
  const asked: { url: string; header: string | null; file: string | null }[] = [];
  const told: Record<string, string>[] = [];
  const links = new InternLinks({
    openCopy: closedLink as never,
    routes: (() => null) as never,
    readFile: (async () => new Uint8Array()) as never,
    fetch: async (request) => {
      if (new URL(request.url).pathname === '/api/link-refused') {
        told.push((await request.json()) as Record<string, string>);
        return Response.json({ ok: true });
      }
      const file = request.headers.get('Content-Type')?.includes('json') ? null : (await request.clone().formData()).get('file');
      asked.push({ url: new URL(request.url).pathname, header: request.headers.get(SENT_AT), file: file instanceof File ? file.name : null });
      return answer(request);
    },
    uid: () => 'hr',
  });
  return { links, asked, told };
}

const SENT = '2026-12-31T12:00:00.000Z';

const sent = () => {
  cloud.docs.set(`${LINK}/inbox/one`, {
    kind: 'file',
    path: `/submit/${TOKEN}/requirements/mou/file`,
    body: '{}',
    files: [{ field: 'file', name: 'MOU.pdf', type: 'application/pdf', path: FILE }],
    at: { toMillis: () => Date.parse(SENT) },
  });
  cloud.files.set(FILE, new Uint8Array([37, 80, 68, 70]));
};

beforeEach(() => {
  cloud.docs.clear();
  cloud.files.clear();
});

describe('a paper sent before its link closed', () => {
  it('is taken in when Onboard next opens, and the link stays closed', async () => {
    cloud.docs.set(LINK, { email: 'juan@example.com', view: '{}' });
    sent();
    const { links, asked } = officeComputer(() => Response.json({}));
    links.version(new Uint8Array());

    await vi.waitFor(() => expect(cloud.files.size).toBe(0));
    expect(asked).toEqual([{ url: `/api/submit/${TOKEN}/requirements/mou/file`, header: SENT, file: 'MOU.pdf' }]);
    expect([...cloud.docs.keys()]).toEqual([]);
  });

  it('is found even where an older version already removed the link', async () => {
    sent();
    const { links, asked } = officeComputer(() => Response.json({}));
    links.version(new Uint8Array());

    await vi.waitFor(() => expect(cloud.files.size).toBe(0));
    expect(asked).toHaveLength(1);
  });

  it('is told to HR when Onboard refuses it, since the closed page cannot tell the intern', async () => {
    sent();
    const { links, told } = officeComputer(() => Response.json({ error: 'This is not a PDF.' }, { status: 400 }));
    links.version(new Uint8Array());

    await vi.waitFor(() => expect(cloud.files.size).toBe(0));
    expect(told).toEqual([{ token: TOKEN, kind: 'file', part: 'mou', sentAt: SENT, reason: 'This is not a PDF.' }]);
  });

  it('keeps the order: what was sent after it waits for one that could not be saved', async () => {
    sent();
    cloud.docs.set(`${LINK}/inbox/two`, { kind: 'submit', path: `/submit/${TOKEN}/submit`, body: '{}', files: [] });
    let up = false;
    const { links, asked } = officeComputer(() => (up ? Response.json({}) : new Response(null, { status: 503 })));
    links.version(new Uint8Array());
    await vi.waitFor(() => expect(cloud.docs.get(`${LINK}/inbox/one`)).toMatchObject({ claimedAt: null }));
    await new Promise((done) => setTimeout(done, 50));
    expect(asked).toHaveLength(1);
    up = true;
    links.version(new Uint8Array());
    await vi.waitFor(() => expect([...cloud.docs.keys()]).toEqual([]));
    expect(asked.map((each) => each.url.split('/').at(-1))).toEqual(['file', 'file', 'submit']);
  });

  it('stays where it is when nobody can say whose link it was', async () => {
    const other = TOKEN.replace('U', 'V');
    cloud.docs.set(`keystone/apg/isys_links/${other}`, { email: 'juan@example.com', view: '{}' });
    cloud.docs.set(`keystone/apg/isys_links/${other}/inbox/one`, { kind: 'submit', path: `/submit/${other}/submit`, body: '{}', files: [] });
    const { links, asked } = officeComputer(() => new Response(null, { status: 410 }));
    links.version(new Uint8Array());

    await vi.waitFor(() => expect(cloud.docs.has(`keystone/apg/isys_links/${other}`)).toBe(false));
    await new Promise((done) => setTimeout(done, 50));
    expect(cloud.docs.has(`keystone/apg/isys_links/${other}/inbox/one`)).toBe(true);
    expect(asked).toEqual([]);
  });

  it('takes no other stored file with it, whatever the request names', async () => {
    sent();
    const elsewhere = 'keystone/apg/files/isys-onboard/someone.pdf';
    cloud.files.set(elsewhere, new Uint8Array([1]));
    const item = cloud.docs.get(`${LINK}/inbox/one`)!;
    item.files = [...(item.files as unknown[]), { field: 'file', name: 'x.pdf', type: 'application/pdf', path: elsewhere }];
    const { links } = officeComputer(() => Response.json({}));
    links.version(new Uint8Array());

    await vi.waitFor(() => expect(cloud.files.has(FILE)).toBe(false));
    expect([...cloud.files.keys()]).toEqual([elsewhere]);
  });

  it('waits, file and all, when it could not be saved, and is tried again with the next version', async () => {
    sent();
    let up = false;
    const { links, asked } = officeComputer(() => (up ? Response.json({}) : new Response(null, { status: 503 })));
    links.version(new Uint8Array());
    await vi.waitFor(() => expect(cloud.docs.get(`${LINK}/inbox/one`)).toMatchObject({ claimedAt: null }));
    expect(cloud.files.has(FILE)).toBe(true);

    up = true;
    await vi.waitFor(() => {
      links.version(new Uint8Array());
      expect(cloud.files.size).toBe(0);
    });
    expect(asked.length).toBeGreaterThanOrEqual(2);
  });
});
