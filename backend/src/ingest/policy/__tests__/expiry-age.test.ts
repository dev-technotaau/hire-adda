/**
 * Age settings that would publish jobs only to close them again are refused
 * (17 Nov 2026: "Admit jobs posted within 240 days" over the default 120-day
 * maximum published 1,630 jobs and closed them within the hour), and the
 * time-to-live is worked out one way everywhere.
 */
import { JobSourceCategory } from '@prisma/client';
import { expiryAgeConflict, mergedExpiry, ttlHorizon } from '../source-policy';

const DAY = 86_400_000;

describe('expiryAgeConflict', () => {
  it('refuses a hard maximum under the admitted age', () => {
    const message = expiryAgeConflict({ maxAgeDays: 240, hardMaxAgeDays: 120 });
    expect(message).toMatch(/120 days/);
    expect(message).toMatch(/at least 240 days/);
  });

  it('accepts a hard maximum at or over it', () => {
    expect(expiryAgeConflict({ maxAgeDays: 240, hardMaxAgeDays: 240 })).toBeNull();
    expect(expiryAgeConflict({ maxAgeDays: 45, hardMaxAgeDays: 120 })).toBeNull();
  });
});

describe('mergedExpiry', () => {
  it("is the category's, then the route's defaults, then the source's own", () => {
    // R1 and R6 admit jobs up to 240 days old: within the default year (18 Nov 2026)
    const routes = { expiry: { maxAgeDays: 240 } };
    expect(expiryAgeConflict(mergedExpiry(JobSourceCategory.CAREERS_SITE, routes, {}))).toBeNull();
    // A route admitting older jobs than the default year needs its own maximum
    const route = { expiry: { maxAgeDays: 400 } };
    const merged = mergedExpiry(JobSourceCategory.CAREERS_SITE, route, {});
    expect(merged.maxAgeDays).toBe(400);
    expect(merged.hardMaxAgeDays).toBe(365);
    expect(expiryAgeConflict(merged)).not.toBeNull();
    const fixed = mergedExpiry(JobSourceCategory.CAREERS_SITE, route, {
      expiry: { hardMaxAgeDays: 450 },
    });
    expect(fixed.hardMaxAgeDays).toBe(450);
    expect(expiryAgeConflict(fixed)).toBeNull();
  });
});

describe('ttlHorizon', () => {
  const now = new Date('2026-11-17T12:00:00Z');
  const expiry = { ttlDays: 14, hardMaxAgeDays: 120 };

  it('rolls 14 days ahead for a recent job', () => {
    const at = ttlHorizon({
      postedAt: new Date(now.getTime() - 10 * DAY),
      firstSeenAt: now,
      deadline: null,
      expiry,
      now,
    });
    expect(at.getTime()).toBe(now.getTime() + 14 * DAY);
  });

  it('stops at the hard maximum from when the job was posted, or first seen', () => {
    const posted = new Date(now.getTime() - 115 * DAY);
    expect(ttlHorizon({ postedAt: posted, firstSeenAt: now, deadline: null, expiry, now })).toEqual(
      new Date(posted.getTime() + 120 * DAY)
    );
    const seen = new Date(now.getTime() - 110 * DAY);
    expect(ttlHorizon({ postedAt: null, firstSeenAt: seen, deadline: null, expiry, now })).toEqual(
      new Date(seen.getTime() + 120 * DAY)
    );
  });

  it('ends the day after a deadline', () => {
    const deadline = new Date(now.getTime() + 3 * DAY);
    expect(ttlHorizon({ postedAt: now, firstSeenAt: now, deadline, expiry, now }).getTime()).toBe(
      deadline.getTime() + DAY
    );
  });
});
