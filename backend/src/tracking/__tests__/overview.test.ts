/**
 * The overview, sources and events (24 Dec 2026): the visits someone made,
 * counted as the visitor reports count them; rates that can't pass 100%; staff
 * left out; every day of the period; and when a change means anything.
 */
const queryRaw = jest.fn();
jest.mock('../../config/prisma', () => ({ prisma: { $queryRaw: queryRaw } }));

import { Prisma } from '@prisma/client';
import { referrerHost } from '../context';
import { realVisit } from '../real-visits';
import { attributionReport, conversionsOverview, eventsReport } from '../reports';
import { conversionsScopeOf } from '../scope';
import { periodReport } from '../visits/period';
import { visitsScopeOf } from '../visits/sql';

const asked: string[] = [];
/** Answers each query by the first piece of its text that is known */
function answers(byText: Record<string, unknown[]>): void {
  asked.length = 0;
  queryRaw.mockImplementation((strings: TemplateStringsArray, ...parts: unknown[]) => {
    const { sql } = Prisma.sql(strings, ...(parts as Prisma.Sql[]));
    asked.push(sql);
    const key = Object.keys(byText).find((k) => sql.includes(k));
    return Promise.resolve(key ? byText[key] : []);
  });
}
const week = { from: '2026-12-10T18:30:00Z', to: '2026-12-17T18:30:00Z' };
const scope = conversionsScopeOf(week);

describe('realVisit', () => {
  const visit = Prisma.sql`v."sessionId"`;
  it('leaves out a visit nobody touched, unless something was done by hand', () => {
    const { sql, values } = realVisit(scope, visit);
    expect(sql).toContain('NOT COALESCE(BOOL_OR(p."acted"), FALSE)');
    expect(sql).toContain(`OR MAX(p."device") = 'desktop'`);
    expect(sql).toMatch(/EXCEPT\s+SELECT h."sessionId" FROM "TrackingEvent"/);
    expect(values).toEqual(expect.arrayContaining(['sign_up', 'job_apply_click', 'form_submit']));
    // Robots open the checkout page's address
    expect(values).not.toContain('begin_checkout');
    // A visit can begin the day before
    expect(values[0]).toEqual(new Date('2026-12-09T18:30:00Z'));
  });

  it('keeps everything when every visit is asked for', () => {
    expect(realVisit(conversionsScopeOf({ visits: 'all' }), visit).sql).toBe('TRUE');
  });
});

describe('conversionsOverview', () => {
  const visitsOf = (visits: number, converting: number, more = {}) => ({
    visits: BigInt(visits),
    visitors: 4n,
    converting: BigInt(converting),
    ...more,
  });

  it('rates by the visits that converted, never over 100%', async () => {
    answers({
      'AS source, ': [
        { source: 'gemini.google.com', medium: 'referral', n: 15n, ...visitsOf(8, 5) },
      ],
      'AS key, COUNT(DISTINCT': [visitsOf(40, 6)],
    });
    const o = await conversionsOverview(scope);
    expect(o).toMatchObject({ visits: 40, convertingVisits: 6, conversionRate: 0.15 });
    // 15 conversions in 8 visits were "188%"
    expect(o.topSources).toEqual([
      {
        source: 'gemini.google.com',
        medium: 'referral',
        visits: 8,
        converting: 5,
        conversions: 15,
      },
    ]);
  });

  it('counts no staff, on either side of the change', async () => {
    answers({});
    await conversionsOverview(scope);
    const counts = asked.filter((sql) => sql.includes(`"category" = 'conversion'`));
    expect(counts.length).toBeGreaterThanOrEqual(5);
    for (const sql of counts) expect(sql).toContain(`"props"->>'byStaff'`);
  });

  it('says nothing of a browser’s copy where browsers send none', async () => {
    answers({ 'GROUP BY "name", "source"': [{ name: 'sign_up', source: 'WEB', n: 2n, value: 0 }] });
    const { conversions } = await conversionsOverview(scope);
    const of = (name: string) => conversions.find((c) => c.name === name)!;
    expect(of('profile_completed').browserSeen).toBeNull();
    expect(of('sign_up').browserSeen).toBe(2);
  });

  it('has every day of the period, and no device without a name', async () => {
    answers({
      'AS day, "name"': [{ day: '2026-12-12', name: 'sign_up', n: 3n }],
      'v."device" AS device': [visitsOf(9, 1, { device: 'mobile' })],
      'SELECT "device", COUNT(*)': [{ device: null, n: 2n }],
    });
    const o = await conversionsOverview(scope);
    expect(o.daily.map((d) => d.conversions.sign_up ?? 0)).toEqual([0, 3, 0, 0, 0, 0, 0]);
    expect(o.devices).toEqual([
      { device: 'mobile', visits: 9, conversions: 0 },
      { device: 'unknown', visits: 0, conversions: 2 },
    ]);
  });
});

describe('attributionReport', () => {
  it('puts the visits and what they converted in one row', async () => {
    answers({
      'AS key, "name"': [
        { key: 'chatgpt.com / referral', name: 'sign_up', n: 2n, value: 0 },
        { key: 'chatgpt.com / referral', name: 'purchase', n: 1n, value: 199 },
      ],
      'AS key, COUNT(DISTINCT': [
        { key: 'chatgpt.com / referral', visits: 9n, visitors: 1n, converting: 2n },
      ],
    });
    const { sources } = await attributionReport(scope);
    expect(sources).toEqual([
      {
        key: 'chatgpt.com / referral',
        visits: 9,
        converting: 2,
        conversions: { sign_up: 2, purchase: 1 },
        total: 3,
        revenue: 199,
      },
    ]);
  });
});

describe('eventsReport', () => {
  it('shows a day without the event as none, and names the latest in words', async () => {
    answers({
      'AS day, "source"': [
        { day: '2026-12-11', source: 'WEB', n: 4n },
        { day: '2026-12-17', source: 'SERVER', n: 1n },
      ],
      'AS by_staff': [
        {
          createdAt: new Date('2026-12-17T10:00:00Z'),
          name: 'login',
          subject: null,
          step: null,
          source: 'SERVER',
          role: 'ADMIN',
          device: null,
          traffic: '(direct)',
          path: null,
          value: null,
          by_staff: true,
        },
      ],
    });
    const e = await eventsReport({ ...scope, name: 'login' });
    expect(e.series).toHaveLength(7);
    expect(e.series![0]).toEqual({ day: '2026-12-11', web: 4, server: 0 });
    expect(e.series![1]).toEqual({ day: '2026-12-12', web: 0, server: 0 });
    expect(e.recent[0]).toMatchObject({ label: 'Sign-in', byStaff: true });
  });
});

describe('periodReport', () => {
  const report = (since: string | null) => {
    answers({
      'GREATEST((SELECT MIN': [{ since: since && new Date(since) }],
      // Asked for all, then for those someone made
      'NOT IN (SELECT p."sessionId"': [{ n: 40n }],
      'COUNT(DISTINCT v."sessionId") AS n': [{ n: 300n }],
    });
    return periodReport(visitsScopeOf(week));
  };

  it('counts what is left out, and compares only with days on record', async () => {
    // The week before began on 3 Dec at 18:30 UTC
    expect(await report('2026-11-16T05:56:11Z')).toEqual({
      visits: 300,
      leftOut: 260,
      since: '2026-11-16T05:56:11.000Z',
      comparable: true,
    });
    expect((await report('2026-12-04T00:00:00Z')).comparable).toBe(false);
    expect((await report(null)).comparable).toBe(false);
  });
});

describe('referrerHost', () => {
  it('names an Android app’s site', () => {
    expect(referrerHost('com.google.android.gm')).toBe('mail.google.com');
    expect(referrerHost('com.google.android.googlequicksearchbox')).toBe('google.com');
    expect(referrerHost('www.google.com')).toBe('google.com');
    expect(referrerHost('constructor')).toBe('constructor');
  });
});
