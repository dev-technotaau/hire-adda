const findJobs = jest.fn();
const findCurated = jest.fn();
const findCompanies = jest.fn();
const facets = jest.fn();
const placesIndexed = jest.fn();
const queueIndexNow = jest.fn();
const store = new Map<string, string>();
const redisDel = jest.fn();

jest.mock('../../config/prisma', () => ({
  prisma: {
    jobPost: { findMany: (...args: unknown[]) => findJobs(...args) },
    curatedListing: { findMany: (...args: unknown[]) => findCurated(...args) },
    companyProfile: { findMany: (...args: unknown[]) => findCompanies(...args) },
  },
}));
jest.mock('../../config/redis', () => ({
  redis: {
    get: async (key: string) => store.get(key) ?? null,
    set: async (key: string, value: string, ...args: unknown[]) => {
      if (args.includes('NX') && store.has(key)) return null;
      store.set(key, value);
      return 'OK';
    },
    del: async (key: string) => {
      redisDel(key);
      return store.delete(key) ? 1 : 0;
    },
  },
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../../config/env', () => ({ env: { NEXT_PUBLIC_APP_URL: 'https://hireadda.in' } }));
jest.mock('../public-jobs.service', () => ({
  landingFacetsFor: (...args: unknown[]) => facets(...args),
  experienceFilter: (years: number) => ({ years }),
  LANDING_REGIONS: [
    { slug: 'delhi-ncr', label: 'Delhi NCR', cities: ['Delhi', 'Gurugram', 'Delhi NCR'] },
  ],
}));
jest.mock('../curated-companies', () => ({ LISTED_COMPANY_WHERE: {} }));
jest.mock('../search.service', () => ({
  searchService: { jobPlacesIndexed: (...args: unknown[]) => placesIndexed(...args) },
}));
jest.mock('../../ingest/seo/ramp', () => ({
  queueIndexNow: (...args: unknown[]) => queueIndexNow(...args),
}));

import { CuratedType } from '@prisma/client';
import type * as Catalogue from '../landing-catalogue.service';

type Facet = { total: number; places: Record<string, number> };
type Facets = Facet & { years: Record<string, Facet>; companies: Record<string, Facet> };
const facet = (total: number, places: Record<string, number> = {}): Facet => ({ total, places });
const facetsOf = (
  total: number,
  places: Record<string, number>,
  extra: Partial<Pick<Facets, 'years' | 'companies'>> = {}
): Facets => ({ total, places, years: extra.years ?? {}, companies: extra.companies ?? {} });

/** What one search per dimension counts: every job, then each role. */
const FACETS: Record<string, Facets> = {
  '': facetsOf(
    100,
    {
      'c:Thane': 8,
      'c:Pune': 6,
      'c:Nelamangala': 1,
      'c:Delhi': 20,
      'c:Gurugram': 10,
      'd:Thane, Maharashtra': 8,
      'd:Pune, Maharashtra': 6,
      'd:Bengaluru Rural, Karnataka': 1,
      's:Maharashtra': 16,
      's:Karnataka': 1,
      's:Delhi': 20,
      'r:Delhi NCR': 30,
    },
    {
      years: { '5': facet(3, { 'c:Pune': 3 }) },
      companies: {
        c1: facet(8, { 'c:Thane': 8 }),
        unlisted: facet(4, { 'c:Pune': 4 }),
      },
    }
  ),
  'relationship-manager': facetsOf(
    8,
    { 'c:Thane': 8, 'd:Thane, Maharashtra': 8, 's:Maharashtra': 8 },
    {
      years: { '2': facet(8, { 'c:Thane': 8 }) },
      companies: { c1: facet(8, { 'c:Thane': 8 }) },
    }
  ),
  banker: facetsOf(1, { 's:Maharashtra': 1 }),
  it: facetsOf(6, { 'c:Pune': 6 }, { years: { '0': facet(6, { 'c:Pune': 6 }) } }),
  'full-time': facetsOf(95, { 'c:Pune': 6 }),
};

let catalogue: typeof Catalogue;

beforeEach(() => {
  jest.clearAllMocks();
  jest.resetModules();
  store.clear();
  catalogue = jest.requireActual<typeof Catalogue>('../landing-catalogue.service');
  findJobs.mockResolvedValue([
    ...Array.from({ length: 8 }, () => ({ title: 'Relationship Manager - Home Loans' })),
    { title: 'Banker' },
  ]);
  findCompanies.mockResolvedValue([{ id: 'c1', slug: 'acme', companyName: 'Acme' }]);
  findCurated.mockResolvedValue([
    { slug: 'it-jobs', type: CuratedType.JOB_CATEGORY, filterPreset: {} },
    { slug: 'full-time', type: CuratedType.JOB_DEMAND, filterPreset: {} },
    { slug: 'top-companies-hiring', type: CuratedType.JOB_COLLECTION, filterPreset: {} },
  ]);
  facets.mockImplementation(
    async (input: { role?: string }) => FACETS[input.role ?? ''] ?? facetsOf(0, {})
  );
  placesIndexed.mockResolvedValue(true);
  queueIndexNow.mockResolvedValue(undefined);
});

async function listed(): Promise<Catalogue.JobLanding[]> {
  return (await catalogue.landingFeed({ offset: 0, limit: 10_000 })).landings;
}

async function paths(): Promise<string[]> {
  return (await listed()).map((l) => l.path);
}

describe('roles from job titles', () => {
  it.each([
    ['Relationship Manager - HF_HOUSING FINANCE_0412_0552', ['relationship-manager']],
    ['Senior Software Engineer II', ['software-engineer']],
    ['Software Engr II', ['software-engineer']],
    ['Area Sales Manager- LAP| Pune', ['sales-manager', 'area-sales-manager']],
    ['Personal Banker-Inbound_Branch Banking-Service_Mumbai', ['banker', 'personal-banker']],
    ['Full-Stack Developer', ['full-stack-developer']],
    ['Intern Bachelors Software Eng', ['software-engineer']],
    ['Accountant', ['accountant']],
  ])('%s', (title, roles) => {
    expect(catalogue.titleRolesOf(title)).toEqual(roles);
  });

  it.each([
    'Manager',
    'Vice President, Full-Stack Engineer',
    'E-Commerce Manager',
    'Hiring Sales Executive Jobs in Pune',
  ])('names no page of its own: %s', (title) => {
    expect(catalogue.titleRolesOf(title)).toEqual([]);
  });
});

describe('when a landing page is worth indexing', () => {
  it('needs one job, and not nearly every job under another name', () => {
    expect(catalogue.landingWorthIndexing(0, 100)).toBe(false);
    expect(catalogue.landingWorthIndexing(1, 100)).toBe(true);
    expect(catalogue.landingWorthIndexing(90, 100)).toBe(false);
    // A small site's filtered page isn't compared with the whole.
    expect(catalogue.landingWorthIndexing(40, 40)).toBe(true);
    expect(catalogue.landingWorthIndexing(null, 100)).toBe(true);
  });
});

describe('the job landing catalogue', () => {
  it('lists every place with a job: towns, districts, states and regions', async () => {
    await catalogue.buildJobLandingCatalogue();
    const landings = await listed();
    expect(landings).toEqual(
      expect.arrayContaining([
        { path: '/jobs/in/thane', kind: 'city', city: 'thane', place: 'city', count: 8 },
        // One job is enough for a page.
        {
          path: '/jobs/in/nelamangala',
          kind: 'city',
          city: 'nelamangala',
          place: 'city',
          count: 1,
        },
        {
          path: '/jobs/in/maharashtra',
          kind: 'state',
          city: 'maharashtra',
          place: 'state',
          count: 16,
        },
        { path: '/jobs/in/delhi-ncr', kind: 'city', city: 'delhi-ncr', place: 'city', count: 30 },
        // Every job in each is in one town, and each has its page all the same
        // (owner decision, 5 Nov 2026).
        {
          path: '/jobs/in/thane-district',
          kind: 'district',
          city: 'thane-district',
          place: 'district',
          count: 8,
        },
        { path: '/jobs/in/karnataka', kind: 'state', city: 'karnataka', place: 'state', count: 1 },
        {
          path: '/jobs/in/bengaluru-rural-district',
          kind: 'district',
          city: 'bengaluru-rural-district',
          place: 'district',
          count: 1,
        },
      ])
    );
    const all = landings.map((l) => l.path);
    // Delhi is a city as much as a territory: its page is the city's.
    expect(all).toContain('/jobs/in/delhi');
  });

  it('lists every role, level of experience and company, alone and in every place', async () => {
    await catalogue.buildJobLandingCatalogue();
    const all = await paths();
    expect(all).toEqual(
      expect.arrayContaining([
        '/jobs/relationship-manager-jobs',
        '/jobs/relationship-manager-jobs-in-thane',
        // The same 8 jobs as Thane's, and listed all the same.
        '/jobs/relationship-manager-jobs-in-thane-district',
        '/jobs/relationship-manager-jobs-in-maharashtra',
        '/jobs/relationship-manager-jobs-for-2-years-experience',
        '/jobs/relationship-manager-jobs-for-2-years-experience-in-thane',
        '/jobs/banker-jobs',
        '/jobs/it-jobs-in-pune',
        '/jobs/it-jobs-for-0-years-experience-in-pune',
        '/jobs/jobs-for-5-years-experience',
        '/jobs/jobs-for-5-years-experience-in-pune',
        '/companies/acme/jobs',
        '/companies/acme/jobs/in/thane',
        '/companies/acme/jobs/relationship-manager-jobs',
        '/companies/acme/jobs/relationship-manager-jobs-in-thane',
      ])
    );
    // A company the directory doesn't list has no pages.
    expect(all.some((p) => p.includes('unlisted'))).toBe(false);
    // A curated page is its role's page across India; it is crossed with places all the same.
    expect(all).not.toContain('/jobs/it-jobs');
    expect(all).toContain('/jobs/full-time-jobs-in-pune');
    const acme = (await listed()).find((l) => l.path === '/companies/acme/jobs');
    expect(acme).toMatchObject({ kind: 'company', company: 'acme', name: 'Acme', count: 8 });
  });

  it('counts with one search for every job and one per role, by place, experience and company', async () => {
    await catalogue.buildJobLandingCatalogue();
    const inputs = facets.mock.calls.map(([input]) => input as Record<string, unknown>);
    expect(inputs).toEqual(
      expect.arrayContaining([
        { surface: 'landingCounts' },
        { role: 'it', surface: 'landingCounts' },
        { role: 'relationship-manager', surface: 'landingCounts' },
        { role: 'banker', surface: 'landingCounts' },
      ])
    );
    // A theme collection doesn't name a kind of job.
    expect(inputs.some((input) => input.role === 'top-companies-hiring')).toBe(false);
    const [, spec] = facets.mock.calls[0];
    expect(spec).toMatchObject({
      companies: true,
      regions: [{ key: 'Delhi NCR', cities: ['Delhi', 'Gurugram', 'Delhi NCR'] }],
    });
    expect(spec.years.map((y: { key: string }) => y.key)).toEqual(['0', '2', '5', '8', '12']);
  });

  it('waits for the index to file places', async () => {
    placesIndexed.mockResolvedValue(false);
    await expect(catalogue.buildJobLandingCatalogue()).resolves.toBeNull();
    expect(facets).not.toHaveBeenCalled();
    expect(store.has('public:job-landings:v2')).toBe(false);
  });

  it('serves its pages a page at a time, and a page its neighbours', async () => {
    await catalogue.buildJobLandingCatalogue();
    const roles = await catalogue.landingFeed({ kinds: ['role'], offset: 0, limit: 1 });
    expect(roles.landings.map((l) => l.path)).toEqual(['/jobs/relationship-manager-jobs']);
    expect(roles.total).toBe(2);
    const plain = await catalogue.landingFeed({
      kinds: ['company'],
      plain: true,
      offset: 0,
      limit: 10,
    });
    expect(plain.landings.map((l) => l.path)).toEqual(['/companies/acme/jobs']);

    const near = await catalogue.landingNeighbours({ path: '/jobs/in/thane', city: 'thane' });
    expect(near.listed).toBe(true);
    expect(near.landings.map((l) => l.path)).toEqual(
      expect.arrayContaining([
        '/jobs/relationship-manager-jobs-in-thane',
        '/companies/acme/jobs/in/thane',
        '/jobs/in/pune',
      ])
    );
    // No job is in Patna: its page isn't listed.
    const unlisted = await catalogue.landingNeighbours({ path: '/jobs/in/patna', city: 'patna' });
    expect(unlisted.listed).toBe(false);
  });

  it('tells IndexNow what changed since the last catalogue, through its queue', async () => {
    store.set(
      'public:job-landings:v1',
      JSON.stringify({
        version: 1,
        builtAt: '2026-11-03T00:00:00.000Z',
        everyJob: 100,
        landings: [{ path: '/jobs/in/patna', kind: 'city', city: 'patna', count: 5 }],
      })
    );
    await catalogue.buildJobLandingCatalogue();
    const urls = queueIndexNow.mock.calls.flatMap(([batch]) => batch as string[]);
    expect(urls).toContain('https://hireadda.in/jobs/in/maharashtra');
    expect(urls).toContain('https://hireadda.in/jobs/in/patna');
  });

  it('keeps the last catalogue when a build lists less than half of it', async () => {
    const previous = {
      version: 2,
      builtAt: '2026-11-04T00:00:00.000Z',
      everyJob: 100,
      names: {},
      rows: Array.from({ length: 300 }, (_, i) => ['role', `role-${i}`, null, null, null, null, 9]),
    };
    store.set('public:job-landings:v2', JSON.stringify(previous));
    // The searches fail: nothing is counted.
    facets.mockImplementation(async (input: { role?: string }) => {
      if (input.role) throw new Error('search is down');
      return facetsOf(0, {});
    });
    await catalogue.buildJobLandingCatalogue();
    expect(JSON.parse(store.get('public:job-landings:v2') as string)).toEqual(previous);
    expect(queueIndexNow).not.toHaveBeenCalled();
  });
});

describe('reading the catalogue', () => {
  it('reads the old city list until the first build, and starts one', async () => {
    store.set(
      'public:job-landings:v1',
      JSON.stringify({
        version: 1,
        builtAt: '2026-11-03T00:00:00.000Z',
        everyJob: 100,
        landings: [{ path: '/jobs/in/patna', kind: 'city', city: 'patna', count: 5 }],
      })
    );
    const first = await catalogue.legacyLandings();
    expect(first.landings.map((l) => l.path)).toEqual(['/jobs/in/patna']);
    await untilBuilt();
    expect(store.has('public:job-landings:v2')).toBe(true);
  });
});

/** Lets a background build run to its end (it frees its lock last). */
async function untilBuilt(): Promise<void> {
  for (let i = 0; i < 500 && redisDel.mock.calls.length === 0; i++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  expect(redisDel).toHaveBeenCalledWith('public:job-landings:v2:building');
}

describe('the catalogue as sitemap files (6 Nov 2026)', () => {
  it('puts every page in exactly one file of a level, and pages each file by address', async () => {
    await catalogue.buildJobLandingCatalogue();
    const kinds: Catalogue.LandingKind[] = [
      'role',
      'role-city',
      'role-experience',
      'experience',
      'company',
    ];
    const all = (await catalogue.landingFeed({ kinds, offset: 0, limit: 10_000 })).landings
      .map((l) => l.path)
      .sort();
    expect(all.length).toBeGreaterThan(2);
    for (const level of [1, 2] as const) {
      const seen: string[] = [];
      for (let bucket = 0; bucket < (level === 1 ? 16 : 256); bucket++) {
        let after: string | null = null;
        do {
          const page: Awaited<ReturnType<typeof catalogue.landingFeedBucket>> =
            await catalogue.landingFeedBucket({ kinds, level, bucket, after, limit: 2 });
          seen.push(...page.landings.map((l) => l.path));
          after = page.cursor;
        } while (after);
      }
      // Each page once: none left out, none in two files.
      expect([...seen].sort()).toEqual(all);
    }
  });
});

describe('the place hierarchy and a job page’s landings (5 Dec 2026)', () => {
  it('knows the places above a place’s page', () => {
    expect(catalogue.parentPlaceSlugs('thane', 'city')).toEqual(['thane-district', 'maharashtra']);
    expect(catalogue.parentPlaceSlugs('thane-district', 'district')).toEqual(['maharashtra']);
    expect(catalogue.parentPlaceSlugs('maharashtra', 'state')).toEqual([]);
  });

  it('gives a place page the places above it and a state’s page the places inside it', async () => {
    await catalogue.buildJobLandingCatalogue();
    const thane = await catalogue.landingNeighbours({ path: '/jobs/in/thane', city: 'thane' });
    expect(thane.parents.map((l) => l.path)).toEqual([
      '/jobs/in/thane-district',
      '/jobs/in/maharashtra',
    ]);
    expect(thane.landings.map((l) => l.path)).toEqual(
      expect.arrayContaining(['/jobs/in/thane-district', '/jobs/in/maharashtra'])
    );
    const state = await catalogue.landingNeighbours({
      path: '/jobs/in/maharashtra',
      city: 'maharashtra',
    });
    expect(state.parents).toEqual([]);
    expect(state.children.map((l) => l.path)).toEqual(
      expect.arrayContaining([
        '/jobs/in/thane',
        '/jobs/in/pune',
        '/jobs/in/thane-district',
        '/jobs/in/pune-district',
      ])
    );
    expect(state.children.map((l) => l.path)).not.toContain('/jobs/in/nelamangala');
  });

  it('gives a role in a place that role in the places above it', async () => {
    await catalogue.buildJobLandingCatalogue();
    const near = await catalogue.landingNeighbours({
      path: '/jobs/relationship-manager-jobs-in-thane',
      role: 'relationship-manager',
      city: 'thane',
    });
    expect(near.parents.map((l) => l.path)).toEqual([
      '/jobs/in/thane-district',
      '/jobs/relationship-manager-jobs-in-thane-district',
      '/jobs/in/maharashtra',
      '/jobs/relationship-manager-jobs-in-maharashtra',
    ]);
  });

  it('finds the pages a job is on: its places, its role there and its company’s', async () => {
    await catalogue.buildJobLandingCatalogue();
    const thane = {
      placeCities: ['Thane'],
      placeDistricts: ['Thane, Maharashtra'],
      placeStates: ['Maharashtra'],
    };
    const on = await catalogue.jobPageLandings({
      title: 'Relationship Manager - Home Loans',
      places: thane,
      home: thane,
      company: 'acme',
    });
    expect(on.home?.path).toBe('/jobs/in/thane');
    expect(on.places.map((l) => l.path)).toEqual([
      '/jobs/in/thane',
      '/jobs/in/thane-district',
      '/jobs/in/maharashtra',
    ]);
    expect(on.roles.map((l) => l.path)).toEqual([
      '/jobs/relationship-manager-jobs-in-thane',
      '/jobs/relationship-manager-jobs-in-thane-district',
      '/jobs/relationship-manager-jobs-in-maharashtra',
      '/jobs/relationship-manager-jobs',
    ]);
    expect(on.company.map((l) => l.path)).toEqual([
      '/companies/acme/jobs',
      '/companies/acme/jobs/in/thane',
      '/companies/acme/jobs/relationship-manager-jobs',
    ]);
    // A confidential job names no company
    const hidden = await catalogue.jobPageLandings({
      title: 'Relationship Manager',
      places: thane,
      home: thane,
      company: null,
    });
    expect(hidden.company).toEqual([]);
  });

  it('finds none before the first build', async () => {
    const none = await catalogue.jobPageLandings({
      title: 'Banker',
      places: { placeCities: ['Pune'], placeDistricts: [], placeStates: [] },
      home: { placeCities: ['Pune'], placeDistricts: [], placeStates: [] },
    });
    expect(none).toEqual({
      home: null,
      places: [],
      roles: [],
      company: [],
      curatedPlaces: [],
      rolePage: null,
    });
  });
});

describe('a job page’s curated pages in its places and its Role fact’s page (5 Dec 2026)', () => {
  it('finds the curated pages’ roles in its places, and its role’s page', async () => {
    await catalogue.buildJobLandingCatalogue();
    const pune = {
      placeCities: ['Pune'],
      placeDistricts: ['Pune, Maharashtra'],
      placeStates: ['Maharashtra'],
    };
    const on = await catalogue.jobPageLandings({
      title: 'Banker',
      places: pune,
      home: pune,
      curatedRoles: ['it', 'full-time', 'not a role'],
      roleText: 'Relationship Manager',
    });
    expect(on.curatedPlaces.map((l) => l.path)).toEqual([
      '/jobs/it-jobs-in-pune',
      '/jobs/full-time-jobs-in-pune',
    ]);
    expect(on.rolePage?.path).toBe('/jobs/relationship-manager-jobs');
    const none = await catalogue.jobPageLandings({ title: 'Banker', places: pune, home: pune });
    expect(none.curatedPlaces).toEqual([]);
    expect(none.rolePage).toBeNull();
  });
});
