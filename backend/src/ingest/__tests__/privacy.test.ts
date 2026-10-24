/**
 * Visitor privacy (ingest/privacy.ts): click and report logs keep an HMAC of
 * the IP with a monthly salt, never the IP itself, and classify the user
 * agent so bots and prefetches never count as clicks.
 */
jest.mock('../../config/env', () => ({
  env: { INGEST_IP_HASH_SECRET: 'test-ip-hash-secret-that-is-long-enough' },
}));

import { anonIdFor, hashIp, uaClass } from '../privacy';

describe('hashIp', () => {
  it('is stable, short and never the IP', () => {
    const a = hashIp('203.0.113.7');
    expect(a).toBe(hashIp('203.0.113.7'));
    expect(a).toHaveLength(32);
    expect(a).not.toBe('203.0.113.7');
  });

  it('differs between addresses', () => {
    expect(hashIp('203.0.113.7')).not.toBe(hashIp('203.0.113.8'));
  });

  it('is null without an address', () => {
    expect(hashIp(null)).toBeNull();
    expect(hashIp('')).toBeNull();
  });
});

describe('anonIdFor', () => {
  it('tells browsers on the same address apart', () => {
    expect(anonIdFor('203.0.113.7', 'Firefox')).not.toBe(anonIdFor('203.0.113.7', 'Chrome'));
    expect(anonIdFor('203.0.113.7', 'Firefox')).toBe(anonIdFor('203.0.113.7', 'Firefox'));
    expect(anonIdFor(null, 'Firefox')).toBeNull();
  });
});

describe('uaClass', () => {
  it.each([
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/129.0',
      undefined,
      'desktop',
    ],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148', undefined, 'mobile'],
    ['Mozilla/5.0 (Linux; Android 14) Chrome/129.0 Mobile', undefined, 'mobile'],
    ['Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', undefined, 'bot'],
    ['WhatsApp/2.23.20', undefined, 'bot'],
    ['curl/8.4.0', undefined, 'bot'],
    [null, undefined, 'bot'],
    ['Mozilla/5.0 (Windows NT 10.0) Chrome/129.0', 'prefetch;prerender', 'prefetch'],
  ])('%s → %s', (ua, purpose, expected) => {
    expect(uaClass(ua, purpose)).toBe(expected);
  });
});
