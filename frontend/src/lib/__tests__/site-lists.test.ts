/**
 * The company and vendor pages as links (lib/site-lists.ts, 5 Dec 2026): the
 * sitemap's feeds read for /site-map, the "Browse" blocks, the company
 * landings' neighbours and a company profile's links.
 */
jest.mock('next/navigation', () => ({ unstable_rethrow: jest.fn() }));
jest.mock('@/services/curated.service', () => ({
  fetchCuratedMenu: jest.fn(),
}));
jest.mock('@/lib/job-landings', () => ({
  fetchLandingFeed: jest.fn(),
  landingLabel: (path: string) => `label of ${path}`,
}));

import { fetchLandingFeed } from '@/lib/job-landings';
import { fetchCuratedMenu } from '@/services/curated.service';
import {
  companyLandingNeighbours,
  companyPageLinks,
  fetchBrowseCompanyGroups,
  fetchBrowseJobGroups,
  fetchCompanyLandingLinks,
  fetchVendorPlaceLinks,
  vendorPlaceSlug,
  type CompanyLandingLinks,
} from '../site-lists';

const feed = fetchLandingFeed as jest.MockedFunction<typeof fetchLandingFeed>;
const menu = fetchCuratedMenu as jest.MockedFunction<typeof fetchCuratedMenu>;
const row = (type: string, slug: string, label: string) =>
  ({ id: slug, slug, type, label }) as unknown as Awaited<
    ReturnType<typeof fetchCuratedMenu>
  >['JOB_CATEGORY'][number];

function answer(data: unknown) {
  return Promise.resolve({ ok: true, json: async () => ({ data }) } as Response);
}

const realFetch = global.fetch;
function fakeFetch(impl: () => Promise<Response>) {
  global.fetch = jest.fn(impl) as unknown as typeof fetch;
}

afterEach(() => {
  global.fetch = realFetch;
  feed.mockReset();
  menu.mockReset();
});

describe('reading the feeds', () => {
  it('lists the company landings worth indexing, biggest first, with what each is about', async () => {
    fakeFetch(() =>
      answer({
        cities: [
          { name: 'Pune', count: 12 },
          { name: 'Thane', count: 40 },
          { name: 'Nowhere', count: 0 },
        ],
        industries: [{ name: 'Oil & Energy', count: 9 }],
        industryPlaces: [{ industry: 'IT Services', place: 'Pune', count: 7 }],
        listingPlaces: [
          { slug: 'companies-banking', type: 'COMPANY_CATEGORY', place: 'Pune', count: 5 },
        ],
      }),
    );
    const links = await fetchCompanyLandingLinks();
    expect(links?.places.map((l) => l.href)).toEqual(['/companies/in/thane', '/companies/in/pune']);
    expect(links?.places[0]).toMatchObject({ label: 'Companies in Thane', place: 'Thane' });
    expect(links?.industries[0]).toMatchObject({
      href: '/companies/industry/oil-and-energy',
      label: 'Oil & Energy Companies',
      industry: 'Oil & Energy',
    });
    expect(links?.industryPlaces[0]).toMatchObject({
      href: '/companies/industry/it-services/in/pune',
      industry: 'IT Services',
      place: 'Pune',
    });
    expect(links?.listingPlaces[0]).toMatchObject({
      href: '/companies/category/banking/in/pune',
      label: 'Banking Companies in Pune',
    });
  });

  it('is nothing at all when the feed can’t be read', async () => {
    fakeFetch(() => Promise.reject(new Error('down')));
    await expect(fetchCompanyLandingLinks()).resolves.toBeNull();
    await expect(fetchVendorPlaceLinks()).resolves.toBeNull();
  });

  it('links each vendor place by an address its page reads back', async () => {
    fakeFetch(() =>
      answer({
        places: [
          { name: 'Pune', count: 3 },
          { name: 'Navi Mumbai', count: 5 },
        ],
      }),
    );
    expect(await fetchVendorPlaceLinks()).toEqual([
      {
        href: '/vendors/in/navi-mumbai',
        label: 'Recruitment Agencies in Navi Mumbai',
        count: 5,
        place: 'Navi Mumbai',
      },
      { href: '/vendors/in/pune', label: 'Recruitment Agencies in Pune', count: 3, place: 'Pune' },
    ]);
    expect(vendorPlaceSlug('Bhubaneswar, Odisha')).toBeNull();
  });

  it('browses jobs by category and type too, in their own order (5 Dec 2026)', async () => {
    feed.mockImplementation(async ({ kinds }) =>
      kinds[0] === 'city'
        ? { landings: [{ path: '/jobs/in/pune', kind: 'city', city: 'pune', count: 9 }], total: 1 }
        : kinds[0] === 'role'
          ? {
              landings: [{ path: '/jobs/banker-jobs', kind: 'role', role: 'banker', count: 4 }],
              total: 1,
            }
          : null,
    );
    menu.mockResolvedValue({
      JOB_CATEGORY: [row('JOB_CATEGORY', 'it-jobs', 'IT Jobs')],
      JOB_DEMAND: [row('JOB_DEMAND', 'remote-jobs', 'Remote Jobs')],
    } as unknown as Awaited<ReturnType<typeof fetchCuratedMenu>>);
    const groups = await fetchBrowseJobGroups({ cities: 24, categories: 24, roles: 24, types: 12 });
    expect(groups.map((g) => g.heading)).toEqual([
      'Jobs by city',
      'Jobs by category',
      'Jobs by role',
      'Jobs by type',
    ]);
    expect(groups[1].links).toEqual([{ href: '/jobs/category/it', label: 'IT Jobs' }]);
    expect(groups[3].links).toEqual([{ href: '/jobs/remote-jobs', label: 'Remote Jobs' }]);
  });

  it('browses companies by category and collection too', async () => {
    fakeFetch(() => Promise.reject(new Error('down')));
    menu.mockResolvedValue({
      COMPANY_CATEGORY: [row('COMPANY_CATEGORY', 'companies-banking', 'Banking')],
      COMPANY_COLLECTION: [row('COMPANY_COLLECTION', 'hiring-now', 'Hiring Now')],
    } as unknown as Awaited<ReturnType<typeof fetchCuratedMenu>>);
    expect(
      await fetchBrowseCompanyGroups({
        places: 24,
        industries: 24,
        categories: 12,
        collections: 12,
      }),
    ).toEqual([
      {
        heading: 'Companies by category',
        links: [{ href: '/companies/category/banking', label: 'Banking' }],
      },
      {
        heading: 'Company collections',
        links: [{ href: '/companies/collection/hiring-now', label: 'Hiring Now' }],
      },
    ]);
  });

  it('browses jobs by the sorts asked for, leaving out the ones not read', async () => {
    feed.mockImplementation(async ({ kinds }) =>
      kinds[0] === 'city'
        ? { landings: [{ path: '/jobs/in/pune', kind: 'city', city: 'pune', count: 9 }], total: 1 }
        : null,
    );
    expect(await fetchBrowseJobGroups({ cities: 24, roles: 24 })).toEqual([
      {
        heading: 'Jobs by city',
        links: [{ href: '/jobs/in/pune', label: 'label of /jobs/in/pune' }],
      },
    ]);
    expect(feed).toHaveBeenCalledTimes(2);
  });
});

const landings: CompanyLandingLinks = {
  places: [
    { href: '/companies/in/pune', label: 'Companies in Pune', place: 'Pune', count: 50 },
    { href: '/companies/in/thane', label: 'Companies in Thane', place: 'Thane', count: 20 },
  ],
  industries: [
    {
      href: '/companies/industry/it-services',
      label: 'IT Services Companies',
      industry: 'IT Services',
      count: 30,
    },
    { href: '/companies/industry/banking', label: 'Banking Companies', industry: 'Banking' },
  ],
  industryPlaces: [
    {
      href: '/companies/industry/it-services/in/pune',
      label: 'IT Services Companies in Pune',
      industry: 'IT Services',
      place: 'Pune',
    },
    {
      href: '/companies/industry/it-services/in/thane',
      label: 'IT Services Companies in Thane',
      industry: 'IT Services',
      place: 'Thane',
    },
    {
      href: '/companies/industry/banking/in/pune',
      label: 'Banking Companies in Pune',
      industry: 'Banking',
      place: 'Pune',
    },
  ],
  listingPlaces: [
    {
      href: '/companies/category/mnc/in/pune',
      label: 'MNC Companies in Pune',
      place: 'Pune',
    },
  ],
};

const hrefs = (groups: ReturnType<typeof companyLandingNeighbours>) =>
  Object.fromEntries(groups.map((g) => [g.heading, g.links.map((l) => l.href)]));

describe('a company landing’s neighbours', () => {
  it('links a place’s industries, its categories and the other places', () => {
    expect(
      hrefs(companyLandingNeighbours('/companies/in/pune', landings, { place: 'Pune' })),
    ).toEqual({
      'Industries in Pune': [
        '/companies/industry/it-services/in/pune',
        '/companies/industry/banking/in/pune',
      ],
      'Categories and collections in Pune': ['/companies/category/mnc/in/pune'],
      'Companies in other places': ['/companies/in/thane'],
    });
  });

  it('links an industry’s places and the other industries', () => {
    expect(
      hrefs(
        companyLandingNeighbours('/companies/industry/it-services', landings, {
          kind: 'IT Services companies',
        }),
      ),
    ).toEqual({
      'IT Services companies by place': [
        '/companies/industry/it-services/in/pune',
        '/companies/industry/it-services/in/thane',
      ],
      'Other industries': ['/companies/industry/banking'],
    });
  });

  it('links an industry in a place to it elsewhere, others there, and the pages above it', () => {
    expect(
      hrefs(
        companyLandingNeighbours('/companies/industry/it-services/in/pune', landings, {
          kind: 'IT Services companies',
          place: 'Pune',
        }),
      ),
    ).toEqual({
      'IT Services companies in other places': ['/companies/industry/it-services/in/thane'],
      'More companies in Pune': [
        '/companies/in/pune',
        '/companies/industry/banking/in/pune',
        '/companies/category/mnc/in/pune',
      ],
      'Also browse': ['/companies/in/pune', '/companies/industry/it-services'],
    });
  });

  it('is nothing for an address that isn’t a company landing', () => {
    expect(companyLandingNeighbours('/companies/acme', landings, {})).toEqual([]);
  });
});

describe('a company profile’s links', () => {
  it('names its industry’s and place’s pages, its jobs and more of its industry', () => {
    const links = companyPageLinks({
      slug: 'acme',
      name: 'Acme',
      industry: 'IT services',
      city: 'pune',
      state: 'Maharashtra',
      openJobs: 3,
      landings,
      sameIndustry: [
        { slug: 'acme', companyName: 'Acme' },
        { slug: 'globex', companyName: 'Globex' },
        { slug: null, companyName: 'No page' },
      ],
    });
    expect(links.industryHref).toBe('/companies/industry/it-services');
    expect(links.placeHref).toBe('/companies/in/pune');
    expect(links.groups).toEqual([
      {
        heading: 'More IT services companies',
        links: [{ href: '/companies/globex', label: 'Globex' }],
      },
      {
        heading: 'Browse more',
        links: [
          { href: '/companies/acme/jobs', label: 'Acme Jobs' },
          {
            href: '/companies/industry/it-services/in/pune',
            label: 'IT Services Companies in Pune',
          },
          { href: '/companies/industry/it-services', label: 'IT Services Companies' },
          { href: '/companies/in/pune', label: 'Companies in Pune' },
        ],
      },
    ]);
  });

  it('links nothing it can’t name, and no jobs page without jobs', () => {
    const links = companyPageLinks({
      slug: 'acme',
      name: 'Acme',
      industry: 'Mining',
      city: 'Nagpur',
      openJobs: 0,
      landings: null,
      sameIndustry: [],
    });
    expect(links).toEqual({ industryHref: null, placeHref: null, groups: [] });
  });
});
