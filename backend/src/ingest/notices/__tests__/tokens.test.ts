/**
 * Signed links in employer notices and /bot confirmations
 * (ingest/notices/tokens.ts): only an untampered, unexpired token made for
 * the same action yields its id.
 */
jest.mock('../../../config/env', () => ({
  env: { INGEST_NOTICE_SECRET: 'test-notice-secret-that-is-long-enough-for-hmac' },
}));

import { makeToken, readToken } from '../tokens';

describe('notice tokens', () => {
  it('round-trips the id for the same action', () => {
    const token = makeToken('notice-1', 'notice');
    expect(readToken(token, 'notice')).toBe('notice-1');
  });

  it('refuses a token made for another action', () => {
    const token = makeToken('request-1', 'optout-confirm');
    expect(readToken(token, 'notice')).toBeNull();
    expect(readToken(token, 'optout-confirm')).toBe('request-1');
  });

  it('refuses a tampered token', () => {
    const [payload, signature] = makeToken('notice-1', 'notice').split('.');
    const forged = Buffer.from(
      JSON.stringify({ i: 'notice-2', a: 'notice', e: 9_999_999_999 })
    ).toString('base64url');
    expect(readToken(`${forged}.${signature}`, 'notice')).toBeNull();
    const flipped = signature.slice(0, -1) + (signature.endsWith('A') ? 'B' : 'A');
    expect(readToken(`${payload}.${flipped}`, 'notice')).toBeNull();
  });

  it('refuses an expired token', () => {
    expect(readToken(makeToken('notice-1', 'notice', -1), 'notice')).toBeNull();
  });

  it('refuses garbage', () => {
    expect(readToken('not-a-token', 'notice')).toBeNull();
    expect(readToken('a.b', 'notice')).toBeNull();
    expect(readToken('', 'notice')).toBeNull();
  });
});
