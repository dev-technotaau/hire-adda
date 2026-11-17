/**
 * A closed job comes back when it is seen again: the engine's own closures for
 * 30 days, and closures by a rule the job no longer meets. On 17 Nov 2026 an age
 * setting above the hard maximum closed 1,630 jobs that were still listed, and
 * jobs closed on a deadline their employer later moved stayed closed.
 */
jest.mock('../../../config/prisma', () => ({ prisma: {} }));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../../metrics', () => ({
  ingestListLag: { observe: jest.fn() },
  ingestRemoveLag: { observe: jest.fn() },
}));
jest.mock('../../events', () => ({ announceExternal: jest.fn() }));
jest.mock('../../seo/ramp', () => ({ announceIndexable: jest.fn() }));

import { ExternalJobState } from '@prisma/client';
import { isReopenable } from '../lifecycle';

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY);
const ahead = (days: number) => new Date(Date.now() + days * DAY);

const closed = (closedReason: string, closedDaysAgo = 1) => ({
  state: ExternalJobState.CLOSED,
  closedReason,
  closedAt: ago(closedDaysAgo),
});

describe('isReopenable', () => {
  it("brings back the engine's own closures for 30 days, sighting or not", () => {
    for (const reason of ['SOURCE_CLOSED', 'TTL', 'LINK_GONE', 'DUPLICATE']) {
      expect(isReopenable(closed(reason))).toBe(true);
      expect(isReopenable(closed(reason, 31))).toBe(false);
    }
  });

  it('never brings back a record that is not closed, or a closure by a person', () => {
    expect(
      isReopenable({ state: ExternalJobState.ACTIVE, closedReason: null, closedAt: null })
    ).toBe(false);
    const sighting = { ttlExpiresAt: ahead(14), sourceExpiresAt: null };
    expect(isReopenable(closed('ADMIN_HIDDEN'), sighting)).toBe(false);
    expect(isReopenable(closed('BLOCKLISTED'), sighting)).toBe(false);
  });

  it('brings back an age closure once a sighting gives the job time again', () => {
    expect(isReopenable(closed('MAX_AGE'))).toBe(false);
    // The hard maximum still ends it: posted + maximum is past
    expect(isReopenable(closed('MAX_AGE'), { ttlExpiresAt: ago(1), sourceExpiresAt: null })).toBe(
      false
    );
    // The maximum was raised: the job has time left
    expect(
      isReopenable(closed('MAX_AGE'), { ttlExpiresAt: ahead(14), sourceExpiresAt: null })
    ).toBe(true);
    expect(
      isReopenable(closed('MAX_AGE', 31), { ttlExpiresAt: ahead(14), sourceExpiresAt: null })
    ).toBe(false);
  });

  it('brings back a deadline closure when the deadline moved later or came off', () => {
    const later = { ttlExpiresAt: ahead(9), sourceExpiresAt: ahead(8) };
    const none = { ttlExpiresAt: ahead(14), sourceExpiresAt: null };
    const same = { ttlExpiresAt: ahead(0.5), sourceExpiresAt: ago(0.5) };
    expect(isReopenable(closed('DEADLINE'))).toBe(false);
    expect(isReopenable(closed('DEADLINE'), later)).toBe(true);
    expect(isReopenable(closed('DEADLINE'), none)).toBe(true);
    // Its deadline is still past, though the day after it isn't over
    expect(isReopenable(closed('DEADLINE'), same)).toBe(false);
  });
});
