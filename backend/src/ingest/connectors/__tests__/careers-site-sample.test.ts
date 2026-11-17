/**
 * A careers site that had no job in India at its last run is read for a sample
 * of its pages first (5 Nov 2026: 29 US-only sites, 88,000 page reads a week
 * for nothing). And a Workday page whose JobPosting has no title takes the
 * one its address carries (DaVita).
 */
const hgetall = jest.fn();
const hset = jest.fn();
const hdel = jest.fn();
const findLinks = jest.fn();

jest.mock('../../../config/redis', () => ({
  redis: {
    hgetall: (...args: unknown[]) => hgetall(...args),
    hset: (...args: unknown[]) => hset(...args),
    hdel: (...args: unknown[]) => hdel(...args),
    expire: jest.fn().mockResolvedValue(1),
  },
}));
jest.mock('../../../config/prisma', () => ({
  prisma: { externalJobLink: { findMany: (...args: unknown[]) => findLinks(...args) } },
}));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import type { FetchContext } from '../types';
import type { RawJob } from '../../types';
import { QUIET_SAMPLE_PAGES, mayBeInIndia, readJsonLdSource } from '../jsonld';
import { workdayConnector, workdayRereadDay } from '../partners';

beforeEach(() => {
  hgetall.mockReset().mockResolvedValue({});
  hset.mockReset().mockResolvedValue(1);
  hdel.mockReset().mockResolvedValue(1);
  findLinks.mockReset().mockResolvedValue([]);
});

type Respond = (url: string) => { outcome: string; status: number; body: string };

const SITE = 'https://jobs.example.com';
const sitemap = (urls: string[]) =>
  `<?xml version="1.0"?><urlset>${urls.map((u) => `<url><loc>${u}</loc></url>`).join('')}</urlset>`;
const jobPage = (posting: Record<string, unknown>) =>
  `<html><head><script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    hiringOrganization: { '@type': 'Organization', name: 'Example' },
    ...posting,
  })}</script></head><body></body></html>`;
const place = (city: string, country: string) => ({
  jobLocation: { '@type': 'Place', address: { addressLocality: city, addressCountry: country } },
});

function context(respond: Respond, board: { lastIndiaCount: number | null; key?: string }) {
  const requested: string[] = [];
  const log = jest.fn();
  const ctx = {
    info: {
      sourceId: 's1',
      sourceKey: 'careers-jsonld',
      kind: 'JSONLD',
      medium: 'SITEMAP_JSONLD',
      config: { mode: 'sites' },
      credentials: null,
      board: {
        id: 'b1',
        boardKey: board.key ?? 'example.com',
        etag: null,
        lastModified: null,
        careersUrl: null,
        primaryDomain: 'example.com',
        displayName: 'Example',
        config: { sitemapUrls: [`${SITE}/sitemap.xml`] },
        lastIndiaCount: board.lastIndiaCount,
      },
    },
    http: {
      request: async (url: string) => {
        requested.push(url);
        return { url, bytes: 0, ...respond(url) };
      },
      sitemaps: async () => [],
    },
    log,
    issue: jest.fn(),
    observe: jest.fn(),
    conditional: { etag: null, lastModified: null, set: jest.fn(), notModified: jest.fn() },
    workDir: '/tmp',
  } as unknown as FetchContext;
  return { ctx, requested, log };
}

async function collect(items: AsyncIterable<RawJob>): Promise<RawJob[]> {
  const out: RawJob[] = [];
  for await (const item of items) out.push(item);
  return out;
}

const PAGES = Array.from({ length: 400 }, (_, i) => `${SITE}/jobs/cook-${i + 1}`);
/** A US-only site, with one job in Pune at the page given. */
const usSite =
  (indiaAt?: number): Respond =>
  (url) => {
    if (url.endsWith('/sitemap.xml')) return { outcome: 'ok', status: 200, body: sitemap(PAGES) };
    const n = Number(url.split('-').pop());
    return {
      outcome: 'ok',
      status: 200,
      body: jobPage({
        title: `Cook ${n}`,
        ...(n === indiaAt ? place('Pune', 'IN') : place('Irvine', 'US')),
      }),
    };
  };
const pagesRead = (requested: string[]) => requested.filter((u) => u.includes('/jobs/')).length;

describe('mayBeInIndia', () => {
  it('counts anything not surely elsewhere', () => {
    const item = (locations: RawJob['fields']['locations']) =>
      ({ externalId: 'x', raw: {}, fields: { locations } }) as RawJob;
    expect(mayBeInIndia(item([{ city: 'Irvine', region: 'CA', country: 'US' }]))).toBe(false);
    expect(mayBeInIndia(item([{ city: 'Pune', country: 'IN' }]))).toBe(true);
    expect(mayBeInIndia(item([{ text: 'Remote' }]))).toBe(true);
    expect(mayBeInIndia(item([]))).toBe(true);
  });
});

describe('a careers site with no job in India at its last run', () => {
  it(`stops after ${QUIET_SAMPLE_PAGES} pages with none in India`, async () => {
    const { ctx, requested, log } = context(usSite(), { lastIndiaCount: 0 });
    const items = await collect(readJsonLdSource(ctx, { mode: 'sites', maxPages: 2000 } as never));
    expect(pagesRead(requested)).toBe(QUIET_SAMPLE_PAGES);
    expect(items).toHaveLength(QUIET_SAMPLE_PAGES);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('the other 100 wait'));
  });

  it('reads on once a page may be in India', async () => {
    const { ctx, requested } = context(usSite(42), { lastIndiaCount: 0 });
    await collect(readJsonLdSource(ctx, { mode: 'sites', maxPages: 2000 } as never));
    expect(pagesRead(requested)).toBe(400);
  });

  it('reads a new site, or one with jobs in India, in full', async () => {
    for (const lastIndiaCount of [null, 3]) {
      const { ctx, requested } = context(usSite(), { lastIndiaCount });
      await collect(readJsonLdSource(ctx, { mode: 'sites', maxPages: 2000 } as never));
      expect(pagesRead(requested)).toBe(400);
    }
  });

  it('fails the run when none of its sample could be read', async () => {
    const { ctx } = context(
      (url) =>
        url.endsWith('/sitemap.xml')
          ? { outcome: 'ok', status: 200, body: sitemap(PAGES) }
          : { outcome: 'http_error', status: 503, body: '' },
      { lastIndiaCount: 0 }
    );
    await expect(
      collect(readJsonLdSource(ctx, { mode: 'sites', maxPages: 2000 } as never))
    ).rejects.toThrow(`None of the first ${QUIET_SAMPLE_PAGES} job pages could be read`);
  });
});

describe('a Workday page whose JobPosting has no title', () => {
  it('takes the title its address carries', async () => {
    hgetall.mockResolvedValue({});
    const host = 'https://davita.wd1.myworkdayjobs.com';
    const job = `${host}/DKC_External/job/Gurugram-India/Data-Analyst_R0458645`;
    const { ctx } = context(
      (url) =>
        url.endsWith('siteMap.xml')
          ? { outcome: 'ok', status: 200, body: sitemap([job]) }
          : {
              outcome: 'ok',
              status: 200,
              body: jobPage({ title: null, ...place('Gurugram', 'IN') }),
            },
      { lastIndiaCount: 2, key: 'davita|wd1|DKC_External' }
    );
    const items = await collect(workdayConnector.fetch(ctx));
    expect(items).toHaveLength(1);
    expect(items[0].fields.title).toBe('Data Analyst');
    expect(items[0].externalId).toBe('R0458645');
  });
});

describe('a Workday site moved to {tenant}.myworkdayjobs.com', () => {
  // NXP from 8 Nov 2026: the old address sends everything to the maintenance page
  const old = 'https://nxp.wd3.myworkdayjobs.com';
  const moved = 'https://nxp.myworkdayjobs.com';
  const job = `${moved}/careers/job/Noida/Analog-Validation-Engr_R-10067167`;
  const maintenance = {
    outcome: 'http_error',
    status: 500,
    body: '<script>window.location.href = "https://community.workday.com/maintenance-page"</script>',
  };
  const board = { lastIndiaCount: 2, key: 'nxp|wd3|careers' };

  it('is read at its new address when the old one answers with an error', async () => {
    hgetall.mockResolvedValue({});
    const { ctx, requested, log } = context(
      (url) =>
        url.startsWith(old)
          ? maintenance
          : url.endsWith('siteMap.xml')
            ? { outcome: 'ok', status: 200, body: sitemap([job]) }
            : {
                outcome: 'ok',
                status: 200,
                body: jobPage({ title: 'Analog Validation Engr', ...place('Noida', 'IN') }),
              },
      board
    );
    const items = await collect(workdayConnector.fetch(ctx));
    expect(requested[0]).toBe(`${old}/careers/siteMap.xml`);
    expect(requested).toContain(`${moved}/careers/siteMap.xml`);
    expect(requested).toContain(job);
    expect(items).toHaveLength(1);
    expect(items[0].externalId).toBe('R-10067167');
    expect(log).toHaveBeenCalledWith(expect.stringContaining('read nxp.myworkdayjobs.com instead'));
  });

  it("fails with the old address's error when the new one fails too", async () => {
    const { ctx } = context(() => ({ outcome: 'http_error', status: 500, body: '' }), board);
    await expect(collect(workdayConnector.fetch(ctx))).rejects.toThrow(
      `Sitemap ${old}/careers/siteMap.xml`
    );
  });

  it('is never tried elsewhere after a refusal', async () => {
    const { ctx, requested } = context(
      () => ({ outcome: 'http_error', status: 403, body: '' }),
      board
    );
    await expect(collect(workdayConnector.fetch(ctx))).rejects.toThrow();
    expect(requested).toEqual([`${old}/careers/siteMap.xml`]);
  });
});

describe('a Workday job we already hold', () => {
  // 16 Nov 2026: every India page read at every daily run, about 3,500 requests a
  // day, and Workday answered with challenge pages. A held job is read once a week.
  const host = 'https://acme.wd5.myworkdayjobs.com';
  const board = { lastIndiaCount: 2, key: 'acme|wd5|External' };
  const today = Math.floor((Date.now() + 330 * 60_000) / 86_400_000);
  const ids = Array.from({ length: 60 }, (_, i) => `R${100_000 + i}`);
  const due = ids.find((id) => workdayRereadDay(id, today))!;
  const notDue = ids.find((id) => !workdayRereadDay(id, today))!;
  const jobUrl = (id: string, placeName = 'Bengaluru-India') =>
    `${host}/External/job/${placeName}/Data-Analyst_${id}`;
  const site =
    (urls: string[], page: (url: string) => string | null): Respond =>
    (url) =>
      url.endsWith('siteMap.xml')
        ? { outcome: 'ok', status: 200, body: sitemap(urls) }
        : { outcome: 'ok', status: 200, body: page(url) ?? '<html></html>' };
  const india = () => jobPage({ title: 'Data Analyst', ...place('Bengaluru', 'IN') });

  it('is read once a week, on a day of its own', () => {
    for (const id of ids) {
      const days = Array.from({ length: 7 }, (_, d) => workdayRereadDay(id, today + d));
      expect(days.filter(Boolean)).toHaveLength(1);
    }
  });

  it('counts as listed, without a request, on the days its page is not due', async () => {
    findLinks.mockResolvedValue([{ externalId: notDue, state: 'ACTIVE' }]);
    const fresh = 'R999999';
    const { ctx, requested } = context(site([jobUrl(notDue), jobUrl(fresh)], india), board);
    const items = await collect(workdayConnector.fetch(ctx));
    expect(requested).not.toContain(jobUrl(notDue));
    expect(requested).toContain(jobUrl(fresh));
    expect(items.find((i) => i.externalId === notDue)).toMatchObject({ listedOnly: true });
    expect(items.find((i) => i.externalId === fresh)?.listedOnly).toBeUndefined();
    expect(findLinks).toHaveBeenCalledWith({
      where: { sourceId: 's1', boardId: 'b1' },
      select: { externalId: true, state: true },
    });
  });

  it('is read on its day of the week', async () => {
    findLinks.mockResolvedValue([{ externalId: due, state: 'ACTIVE' }]);
    const { ctx, requested } = context(site([jobUrl(due)], india), board);
    const items = await collect(workdayConnector.fetch(ctx));
    expect(requested).toContain(jobUrl(due));
    expect(items).toHaveLength(1);
    expect(items[0].listedOnly).toBeUndefined();
  });

  it('is left as it is when its record is closed, until its day', async () => {
    findLinks.mockResolvedValue([{ externalId: notDue, state: 'CLOSED' }]);
    const { ctx, requested } = context(site([jobUrl(notDue)], india), board);
    const items = await collect(workdayConnector.fetch(ctx));
    expect(requested).not.toContain(jobUrl(notDue));
    expect(items).toHaveLength(0);
  });

  it('is read at every run while it is still being decided', async () => {
    findLinks.mockResolvedValue([{ externalId: notDue, state: 'STAGED' }]);
    const { ctx, requested } = context(site([jobUrl(notDue)], india), board);
    await collect(workdayConnector.fetch(ctx));
    expect(requested).toContain(jobUrl(notDue));
  });

  it('is marked when its page has no posting left, and then read at the next run', async () => {
    findLinks.mockResolvedValue([{ externalId: due, state: 'ACTIVE' }]);
    const first = context(
      site([jobUrl(due)], () => null),
      board
    );
    expect(await collect(workdayConnector.fetch(first.ctx))).toHaveLength(0);
    expect(hset).toHaveBeenCalledWith(
      'ingest:workday:gone:acme.wd5.myworkdayjobs.com:External',
      due,
      String(today)
    );

    // Not its day, but gone at its last read: read again, never counted as listed
    findLinks.mockResolvedValue([{ externalId: notDue, state: 'ACTIVE' }]);
    hgetall.mockImplementation((key: string) =>
      Promise.resolve(key.includes(':gone:') ? { [notDue]: String(today - 1) } : {})
    );
    const second = context(
      site([jobUrl(notDue)], () => null),
      board
    );
    const items = await collect(workdayConnector.fetch(second.ctx));
    expect(second.requested).toContain(jobUrl(notDue));
    expect(items).toHaveLength(0);

    // Its posting is back: the mark goes
    const third = context(site([jobUrl(notDue)], india), board);
    expect(await collect(workdayConnector.fetch(third.ctx))).toHaveLength(1);
    expect(hdel).toHaveBeenCalledWith(
      'ingest:workday:gone:acme.wd5.myworkdayjobs.com:External',
      notDue
    );
  });
});

describe('a Workday job that names no single place', () => {
  const host = 'https://acme.wd5.myworkdayjobs.com';
  const board = { lastIndiaCount: 2, key: 'acme|wd5|External' };
  const remote = `${host}/External/job/Remote/Engineer_R777`;
  const respond: Respond = (url) =>
    url.endsWith('siteMap.xml')
      ? { outcome: 'ok', status: 200, body: sitemap([remote]) }
      : {
          outcome: 'ok',
          status: 200,
          body: jobPage({ title: 'Engineer', ...place('Irvine', 'US') }),
        };

  it('is read once: outside India, its places are kept and it costs no request after', async () => {
    const first = context(respond, board);
    const read = await collect(workdayConnector.fetch(first.ctx));
    expect(first.requested).toContain(remote);
    expect(read).toHaveLength(1);
    const [key, id, kept] = hset.mock.calls.find((c) => String(c[0]).includes(':elsewhere:'))!;
    expect(key).toMatch(
      /^ingest:workday:elsewhere:\d{4}-\d{2}:acme\.wd5\.myworkdayjobs\.com:External$/
    );
    expect(id).toBe('R777');

    hgetall.mockImplementation((k: string) =>
      Promise.resolve(k.includes(':elsewhere:') ? { R777: kept } : {})
    );
    const second = context(respond, board);
    const items = await collect(workdayConnector.fetch(second.ctx));
    expect(second.requested).not.toContain(remote);
    expect(items).toHaveLength(1);
    expect(items[0].externalId).toBe('R777');
    expect(items[0].fields.locations).toEqual(
      expect.arrayContaining([expect.objectContaining({ country: 'US' })])
    );
  });

  it('is read again when what was kept is in India or unreadable', async () => {
    hgetall.mockImplementation((k: string) =>
      Promise.resolve(
        k.includes(':elsewhere:') ? { R777: JSON.stringify([{ city: 'Pune', country: 'IN' }]) } : {}
      )
    );
    const { ctx, requested } = context(respond, board);
    await collect(workdayConnector.fetch(ctx));
    expect(requested).toContain(remote);
  });
});
