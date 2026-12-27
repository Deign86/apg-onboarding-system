import { describe, expect, it } from 'vitest';
import { IDLE_MS, watchIdle } from '../idle.ts';

// When the interns' pages inside Keystone sign out by themselves (idle.ts).

const SECOND = 1_000;
const MINUTE = 60 * SECOND;

/** One tab, looking at the clock every second as the page does, beside others that share the note of when it was used. */
function browser() {
  let now = 1_000_000_000;
  let note = 0;
  const tabs: { look: () => void }[] = [];
  const open = () => {
    const seen = { asked: null as number | null, signedOut: 0 };
    const idle = watchIdle({
      now: () => now,
      noted: () => note,
      note: (at) => (note = at),
      ask: (left) => (seen.asked = left),
      signOut: () => (seen.signedOut += 1),
    });
    tabs.push(idle);
    return { ...idle, seen };
  };
  const wait = (ms: number, each?: () => void) => {
    for (let t = 0; t < ms; t += SECOND) {
      now += SECOND;
      each?.();
      for (const tab of tabs) tab.look();
    }
  };
  return { open, wait, sleep: (ms: number) => (now += ms), noteIs: (at: (now: number) => number) => (note = at(now)) };
}

describe('a page left alone', () => {
  it('asks for the last minute, counting down, then signs out', () => {
    const { open, wait } = browser();
    const tab = open();
    wait(9 * MINUTE - SECOND);
    expect(tab.seen).toEqual({ asked: null, signedOut: 0 });
    wait(SECOND);
    expect(tab.seen.asked).toBe(MINUTE);
    wait(59 * SECOND);
    expect(tab.seen).toEqual({ asked: SECOND, signedOut: 0 });
    wait(SECOND);
    expect(tab.seen.signedOut).toBe(1);
  });

  it('stays open for an answer, and not for the mouse passing over the question', () => {
    const { open, wait } = browser();
    const tab = open();
    wait(9 * MINUTE + 10 * SECOND);
    tab.used(false);
    wait(SECOND);
    expect(tab.seen.asked).toBe(49 * SECOND);
    tab.used(true);
    wait(SECOND);
    expect(tab.seen).toEqual({ asked: null, signedOut: 0 });
    wait(8 * MINUTE);
    expect(tab.seen).toEqual({ asked: null, signedOut: 0 });
  });

  it('counts the mouse as use while nothing is asked', () => {
    const { open, wait } = browser();
    const tab = open();
    wait(8 * MINUTE);
    tab.used(false);
    wait(8 * MINUTE);
    expect(tab.seen).toEqual({ asked: null, signedOut: 0 });
  });

  it('does not ask or sign out while another tab is being used, and takes the question down when one is', () => {
    const { open, wait } = browser();
    const idle = open();
    const busy = open();
    wait(30 * MINUTE, () => busy.used(true));
    expect(idle.seen).toEqual({ asked: null, signedOut: 0 });
    wait(9 * MINUTE + 5 * SECOND);
    expect(idle.seen.asked).not.toBeNull();
    busy.used(true);
    wait(SECOND);
    expect(idle.seen).toEqual({ asked: null, signedOut: 0 });
  });

  it('gives every tab the whole ten minutes, by the last use of any', () => {
    const { open, wait } = browser();
    const other = open();
    const busy = open();
    // Used until 29 seconds after the last note, then left.
    wait(29 * SECOND, () => busy.used(true));
    wait(IDLE_MS - SECOND);
    expect([other.seen.signedOut, busy.seen.signedOut]).toEqual([0, 0]);
    expect(busy.seen.asked).toBe(SECOND);
    wait(SECOND);
    expect(busy.seen.signedOut).toBe(1);
  });

  it('signs out as the computer wakes from a longer sleep', () => {
    const { open, wait, sleep } = browser();
    const tab = open();
    sleep(IDLE_MS + MINUTE);
    wait(SECOND);
    expect(tab.seen.signedOut).toBe(1);
  });

  it('signs out on waking though the mouse moves first, and when it is opened the next day', () => {
    const { open, sleep } = browser();
    const tab = open();
    sleep(8 * 60 * MINUTE);
    tab.used(true);
    expect(tab.seen.signedOut).toBe(1);
    sleep(8 * 60 * MINUTE);
    expect(open().seen.signedOut).toBe(1);
  });

  it('opens where nothing sensible says when it was last used, and notes the time from there', () => {
    for (const at of [() => 0, (now: number) => now + 5 * SECOND, () => Infinity]) {
      const { open, wait, noteIs } = browser();
      noteIs(at);
      const tab = open();
      wait(8 * MINUTE);
      expect(tab.seen).toEqual({ asked: null, signedOut: 0 });
    }
  });

  it('is not kept open by a clock put back, or a note that makes no sense', () => {
    const { open, wait, sleep } = browser();
    const tab = open();
    wait(MINUTE);
    sleep(-60 * MINUTE);
    wait(IDLE_MS + SECOND);
    expect(tab.seen.signedOut).toBe(1);

    for (const spoiled of [() => Infinity, (now: number) => now + 60 * MINUTE]) {
      const next = browser();
      next.noteIs(() => 0);
      const alone = next.open();
      next.noteIs(spoiled);
      next.wait(IDLE_MS + SECOND);
      expect(alone.seen.signedOut).toBe(1);
    }
  });
});
