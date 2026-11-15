jest.mock('../../../config/env', () => ({
  env: { CSRF_SECRET: 'test-csrf-secret-that-is-long-enough-0123456789' },
}));

import { FLOW_TOKEN_MAX_AGE_MS, mintFlowToken, readFlowToken } from '../token';

const FLOW = '3f1c2b7e-1d2a-4c55-9a1e-0c3b6f7d8e90';
const CONV = 'a9b8c7d6-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const NOW = Date.UTC(2026, 10, 14, 12, 0, 0);

describe('flow tokens', () => {
  it('reads back the flow and conversation it was minted for', () => {
    const token = mintFlowToken(FLOW, CONV, NOW);
    expect(token.startsWith('hfd1.')).toBe(true);
    expect(readFlowToken(token, { now: NOW + 1000 })).toEqual({
      flowId: FLOW,
      conversationId: CONV,
      issuedAt: NOW,
    });
  });

  it('refuses a token naming another conversation under the same signature', () => {
    const token = mintFlowToken(FLOW, CONV, NOW);
    const forged = token.replace(CONV, '00000000-0000-4000-8000-000000000000');
    expect(readFlowToken(forged, { now: NOW })).toBeNull();
  });

  it('refuses an altered signature, issue time or prefix', () => {
    const token = mintFlowToken(FLOW, CONV, NOW);
    const parts = token.split('.');
    const sig = parts[4];
    const flipped = `${sig[0] === 'A' ? 'B' : 'A'}${sig.slice(1)}`;
    expect(readFlowToken([...parts.slice(0, 4), flipped].join('.'), { now: NOW })).toBeNull();
    expect(
      readFlowToken([parts[0], parts[1], parts[2], (NOW - 5000).toString(36), sig].join('.'), {
        now: NOW,
      })
    ).toBeNull();
    expect(readFlowToken(['hfd2', ...parts.slice(1)].join('.'), { now: NOW })).toBeNull();
  });

  it('refuses what is not a token at all', () => {
    for (const bad of [
      undefined,
      null,
      42,
      '',
      'unused',
      'watpl1.123.abc',
      'a.b.c.d.e',
      'x'.repeat(300),
    ]) {
      expect(readFlowToken(bad, { now: NOW })).toBeNull();
    }
  });

  it('expires after the maximum age unless the age is ignored', () => {
    const token = mintFlowToken(FLOW, CONV, NOW);
    const later = NOW + FLOW_TOKEN_MAX_AGE_MS + 1;
    expect(readFlowToken(token, { now: later })).toBeNull();
    expect(readFlowToken(token, { now: later, ignoreAge: true })?.flowId).toBe(FLOW);
  });

  it('refuses a token issued in the future beyond the clock-skew allowance', () => {
    const token = mintFlowToken(FLOW, CONV, NOW + 60 * 60 * 1000);
    expect(readFlowToken(token, { now: NOW })).toBeNull();
    expect(readFlowToken(mintFlowToken(FLOW, CONV, NOW + 60 * 1000), { now: NOW })).not.toBeNull();
  });
});
