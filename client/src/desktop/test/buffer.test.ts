import { describe, expect, it } from 'vitest';
import { Buffer } from '../node/buffer.ts';
import { randomBytes } from '../node/crypto.ts';

describe("the page's Buffer", () => {
  it('writes and reads base64url as Node does, which Onboard writes its link tokens in', () => {
    const bytes = Buffer.from([0xfb, 0xff, 0xbf, 0x00, 0x3e]);
    expect(bytes.toString('base64url')).toBe('-_-_AD4');
    expect([...Buffer.from('-_-_AD4', 'base64url')]).toEqual([0xfb, 0xff, 0xbf, 0x00, 0x3e]);
    expect(randomBytes(24).toString('base64url')).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(bytes.toString('hex')).toBe('fbffbf003e');
  });
});
