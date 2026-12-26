import { describe, expect, it } from 'vitest';
import { holdUnsaved, hasUnsaved, headerShown, onTabs, readTabs, setNotSaved } from '../../stage';
import { systemAt, wears } from '../stagePlan';

// What the page the three systems share decides (stage.tsx). Moving between them is walked in Keystone's own tests.

describe('the system an address belongs to', () => {
  it('is named by the first part of its path, under where the pages start', () => {
    expect(systemAt('/interns/onboard', '/interns')).toBe('onboard');
    expect(systemAt('/interns/onboard/interns/3', '/interns')).toBe('onboard');
    expect(systemAt('/interns/progress', '/interns')).toBe('progress');
    expect(systemAt('/certify/settings', '')).toBe('certify');
  });

  it('is none for Keystone, or for a name that only starts the same', () => {
    expect(systemAt('/', '/interns')).toBeNull();
    expect(systemAt('/interns', '/interns')).toBeNull();
    expect(systemAt('/interns/onboarding', '/interns')).toBeNull();
    expect(systemAt('/onboard', '/interns')).toBeNull();
  });
});

describe('the stylesheets that are on', () => {
  const styles = { onboard: ['/a/shared.css', '/a/styles.css'], progress: ['/a/shared.css', '/a/progress.css'], certify: ['/a/shared.css', '/a/styles.css'] };

  it('are the open system’s and the shared ones, never another’s alone', () => {
    const on = (open: 'onboard' | 'progress' | 'certify') => ['/a/shared.css', '/a/styles.css', '/a/progress.css'].filter((address) => wears({ address }, open, styles));

    expect(on('onboard')).toEqual(['/a/shared.css', '/a/styles.css']);
    expect(on('certify')).toEqual(on('onboard'));
    expect(on('progress')).toEqual(['/a/shared.css', '/a/progress.css']);
  });

  it('keep one that no system names', () => {
    expect(wears({ address: '/a/page.css' }, 'progress', styles)).toBe(true);
    expect(wears({}, 'progress', styles)).toBe(true);
  });

  it('are told by their file while developing', () => {
    const on = (file: string, open: 'onboard' | 'progress') => wears({ file }, open, {});

    expect(on('C:\\repo\\client\\src\\progress\\index.css', 'progress')).toBe(true);
    expect(on('/repo/client/src/progress/index.css', 'onboard')).toBe(false);
    expect(on('/repo/client/src/styles.css', 'onboard')).toBe(true);
    expect(on('/repo/client/src/styles.css', 'progress')).toBe(false);
    expect(on('/repo/client/src/components/keystoneBar.css', 'progress')).toBe(true);
  });
});

describe('what the screens tell the page', () => {
  it('holds unsaved changes until every form lets go', () => {
    const one = holdUnsaved();
    const two = holdUnsaved();

    one();
    expect(hasUnsaved()).toBe(true);
    two();
    expect(hasUnsaved()).toBe(false);
  });

  it('tells the tabs of headers and of a save that failed, once each', () => {
    let told = 0;
    const stop = onTabs(() => { told += 1; });
    const gone = headerShown('certify');

    expect([...readTabs().headers]).toEqual(['certify']);
    gone();
    expect(readTabs().headers.size).toBe(0);
    setNotSaved(true);
    setNotSaved(true);
    expect(readTabs().notSaved).toBe(true);
    setNotSaved(false);
    stop();
    expect(told).toBe(4);
  });
});
