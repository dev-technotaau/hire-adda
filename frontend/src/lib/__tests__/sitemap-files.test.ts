/**
 * The sitemap files (app/sitemap.ts, lib/sitemap-shards.ts), 5 Nov 2026:
 * none is rendered while `next build` runs, a list that can't be read throws
 * (so Next.js keeps serving the file's last good copy) instead of coming out
 * empty or partial, a list the backend doesn't have yet is simply empty, the
 * thin-page counts are cached rather than `no-store`, and the file map keeps
 * its last good reading over a count it can't read.
 */
jest.mock('next/navigation', () => ({ unstable_rethrow: jest.fn() }));
jest.mock('@/services/curated.service', () => ({
  fetchCuratedCounts: jest.fn(async () => ({ counts: {}, allCompanies: null })),
}));

interface Reply {
  status: number;
  body?: unknown;
}
type Route = (url: URL, init?: RequestInit) => Reply | undefined;

const respond = ({ status, body }: Reply) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;

const total = (n: number): Reply => ({ status: 200, body: { data: { pagination: { total: n } } } });

/** What the file map reads: 3 jobs, 1 company, no combination page yet. */
const counts: Route = (url) => {
  if (url.searchParams.get('limit') !== '1') return undefined;
  if (url.pathname.endsWith('/public/sitemap/jobs')) return total(3);
  if (url.pathname.endsWith('/public/sitemap/companies')) return total(1);
  if (url.pathname.endsWith('/public/sitemap/job-landings')) return total(0);
  return undefined;
};

let routes: Route[] = [];
const fetchMock = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input));
  for (const route of routes) {
    const hit = route(url, init);
    if (hit) return respond(hit);
  }
  return respond({ status: 404 });
});

/** A page of the jobs list (any read with an offset). */
const jobsPage =
  (reply: (offset: number) => Reply): Route =>
  (url) =>
    url.pathname.endsWith('/public/sitemap/jobs') && url.searchParams.has('offset')
      ? reply(Number(url.searchParams.get('offset')))
      : undefined;

const loadSitemap = () => import('@/app/sitemap');
const loadShards = () => import('@/lib/sitemap-shards');

beforeEach(() => {
  jest.resetModules();
  fetchMock.mockClear();
  routes = [counts];
  global.fetch = fetchMock as unknown as typeof fetch;
  delete process.env.NEXT_PHASE;
});

afterEach(() => {
  jest.restoreAllMocks();
  delete process.env.NEXT_PHASE;
});

describe('generateSitemaps', () => {
  it('lists no file while next build runs, and reads nothing', async () => {
    process.env.NEXT_PHASE = 'phase-production-build';
    const { generateSitemaps } = await loadSitemap();
    await expect(generateSitemaps()).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('lists every file from the live counts when serving', async () => {
    const { generateSitemaps } = await loadSitemap();
    // 0 static, 1 curated, 2 jobs, 3 companies, 4 combinations, then popular,
    // reviews, vendors, help and news.
    await expect(generateSitemaps()).resolves.toEqual(
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((id) => ({ id })),
    );
  });
});

describe('a sitemap file', () => {
  it('lists the jobs its list holds', async () => {
    routes.push(
      jobsPage(() => ({
        status: 200,
        body: { data: { items: [{ slug: 'a-1' }, { slug: 'b-2' }] } },
      })),
    );
    const { default: sitemap } = await loadSitemap();
    const entries = await sitemap({ id: 2 });
    expect(entries.map((entry) => entry.url)).toEqual([
      expect.stringMatching(/\/jobs\/a-1$/),
      expect.stringMatching(/\/jobs\/b-2$/),
    ]);
  });

  it('throws rather than coming out empty when its list cannot be read', async () => {
    routes.push(jobsPage(() => ({ status: 503 })));
    const { default: sitemap } = await loadSitemap();
    await expect(sitemap({ id: 2 })).rejects.toMatchObject({ name: 'SitemapFeedError' });
  });

  it('throws rather than listing part of the jobs when a later page fails', async () => {
    const fullPage = Array.from({ length: 2_000 }, (_, i) => ({ slug: `job-${i}` }));
    routes.push(
      jobsPage((offset) =>
        offset === 0 ? { status: 200, body: { data: { items: fullPage } } } : { status: 503 },
      ),
    );
    const { default: sitemap } = await loadSitemap();
    await expect(sitemap({ id: 2 })).rejects.toMatchObject({ name: 'SitemapFeedError' });
  });

  it('throws when the backend cannot be reached', async () => {
    routes.push((url) => {
      if (url.pathname.endsWith('/public/sitemap/jobs') && url.searchParams.has('offset')) {
        throw new TypeError('fetch failed');
      }
      return undefined;
    });
    const { default: sitemap } = await loadSitemap();
    await expect(sitemap({ id: 2 })).rejects.toMatchObject({ name: 'SitemapFeedError' });
  });

  it('is empty when the backend has no such list yet (help articles answer 404)', async () => {
    const { default: sitemap } = await loadSitemap();
    await expect(sitemap({ id: 8 })).resolves.toEqual([]);
  });

  it('caches the thin-page counts, and still leaves out a page with nearly every job', async () => {
    const place = (slug: string) => ({
      slug,
      type: 'JOB_LOCATION',
      updatedAt: '2026-11-01T00:00:00.000Z',
    });
    routes.push(
      (url) =>
        url.pathname.endsWith('/public/curated/menu')
          ? {
              status: 200,
              body: { data: { JOB_LOCATION: [place('jobs-in-pune'), place('jobs-in-mumbai')] } },
            }
          : undefined,
      (url) =>
        /\/public\/curated\/JOB_(COLLECTION|DEPARTMENT)$/.test(url.pathname)
          ? { status: 200, body: { data: { items: [] } } }
          : undefined,
      (url) =>
        url.pathname.endsWith('/public/sitemap/job-landings')
          ? { status: 200, body: { data: { landings: [], pagination: { total: 0 } } } }
          : undefined,
      (url) =>
        url.pathname.endsWith('/public/sitemap/company-landings')
          ? { status: 200, body: { data: { cities: [], industries: [] } } }
          : undefined,
      // Every job first, then Pune and Mumbai: Mumbai holds nearly every job.
      (url) =>
        url.pathname.endsWith('/public/jobs/landing-counts')
          ? { status: 200, body: { data: { counts: [1_000, 40, 950] } } }
          : undefined,
    );
    const { default: sitemap } = await loadSitemap();
    const entries = await sitemap({ id: 1 });
    expect(entries.map((entry) => entry.url)).toEqual([expect.stringMatching(/\/jobs\/in\/pune$/)]);

    const countsCall = fetchMock.mock.calls.find(([input]) =>
      String(input).includes('/public/jobs/landing-counts'),
    );
    expect(countsCall).toBeDefined();
    const init = countsCall?.[1] as (RequestInit & { next?: { revalidate?: number } }) | undefined;
    expect(init?.cache).toBeUndefined();
    expect(init?.next?.revalidate).toBe(600);
  });
});

describe('the sitemap file map', () => {
  it('keeps its last good reading when a count cannot be read', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const { getShardMap } = await loadShards();
    const first = await getShardMap();
    expect(first.cartesianShardId).toBe(4);

    // Past the 10-minute cache, every count fails.
    now.mockReturnValue(1_000_000 + 11 * 60 * 1000);
    routes = [() => ({ status: 503 })];
    await expect(getShardMap()).resolves.toEqual(first);
  });

  it('fails when a count cannot be read and none was read before', async () => {
    routes = [() => ({ status: 503 })];
    const { getShardMap } = await loadShards();
    await expect(getShardMap()).rejects.toThrow('could not be read');
  });

  it('still reads an unreadable count as 0 for other callers', async () => {
    routes = [() => ({ status: 503 })];
    const { fetchPublicCount } = await loadShards();
    await expect(fetchPublicCount('/public/sitemap/jobs')).resolves.toBe(0);
  });
});
