import { collection, onSnapshot } from 'firebase/firestore';
import { type SheetHours, sheetHoursFrom } from '@apg/shared';
import { HOURS_CAME_IN_EVENT } from '../../recordsChanged.ts';
import { setSheetFeed } from '../../sheetHours.ts';
import { open } from '../cloud.ts';

/** Where the attendance tracker shares each intern's hours, named by their employee ID, and when it last read them. */
const HOURS = 'internhours';
const STATUS = 'status';

/** A tracker sends a whole sheet's changes one after another, so they are taken in together. */
const WAIT_MS = 3000;

/**
 * Interns' hours from the INTERN DTR sheet (shared/sheetHours.ts; Keystone docs/adr/0083). While Onboard is open, this
 * computer listens for them and has Onboard's own `/hours/sheet` take them in, like any request in the page. Two
 * computers may both do so: the second finds nothing to change. The tracker writes them; nothing here does.
 */
export class SheetHoursFeed {
  private sheets: SheetHours[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopListening: (() => void) | null = null;

  constructor(private readonly fetch: (request: Request) => Promise<Response>) {}

  start(): void {
    this.stopListening = onSnapshot(
      collection(open().company, HOURS),
      (found) => {
        this.sheets = found.docs.filter((doc) => doc.id !== STATUS).map((doc) => sheetHoursFrom(doc.data())).filter((row) => row !== null);
        const at: unknown = found.docs.find((doc) => doc.id === STATUS)?.get('at');
        setSheetFeed(this.sheets.length ? { sheets: this.sheets, checkedAt: typeof at === 'string' ? at : null } : null);
        this.soon();
      },
      // Keystone's rules do not have the list yet, or the connection went: hours stay as they are.
      (error) => {
        console.error("Couldn't hear the sheet's hours", error);
        setSheetFeed(null);
      },
    );
  }

  stop(): void {
    this.stopListening?.();
    if (this.timer) clearTimeout(this.timer);
  }

  /** A version was opened or saved: an intern just added, or given their employee ID, gets their hours. */
  soon(): void {
    if (this.timer || !this.sheets.length) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.take().catch((error) => console.error("Couldn't take in the sheet's hours", error));
    }, WAIT_MS);
  }

  private async take(): Promise<void> {
    const response = await this.fetch(
      new Request('http://page.desktop/api/hours/sheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ hours: this.sheets }),
      }),
    );
    if (!response.ok) throw new Error(`Onboard answered ${response.status}.`);
    const { changed } = (await response.json()) as { changed: number };
    if (changed) window.dispatchEvent(new Event(HOURS_CAME_IN_EVENT));
  }
}
