/** @jest-environment node */
/**
 * The sitemap index one list at a time (10 Dec 2026): lib/sitemap-shards.ts
 * getIndexParts and resolveIndexPart, app/sitemap-index/[part]/route.ts, and
 * robots.txt naming every part. Google read 164 of /sitemap-index.xml's 282
 * files and never the rest, so the same files are listed again one index per
 * list, at most 128 files to an index. /sitemap-index.xml itself must not
 * change: its bytes are checked here against the format it always had.
 */
jest.mock('next/navigation', () => ({ unstable_rethrow: jest.fn() }));

interface Reply {
  status: number;
  body?: unknown;
}
type Route = (url: URL) => Reply | undefined;

const respond = ({ status, body }: Reply) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;

const total = (n: number): Reply => ({ status: 200, body: { data: { pagination: { total: n } } } });

/** The counts the file map reads: jobs, companies, combination pages (no places) */
const countsOf =
  (jobs: number, companies: number, combinations: number): Route =>
  (url) => {
    if (url.searchParams.get('limit') !== '1') return undefined;
    if (url.pathname.endsWith('/public/sitemap/jobs')) return total(jobs);
    if (url.pathname.endsWith('/public/sitemap/companies')) return total(companies);
    if (url.pathname.endsWith('/public/sitemap/job-landings')) {
      return total(url.searchParams.get('kinds')?.startsWith('city') ? 0 : combinations);
    }
    return undefined;
  };

/** Each list's date, as the backend gives them */
const LIST_DATES = {
  jobs: '2026-11-29T21:55:00.688Z',
  companies: '2026-12-08T09:13:14.908Z',
  curated: '2026-12-01T00:00:00.000Z',
  reviews: '2026-12-08T09:13:14.908Z',
  vendors: null,
  searchAggregates: '2026-12-09T23:26:18.518Z',
  jobLandings: '2026-12-10T05:07:30.288Z',
  community: '2026-12-04T08:16:59.910Z',
};
const listDates: Route = (url) =>
  url.pathname.endsWith('/public/sitemap-lastmod')
    ? { status: 200, body: { data: LIST_DATES } }
    : undefined;

/** The deployed commit's date (cd.yml's NEXT_PUBLIC_SITE_LAST_MODIFIED) */
const RELEASED = '2026-12-09T16:49:47.000Z';

let routes: Route[] = [];
const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
  const url = new URL(String(input));
  for (const route of routes) {
    const hit = route(url);
    if (hit) return respond(hit);
  }
  return respond({ status: 404 });
});

const env = process.env as Record<string, string | undefined>;
const saved = {
  NODE_ENV: env.NODE_ENV,
  NEXT_PUBLIC_APP_URL: env.NEXT_PUBLIC_APP_URL,
  NEXT_PUBLIC_SITE_LAST_MODIFIED: env.NEXT_PUBLIC_SITE_LAST_MODIFIED,
};

beforeEach(() => {
  jest.resetModules();
  fetchMock.mockClear();
  routes = [countsOf(3, 1, 0), listDates];
  global.fetch = fetchMock as unknown as typeof fetch;
  delete env.NEXT_PHASE;
  delete env.CACHE_REDIS_URL;
  env.NEXT_PUBLIC_APP_URL = 'https://hireadda.in';
  env.NEXT_PUBLIC_SITE_LAST_MODIFIED = RELEASED;
});

afterAll(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
});

const loadShards = () => import('@/lib/sitemap-shards');
const range = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);

describe('a part’s address', () => {
  it('is /sitemap-index-{list}.xml for a list’s first part and -{n} from its second', async () => {
    const { indexPartPath } = await loadShards();
    expect(indexPartPath('jobs', 1)).toBe('/sitemap-index-jobs.xml');
    expect(indexPartPath('core', 1)).toBe('/sitemap-index-core.xml');
    expect(indexPartPath('combinations', 2)).toBe('/sitemap-index-combinations-2.xml');
    expect(indexPartPath('jobs', 32)).toBe('/sitemap-index-jobs-32.xml');
  });

  it('reads back as the list and part it names, from every list', async () => {
    const { INDEX_PART_LISTS, indexPartPath, parseIndexPart } = await loadShards();
    for (const list of INDEX_PART_LISTS) {
      for (const part of [1, 2, 9, 10, 32]) {
        const name = indexPartPath(list, part).replace('/sitemap-index-', '');
        expect(parseIndexPart(name)).toEqual({ list, part });
        // As the rewrite passes it on, and without the extension
        expect(parseIndexPart(name.replace(/\.xml$/, ''))).toEqual({ list, part });
      }
    }
  });

  it('names nothing else: each part has one address', async () => {
    const { parseIndexPart } = await loadShards();
    for (const name of [
      'jobs-1.xml', // the first part has no number
      'jobs-01.xml',
      'jobs-0.xml',
      'jobs-2-3.xml',
      'jobs.xml.xml',
      'JOBS.xml',
      'news.xml',
      'static.xml',
      '',
      '.xml',
      '../jobs.xml',
    ]) {
      expect([name, parseIndexPart(name)]).toEqual([name, null]);
    }
  });
});

describe('getIndexParts', () => {
  it('puts each list’s files in its own part, and the files no list owns in core', async () => {
    const { getIndexParts } = await loadShards();
    const parts = await getIndexParts();
    expect(parts.map(({ path, ids, standalone }) => ({ path, ids, standalone }))).toEqual([
      { path: '/sitemap-index-core.xml', ids: [0, 9, 10], standalone: ['/sitemap-news.xml'] },
      { path: '/sitemap-index-curated.xml', ids: [1], standalone: [] },
      { path: '/sitemap-index-jobs.xml', ids: [2], standalone: [] },
      { path: '/sitemap-index-companies.xml', ids: [3], standalone: [] },
      { path: '/sitemap-index-combinations.xml', ids: [4], standalone: [] },
      { path: '/sitemap-index-popular.xml', ids: [6], standalone: [] },
      { path: '/sitemap-index-reviews.xml', ids: [7], standalone: [] },
      { path: '/sitemap-index-vendors.xml', ids: [8], standalone: [] },
      // No community posts: its first part is there, and lists nothing
      { path: '/sitemap-index-community.xml', ids: [], standalone: [] },
    ]);
  });

  it('splits a list past 128 files into parts of 128, in its files’ order', async () => {
    // 256 combination files (level 2), 4,096 job files (level 3), 16 company files
    routes = [countsOf(3_000_000, 20_000, 200_000), listDates];
    const { getIndexParts } = await loadShards();
    const parts = await getIndexParts();
    const of = (list: string) => parts.filter((p) => p.list === list);
    expect(of('combinations').map((p) => [p.path, p.ids])).toEqual([
      ['/sitemap-index-combinations.xml', range(3100, 128)],
      ['/sitemap-index-combinations-2.xml', range(3228, 128)],
    ]);
    expect(of('jobs')).toHaveLength(32);
    expect(of('jobs')[0].ids).toEqual(range(10000, 128));
    expect(of('jobs')[31]).toMatchObject({
      path: '/sitemap-index-jobs-32.xml',
      ids: range(13968, 128),
    });
    expect(of('companies').map((p) => p.ids)).toEqual([range(2000, 16)]);
    for (const part of parts) expect(part.ids.length).toBeLessThanOrEqual(128);
  });

  it('lists every file the index lists, each once, and nothing else', async () => {
    for (const counts of [countsOf(3, 1, 0), countsOf(3_000_000, 20_000, 200_000)]) {
      jest.resetModules();
      routes = [counts, listDates];
      const { getIndexParts, getShardIds } = await loadShards();
      const inParts = (await getIndexParts()).flatMap((p) => p.ids);
      expect(inParts).toHaveLength(new Set(inParts).size);
      expect([...inParts].sort((a, b) => a - b)).toEqual(
        [...(await getShardIds())].sort((a, b) => a - b),
      );
    }
  });

  it('stays within Search Console’s 500 index files with every list at 4,096 files', async () => {
    const { FILES_PER_INDEX_PART, INDEX_PART_LISTS } = await loadShards();
    const lists = INDEX_PART_LISTS.length - 1; // core never splits
    expect(1 + lists * (4096 / FILES_PER_INDEX_PART)).toBeLessThanOrEqual(500);
    // And under the 164 files Google read from the one index
    expect(FILES_PER_INDEX_PART).toBeLessThan(164);
  });
});

describe('resolveIndexPart', () => {
  it('answers the parts the index’s files make', async () => {
    routes = [countsOf(3, 1, 200_000), listDates];
    const { getIndexParts, resolveIndexPart } = await loadShards();
    const parts = await getIndexParts();
    for (const part of parts) {
      await expect(resolveIndexPart(part.list, part.part)).resolves.toEqual(part);
    }
  });

  it('answers a part only the level above makes while the pods disagree, and nothing past it', async () => {
    // 140,000 combination pages: 16 files here (level 1); a pod counting a few
    // more lists 256 (level 2), in two parts
    routes = [countsOf(3, 1, 140_000), listDates];
    const { resolveIndexPart } = await loadShards();
    await expect(resolveIndexPart('combinations', 1)).resolves.toMatchObject({
      ids: range(3000, 16),
    });
    await expect(resolveIndexPart('combinations', 2)).resolves.toMatchObject({
      path: '/sitemap-index-combinations-2.xml',
      ids: range(3228, 128),
    });
    await expect(resolveIndexPart('combinations', 3)).resolves.toBeNull();
    await expect(resolveIndexPart('jobs', 2)).resolves.toBeNull();
    await expect(resolveIndexPart('core', 2)).resolves.toBeNull();
  });
});

/** A part's route, as next.config.ts's rewrite calls it */
async function getPart(name: string): Promise<Response> {
  const { GET } = await import('@/app/sitemap-index/[part]/route');
  return GET(new Request(`https://hireadda.in/sitemap-index/${name}`), {
    params: Promise.resolve({ part: name }),
  });
}

/** The `<loc>`s and `<lastmod>`s of an index */
const entriesOf = (xml: string) =>
  [...xml.matchAll(/<sitemap>\n {4}<loc>([^<]+)<\/loc>\n {4}<lastmod>([^<]+)<\/lastmod>/g)].map(
    (m) => [m[1], m[2]],
  );

describe('/sitemap-index-{list}.xml', () => {
  it('lists its files at the root with each one’s date, as the index does', async () => {
    routes = [countsOf(3, 1, 200_000), listDates];
    const res = await getPart('combinations-2.xml');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/xml; charset=utf-8');
    expect(res.headers.get('cache-control')).toBe(
      'public, max-age=3600, stale-while-revalidate=86400',
    );
    const xml = await res.text();
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex')).toBe(true);
    expect(entriesOf(xml)).toEqual(
      range(3228, 128).map((id) => [
        `https://hireadda.in/sitemap-${id}.xml`,
        LIST_DATES.jobLandings,
      ]),
    );
  });

  it('lists the static, help and news files and the news sitemap in core', async () => {
    const xml = await (await getPart('core.xml')).text();
    expect(entriesOf(xml)).toEqual([
      ['https://hireadda.in/sitemap-0.xml', RELEASED],
      ['https://hireadda.in/sitemap-9.xml', RELEASED],
      ['https://hireadda.in/sitemap-10.xml', RELEASED],
      ['https://hireadda.in/sitemap-news.xml', RELEASED],
    ]);
  });

  it('answers an empty index for a list with no files, and 404 for a part there isn’t', async () => {
    const community = await getPart('community.xml');
    expect(community.status).toBe(200);
    expect(entriesOf(await community.text())).toEqual([]);
    for (const name of ['jobs-2.xml', 'core-2.xml', 'nothing.xml', 'jobs-1.xml']) {
      expect([name, (await getPart(name)).status]).toEqual([name, 404]);
    }
  });
});

describe('/sitemap-index.xml', () => {
  it('is written exactly as it always was', async () => {
    const { GET } = await import('@/app/sitemap-index.xml/route');
    const res = await GET();
    const block = (loc: string, lastmod: string) =>
      `  <sitemap>\n    <loc>${loc}</loc>\n    <lastmod>${lastmod}</lastmod>\n  </sitemap>`;
    const file = (id: number, lastmod: string) =>
      block(`https://hireadda.in/sitemap-${id}.xml`, lastmod);
    expect(await res.text()).toBe(
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        file(0, RELEASED),
        file(1, LIST_DATES.jobLandings),
        file(2, LIST_DATES.jobs),
        file(3, LIST_DATES.companies),
        file(4, LIST_DATES.jobLandings),
        file(6, LIST_DATES.searchAggregates),
        file(7, LIST_DATES.reviews),
        file(8, RELEASED), // no vendor yet: the deploy
        file(9, RELEASED),
        file(10, RELEASED),
        block('https://hireadda.in/sitemap-news.xml', RELEASED),
        '</sitemapindex>',
      ].join('\n'),
    );
    expect(res.headers.get('cache-control')).toBe(
      'public, max-age=3600, stale-while-revalidate=86400',
    );
  });
});

describe('robots.txt', () => {
  /** The live file's Sitemap lines */
  async function sitemapLines(): Promise<string[]> {
    env.NODE_ENV = 'production';
    try {
      const { GET } = await import('@/app/robots.txt/route');
      const res = await GET();
      expect(res.status).toBe(200);
      return (await res.text()).split('\n').filter((line) => line.startsWith('Sitemap:'));
    } finally {
      env.NODE_ENV = saved.NODE_ENV;
    }
  }

  it('names the index, the news sitemap, then every part that lists something', async () => {
    routes = [countsOf(3, 1, 200_000), listDates];
    expect(await sitemapLines()).toEqual(
      [
        '/sitemap-index.xml',
        '/sitemap-news.xml',
        '/sitemap-index-core.xml',
        '/sitemap-index-curated.xml',
        '/sitemap-index-jobs.xml',
        '/sitemap-index-companies.xml',
        '/sitemap-index-combinations.xml',
        '/sitemap-index-combinations-2.xml',
        '/sitemap-index-popular.xml',
        '/sitemap-index-reviews.xml',
        '/sitemap-index-vendors.xml',
        // No community posts: its empty part isn't named
      ].map((path) => `Sitemap: https://hireadda.in${path}`),
    );
  });

  it('names each list’s first part when the counts can’t be read, and still answers', async () => {
    routes = [() => ({ status: 503 })];
    const lines = await sitemapLines();
    expect(lines.slice(0, 2)).toEqual([
      'Sitemap: https://hireadda.in/sitemap-index.xml',
      'Sitemap: https://hireadda.in/sitemap-news.xml',
    ]);
    expect(lines.slice(2)).toEqual(
      [
        'core',
        'curated',
        'jobs',
        'companies',
        'combinations',
        'popular',
        'reviews',
        'vendors',
        'community',
      ].map((list) => `Sitemap: https://hireadda.in/sitemap-index-${list}.xml`),
    );
  });

  it('names no sitemap off the live site', async () => {
    env.NODE_ENV = 'development';
    const { GET } = await import('@/app/robots.txt/route');
    const text = await (await GET()).text();
    expect(text).toContain('Disallow: /');
    expect(text).not.toContain('Sitemap:');
    expect(fetchMock).not.toHaveBeenCalled();
    env.NODE_ENV = saved.NODE_ENV;
  });
});
