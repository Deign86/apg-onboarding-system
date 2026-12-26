/**
 * The office servers, run in the desktop app's page (server/system.ts), and the page's requests sent to them.
 *
 * The screens ask `/api/…` as they ask their own server on the office computer; here those requests are answered by
 * the system whose screens are open. A system's server asks another at `http://<system>.desktop` (Onboard asks
 * Certify for an intern's certificates; Certify asks Onboard for its interns), which starts that one in the page too.
 * APG Daily Progress, which has no server here, asks Onboard for its roster with `askOnboard`.
 */
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { CLOSED, opensOnboard } from '../access.ts';
import { member, signOut, uid } from './cloud.ts';
import { SavedDatabase } from './server/savedDatabase.ts';
import { type SqliteDb, loadSqlite } from './server/sqlite.ts';
import { LocalSystem } from './server/system.ts';

export type SystemKey = 'onboard' | 'certify';

let who: { uid: string; email: string; name: string } | null = null;

/** Who is signed in, once (the member's name and email name them in the systems' records). */
async function signedInMember() {
  who ??= await member();
  return who;
}

const starters: Record<SystemKey, () => Promise<LocalSystem>> = {
  onboard: async () => {
    const [{ openDatabase }, { FileStore }, { onboardServer, DESKTOP_BRIDGE_KEY, CERTIFY_ORIGIN }, { InternLinks }, { SheetHoursFeed }, { LastDays }, { KeystoneLists }, { hearExcusedDays }] = await Promise.all([
      import('./server/onboard-db.ts'),
      import('./onboard/storage.ts'),
      import('./onboard/server.ts'),
      import('./onboard/links.ts'),
      import('./onboard/sheetHours.ts'),
      import('./onboard/lastDays.ts'),
      import('./onboard/keystoneLists.ts'),
      import('./excusedDays.ts'),
    ]);
    const files = new FileStore();
    const routes = (db: SqliteDb) =>
      onboardServer(
        {
          db,
          files,
          bridgeKey: DESKTOP_BRIDGE_KEY,
          config: { port: 0, host: '', dataDir: '', clientDir: '', bridgeKey: DESKTOP_BRIDGE_KEY, certifyUrl: CERTIFY_ORIGIN, secureCookies: false },
        },
        () => who,
        async () => {
          await signOut();
          who = null;
        },
      );
    // Interns' links: published from each version, and what interns send there taken in through the routes above.
    const links = new InternLinks({
      openCopy: (bytes) => openDatabase(bytes),
      routes,
      readFile: (name) => files.cloud.read(name),
      fetch: (request) => system.fetch(request),
      uid,
    });
    // The attendance tracker's side (Keystone docs/adr/0083): hours come in from the sheet, last days go out.
    const sheetHours = new SheetHoursFeed((request) => system.fetch(request));
    const lastDays = new LastDays({ openCopy: (bytes) => openDatabase(bytes), uid });
    const keystone = new KeystoneLists({ openCopy: (bytes) => openDatabase(bytes), uid });
    const system: LocalSystem = new LocalSystem({
      mount: '',
      openDatabase: (bytes) => openDatabase(bytes),
      routes,
      files: files.cloud,
      saved: new SavedDatabase('isys_onboard'),
      member: signedInMember,
      onVersion: (bytes, version) => {
        links.version(bytes);
        lastDays.version(bytes);
        keystone.version(bytes, version);
        sheetHours.soon();
      },
    });
    await system.start();
    sheetHours.start();
    hearExcusedDays();
    return system;
  },
  certify: async () => {
    const [{ openDatabase }, { FileStore }, { certifyServer, ONBOARD_ORIGIN }, { bundledTemplates, TEMPLATES_ROOT }, { OnboardClient }, { DESKTOP_BRIDGE_KEY }, { hearSignatories }] =
      await Promise.all([
        import('./server/certify-db.ts'),
        import('./certify/storage.ts'),
        import('./certify/server.ts'),
        import('./certify/templates.ts'),
        import('../../../certify/src/onboard.ts'),
        import('./onboard/server.ts'),
        import('./certify/keystone.ts'),
      ]);
    const files = new FileStore();
    const [templates] = await Promise.all([bundledTemplates(), hearSignatories((image) => files.takeSignature(image))]);
    const onboard = new OnboardClient(ONBOARD_ORIGIN, () => DESKTOP_BRIDGE_KEY);
    const system = new LocalSystem({
      mount: '',
      openDatabase: (bytes) => openDatabase(bytes),
      routes: (db) =>
        certifyServer(
          {
            db,
            files,
            templates,
            onboard,
            config: {
              port: 0,
              host: '',
              dataDir: '',
              clientDir: '',
              templatesDir: TEMPLATES_ROOT,
              onboardUrl: ONBOARD_ORIGIN,
              bridgeKey: () => DESKTOP_BRIDGE_KEY,
              secureCookies: false,
            },
          },
          () => who,
          async () => {
            await signOut();
            who = null;
          },
        ),
      files: files.cloud,
      saved: new SavedDatabase('isys_certify'),
      member: signedInMember,
    });
    await system.start();
    return system;
  },
};

const started = new Map<SystemKey, Promise<LocalSystem>>();

/** The system, started once in this page. */
export function system(key: SystemKey): Promise<LocalSystem> {
  let running = started.get(key);
  if (!running) {
    running = (async () => {
      await loadSqlite(wasmUrl);
      await signedInMember();
      return starters[key]();
    })();
    running.catch(() => started.delete(key));
    started.set(key, running);
  }
  return running;
}

let openNow: SystemKey = 'onboard';

/** The system whose screens are open: the page's own `/api/…` requests are its. */
export function setOpenSystem(key: SystemKey): void {
  openNow = key;
}

let answering = 0;
const waitingForAnswers = new Set<() => void>();

/**
 * Until every request of the open system's screens is answered, and any that an answer led to. False when that takes
 * longer than `ms`: a save may still be on its way.
 */
export async function requestsAnswered(ms: number): Promise<boolean> {
  const until = Date.now() + ms;
  do {
    if (answering > 0) {
      await new Promise<void>((resolve) => {
        const done = () => {
          window.clearTimeout(timer);
          waitingForAnswers.delete(done);
          resolve();
        };
        const timer = window.setTimeout(done, Math.max(0, until - Date.now()));
        waitingForAnswers.add(done);
      });
    }
    // What the answer is for reads it now, and may ask for more.
    await new Promise((resolve) => window.setTimeout(resolve));
    if (Date.now() > until) return false;
  } while (answering > 0);
  return true;
}

/**
 * Sends the page's `/api/…` requests to the open system, and `http://<system>.desktop/api/…` to that system. Everything else
 * goes out as before (Firebase, fonts).
 */
const IN_THE_PAGE = 'http://page.desktop';

let answersHere = false;

export function answerRequestsInThePage(): void {
  if (answersHere) return;
  answersHere = true;
  const outside = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : null;
    const url = new URL(request ? request.url : String(input), window.location.href);
    const local = url.origin === window.location.origin && url.pathname.startsWith('/api/');
    const other = /^http:\/\/(onboard|certify)\.desktop$/.exec(url.origin);
    if (!local && !other) return outside(input, init);
    const key = (other ? other[1] : openNow) as SystemKey;
    // Answered here and never sent, so it gets a plain http address: the installed app's own origin is tauri://localhost
    // on macOS, which a Request may not take.
    const target = new Request(new URL(url.pathname + url.search, IN_THE_PAGE), request ? request : init);
    if (request && init) Object.assign(target, init);
    if (!opensOnboard()) return Response.json({ error: CLOSED[key] }, { status: 403 });
    if (local) answering += 1;
    try {
      return await (await system(key)).fetch(target);
    } catch (error) {
      return Response.json({ error: error instanceof Error ? error.message : "Couldn't open the records." }, { status: 503 });
    } finally {
      if (local) {
        answering -= 1;
        if (answering === 0) for (const done of [...waitingForAnswers]) done();
      }
    }
  };
}

/**
 * Asks APG Onboard's bridge (`/api/bridge/…`) from a page whose own screens are not Onboard's, with the bridge's key, as
 * APG Certify asks it: APG Daily Progress asks it for the roster. Starts Onboard in this page.
 */
export async function askOnboard(bridgePath: string): Promise<Response> {
  const [{ DESKTOP_BRIDGE_KEY }, onboard] = await Promise.all([import('./onboard/server.ts'), system('onboard')]);
  const request = new Request(new URL(`/api/bridge${bridgePath}`, IN_THE_PAGE), {
    headers: { Accept: 'application/json', 'X-APG-Bridge-Key': DESKTOP_BRIDGE_KEY },
  });
  return onboard.fetch(request);
}
