/**
 * The sitemap files (app/sitemap.ts, lib/sitemap-shards.ts), 5 Nov 2026:
 * none is rendered while `next build` runs, a list that can't be read throws
 * (so Next.js keeps serving the file's last good copy) instead of coming out
 * empty or partial, a list the backend doesn't have yet is simply empty, the
 * thin-page counts are cached rather than `no-store`, and the file map keeps
 * its last good reading over a count it can't read. Since 6 Nov 2026 the
 * jobs, the companies and the combination pages are one file each up to
 * 10,000, then 16 or 256 files split by key (a job's id, a page's address),
 * each read a page at a time after the last page's key, so no page can fall
 * between two files. Since 1 Dec 2026 the community posts are file 11, which
 * is only there while there are some, and since 4 Dec 2026 they split by post
 * id as the jobs do: 4000 + n in 16 files, 4100 + n in 256. The same day the
 * curated pages and places, popular searches, company reviews and vendors,
 * one file each until then, split too (5000, 6000, 7000, 8000 + n).
 */
import { createHash } from 'node:crypto';

jest.mock('next/navigation', () => ({ unstable_rethrow: jest.fn() }));
// The main file asks git when each page last changed
jest.mock('node:child_process', () => ({ execSync: () => '2026-11-01T00:00:00+05:30' }));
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

/** The counts the file map reads (the catalogue's places are the curated files', none here). */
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
/** 3 jobs, 1 company, no combination page yet. */
const counts = countsOf(3, 1, 0);

let routes: Route[] = [];
const fetchMock = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input));
  for (const route of routes) {
    const hit = route(url, init);
    if (hit) return respond(hit);
  }
  return respond({ status: 404 });
});

/** A page of one jobs file (a read naming a level and a file). */
const jobsFile =
  (reply: (url: URL) => Reply): Route =>
  (url) =>
    url.pathname.endsWith('/public/sitemap/jobs') && url.searchParams.has('bucket')
      ? reply(url)
      : undefined;

/** A page answer that names the file it read, as a splitting backend does. */
const filePage = (url: URL, items: unknown[], cursor: string | null): Reply => ({
  status: 200,
  body: {
    data: {
      items,
      bucket: {
        level: Number(url.searchParams.get('level')),
        index: Number(url.searchParams.get('bucket')),
      },
      cursor,
    },
  },
});

/** The paths every request asked for, with their query. */
const asked = (path: string) =>
  fetchMock.mock.calls
    .map(([input]) => new URL(String(input)))
    .filter((u) => u.pathname.endsWith(path) && u.searchParams.get('limit') !== '1');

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

const range = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);

describe('generateSitemaps', () => {
  it('lists no file while next build runs, and reads nothing', async () => {
    process.env.NEXT_PHASE = 'phase-production-build';
    const { generateSitemaps } = await loadSitemap();
    await expect(generateSitemaps()).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('serves the listed files, and each list split one level further, from the live counts', async () => {
    const { generateSitemaps } = await loadSitemap();
    // 0 static; the curated pages and places in one file (1) or 16 (5000+);
    // jobs, companies and combinations in one each (2, 3, 4) or 16 (1000+,
    // 2000+, 3000+); popular, reviews and vendors in one (6, 7, 8) or 16
    // (6000+, 7000+, 8000+); then help and news (9, 10).
    await expect(generateSitemaps()).resolves.toEqual(
      [
        0,
        1,
        ...range(5000, 16),
        2,
        ...range(1000, 16),
        3,
        ...range(2000, 16),
        4,
        ...range(3000, 16),
        6,
        ...range(6000, 16),
        7,
        ...range(7000, 16),
        8,
        ...range(8000, 16),
        9,
        10,
      ].map((id) => ({ id })),
    );
  });
});

describe('a sitemap file', () => {
  it('lists the jobs its list holds', async () => {
    routes.push(jobsFile((url) => filePage(url, [{ slug: 'a-1' }, { slug: 'b-2' }], null)));
    const { default: sitemap } = await loadSitemap();
    const entries = await sitemap({ id: 2 });
    expect(entries.map((entry) => entry.url)).toEqual([
      expect.stringMatching(/\/jobs\/a-1$/),
      expect.stringMatching(/\/jobs\/b-2$/),
    ]);
  });

  it('lists a company with its logo, cover, office photos and video (4 Dec 2026)', async () => {
    routes.push((url) =>
      url.pathname.endsWith('/public/sitemap/companies') && url.searchParams.has('bucket')
        ? filePage(
            url,
            [
              {
                slug: 'acme',
                logo: 'https://res.cloudinary.com/x/logo.png',
                // A drawn cover never comes: the backend sends null
                coverImage: null,
                officePhotos: [
                  'https://res.cloudinary.com/x/office-1.jpg',
                  'https://res.cloudinary.com/x/logo.png',
                ],
                video: {
                  title: 'Acme & Sons company video',
                  description: 'Warehousing',
                  thumbnail: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
                  content: null,
                  player: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
                  duration: null,
                  publishedAt: '2026-06-01T00:00:00.000Z',
                },
              },
              { slug: 'beta', logo: null, coverImage: null, officePhotos: [], video: null },
            ],
            null,
          )
        : undefined,
    );
    const { default: sitemap } = await loadSitemap();
    const [acme, beta] = await sitemap({ id: 3 });
    expect(acme.images).toEqual([
      'https://res.cloudinary.com/x/logo.png',
      'https://res.cloudinary.com/x/office-1.jpg',
    ]);
    expect(acme.videos).toEqual([
      {
        title: 'Acme &amp; Sons company video',
        description: 'Warehousing',
        thumbnail_loc: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
        player_loc: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
        publication_date: '2026-06-01T00:00:00.000Z',
      },
    ]);
    expect(beta).not.toHaveProperty('images');
    expect(beta).not.toHaveProperty('videos');
  });

  it('throws rather than coming out empty when its list cannot be read', async () => {
    routes.push(jobsFile(() => ({ status: 503 })));
    const { default: sitemap } = await loadSitemap();
    await expect(sitemap({ id: 2 })).rejects.toMatchObject({ name: 'SitemapFeedError' });
  });

  it('throws rather than listing part of the jobs when a later page fails', async () => {
    const fullPage = Array.from({ length: 2_000 }, (_, i) => ({ slug: `job-${i}` }));
    routes.push(
      jobsFile((url) =>
        url.searchParams.has('after') ? { status: 503 } : filePage(url, fullPage, 'id-1999'),
      ),
    );
    const { default: sitemap } = await loadSitemap();
    await expect(sitemap({ id: 2 })).rejects.toMatchObject({ name: 'SitemapFeedError' });
  });

  it('throws when the backend cannot be reached', async () => {
    routes.push((url) => {
      if (url.pathname.endsWith('/public/sitemap/jobs') && url.searchParams.has('bucket')) {
        throw new TypeError('fetch failed');
      }
      return undefined;
    });
    const { default: sitemap } = await loadSitemap();
    await expect(sitemap({ id: 2 })).rejects.toMatchObject({ name: 'SitemapFeedError' });
  });

  it('is empty when the backend has no such list yet (help articles answer 404)', async () => {
    const { default: sitemap } = await loadSitemap();
    await expect(sitemap({ id: 9 })).resolves.toEqual([]);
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

  it('lists company pages under names with punctuation, at the address their page finds them by', async () => {
    routes.push(
      (url) =>
        url.pathname.endsWith('/public/curated/menu')
          ? { status: 200, body: { data: {} } }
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
          ? {
              status: 200,
              body: {
                data: {
                  cities: [
                    { name: 'Pune', count: 3 },
                    { name: 'Bhubaneswar, Odisha', count: 2 },
                  ],
                  regions: [],
                  industries: [
                    { name: 'Software Development', count: 5 },
                    { name: 'Oil & Energy', count: 2 },
                    { name: 'Nobody Here', count: 0 },
                  ],
                  industryPlaces: [{ industry: 'Oil & Energy', place: 'Mumbai', count: 1 }],
                  listingPlaces: [
                    {
                      slug: 'hiring-now',
                      type: 'COMPANY_COLLECTION',
                      place: 'Bhubaneswar, Odisha',
                      count: 1,
                    },
                  ],
                },
              },
            }
          : undefined,
    );
    const { default: sitemap } = await loadSitemap();
    const urls = (await sitemap({ id: 1 })).map((entry) =>
      entry.url.replace(/^https?:\/\/[^/]+/, ''),
    );
    expect(urls).toEqual([
      '/companies/in/pune',
      '/companies/in/bhubaneswar-odisha',
      '/companies/industry/software-development',
      '/companies/industry/oil-and-energy',
      '/companies/industry/oil-and-energy/in/mumbai',
      '/companies/collection/hiring-now/in/bhubaneswar-odisha',
    ]);
  });
});

describe('the sitemap file map', () => {
  it('keeps its last good reading when a count cannot be read', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const { getShardMap } = await loadShards();
    const first = await getShardMap();
    expect(first.levels).toEqual({ jobs: 0, companies: 0, combinations: 0 });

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

describe('the community feed (1 Dec 2026)', () => {
  interface Post {
    slug: string;
    updatedAt: string | null;
    images: string[];
  }
  const post = (n: number): Post => ({
    slug: `post-${n}`,
    updatedAt: '2026-12-01T08:00:00.000Z',
    images: n === 1 ? ['https://assets.hireadda.in/community/a.webp'] : [],
  });
  /** Pages of community posts, each with where the next one starts */
  const postPages =
    (pages: Post[][]): Route =>
    (url) => {
      if (!url.pathname.endsWith('/public/sitemap/community')) return undefined;
      const at = Number(url.searchParams.get('after') ?? 0);
      return {
        status: 200,
        body: {
          data: {
            items: pages[at] ?? [],
            cursor: at + 1 < pages.length ? String(at + 1) : null,
            pagination: { total: pages.flat().length },
          },
        },
      };
    };
  const settings =
    (on: boolean): Route =>
    (url) =>
      url.pathname.endsWith('/public/community/settings')
        ? { status: 200, body: { data: { on } } }
        : undefined;
  const plans: Route = (url) =>
    url.pathname.endsWith('/plans') ? { status: 200, body: { data: [] } } : undefined;
  const paths = (entries: Array<{ url: string }>) =>
    entries.map((e) => e.url.replace(/^https?:\/\/[^/]+/, ''));

  it('has a file of its own while there are posts to list, for every reader at once', async () => {
    routes.push(postPages([[post(1)]]));
    const { getServableIds, getShardIds } = await loadShards();
    expect((await getShardIds()).at(-1)).toBe(11);
    expect(await getServableIds()).toContain(11);

    // Its count isn't kept for 10 minutes like the others
    routes = [counts, postPages([[]])];
    expect(await getShardIds()).not.toContain(11);
    expect(await getServableIds()).not.toContain(11);
  });

  it('has no file while the feed is off, or with an API from before it was built', async () => {
    routes.push(postPages([[]]));
    const { getShardIds } = await loadShards();
    expect(await getShardIds()).not.toContain(11);
    jest.resetModules();
    routes = [counts];
    const { getShardIds: again } = await loadShards();
    expect(await again()).not.toContain(11);
  });

  it('keeps its file while the count can’t be read, and never stops the others', async () => {
    routes.push(postPages([[post(1)]]));
    const { getShardIds } = await loadShards();
    await getShardIds();
    routes = [
      counts,
      (url) => (url.pathname.endsWith('/sitemap/community') ? { status: 503 } : undefined),
    ];
    expect(await getShardIds()).toContain(11);
    expect(await getShardIds()).toContain(0);
  });

  it('lists every post, a page after another, with its date and photos', async () => {
    routes.push(postPages([[post(1), post(2)], [post(3)]]));
    const { default: sitemap } = await loadSitemap();
    const entries = await sitemap({ id: 11 });
    expect(paths(entries)).toEqual(['/community/post-1', '/community/post-2', '/community/post-3']);
    expect(entries[0]).toMatchObject({
      lastModified: new Date('2026-12-01T08:00:00.000Z'),
      images: ['https://assets.hireadda.in/community/a.webp'],
    });
    expect(entries[1]).not.toHaveProperty('images');
    const [first] = fetchMock.mock.calls.filter(([input]) =>
      String(input).includes('/public/sitemap/community'),
    );
    const init = first[1] as RequestInit & { next?: { tags?: string[] } };
    expect(init.next?.tags).toEqual(['community', 'community-settings']);
  });

  it('lists a post’s videos with a picture, its words made safe for XML (4 Dec 2026)', async () => {
    const withVideos = {
      ...post(1),
      images: ['https://assets.hireadda.in/community/a.webp?w=1600&q=80'],
      videos: [
        {
          title: 'Sales & Marketing <walk-in> tour',
          description: 'Our office',
          thumbnail: 'https://assets.hireadda.in/community/c.webp',
          content: 'https://assets.hireadda.in/community/v.mp4',
          player: null,
          duration: 42,
          publishedAt: '2026-12-01T08:00:00.000Z',
        },
        {
          title: 'Walk-in drive',
          description: '',
          thumbnail: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
          content: null,
          player: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
          duration: null,
          publishedAt: null,
        },
        // Neither the file nor a player: not a video a sitemap can list
        { title: 'Broken', description: '', thumbnail: 'x.webp', content: null, player: null },
      ],
    };
    routes.push(postPages([[withVideos]]));
    const { default: sitemap } = await loadSitemap();
    const [entry] = await sitemap({ id: 11 });
    expect(entry.images).toEqual(['https://assets.hireadda.in/community/a.webp?w=1600&amp;q=80']);
    expect(entry.videos).toEqual([
      {
        title: 'Sales &amp; Marketing &lt;walk-in&gt; tour',
        description: 'Our office',
        thumbnail_loc: 'https://assets.hireadda.in/community/c.webp',
        content_loc: 'https://assets.hireadda.in/community/v.mp4',
        duration: 42,
        publication_date: '2026-12-01T08:00:00.000Z',
      },
      {
        title: 'Walk-in drive',
        // A description is required: the title stands in
        description: 'Walk-in drive',
        thumbnail_loc: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
        player_loc: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
      },
    ]);
  });

  it('never comes out empty', async () => {
    routes.push(postPages([[]]));
    const { default: sitemap } = await loadSitemap();
    await expect(sitemap({ id: 11 })).rejects.toMatchObject({ name: 'SitemapFeedError' });
  });

  it('is in the main file only while it’s on, and the guidelines always are', async () => {
    routes.push(plans, settings(true));
    const { default: sitemap } = await loadSitemap();
    const on = paths(await sitemap({ id: 0 }));
    expect(on).toContain('/community');
    expect(on).toContain('/community-guidelines');

    for (const off of [settings(false), () => undefined]) {
      routes = [counts, plans, off];
      const listed = paths(await sitemap({ id: 0 }));
      expect(listed).not.toContain('/community');
      expect(listed).toContain('/community-guidelines');
    }
  });

  it('keeps the main file’s last good copy when the switch can’t be read', async () => {
    routes.push(plans, (url) =>
      url.pathname.endsWith('/public/community/settings') ? { status: 503 } : undefined,
    );
    const { default: sitemap } = await loadSitemap();
    await expect(sitemap({ id: 0 })).rejects.toMatchObject({ name: 'SitemapFeedError' });
  });

  /** How many posts the feed has to list */
  const postCount =
    (n: number): Route =>
    (url) =>
      url.pathname.endsWith('/public/sitemap/community') && url.searchParams.get('limit') === '1'
        ? total(n)
        : undefined;

  it('splits into 16 files past 10,000 posts and 256 past 144,000, as the jobs do (4 Dec 2026)', async () => {
    routes.push(postCount(12_000));
    const { getServableIds, getShardIds } = await loadShards();
    let listed = await getShardIds();
    expect(listed.slice(-16)).toEqual(range(4000, 16));
    expect(listed).not.toContain(11);
    // The one file a pod that still reads under 10,000 lists, and the 256
    let served = new Set(await getServableIds());
    expect(served.has(11) && served.has(4000) && served.has(4015)).toBe(true);
    expect(served.has(4100) && served.has(4355)).toBe(true);

    routes = [counts, postCount(200_000)];
    listed = await getShardIds();
    expect(listed.slice(-256)).toEqual(range(4100, 256));
    served = new Set(await getServableIds());
    // Never 200,000 posts in one file
    expect(served.has(11)).toBe(false);
    expect(served.has(4000) && served.has(4355)).toBe(true);
  });

  it('reads a split file’s range a page after another, as the backend names it', async () => {
    routes.push(postCount(30_000), (url) =>
      url.pathname.endsWith('/public/sitemap/community') && url.searchParams.has('bucket')
        ? url.searchParams.get('after') === 'c1'
          ? filePage(url, [post(3)], null)
          : filePage(url, [post(1), post(2)], 'c1')
        : undefined,
    );
    const { default: sitemap } = await loadSitemap();
    const entries = await sitemap({ id: 4003 });
    expect(paths(entries)).toEqual(['/community/post-1', '/community/post-2', '/community/post-3']);
    expect(entries[0]).toMatchObject({ images: ['https://assets.hireadda.in/community/a.webp'] });
    const reads = asked('/public/sitemap/community');
    expect(
      reads.map((u) => [
        u.searchParams.get('level'),
        u.searchParams.get('bucket'),
        u.searchParams.get('after'),
      ]),
    ).toEqual([
      ['1', '3', null],
      ['1', '3', 'c1'],
    ]);
    // With the feed's own tags, which every change to it clears
    for (const [input, init] of fetchMock.mock.calls) {
      if (!String(input).includes('/public/sitemap/community?level')) continue;
      expect((init as { next?: { tags?: string[] } }).next?.tags).toEqual([
        'community',
        'community-settings',
      ]);
    }
  });

  it('keeps a split file’s last good copy while the backend doesn’t split them', async () => {
    // A backend from before the split answers a page naming no file
    routes.push(postCount(30_000), postPages([[post(1)]]));
    const { default: sitemap } = await loadSitemap();
    await expect(sitemap({ id: 4003 })).rejects.toMatchObject({ name: 'SitemapFeedError' });
  });
});

describe('files split by key (6 Nov 2026)', () => {
  it('splits a list into 16 files past 10,000, 256 past 144,000, and 4,096 past 2,304,000', async () => {
    const { splitLevel } = await loadShards();
    expect(splitLevel(0)).toBe(0);
    expect(splitLevel(10_000)).toBe(0);
    expect(splitLevel(10_001)).toBe(1);
    expect(splitLevel(144_000)).toBe(1);
    expect(splitLevel(144_001)).toBe(2);
    expect(splitLevel(2_304_000)).toBe(2);
    expect(splitLevel(2_304_001)).toBe(3);
    expect(splitLevel(40_000_000)).toBe(3);
  });

  it('gives every file a number of its own for good', async () => {
    const { familyFileIds, fileIdOf, fileOf } = await loadShards();
    expect(fileOf(2)).toEqual({ family: 'jobs', level: 0, bucket: 0 });
    expect(fileOf(1003)).toEqual({ family: 'jobs', level: 1, bucket: 3 });
    expect(fileOf(1100)).toEqual({ family: 'jobs', level: 2, bucket: 0 });
    expect(fileOf(1355)).toEqual({ family: 'jobs', level: 2, bucket: 255 });
    expect(fileOf(2015)).toEqual({ family: 'companies', level: 1, bucket: 15 });
    expect(fileOf(3)).toEqual({ family: 'companies', level: 0, bucket: 0 });
    expect(fileOf(4)).toEqual({ family: 'combinations', level: 0, bucket: 0 });
    expect(fileOf(3107)).toEqual({ family: 'combinations', level: 2, bucket: 7 });
    expect(fileOf(11)).toEqual({ family: 'community', level: 0, bucket: 0 });
    expect(fileOf(4000)).toEqual({ family: 'community', level: 1, bucket: 0 });
    expect(fileOf(4355)).toEqual({ family: 'community', level: 2, bucket: 255 });
    // 4,096 files from ten times each list's base (4 Dec 2026)
    expect(fileOf(10000)).toEqual({ family: 'jobs', level: 3, bucket: 0 });
    expect(fileOf(14095)).toEqual({ family: 'jobs', level: 3, bucket: 4095 });
    expect(fileOf(20017)).toEqual({ family: 'companies', level: 3, bucket: 17 });
    expect(fileOf(30000)).toEqual({ family: 'combinations', level: 3, bucket: 0 });
    expect(fileOf(44095)).toEqual({ family: 'community', level: 3, bucket: 4095 });
    // The lists that were one file each until 4 Dec 2026 keep that file
    expect(fileOf(1)).toEqual({ family: 'curated', level: 0, bucket: 0 });
    expect(fileOf(6)).toEqual({ family: 'popular', level: 0, bucket: 0 });
    expect(fileOf(7)).toEqual({ family: 'reviews', level: 0, bucket: 0 });
    expect(fileOf(8)).toEqual({ family: 'vendors', level: 0, bucket: 0 });
    expect(fileOf(5003)).toEqual({ family: 'curated', level: 1, bucket: 3 });
    expect(fileOf(7255)).toEqual({ family: 'reviews', level: 2, bucket: 155 });
    expect(fileOf(84095)).toEqual({ family: 'vendors', level: 3, bucket: 4095 });
    for (const id of [
      0, 5, 9, 10, 12, 1016, 1099, 1356, 2999, 4016, 4099, 4356, 5016, 8356, 9000, 9999, 14096,
      19999, 44096, 84096, 90000,
    ]) {
      expect(fileOf(id)).toBeNull();
    }
    // Every file of a level, once, each read back as itself, and no two lists share one
    const everyId = new Set<number>();
    for (const family of [
      'jobs',
      'companies',
      'combinations',
      'community',
      'curated',
      'popular',
      'reviews',
      'vendors',
    ] as const) {
      for (const level of [0, 1, 2, 3] as const) {
        const ids = familyFileIds(family, level);
        expect(new Set(ids).size).toBe(ids.length);
        ids.forEach((id, bucket) => {
          expect(fileOf(id)).toEqual({ family, level, bucket });
          expect(fileIdOf({ family, level, bucket })).toBe(id);
          expect(everyId.has(id)).toBe(false);
          everyId.add(id);
        });
      }
    }
    // Nor any file that isn't split: the static pages, help and news
    for (const id of [0, 9, 10]) expect(everyId.has(id)).toBe(false);
  });

  it('lists a list past 2,304,000 in 4,096 files, and serves the 256 while those stay small', async () => {
    routes = [countsOf(2_500_000, 265, 4_000_000)];
    const { getServableIds, getShardIds } = await loadShards();
    const listed = new Set(await getShardIds());
    expect([...range(10000, 4096), ...range(30000, 4096)].every((id) => listed.has(id))).toBe(true);
    expect(listed.has(1100) || listed.has(3100)).toBe(false);
    const served = new Set(await getServableIds());
    // Jobs (2,500,000): 4,096 files, and the 256 at under 10,000 each
    expect(served.has(10000) && served.has(14095) && served.has(1100)).toBe(true);
    expect(served.has(1000)).toBe(false);
    // Combinations (4,000,000): never the 256 at 15,625 each
    expect(served.has(30000) && served.has(34095)).toBe(true);
    expect(served.has(3100)).toBe(false);
  });

  it('lists each list at the level its count calls for', async () => {
    routes = [countsOf(25_000, 265, 95_873)];
    const { getShardIds } = await loadShards();
    await expect(getShardIds()).resolves.toEqual([
      0,
      1,
      ...range(1000, 16),
      3,
      ...range(3000, 16),
      6,
      7,
      8,
      9,
      10,
    ]);
  });

  it('serves the level around each, but never a big list whole in one file', async () => {
    routes = [countsOf(25_000, 265, 95_873)];
    const { getServableIds } = await loadShards();
    const served = new Set(await getServableIds());
    // Jobs (25,000): 16 files and 256, but not one file of 25,000.
    expect(served.has(1000) && served.has(1015) && served.has(1100) && served.has(1355)).toBe(true);
    expect(served.has(2)).toBe(false);
    // Companies (265): one file, and 16.
    expect(served.has(3) && served.has(2000) && served.has(2015)).toBe(true);
    expect(served.has(2100)).toBe(false);
    // Combinations (95,873): 16 and 256, never the 21 MB one-file list.
    expect(served.has(3000) && served.has(3355)).toBe(true);
    expect(served.has(4)).toBe(false);
  });

  it('still serves one file while a count crossing 10,000 is read differently by another pod', async () => {
    routes = [countsOf(12_000, 265, 0)];
    const { getServableIds, getShardIds } = await loadShards();
    expect(await getShardIds()).toContain(1000);
    expect(await getServableIds()).toContain(2);
  });

  it("reads a jobs file's range a page after another, as the backend names it", async () => {
    const page = (from: number, n: number) =>
      Array.from({ length: n }, (_, i) => ({ slug: `job-${from + i}` }));
    routes.push(
      jobsFile((url) =>
        url.searchParams.get('after') === 'c1'
          ? filePage(url, page(2_000, 5), null)
          : filePage(url, page(0, 2_000), 'c1'),
      ),
    );
    const { default: sitemap } = await loadSitemap();
    const entries = await sitemap({ id: 1003 });
    expect(entries).toHaveLength(2_005);
    expect(entries[2_004].url).toMatch(/\/jobs\/job-2004$/);
    expect(
      asked('/public/sitemap/jobs').map((u) => [
        u.searchParams.get('level'),
        u.searchParams.get('bucket'),
        u.searchParams.get('after'),
      ]),
    ).toEqual([
      ['1', '3', null],
      ['1', '3', 'c1'],
    ]);
  });

  it("keeps a split file's last good copy while the backend doesn't split files, and reads one file whole", async () => {
    // A backend from before the split answers a page by offset, naming no file.
    routes.push((url) =>
      url.pathname.endsWith('/public/sitemap/jobs') && url.searchParams.get('limit') !== '1'
        ? { status: 200, body: { data: { items: [{ slug: 'a-1' }], pagination: { total: 1 } } } }
        : undefined,
    );
    const { default: sitemap } = await loadSitemap();
    await expect(sitemap({ id: 1003 })).rejects.toMatchObject({ name: 'SitemapFeedError' });
    const whole = await sitemap({ id: 2 });
    expect(whole.map((entry) => entry.url)).toEqual([expect.stringMatching(/\/jobs\/a-1$/)]);
    expect(asked('/public/sitemap/jobs').some((u) => u.searchParams.get('offset') === '0')).toBe(
      true,
    );
  });

  it('reads a combination file by address, a page after another', async () => {
    routes.push((url) => {
      if (
        !url.pathname.endsWith('/public/sitemap/job-landings') ||
        !url.searchParams.has('bucket')
      ) {
        return undefined;
      }
      const after = url.searchParams.get('after');
      const landings = after
        ? [{ path: '/jobs/z-jobs', kind: 'role' }]
        : [
            { path: '/jobs/a-jobs-in-pune', kind: 'role-city' },
            { path: '/jobs/b-jobs', kind: 'role' },
          ];
      return {
        status: 200,
        body: {
          data: {
            landings,
            pagination: { total: 3, limit: 2000 },
            bucket: { level: 1, index: 5 },
            cursor: after ? null : '/jobs/b-jobs',
          },
        },
      };
    });
    const { default: sitemap } = await loadSitemap();
    const entries = await sitemap({ id: 3005 });
    expect(entries.map((entry) => entry.url)).toEqual([
      expect.stringMatching(/\/jobs\/a-jobs-in-pune$/),
      expect.stringMatching(/\/jobs\/b-jobs$/),
      expect.stringMatching(/\/jobs\/z-jobs$/),
    ]);
    expect(
      asked('/public/sitemap/job-landings').map((u) => [
        u.searchParams.get('level'),
        u.searchParams.get('bucket'),
        u.searchParams.get('after'),
      ]),
    ).toEqual([
      ['1', '5', null],
      ['1', '5', '/jobs/b-jobs'],
    ]);
  });

  it('says why a combination page could not be read, as its cause (Sentry WEB-10)', async () => {
    routes.push((url) =>
      url.pathname.endsWith('/public/sitemap/job-landings') && url.searchParams.has('bucket')
        ? { status: 503 }
        : undefined,
    );
    const { default: sitemap } = await loadSitemap();
    const failure = await sitemap({ id: 3005 }).catch((err: unknown) => err);
    expect(failure).toMatchObject({
      name: 'SitemapFeedError',
      message: "Sitemap list unreadable: the landing catalogue's file 1/5",
      cause: expect.objectContaining({ message: 'the catalogue page answered 503' }),
    });
  });

  it('reads a list once more when the connection fails before any answer', async () => {
    let tries = 0;
    routes.push((url) => {
      if (!url.pathname.endsWith('/public/sitemap/jobs') || !url.searchParams.has('bucket')) {
        return undefined;
      }
      tries++;
      if (tries === 1) throw new TypeError('fetch failed');
      return filePage(url, [{ slug: 'a-1' }], null);
    });
    const { default: sitemap } = await loadSitemap();
    const entries = await sitemap({ id: 2 });
    expect(entries.map((entry) => entry.url)).toEqual([expect.stringMatching(/\/jobs\/a-1$/)]);
    expect(tries).toBe(2);
  });
});

describe('the curated pages and places, popular searches, reviews and vendors split too (4 Dec 2026)', () => {
  /** The file of a level an address is in, as the backend splits the catalogue */
  const bucketOf = (path: string, level: number) =>
    parseInt(createHash('md5').update(path).digest('hex').slice(0, level), 16);
  const pathsOf = (entries: Array<{ url: string }>) =>
    entries.map((e) => e.url.replace(/^https?:\/\/[^/]+/, ''));

  /** Their counts: the catalogue's places, popular search pages, companies with review pages, vendors */
  const ownCounts =
    ({ places = 0, popular = 0, reviews = 0, vendors = 0 }): Route =>
    (url) => {
      if (url.searchParams.get('limit') !== '1') return undefined;
      if (
        url.pathname.endsWith('/public/sitemap/job-landings') &&
        url.searchParams.get('kinds')?.startsWith('city')
      ) {
        return total(places);
      }
      if (url.pathname.endsWith('/public/sitemap/popular-searches')) return total(popular);
      if (url.pathname.endsWith('/public/sitemap/company-reviews')) return total(reviews);
      if (url.pathname.endsWith('/public/sitemap/vendors')) return total(vendors);
      return undefined;
    };

  it('splits each at the level its count calls for, a company’s review pages counting twice', async () => {
    routes = [ownCounts({ places: 12_000, reviews: 6_000, vendors: 9_000 }), counts];
    const { getServableIds, getShardIds } = await loadShards();
    const listed = new Set(await getShardIds());
    // 12,000 places and 12,000 review pages: 16 files each; 9,000 vendors: one
    expect(range(5000, 16).every((id) => listed.has(id)) && !listed.has(1)).toBe(true);
    expect(range(7000, 16).every((id) => listed.has(id)) && !listed.has(7)).toBe(true);
    expect(listed.has(8) && !listed.has(8000)).toBe(true);
    expect(listed.has(6)).toBe(true);
    // The one file is still served while another pod's count is under 10,000
    const served = new Set(await getServableIds());
    expect(served.has(1) && served.has(7) && served.has(5100) && served.has(8000)).toBe(true);
  });

  it('keeps the last count of a list it can’t read, and never stops the index', async () => {
    routes = [ownCounts({ reviews: 6_000 }), counts];
    const { getShardIds } = await loadShards();
    expect(await getShardIds()).toContain(7000);
    routes = [
      (url) =>
        url.pathname.endsWith('/public/sitemap/company-reviews') ? { status: 503 } : undefined,
      counts,
    ];
    const ids = await getShardIds();
    expect(ids).toContain(7000);
    expect(ids).toContain(0);
  });

  it('reads a reviews file’s companies by id, two pages each', async () => {
    routes.push((url) =>
      url.pathname.endsWith('/public/sitemap/company-reviews') && url.searchParams.has('bucket')
        ? filePage(url, [{ slug: 'acme', refreshedAt: '2026-12-01T00:00:00.000Z' }], null)
        : undefined,
    );
    const { default: sitemap } = await loadSitemap();
    expect(pathsOf(await sitemap({ id: 7003 }))).toEqual([
      '/companies/acme/reviews',
      '/companies/acme/reviews/write',
    ]);
    expect(
      asked('/public/sitemap/company-reviews').map((u) => [
        u.searchParams.get('level'),
        u.searchParams.get('bucket'),
      ]),
    ).toEqual([['1', '3']]);
  });

  it('reads the one reviews file whole from a backend without the new feed', async () => {
    routes.push((url) =>
      url.pathname.endsWith('/public/companies-with-reviews-sitemap')
        ? {
            status: 200,
            body: {
              data: {
                items: [{ slug: 'acme', refreshedAt: '2026-12-01T00:00:00.000Z' }],
                cursor: null,
              },
            },
          }
        : undefined,
    );
    const { default: sitemap } = await loadSitemap();
    expect(pathsOf(await sitemap({ id: 7 }))).toEqual([
      '/companies/acme/reviews',
      '/companies/acme/reviews/write',
    ]);
    // A split file can't be read that way: it keeps its last good copy
    await expect(sitemap({ id: 7003 })).rejects.toMatchObject({ name: 'SitemapFeedError' });
  });

  it('lists a vendors file’s profiles by id, and the place pages whose addresses fall in it', async () => {
    const places = ['Pune', 'Mumbai', 'Delhi', 'Chennai', 'Kolkata', 'Jaipur', 'Lucknow', 'Indore'];
    const placePaths = places.map((name) => `/vendors/in/${name.toLowerCase()}`);
    routes.push(
      (url) =>
        url.pathname.endsWith('/public/sitemap/vendors') && url.searchParams.has('bucket')
          ? filePage(url, [{ slug: 'v-1' }], null)
          : undefined,
      (url) =>
        url.pathname.endsWith('/public/sitemap/vendor-landings')
          ? { status: 200, body: { data: { places: places.map((name) => ({ name, count: 3 })) } } }
          : undefined,
    );
    const b = bucketOf(placePaths[0], 1);
    const { default: sitemap } = await loadSitemap();
    expect(pathsOf(await sitemap({ id: 8000 + b }))).toEqual([
      '/vendors/v-1',
      ...placePaths.filter((p) => bucketOf(p, 1) === b),
    ]);
    expect(placePaths.some((p) => bucketOf(p, 1) !== b)).toBe(true);
  });

  it('reads every vendor from a backend without the new feed, past the search’s 50 a page', async () => {
    const vendors = Array.from({ length: 70 }, (_, i) => ({ slug: `v-${i}` }));
    routes.push(
      (url) => {
        if (!/\/vendors$/.test(url.pathname) || url.pathname.includes('/sitemap/'))
          return undefined;
        const size = Math.min(Number(url.searchParams.get('limit')), 50);
        const page = Number(url.searchParams.get('page'));
        return {
          status: 200,
          body: { data: { items: vendors.slice((page - 1) * size, page * size) } },
        };
      },
      (url) =>
        url.pathname.endsWith('/public/sitemap/vendor-landings')
          ? { status: 200, body: { data: { places: [] } } }
          : undefined,
    );
    const { default: sitemap } = await loadSitemap();
    expect(await sitemap({ id: 8 })).toHaveLength(70);
  });

  it('lists a curated file’s pages whose addresses fall in it, a city with a curated page once', async () => {
    const cities = ['pune', 'mumbai', 'delhi', 'chennai', 'jaipur', 'surat', 'patna', 'indore'];
    const cityPath = (c: string) => `/jobs/in/${c}`;
    const b = bucketOf(cityPath(cities[0]), 1);
    const mine = (p: string) => bucketOf(p, 1) === b;
    const place = (slug: string) => ({
      slug,
      type: 'JOB_LOCATION',
      updatedAt: '2026-11-01T00:00:00.000Z',
    });
    routes.push(
      // Curated pages for the first three cities
      (url) =>
        url.pathname.endsWith('/public/curated/menu')
          ? {
              status: 200,
              body: {
                data: { JOB_LOCATION: cities.slice(0, 3).map((c) => place(`jobs-in-${c}`)) },
              },
            }
          : undefined,
      (url) =>
        /\/public\/curated\/JOB_(COLLECTION|DEPARTMENT)$/.test(url.pathname)
          ? { status: 200, body: { data: { items: [] } } }
          : undefined,
      // The catalogue gives the places in the file it's asked for
      (url) => {
        if (
          !url.pathname.endsWith('/public/sitemap/job-landings') ||
          !url.searchParams.has('bucket')
        ) {
          return undefined;
        }
        const level = Number(url.searchParams.get('level'));
        const bucket = Number(url.searchParams.get('bucket'));
        const landings = cities
          .map((c) => ({ path: cityPath(c), kind: 'city', city: c, count: 10 }))
          .filter((l) => bucketOf(l.path, level) === bucket);
        return {
          status: 200,
          body: {
            data: {
              landings,
              bucket: { level, index: bucket },
              cursor: null,
              total: landings.length,
            },
          },
        };
      },
      (url) =>
        url.pathname.endsWith('/public/sitemap/company-landings')
          ? {
              status: 200,
              body: {
                data: {
                  cities: cities.map((c) => ({ name: c[0].toUpperCase() + c.slice(1), count: 3 })),
                  industries: [],
                },
              },
            }
          : undefined,
      (url) =>
        url.pathname.endsWith('/public/jobs/landing-counts')
          ? { status: 200, body: { data: { counts: [1_000, 40, 40, 40] } } }
          : undefined,
    );
    const { default: sitemap } = await loadSitemap();
    const listed = pathsOf(await sitemap({ id: 5000 + b }));
    const curatedCities = cities.slice(0, 3).map(cityPath).filter(mine);
    expect(listed).toEqual([
      ...curatedCities,
      ...cities.map(cityPath).filter((p) => mine(p) && !curatedCities.includes(p)),
      ...cities.map((c) => `/companies/in/${c}`).filter(mine),
    ]);
    expect(listed).toContain(cityPath(cities[0]));
    expect(new Set(listed).size).toBe(listed.length);
  });

  describe('popular searches: every page people searched, split by address (4 Dec 2026)', () => {
    const searches = [
      '/jobs/sales-jobs-in-pune',
      '/jobs/it-jobs-in-delhi',
      '/jobs/hr-jobs-in-mumbai',
      '/jobs/bpo-jobs-in-noida',
      '/jobs/driver-jobs-in-surat',
      '/jobs/nurse-jobs-in-kochi',
    ];
    /** None of them thin */
    const landingCounts: Route = (url) =>
      url.pathname.endsWith('/public/jobs/landing-counts')
        ? { status: 200, body: { data: { counts: [1_000, ...searches.map(() => 40)] } } }
        : undefined;
    /** The backend before the split feed: its top 5,000, read whole */
    const topSearches: Route = (url) =>
      url.pathname.endsWith('/public/search-aggregates')
        ? {
            status: 200,
            body: {
              data: { items: searches.map((s) => ({ url: s, updatedAt: '2026-12-01T00:00:00Z' })) },
            },
          }
        : undefined;

    it('reads a file’s pages from the split feed, the file’s own share only', async () => {
      routes.push(
        (url) => {
          if (
            !url.pathname.endsWith('/public/sitemap/popular-searches') ||
            !url.searchParams.has('bucket')
          ) {
            return undefined;
          }
          const level = Number(url.searchParams.get('level'));
          const bucket = Number(url.searchParams.get('bucket'));
          const items = searches
            .filter((s) => bucketOf(s, level) === bucket)
            .map((path) => ({ path, updatedAt: '2026-12-01T00:00:00.000Z' }));
          return filePage(url, items, null);
        },
        ownCounts({ popular: searches.length }),
        landingCounts,
        topSearches,
      );
      const b = bucketOf(searches[0], 1);
      const { default: sitemap } = await loadSitemap();
      const entries = await sitemap({ id: 6000 + b });
      expect(pathsOf(entries)).toEqual(searches.filter((s) => bucketOf(s, 1) === b));
      expect(entries[0].lastModified).toEqual(new Date('2026-12-01T00:00:00.000Z'));
      expect(
        asked('/public/sitemap/popular-searches').map((u) => [
          u.searchParams.get('level'),
          u.searchParams.get('bucket'),
        ]),
      ).toEqual([['1', String(b)]]);
      // Nor does it read the top searches whole any more
      expect(asked('/public/search-aggregates')).toEqual([]);
    });

    it('reads the one file whole from a backend without the split feed', async () => {
      routes.push(landingCounts, topSearches);
      const { default: sitemap } = await loadSitemap();
      expect(pathsOf(await sitemap({ id: 6 }))).toEqual(searches);
      // A split file can't be read that way: it keeps its last good copy
      await expect(sitemap({ id: 6003 })).rejects.toMatchObject({ name: 'SitemapFeedError' });
    });

    it('splits at the level the count of pages calls for', async () => {
      routes = [ownCounts({ popular: 20_000 }), counts];
      const { getShardIds } = await loadShards();
      const listed = new Set(await getShardIds());
      expect(range(6000, 16).every((id) => listed.has(id)) && !listed.has(6)).toBe(true);
    });

    it('counts the top searches from a backend without the split feed', async () => {
      routes = [counts, topSearches];
      const { getShardIds } = await loadShards();
      const listed = new Set(await getShardIds());
      expect(listed.has(6) && !listed.has(6000)).toBe(true);
      expect(
        fetchMock.mock.calls.some(([input]) =>
          new URL(String(input)).pathname.endsWith('/public/search-aggregates'),
        ),
      ).toBe(true);
    });
  });
});
