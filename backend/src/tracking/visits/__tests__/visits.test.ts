/**
 * The visitor analytics' pure parts (16 Nov 2026): what a page is, the
 * channel a visit came through, where a request came from, the page view and
 * click rows a beacon makes, the flow diagram, the page score, how a visit
 * ended, campaign tags and links, the alerts' keys and the scroll reach.
 */
jest.mock('../../../config/prisma', () => ({ prisma: {} }));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../../config/env', () => ({ env: { NEXT_PUBLIC_APP_URL: 'https://hireadda.in' } }));

import { channelOf, classifyPath, deviceOfWidth, geoOf } from '../classify';
import { pageClickRows, pageViewRow, type ViewSender } from '../ingest';
import { buildFlow, LEFT, OTHER } from '../journeys';
import { Prisma } from '@prisma/client';
import { pageScore, scrollReach, timeBucketSql, TIME_BUCKET_LABELS } from '../pages';
import { depthBucketSql, DEPTH_LABELS, outcomeOf } from '../landing';
import { campaignLinkInputSchema, campaignUrl, normaliseTag } from '../campaigns';
import { alertKey } from '../attention';
import { KEY_PAGE_TYPES } from '../sql';

describe('classifyPath', () => {
  it('names the kind of page and its kind of address', () => {
    expect(classifyPath('/')).toEqual({ route: '/', pageType: 'home' });
    expect(classifyPath('/jobs').pageType).toBe('job_search');
    expect(classifyPath('/jobs/react-developer-a1b2c3d4')).toEqual({
      route: '/jobs/[job]',
      pageType: 'job',
    });
    expect(classifyPath('/auth/register').pageType).toBe('auth_register');
    expect(classifyPath('/auth/login').pageType).toBe('auth_login');
    expect(classifyPath('/community?type=REQUIREMENT')).toEqual({
      route: '/community',
      pageType: 'community',
    });
    // Every post is the same kind of page
    expect(classifyPath('/community/hiring-telecallers-in-delhi-k3x9p2ab')).toEqual({
      route: '/community/[post]',
      pageType: 'community_post',
    });
    expect(classifyPath('/community-guidelines').pageType).toBe('legal');
  });

  it('knows every key page the entry points report counts', () => {
    const types = new Set(
      [
        '/',
        '/auth/register',
        '/auth/login',
        '/hiring-enquiry',
        '/contact',
        '/pricing',
        '/pricing/employer',
        '/billing/checkout',
      ].map((p) => classifyPath(p).pageType)
    );
    for (const t of KEY_PAGE_TYPES) {
      if (t === 'checkout') continue;
      expect(types.has(t)).toBe(true);
    }
  });
});

describe('channelOf', () => {
  const v = (o: Partial<Parameters<typeof channelOf>[0]>) =>
    channelOf({ utmSource: null, utmMedium: null, clickIdType: null, referrer: null, ...o });

  it('sorts visits the way GA4 does', () => {
    expect(v({})).toBe('Direct');
    expect(v({ referrer: 'google.com' })).toBe('Organic search');
    expect(v({ clickIdType: 'gclid' })).toBe('Paid search');
    expect(v({ utmSource: 'newsletter', utmMedium: 'email' })).toBe('Email');
    expect(v({ referrer: 'chatgpt.com' })).toBe('AI assistants');
    expect(v({ referrer: 'some-blog.example' })).toBe('Referral');
    expect(v({ utmSource: 'whatsapp', utmMedium: 'whatsapp' })).toBe('WhatsApp & SMS');
  });

  it('knows an email from a search, and a search from Google’s other sites', () => {
    expect(v({ referrer: 'mail.google.com' })).toBe('Email');
    expect(v({ referrer: 'in.mail.yahoo.com' })).toBe('Email');
    expect(v({ referrer: 'google.co.in' })).toBe('Organic search');
    expect(v({ referrer: 'in.search.yahoo.com' })).toBe('Organic search');
    expect(v({ referrer: 'docs.google.com' })).toBe('Referral');
    expect(v({ referrer: 'com.google.android.apps.something' })).toBe('Referral');
  });

  it('counts Hire Adda opened from its icon as direct', () => {
    expect(v({ utmSource: 'pwa', utmMedium: 'app' })).toBe('Direct');
  });

  it('calls a Facebook or Pinterest link an ad only when the link says so', () => {
    expect(v({ clickIdType: 'fbclid' })).toBe('Organic social');
    expect(v({ clickIdType: 'fbclid', referrer: 'l.facebook.com' })).toBe('Organic social');
    expect(v({ clickIdType: 'epik' })).toBe('Organic social');
    expect(v({ clickIdType: 'fbclid', utmMedium: 'paid_social' })).toBe('Paid social');
    // What Meta's own ads write
    expect(v({ clickIdType: 'fbclid', utmSource: 'ig', utmMedium: 'paid' })).toBe('Paid social');
    expect(v({ utmSource: 'facebook', utmMedium: 'cpc' })).toBe('Paid social');
    // Tags only ads carry
    expect(v({ clickIdType: 'li_fat_id' })).toBe('Paid social');
  });

  it('keeps search ads apart from social ones', () => {
    expect(v({ utmSource: 'google', utmMedium: 'cpc' })).toBe('Paid search');
    expect(v({ clickIdType: 'gclid', utmSource: 'youtube', utmMedium: 'cpc' })).toBe('Paid search');
    // A Google ad's address, copied and shared on Facebook
    expect(v({ clickIdType: 'fbclid', utmSource: 'google', utmMedium: 'cpc' })).toBe('Paid search');
  });
});

describe('geoOf', () => {
  it('keeps the country, region and city, and a rounded position', () => {
    const g = geoOf({
      'cf-ipcountry': 'in',
      'cf-region': 'Delhi',
      'cf-ipcity': 'New Delhi',
      'cf-iplatitude': '28.61394',
      'cf-iplongitude': '77.20902',
    });
    expect(g).toEqual({ country: 'IN', region: 'Delhi', city: 'New Delhi', lat: 28.6, lon: 77.2 });
  });

  it('keeps nothing for an unknown country or Tor', () => {
    expect(geoOf({ 'cf-ipcountry': 'XX', 'cf-ipcity': 'X' }).city).toBeNull();
    expect(geoOf({ 'cf-ipcountry': 'T1' }).country).toBeNull();
    expect(geoOf({}).country).toBeNull();
  });

  it('keeps no position unless both halves are there', () => {
    expect(geoOf({ 'cf-ipcountry': 'IN', 'cf-iplatitude': '28.6' }).lat).toBeNull();
  });

  it('reads place names as the UTF-8 Cloudflare sends, not as Node read them', () => {
    // Node hands over each byte as a character: "Jhānsi" as "JhÄ\u0081nsi"
    const asNodeReadsIt = (sent: string) => Buffer.from(sent, 'utf8').toString('latin1');
    const g = geoOf({
      'cf-ipcountry': 'IN',
      'cf-region': asNodeReadsIt('Uttar Pradesh'),
      'cf-ipcity': asNodeReadsIt('Jhānsi'),
    });
    expect(g.city).toBe('Jhānsi');
    expect(g.region).toBe('Uttar Pradesh');
    expect(
      geoOf({ 'cf-ipcountry': 'FR', 'cf-region': asNodeReadsIt('Île-de-France') }).region
    ).toBe('Île-de-France');
  });
});

describe('deviceOfWidth', () => {
  it('splits phones, tablets and desktops by the window', () => {
    expect(deviceOfWidth(390)).toBe('mobile');
    expect(deviceOfWidth(820)).toBe('tablet');
    expect(deviceOfWidth(1366)).toBe('desktop');
  });
});

describe('pageViewRow', () => {
  const sender: ViewSender = {
    ctx: {
      level: 'BASIC',
      visitorId: null,
      sessionId: null,
      referrer: null,
      utmSource: null,
      utmMedium: null,
      utmCampaign: null,
      utmTerm: null,
      utmContent: null,
      clickIdType: null,
      landingPath: null,
    },
    userId: null,
    role: null,
    userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36',
    device: 'desktop',
    geo: { country: 'IN', region: null, city: null, lat: null, lon: null },
  };
  const id = '0b5d6f3e-1c2a-4d3b-9e8f-7a6b5c4d3e2f';
  const now = new Date('2026-11-16T10:00:00Z');

  it('belongs to the page load without a visit id, and is dated when it showed', () => {
    const row = pageViewRow(
      { id, t: 'leave', path: '/jobs?q=x', age: 30_000, active: 12_000 },
      sender,
      now
    );
    expect(row.sessionId).toBe(id);
    expect(row.path).toBe('/jobs');
    expect(row.pageType).toBe('job_search');
    expect(row.channel).toBe('Direct');
    expect(row.createdAt.toISOString()).toBe('2026-11-16T09:59:30.000Z');
    expect(row.leftAt).toEqual(now);
  });

  it('caps a page left open at two hours, and keeps no words that could be personal', () => {
    const row = pageViewRow(
      {
        id,
        t: 'leave',
        path: '/',
        active: 9 * 60 * 60 * 1000,
        via: { label: 'call 98765 43210', cta: 'hero_signup', place: 'header' },
      },
      sender,
      now
    );
    expect(row.activeMs).toBe(2 * 60 * 60 * 1000);
    expect(row.viaLabel).toBeNull();
    expect(row.viaCta).toBe('hero_signup');
  });

  it('keeps whether anyone touched the page, and that it isn’t known', () => {
    const acted = (value?: boolean) =>
      pageViewRow({ id, t: 'start', path: '/', acted: value }, sender, now).acted;
    expect([acted(true), acted(false), acted()]).toEqual([true, false, null]);
  });
});

describe('pageClickRows', () => {
  it('drops malformed points, keeps 60 at most, and no emails', () => {
    const point = { path: '/', x: 50, y: 300, vw: 1366, label: 'someone@example.com' };
    const rows = pageClickRows([...new Array(80).fill(point), { path: '/', x: 500 }]);
    expect(rows).toHaveLength(60);
    expect(rows[0].label).toBeNull();
    expect(rows[0].device).toBe('desktop');
    expect(rows[0].kind).toBe('click');
  });
});

describe('buildFlow', () => {
  it('ends visits that stopped in a "left" node and folds the rare kinds into Other', () => {
    const flow = buildFlow(
      [
        { steps: ['home', 'job_search', 'job'], sessions: 10 },
        { steps: ['home'], sessions: 5 },
        { steps: ['legal', 'home'], sessions: 1 },
      ],
      5,
      1
    );
    const ids = flow.nodes.map((n) => n.id);
    expect(ids).toContain(`2:${LEFT}`);
    expect(ids).toContain(`1:${OTHER}`);
    expect(flow.links.every((l) => l.source !== l.target)).toBe(true);
    const left = flow.links.find((l) => l.target === `2:${LEFT}`);
    expect(left?.sessions).toBe(5);
  });
});

describe('pageScore', () => {
  const site = { conversionRate: 0.05, avgActiveMs: 30_000 };
  it('scores only pages with enough views', () => {
    expect(
      pageScore({ views: 5, conversionRate: 0.1, avgActiveMs: 1, exitRate: 0, avgScroll: 50 }, site)
    ).toBeNull();
  });
  it('rates a page that converts and holds visitors above one that loses them', () => {
    const good = pageScore(
      { views: 100, conversionRate: 0.1, avgActiveMs: 60_000, exitRate: 0.2, avgScroll: 80 },
      site
    );
    const bad = pageScore(
      { views: 100, conversionRate: 0, avgActiveMs: 3_000, exitRate: 0.9, avgScroll: 10 },
      site
    );
    expect(good).toBeGreaterThan(80);
    expect(bad).toBeLessThan(20);
  });
});

describe('scrollReach', () => {
  it('counts the views that got at least so far down', () => {
    const reach = scrollReach([
      { depth: 100, views: 2 },
      { depth: 50, views: 3 },
      { depth: 0, views: 5 },
    ]);
    expect(reach[0]).toEqual({ depth: 0, reached: 10 });
    expect(reach[5]).toEqual({ depth: 50, reached: 5 });
    expect(reach[10]).toEqual({ depth: 100, reached: 2 });
  });
});

describe('bucket SQL', () => {
  // Postgres types a bound value as the column it's compared with; anything past a 4-byte
  // integer failed the Journeys report and the page and landing-page drill-downs on 16 Nov 2026
  const INT4_MAX = 2_147_483_647;
  const cases: Array<[string, Prisma.Sql, string[]]> = [
    ['time buckets', timeBucketSql(Prisma.sql`v."activeMs"`), TIME_BUCKET_LABELS],
    ['depth buckets', depthBucketSql(Prisma.sql`s.views`), DEPTH_LABELS],
  ];

  it.each(cases)('%s never bind a number beyond a Postgres integer', (_name, sql) => {
    const numbers = sql.values.filter((v): v is number => typeof v === 'number');
    expect(numbers.length).toBeGreaterThan(0);
    for (const n of numbers) expect(Math.abs(n)).toBeLessThanOrEqual(INT4_MAX);
  });

  it.each(cases)('%s still name every bucket, the last as the ELSE', (_name, sql, labels) => {
    const strings = sql.values.filter((v): v is string => typeof v === 'string');
    expect(strings).toEqual(labels);
    expect(sql.sql.trim().endsWith('END')).toBe(true);
    expect(sql.sql).toContain('ELSE');
  });
});

describe('outcomeOf', () => {
  const labels = new Map([
    ['sign_up', 'Sign-up'],
    ['email_click', 'Email link tapped'],
  ]);
  it('names the most telling conversion, else where the visit was left', () => {
    expect(outcomeOf(['email_click', 'sign_up'], 3, 'home', labels)).toBe('converted:Sign-up');
    expect(outcomeOf(null, 1, 'home', labels)).toBe('left');
    expect(outcomeOf([], 4, 'job', labels)).toBe('left:job');
  });
});

describe('campaign links', () => {
  it('writes tags the same way every time', () => {
    expect(normaliseTag('  Diwali Hiring 2026! ')).toBe('diwali-hiring-2026');
  });

  it('makes the link from the page and its tags', () => {
    expect(
      campaignUrl({
        destination: '/jobs?category=it',
        utmSource: 'instagram',
        utmMedium: 'social',
        utmCampaign: 'diwali',
        utmTerm: null,
        utmContent: 'story',
      })
    ).toBe(
      'https://hireadda.in/jobs?category=it&utm_source=instagram&utm_medium=social&utm_campaign=diwali&utm_content=story'
    );
  });

  it('refuses another site, and tags typed into the address', () => {
    const base = { name: 'Post', utmSource: 'x', utmMedium: 'social', utmCampaign: 'c' };
    expect(
      campaignLinkInputSchema.safeParse({ ...base, destination: 'https://evil.example' }).success
    ).toBe(false);
    expect(
      campaignLinkInputSchema.safeParse({ ...base, destination: '//evil.example' }).success
    ).toBe(false);
    expect(
      campaignLinkInputSchema.safeParse({ ...base, destination: '/jobs?utm_source=x' }).success
    ).toBe(false);
    expect(campaignLinkInputSchema.safeParse({ ...base, destination: '/jobs' }).success).toBe(true);
  });
});

describe('alertKey', () => {
  it('is one alert per rule and thing', () => {
    expect(alertKey({ rule: 'traffic_drop', subject: null })).toBe('traffic_drop:site');
    expect(alertKey({ rule: 'not_found', subject: '/old-page' })).toBe('not_found:/old-page');
  });
});
