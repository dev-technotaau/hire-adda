/**
 * The rest of the site for an agent's question (services/agent-search/
 * site-pages.ts, 8 Dec 2026): company and vendor listing pages, curated pages,
 * the pages people searched, plans and vendors, each only as the sitemap lists
 * it, and offered only when the question asks for its kind or names it.
 */
const mockCompanyLandings = jest.fn();
const mockCurated = jest.fn();
const mockJobCount = jest.fn();
const mockCompanyIds = jest.fn();
const mockFacts = jest.fn();
const mockVendorPlaces = jest.fn();
const mockVendorCount = jest.fn();
const mockVendors = jest.fn();
const mockPopular = jest.fn();
const mockListed = jest.fn();
const mockPlans = jest.fn();

jest.mock('../../public-stats.service', () => ({
  listCompanyLandings: () => mockCompanyLandings(),
}));
jest.mock('../../curated.service', () => ({
  listAllByTypes: (types: string[]) => mockCurated(types),
}));
jest.mock('../../public-jobs.service', () => ({
  countPublicJobsMatching: (input: unknown) => mockJobCount(input),
}));
jest.mock('../../curated-companies', () => ({
  companyIdsForPreset: (preset: unknown) => mockCompanyIds(preset),
  companyFacts: () => mockFacts(),
}));
jest.mock('../../vendor.service', () => ({
  listVendorLandings: () => mockVendorPlaces(),
  countPublicVendorsForSitemap: () => mockVendorCount(),
  listPublicVendors: (args: unknown) => mockVendors(args),
}));
jest.mock('../../search-history.service', () => ({
  listPopularPagesByOffset: (args: unknown) => mockPopular(args),
}));
jest.mock('../../landing-catalogue.service', () => ({
  landingsAt: (paths: string[]) => mockListed(paths),
}));
jest.mock('../../plan.service', () => ({
  listPublicPlans: () => mockPlans(),
}));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { warn: jest.fn(), info: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));

import type * as SitePages from '../site-pages';

// Types only: the module itself is loaded afresh for each test, below
let site: typeof SitePages;

beforeEach(async () => {
  // Fresh lists each time: they're kept per module
  jest.resetModules();
  site = await import('../site-pages');
  for (const mock of [
    mockCompanyLandings,
    mockCurated,
    mockJobCount,
    mockCompanyIds,
    mockFacts,
    mockVendorPlaces,
    mockVendorCount,
    mockVendors,
    mockPopular,
    mockListed,
    mockPlans,
  ]) {
    mock.mockReset();
  }
  mockCompanyLandings.mockResolvedValue({
    cities: [
      { name: 'Pune', count: 40 },
      { name: 'Pune, Maharashtra', count: 5 },
      { name: 'Mumbai', count: 60 },
    ],
    regions: [{ name: 'Pune District', count: 45 }],
    industries: [
      { name: 'IT Services', count: 120 },
      { name: 'Banking', count: 30 },
      { name: 'Staffing and Recruiting', count: 8 },
    ],
    industryPlaces: [{ industry: 'IT Services', place: 'Pune', count: 12 }],
    listingPlaces: [
      { slug: 'companies-startups', type: 'COMPANY_CATEGORY', place: 'Pune', count: 6 },
    ],
  });
  mockCurated.mockResolvedValue([
    {
      slug: 'it-jobs',
      type: 'JOB_CATEGORY',
      label: 'IT Jobs',
      heroH1: 'IT Jobs in India',
      filterPreset: {},
    },
    {
      slug: 'remote-jobs',
      type: 'JOB_DEMAND',
      label: 'Remote Jobs',
      heroH1: null,
      filterPreset: {},
    },
    {
      slug: 'jobs-in-pune',
      type: 'JOB_LOCATION',
      label: 'Jobs in Pune',
      heroH1: null,
      filterPreset: {},
    },
    {
      slug: 'companies-startups',
      type: 'COMPANY_CATEGORY',
      label: 'Startups',
      heroH1: 'Startup Companies',
      filterPreset: {},
    },
    // Credits another page: never listed
    {
      slug: 'sales-jobs-collection',
      type: 'JOB_COLLECTION',
      label: 'Sales Jobs',
      heroH1: null,
      filterPreset: { canonical: '/jobs/category/sales' },
    },
  ]);
  mockJobCount.mockImplementation(async (input: { curated?: string }) =>
    input.curated ? 42 : 40000
  );
  mockCompanyIds.mockResolvedValue(['a', 'b', 'c']);
  mockFacts.mockResolvedValue(Array.from({ length: 700 }, (_v, i) => ({ id: String(i) })));
  mockVendorPlaces.mockResolvedValue([
    { name: 'Pune', count: 3 },
    { name: 'Delhi', count: 2 },
  ]);
  mockVendorCount.mockResolvedValue(2);
  mockVendors.mockResolvedValue({
    items: [
      {
        slug: 'abc-staffing',
        businessName: 'ABC Staffing',
        description: '<p>Staff for IT firms. Call 98765 43210 today.</p>',
        services: ['Permanent staffing'],
        industries: ['IT'],
        locations: ['Pune'],
        yearsInBusiness: 5,
        teamSize: '11-50',
        isVerified: true,
        avgRating: 4.44,
        reviewCount: 9,
      },
    ],
  });
  mockPopular.mockResolvedValue([
    { path: '/jobs/aws-data-engineer-jobs-in-pune', updatedAt: null },
    { path: '/jobs/pune-jobs', updatedAt: null },
    { path: '/jobs/senior-scrum-master', updatedAt: null },
    { path: '/companies/in/pune', updatedAt: null },
  ]);
  mockListed.mockImplementation(async (paths: string[]) =>
    paths
      .filter((p) => p === '/jobs/aws-data-engineer-jobs-in-pune')
      .map((path) => ({ path, kind: 'role-city', count: 4 }))
  );
  mockPlans.mockResolvedValue([
    {
      slug: 'employer-premium',
      name: 'Employer Premium',
      shortDescription: 'Post 5 jobs for 30 days',
      category: 'EMPLOYER_JOB_POST',
      basePricePaise: 499900,
      currency: 'INR',
      billingCycle: 'ONE_TIME',
      validityDays: 30,
      requiresQuote: false,
      isCustom: false,
      trialDays: 0,
    },
    {
      slug: 'vendor-connect',
      name: 'Vendor Connect',
      shortDescription: null,
      category: 'VENDOR_CONNECT',
      basePricePaise: 0,
      currency: 'INR',
      billingCycle: 'YEARLY',
      requiresQuote: true,
      isCustom: false,
      trialDays: 0,
    },
  ]);
});

const ask = (words: string, place: string | null = null) => site.searchSitePages({ words, place });

describe('reading the question', () => {
  it('compares words without their plural endings', () => {
    expect(
      ['startups', 'agencies', 'businesses', 'business', 'analysis', 'status', 'it'].map(site.stem)
    ).toEqual(['startup', 'agency', 'business', 'business', 'analysis', 'status', 'it']);
  });

  it('fits a place by its name: the same, first, or held', () => {
    expect(site.placeFit('Pune', 'pune')).toBe(1);
    expect(site.placeFit('Pune, Maharashtra', 'Pune')).toBe(0.8);
    expect(site.placeFit('Pune District', 'Pune')).toBe(0.8);
    expect(site.placeFit('Navi Pune Area', 'Pune')).toBe(0.5);
    expect(site.placeFit('Mumbai', 'Pune')).toBe(0);
  });

  it('fits a name named outright, or one holding every word asked', () => {
    const q = site.readQuestion({ words: 'startups', place: 'Pune' });
    expect(site.nameFit(['startup', 'companies'], q, site.GENERIC.companyName)).toBe(1);
    const it = site.readQuestion({ words: 'IT companies', place: null });
    expect(site.nameFit(['it', 'services'], it, site.GENERIC.companyName)).toBe(0.5);
    expect(site.nameFit(['banking'], it, site.GENERIC.companyName)).toBe(0);
  });
});

describe('searchSitePages', () => {
  it('offers the company pages for companies asked for in a place', async () => {
    const found = await ask('IT companies', 'Pune');
    expect(found.failed).toBe(false);
    expect(found.pages).toEqual(
      expect.arrayContaining([
        // The place itself, then the next best fit with the most companies
        { kind: 'companies-in', place: 'Pune', count: 40 },
        { kind: 'companies-in', place: 'Pune District', count: 45 },
        { kind: 'companies-industry', industry: 'IT Services', count: 120 },
        { kind: 'companies-industry-in', industry: 'IT Services', place: 'Pune', count: 12 },
      ])
    );
    expect(found.pages.filter((p) => p.kind === 'companies-in')).toHaveLength(2);
    // The curated IT jobs page too, with the counts the sitemap's thin-page rule reads
    expect(found.pages).toContainEqual({
      kind: 'curated',
      slug: 'it-jobs',
      type: 'JOB_CATEGORY',
      title: 'IT Jobs in India',
      count: 42,
      total: 40000,
    });
    expect(found.curatedRoles).toEqual(['it']);
    expect(mockJobCount).toHaveBeenCalledWith({ curated: 'it-jobs', surface: 'landingCounts' });
  });

  it('offers a curated company page named outright, alone and in the place', async () => {
    const found = await ask('startups', 'Pune');
    expect(found.pages).toEqual(
      expect.arrayContaining([
        {
          kind: 'curated',
          slug: 'companies-startups',
          type: 'COMPANY_CATEGORY',
          title: 'Startup Companies',
          count: 3,
          total: 700,
        },
        {
          kind: 'curated-in',
          slug: 'companies-startups',
          type: 'COMPANY_CATEGORY',
          place: 'Pune',
          count: 6,
        },
      ])
    );
  });

  it('finds an industry whose name is its kind ("Staffing and Recruiting")', async () => {
    const found = await ask('staffing companies');
    expect(found.pages).toContainEqual({
      kind: 'companies-industry',
      industry: 'Staffing and Recruiting',
      count: 8,
    });
  });

  it('offers no company or vendor page to a question about jobs', async () => {
    const found = await ask('python developer', 'Pune');
    const kinds = found.pages.map((p) => p.kind);
    expect(kinds.some((k) => k.startsWith('companies') || k === 'vendors-in')).toBe(false);
    // The place's curated jobs page, and a searched page about just the place
    expect(found.pages).toContainEqual(
      expect.objectContaining({ kind: 'curated', slug: 'jobs-in-pune' })
    );
    expect(found.pages).toContainEqual({
      kind: 'popular',
      path: '/jobs/pune-jobs',
      count: null,
      total: 40000,
    });
    expect(found.plans).toEqual([]);
  });

  it('never offers a curated page that credits another', async () => {
    const found = await ask('sales jobs');
    expect(
      found.pages.some((p) => p.kind === 'curated' && p.slug === 'sales-jobs-collection')
    ).toBe(false);
  });

  it('offers a searched page with the catalogue’s count, or none for the website to count', async () => {
    const found = await ask('aws data engineer jobs', 'Pune');
    expect(found.pages).toContainEqual({
      kind: 'popular',
      path: '/jobs/aws-data-engineer-jobs-in-pune',
      count: 4,
      total: 40000,
    });
    // Only pages under /jobs: the company ones are the company pages
    expect(found.pages.some((p) => p.kind === 'popular' && p.path.startsWith('/companies'))).toBe(
      false
    );
  });

  it('offers the vendor place pages to a question for agencies in a place', async () => {
    expect((await ask('recruitment agencies', 'Pune')).pages).toContainEqual({
      kind: 'vendors-in',
      place: 'Pune',
      count: 3,
    });
    expect((await ask('jobs', 'Pune')).pages.some((p) => p.kind === 'vendors-in')).toBe(false);
  });

  it('offers every plan to a question about prices, and a plan named outright', async () => {
    const priced = await ask('employer plan price');
    expect(priced.plans.map((p) => p.slug)).toEqual(['employer-premium', 'vendor-connect']);
    expect(priced.plans[0]).toEqual({
      slug: 'employer-premium',
      name: 'Employer Premium',
      summary: 'Post 5 jobs for 30 days',
      category: 'EMPLOYER_JOB_POST',
      price: { amount: 4999, currency: 'INR', cycle: 'ONE_TIME', days: 30 },
      longerOptions: [],
      trialDays: 0,
    });
    // Priced on request
    expect(priced.plans[1].price).toBeNull();
    expect((await ask('vendor connect')).plans.map((p) => p.slug)).toEqual(['vendor-connect']);
    expect((await ask('python developer')).plans).toEqual([]);
  });

  it('answers with what it could read when a list can’t be read, and says so', async () => {
    mockCompanyLandings.mockRejectedValue(new Error('db down'));
    const found = await ask('IT companies', 'Pune');
    expect(found.failed).toBe(true);
    expect(found.pages.some((p) => p.kind.startsWith('companies'))).toBe(false);
    expect(found.pages.some((p) => p.kind === 'curated')).toBe(true);
  });

  it('reads each list once while it’s fresh', async () => {
    await ask('IT companies', 'Pune');
    await ask('banking companies', 'Mumbai');
    expect(mockCompanyLandings).toHaveBeenCalledTimes(1);
    expect(mockCurated).toHaveBeenCalledTimes(1);
  });
});

describe('searchVendors', () => {
  it('finds vendors by their own name, in the place asked, contacts hidden', async () => {
    const vendors = await site.searchVendors({ words: 'abc staffing agency', place: 'Pune' });
    expect(mockVendors).toHaveBeenCalledWith({ query: 'abc', location: 'Pune', limit: 5 });
    expect(vendors).toHaveLength(1);
    expect(vendors[0]).toMatchObject({
      slug: 'abc-staffing',
      name: 'ABC Staffing',
      services: ['Permanent staffing'],
      places: ['Pune'],
      verified: true,
      years: 5,
      team: '11-50',
      rating: { average: 4.4, reviews: 9 },
    });
    expect(vendors[0].summary).toContain('[contact hidden]');
    expect(vendors[0].summary).not.toContain('98765');
  });

  it('lists the agencies in a place when asked for agencies', async () => {
    await site.searchVendors({ words: 'recruitment agencies', place: 'Pune' });
    expect(mockVendors).toHaveBeenCalledWith({ location: 'Pune', limit: 5 });
  });

  it('asks nothing while the directory lists no vendor', async () => {
    mockVendorCount.mockResolvedValue(0);
    expect(await site.searchVendors({ words: 'abc staffing', place: null })).toEqual([]);
    expect(mockVendors).not.toHaveBeenCalled();
  });

  it('asks nothing for a question with no name and no place', async () => {
    expect(await site.searchVendors({ words: 'jobs', place: null })).toEqual([]);
    expect(mockVendorCount).not.toHaveBeenCalled();
  });
});
