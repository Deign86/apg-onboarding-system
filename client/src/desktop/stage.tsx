/**
 * The one page the three systems share inside Keystone. Moving to another system used to open the page afresh: its code,
 * the sign-in, the connection and every record again. Here each is opened once and kept, so moving only changes what is
 * shown, and the other systems open by themselves behind the first.
 *
 * - **What is kept.** Onboard's and Certify's records (systems.ts) and Daily Progress's (progress/services/sync.ts) stay
 *   open and hear of other computers' saves. Onboard's and Certify's screens are closed when left and drawn again at the
 *   address, filters and scroll they were left at; both ask `/api`, so only one may be up. Daily Progress's screen stays,
 *   hidden, as it keeps the day and the intern picked in itself, and it goes on saving.
 * - **Styles.** Only the open system's stylesheets are on (stagePlan.ts, `wears`).
 * - **Unsaved changes** are asked about as before: by the page's own question, or the browser's.
 * - **The tabs** are drawn here, over every system's bar, so nothing in a system moves them.
 *
 * Without Keystone around it the desktop app has no tabs: each system is a page of its own, chosen on the first one.
 */
import { type ReactNode, useEffect, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { opensOnboard } from '../access.ts';
import { type AppKey, appUrl } from '../apps.ts';
import { ROOT, useDesktopPlace } from '../place.ts';
import { pageGuard } from '../router.tsx';
import { hasUnsaved, onTabs, readTabs, setMoved, setStage } from '../stage.ts';
import { SystemOutline } from '../components/SystemOutline.tsx';
import { checkMemberAgain } from './cloud.ts';
import { SYSTEMS, type SystemStyles, systemAt, wears } from './stagePlan.ts';
import { requestsAnswered, setOpenSystem, system, type SystemKey } from './systems.ts';

/** What each system's own file gives the stage. */
export interface SystemPage {
  page: ReactNode;
  /** Opens its records before its screens are, so they are there when asked for. */
  warm: () => Promise<unknown>;
}

const NAMES: Record<AppKey, string> = { onboard: 'Onboard', progress: 'Daily Progress', certify: 'Certify' };

const LOAD: Record<AppKey, () => Promise<SystemPage>> = {
  onboard: () => import('./onboard/main.tsx').then((m) => ({ page: m.page, warm: () => system('onboard') })),
  progress: () => import('./progress.tsx').then((m) => ({ page: m.page, warm: m.warm })),
  certify: () => import('./certify/main.tsx').then((m) => ({ page: m.page, warm: () => system('certify') })),
};

/** How long the system being left stays on screen for the next one to be ready, so a quick one shows no outline. */
const READY_MS = 150;
/** The longest a move waits for the pill to start sliding. */
const SLIDE_BEGINS_MS = 60;
/** How long a save may keep a move waiting before the browser is left to ask. */
const SAVE_MS = 10_000;
/** How long after a move a system's own ways of coming in are skipped, as its records reach its screen. */
const ARRIVED_MS = 400;
/** After the first system is up, when the others start opening. */
const WARM_AFTER_MS = 1_200;

interface Place {
  box: HTMLElement;
  root: Root;
  address: string;
  scroll: number;
  title: string;
  /** Whether the page was held still by a pop-up when it was left. */
  overflow: { body: string; html: string };
}

/** Whether a system's screens ask `/api`: all but Daily Progress's. */
const isAnswering = (key: AppKey): key is SystemKey => key !== 'progress';

const loaded = new Map<AppKey, SystemPage>();
const loading = new Map<AppKey, Promise<SystemPage>>();
const places = new Map<AppKey, Place>();
/** Where each system was left. */
const left = new Map<AppKey, Pick<Place, 'address' | 'scroll'>>();
let open: AppKey | null = null;
let turn = 0;
let styles: SystemStyles = {};

// ---------- The tabs ----------

interface Shown {
  /** The system whose page is up, and the one its tab is lit for: ahead of it for the moment a move takes. */
  open: AppKey | null;
  going: AppKey | null;
  /** Whether the tabs were up when the move began. They stay as they were until it is done. */
  tabsUp: boolean;
}

let shown: Shown = { open: null, going: null, tabsUp: false };
const tellTabs = new Set<() => void>();

function show(change: Partial<Shown>): void {
  shown = { ...shown, ...change };
  for (const tell of tellTabs) tell();
}

function Tabs() {
  const { open: up, going, tabsUp } = useSyncExternalStore((tell) => (tellTabs.add(tell), () => void tellTabs.delete(tell)), () => shown);
  const { headers, notSaved } = useSyncExternalStore(onTabs, readTabs);
  // A system's header goes when its screens are closed, before the next one's is there. Hiding the tabs for that moment
  // would end the pill's slide, so while a move is on its way they stay.
  const hidden = !up || !opensOnboard() || !(going === up ? headers.has(up) : tabsUp);

  // The page's first system is not said, only those moved to.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (hidden || settled) return;
    const timer = window.setTimeout(() => setSettled(true), 50);
    return () => window.clearTimeout(timer);
  }, [hidden, settled]);

  return (
    <>
      <nav className="keystone-nav" aria-label="Interns' systems" hidden={hidden}>
        {going ? <span className="keystone-nav-pill" style={{ transform: `translateX(${SYSTEMS.indexOf(going) * 100}%)` }} aria-hidden /> : null}
        {SYSTEMS.map((key) => {
          const trouble = key === 'progress' && notSaved && going !== 'progress';
          return (
            <a key={key} href={appUrl(key, '/')} data-tab={key} data-name={NAMES[key]} aria-current={key === going ? 'page' : undefined}>
              <span className="keystone-nav-name">{NAMES[key]}</span>
              <span className="keystone-nav-name is-lit" aria-hidden>
                {NAMES[key]}
              </span>
              {trouble ? (
                <span className="keystone-nav-trouble">
                  <span className="keystone-said">: not saved, open it to see why</span>
                </span>
              ) : null}
            </a>
          );
        })}
      </nav>
      <p className="keystone-said" role="status">
        {settled && up === going && up ? `APG ${NAMES[up]}` : ''}
      </p>
    </>
  );
}

// ---------- Styles ----------

const isSheet = (node: Node): node is HTMLLinkElement | HTMLStyleElement =>
  node instanceof HTMLStyleElement || (node instanceof HTMLLinkElement && node.rel === 'stylesheet');

function dress(node: HTMLLinkElement | HTMLStyleElement, key: AppKey): void {
  const file = node.dataset.viteDevId;
  const address = node instanceof HTMLLinkElement ? new URL(node.href).pathname : undefined;
  if (!file && !address) return;
  // By `media`, not `disabled`: a stylesheet turned back on is there at once, not fetched again.
  const media = wears({ address, file }, key, styles) ? 'all' : 'not all';
  if (node.media !== media) node.media = media;
}

function dressAll(key: AppKey): void {
  for (const node of document.head.querySelectorAll<HTMLLinkElement | HTMLStyleElement>('link[rel="stylesheet"], style')) dress(node, key);
}

/** A system opening behind the open one brings its stylesheets: they wait until it is shown. */
function dressWhatComes(): void {
  new MutationObserver((changes) => {
    if (!open) return;
    for (const change of changes) for (const node of change.addedNodes) if (isSheet(node)) dress(node, open);
  }).observe(document.head, { childList: true });
}

// ---------- Opening and moving ----------

function load(key: AppKey): Promise<SystemPage> {
  let coming = loading.get(key);
  if (!coming) {
    coming = LOAD[key]().then((it) => {
      loaded.set(key, it);
      return it;
    });
    coming.catch(() => loading.delete(key));
    loading.set(key, coming);
  }
  return coming;
}

const here = (): string => window.location.pathname + window.location.search;

function placeOf(key: AppKey, address: string): Place {
  const old = places.get(key);
  if (old) return old;
  const box = document.createElement('div');
  box.dataset.system = key;
  box.hidden = true;
  document.body.append(box);
  const made = { box, root: createRoot(box), address, scroll: 0, title: 'APG Intern Systems', overflow: { body: '', html: '' } };
  places.set(key, made);
  return made;
}

/** Until the system has more to show than that it is opening, or the time is up. */
function readyIn(box: HTMLElement, ms: number): Promise<void> {
  const ready = () => box.childElementCount > 0 && !box.querySelector('[data-opening]');
  if (ready()) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      observer.disconnect();
      window.clearTimeout(timer);
      resolve();
    };
    const observer = new MutationObserver(() => ready() && done());
    const timer = window.setTimeout(done, ms);
    observer.observe(box, { childList: true, subtree: true });
  });
}

const stillness = window.matchMedia('(prefers-reduced-motion: reduce)');

/**
 * Until the pill's slide is on screen. Drawing the next system holds the page up, and a slide that has not begun by then
 * is seen only from its middle. Not waited for when nothing is drawn: in a tab at the back, or with reduced motion.
 */
function slideBegun(): Promise<void> {
  if (stillness.matches || document.hidden) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = window.setTimeout(resolve, SLIDE_BEGINS_MS);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        window.clearTimeout(timer);
        resolve();
      }),
    );
  });
}

/** A page's own way of coming in is for opening it, not for coming back to it. */
function skipEntrances(box: HTMLElement, until: number): void {
  for (const animation of box.getAnimations({ subtree: true })) {
    const ofThePage = animation instanceof CSSAnimation || animation instanceof CSSTransition;
    if (ofThePage && Number.isFinite(animation.effect?.getComputedTiming().endTime)) animation.finish();
  }
  if (performance.now() < until && !box.hidden) requestAnimationFrame(() => skipEntrances(box, until));
}

/** What is still seen of a system whose screens are closed already, until the next one is shown. */
let lastSeen: HTMLElement | null = null;

/**
 * Closes the screens of every system that asks `/api`, before another one's requests are answered: a save made on
 * closing is still its own, and nothing of it runs beside the next. Its records stay open.
 */
function closeAnswering(): void {
  for (const [key, place] of [...places]) {
    if (!isAnswering(key)) continue;
    if (key === open) {
      const picture = place.box.cloneNode(true);
      if (picture instanceof HTMLElement) {
        picture.removeAttribute('data-system');
        picture.dataset.lastSeen = '';
        picture.inert = true;
        lastSeen = picture;
        place.box.after(picture);
      }
    }
    place.root.unmount();
    place.box.remove();
    places.delete(key);
  }
}

/** The system takes the page: its styles, its screen where it was left, and a short fade of what is under the bar. */
function reveal(key: AppKey, place: Place, fade: boolean): void {
  const before = open && open !== key ? places.get(open) : undefined;
  if (before) {
    before.title = document.title;
    before.overflow = { body: document.body.style.overflow, html: document.documentElement.style.overflow };
    before.box.hidden = true;
  }
  open = key;
  dressAll(key);
  lastSeen?.remove();
  lastSeen = null;
  document.body.style.overflow = place.overflow.body;
  document.documentElement.style.overflow = place.overflow.html;
  place.box.hidden = false;
  if (key === 'progress') document.title = place.title;
  flushSync(() => show({ open: key, going: key }));
  // What was measured while hidden is measured again.
  window.dispatchEvent(new Event('resize'));
  window.scrollTo({ top: place.scroll, behavior: 'instant' });
  if (!fade) return;
  skipEntrances(place.box, performance.now() + ARRIVED_MS);
  if (stillness.matches) return;
  for (const part of place.box.querySelectorAll('[data-moves]')) part.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'ease-out' });
}

interface Move {
  /** False when the address is there already: Back and Forward. */
  push: boolean;
  /** Where it was scrolled to when it was left, for coming back to the same page. */
  scroll?: number;
}

/** Moves, and once there is nothing newer, sees that the address, which Back may have changed meanwhile, is what is shown. */
async function move(key: AppKey, address: string, how: Move): Promise<void> {
  await moveOnce(key, address, how);
  if (shown.going !== open) return;
  const asked = systemAt(window.location.pathname, ROOT);
  if (asked && asked !== open) await move(asked, here(), { push: false });
}

async function moveOnce(key: AppKey, address: string, { push, scroll = 0 }: Move): Promise<void> {
  const mine = ++turn;
  if (key === open) return show({ going: key });
  // A move begun during another finds the header gone already: the tabs are as they were before the first.
  show({ going: key, tabsUp: shown.going === open ? open !== null && readTabs().headers.has(open) : shown.tabsUp });
  setMoved();
  await slideBegun();
  if (mine !== turn) return;
  // What the page being left is saving is saved first, and what it saves on closing (closeAnswering) after that.
  if (!(await requestsAnswered(SAVE_MS))) return window.location.assign(address);
  if (mine !== turn) return;
  // Not when an earlier move had its address up already; Back noted it itself (hearHistory).
  if (push && open && systemAt(window.location.pathname, ROOT) === open) left.set(open, { address: here(), scroll: window.scrollY });
  if (push) window.history.pushState({ depth: 0 }, '', address);
  closeAnswering();
  if (!(await requestsAnswered(SAVE_MS))) return window.location.assign(address);
  if (mine !== turn) return;
  const place = placeOf(key, address);
  place.address = address;
  place.scroll = scroll;
  if (isAnswering(key)) {
    useDesktopPlace(`/${key}`);
    setOpenSystem(key);
  }
  const kept = loaded.get(key);
  if (!kept) {
    place.root.render(<SystemOutline system={key} />);
    await readyIn(place.box, 0);
    if (mine !== turn) return;
    reveal(key, place, true);
  }
  let it: SystemPage;
  try {
    it = kept ?? (await load(key));
  } catch {
    // Its code did not come: Keystone was updated since this page opened, or the internet is out. A fresh page says which.
    if (mine === turn) window.location.assign(address);
    return;
  }
  if (places.get(key) !== place) return;
  place.root.render(it.page);
  if (!kept) return;
  await readyIn(place.box, READY_MS);
  if (mine !== turn) return;
  reveal(key, place, true);
  void checkMemberAgain();
}

/** Asks about unsaved changes on the page being left, as opening another page does; `go` runs once they may be lost. */
function leaving(address: string, go: () => void): void {
  const ask = pageGuard();
  if (ask) return ask(go);
  if (hasUnsaved()) return window.location.assign(address);
  go();
}

/** A press on a tab: the system where it was left, or its first page when it is the one that is open. */
function pressTab(key: AppKey): void {
  // The one still on screen while another is on its way: that move is let finish.
  if (key === open && shown.going !== open) return;
  if (key !== open) {
    const was = left.get(key);
    const address = was?.address ?? appUrl(key, '/');
    return leaving(address, () => void move(key, address, { push: true, scroll: was?.scroll }));
  }
  if (key === 'progress') return window.scrollTo({ top: 0 });
  leaving(appUrl(key, '/'), () => goWithin(appUrl(key, '/')));
}

/** Another page of the open system, for its own router to show. */
function goWithin(address: string): void {
  if (address !== here()) window.history.pushState({ depth: 0 }, '', address);
  window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
  window.scrollTo({ top: 0 });
}

/** Opens an address of one of the systems; false for any other. */
function follow(address: string): boolean {
  const url = new URL(address, window.location.href);
  const key = url.origin === window.location.origin ? systemAt(url.pathname, ROOT) : null;
  if (!key) return false;
  const to = url.pathname + url.search;
  if (key === open) leaving(to, () => goWithin(to));
  else leaving(to, () => void move(key, to, { push: true }));
  return true;
}

function hearLinks(): void {
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element ? event.target.closest('a') : null;
    if (!link?.href || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
    const tab = SYSTEMS.find((key) => key === link.dataset.tab);
    if (tab) {
      event.preventDefault();
      pressTab(tab);
    } else if (follow(link.href)) event.preventDefault();
  });
}

/** Back and Forward between systems. Heard before the open system's own router, which knows only its own addresses. */
function hearHistory(): void {
  let address = here();
  const note = () => {
    address = here();
  };
  window.addEventListener('popstate', (event) => {
    const key = systemAt(window.location.pathname, ROOT);
    if (shown.going !== open) {
      // A move is on its way; it looks at the address when it is done.
      event.stopImmediatePropagation();
      return note();
    }
    if (!key || key === open) return note();
    event.stopImmediatePropagation();
    const to = here();
    if (!pageGuard() && !hasUnsaved()) {
      if (open) left.set(open, { address, scroll: window.scrollY });
      note();
      return void move(key, to, { push: false, scroll: left.get(key)?.address === to ? left.get(key)?.scroll : 0 });
    }
    // The address is put back for as long as the question is up.
    window.history.pushState({ depth: 0 }, '', address);
    leaving(to, () => void move(key, to, { push: true }));
  });
  // Every other way an address changes goes through these two.
  for (const way of ['pushState', 'replaceState'] as const) {
    const change = window.history[way].bind(window.history);
    window.history[way] = (...args: Parameters<History['pushState']>) => {
      change(...args);
      note();
    };
  }
}

/** The other systems, one after the other, while the person is on the first. One that fails is opened when it is asked for. */
async function warmOthers(): Promise<void> {
  const connection: unknown = Reflect.get(navigator, 'connection');
  if (!opensOnboard() || (connection && Reflect.get(Object(connection), 'saveData'))) return;
  for (const key of SYSTEMS) {
    if (key === open) continue;
    try {
      await (await load(key)).warm();
    } catch (error) {
      console.warn(`${NAMES[key]} did not open ahead of time`, error);
    }
  }
}

/** Opens the page at the address it was asked for. */
export async function openStage(): Promise<void> {
  const key = systemAt(window.location.pathname, ROOT);
  // Keystone's own menu is the page to choose a system on.
  if (!key) return window.location.replace('/');
  document.documentElement.dataset.keystone = '';
  try {
    styles = JSON.parse(document.getElementById('system-styles')?.textContent ?? '{}');
  } catch {
    // While developing there is no list: each stylesheet says its file.
  }
  hearHistory();
  const tabs = document.createElement('div');
  tabs.style.display = 'contents';
  document.body.prepend(tabs);
  createRoot(tabs).render(<Tabs />);
  setStage(follow);
  hearLinks();
  const scrolled = () => document.documentElement.toggleAttribute('data-scrolled', window.scrollY > 4);
  window.addEventListener('scroll', scrolled, { passive: true });
  dressWhatComes();

  const place = placeOf(key, here());
  if (isAnswering(key)) {
    useDesktopPlace(`/${key}`);
    setOpenSystem(key);
  }
  const it = await load(key);
  place.root.render(it.page);
  await readyIn(place.box, 0);
  // The loading screen the page came with gives way to the system's own.
  document.getElementById('root')?.remove();
  reveal(key, place, false);
  await readyIn(place.box, 60_000);
  window.setTimeout(() => void warmOthers(), WARM_AFTER_MS);
}
