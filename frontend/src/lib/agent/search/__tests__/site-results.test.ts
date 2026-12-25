/** @jest-environment node */
/**
 * The rest of the site in the agent search's answers (lib/agent/search/
 * results.ts, 8 Dec 2026): every page the API names is addressed as the
 * sitemap addresses it and left out by the sitemap's thin-page rule; a
 * company's own pages, recruitment agencies and plans come with their facts.
 */
import {
  rankResults,
  sitePageResult,
  type ApiAnswer,
  type ApiCompany,
  type ApiPlan,
  type ApiSitePage,
  type ApiVendor,
} from '../results';
import { terms } from '../rank';

const ORIGIN = 'https://hireadda.in';

const api = (over: Partial<ApiAnswer> = {}): ApiAnswer => ({
  query: { q: 'q', words: 'q', place: null },
  placeSearched: false,
  corrected: null,
  jobs: [],
  companies: [],
  community: [],
  landings: [],
  vendors: [],
  pages: [],
  plans: [],
  communityOn: false,
  unavailable: [],
  ...over,
});

const company = (over: Partial<ApiCompany> = {}): ApiCompany => ({
  slug: 'acme',
  name: 'Acme',
  tagline: 'We build things',
  industry: 'Software',
  location: 'Pune, Maharashtra',
  size: '51-200',
  verified: true,
  rating: { average: 4.3, reviews: 12 },
  jobsPage: true,
  reviewPages: true,
  engine: 1,
  ...over,
});

const page = (p: ApiSitePage, question = 'anything') => sitePageResult(p, terms(question), ORIGIN);

describe('sitePageResult: addressed and titled as the sitemap and the pages have them', () => {
  it('company pages by place, industry, and industry in a place', () => {
    expect(page({ kind: 'companies-in', place: 'Bengaluru, Karnataka', count: 9 })).toMatchObject({
      kind: 'directory',
      url: `${ORIGIN}/companies/in/bengaluru-karnataka`,
      title: 'Companies in Bengaluru, Karnataka',
    });
    expect(page({ kind: 'companies-industry', industry: 'Oil & Energy', count: 4 })).toMatchObject({
      url: `${ORIGIN}/companies/industry/oil-and-energy`,
      title: 'Oil & Energy Industry Companies',
    });
    expect(
      page({ kind: 'companies-industry-in', industry: 'IT Services', place: 'Pune', count: 12 }),
    ).toMatchObject({
      url: `${ORIGIN}/companies/industry/it-services/in/pune`,
      title: 'IT Services Companies in Pune',
    });
  });

  it('curated job and company pages, alone and in a place', () => {
    expect(
      page({
        kind: 'curated',
        slug: 'it-jobs',
        type: 'JOB_CATEGORY',
        title: 'IT Jobs',
        count: 42,
        total: 40000,
      }),
    ).toMatchObject({ kind: 'landing', url: `${ORIGIN}/jobs/category/it`, title: 'IT Jobs' });
    expect(
      page({
        kind: 'curated',
        slug: 'companies-startups',
        type: 'COMPANY_CATEGORY',
        title: 'Startup Companies',
        count: 3,
        total: 700,
      }),
    ).toMatchObject({ kind: 'directory', url: `${ORIGIN}/companies/category/startups` });
    expect(
      page({
        kind: 'curated-in',
        slug: 'companies-startups',
        type: 'COMPANY_CATEGORY',
        place: 'Pune',
        count: 6,
      }),
    ).toMatchObject({
      url: `${ORIGIN}/companies/category/startups/in/pune`,
      title: 'Startups Companies in Pune',
    });
    expect(
      page({
        kind: 'curated-in',
        slug: 'top-mncs',
        type: 'COMPANY_COLLECTION',
        place: 'Pune',
        count: 6,
      }),
    ).toMatchObject({ url: `${ORIGIN}/companies/collection/top-mncs/in/pune` });
  });

  it('agency place pages, and the pages people searched', () => {
    expect(page({ kind: 'vendors-in', place: 'Pune District', count: 3 })).toMatchObject({
      kind: 'directory',
      url: `${ORIGIN}/vendors/in/pune-district`,
      title: 'Recruitment Agencies in Pune District',
    });
    expect(
      page({
        kind: 'popular',
        path: '/jobs/aws-data-engineer-jobs-in-pune',
        count: 4,
        total: 40000,
      }),
    ).toMatchObject({ kind: 'landing', url: `${ORIGIN}/jobs/aws-data-engineer-jobs-in-pune` });
  });

  it('leaves out what the sitemap leaves out: thin pages, and names with no address', () => {
    expect(page({ kind: 'companies-in', place: 'Pune', count: 0 })).toBeNull();
    // A thin curated page, and one listing nearly every job (the main list under another name)
    const curated = (count: number | null) =>
      page({
        kind: 'curated',
        slug: 'it-jobs',
        type: 'JOB_CATEGORY',
        title: 'IT Jobs',
        count,
        total: 40000,
      });
    expect(curated(0)).toBeNull();
    expect(curated(39000)).toBeNull();
    // A count that couldn't be read never takes a page out
    expect(curated(null)).not.toBeNull();
    // A vendor place page whose name its page couldn't read back
    expect(page({ kind: 'vendors-in', place: 'Bhubaneswar, Odisha', count: 2 })).toBeNull();
    expect(page({ kind: 'companies-in', place: '&', count: 5 })).toBeNull();
    expect(
      page({ kind: 'curated', slug: 'x', type: 'NOT_A_TYPE', title: 'X', count: 5, total: 9 }),
    ).toBeNull();
    expect(page({ kind: 'popular', path: '/jobs/pune-jobs', count: 0, total: 40000 })).toBeNull();
    expect(
      page({ kind: 'popular', path: '/jobs/pune-jobs', count: null, total: null }),
    ).not.toBeNull();
  });
});

describe('a company’s own pages', () => {
  it('offers its jobs page and reviews pages as listed, and names them in its facts', () => {
    const results = rankResults({
      question: 'acme reviews',
      api: api({ companies: [company()] }),
      types: ['companies'],
      limit: 10,
      origin: ORIGIN,
    });
    const urls = results.map((r) => r.url);
    expect(urls[0]).toBe(`${ORIGIN}/companies/acme/reviews`);
    expect(urls).toEqual(
      expect.arrayContaining([
        `${ORIGIN}/companies/acme`,
        `${ORIGIN}/companies/acme/jobs`,
        `${ORIGIN}/companies/acme/reviews/write`,
      ]),
    );
    const profile = results.find((r) => r.kind === 'company');
    expect(profile?.facts).toEqual(
      expect.arrayContaining([
        ['Open jobs', `${ORIGIN}/companies/acme/jobs`],
        ['Reviews', `${ORIGIN}/companies/acme/reviews`],
      ]),
    );
  });

  it('offers no page that isn’t listed, and no open jobs link for a company without any', () => {
    const results = rankResults({
      question: 'acme',
      api: api({ companies: [company({ jobsPage: false, reviewPages: false })] }),
      types: ['companies'],
      limit: 10,
      origin: ORIGIN,
    });
    expect(results.map((r) => r.url)).toEqual([`${ORIGIN}/companies/acme`]);
    expect(results[0].facts.some(([label]) => label === 'Open jobs' || label === 'Reviews')).toBe(
      false,
    );
  });

  it('titles a company’s job pages as the pages do', () => {
    const results = rankResults({
      question: 'acme jobs in pune',
      api: api({
        landings: [
          {
            path: '/companies/acme/jobs/in/pune',
            kind: 'company',
            company: 'acme',
            name: 'Acme',
            city: 'pune',
            count: 3,
          },
        ],
      }),
      types: ['pages'],
      limit: 10,
      origin: ORIGIN,
    });
    expect(results[0]).toMatchObject({
      kind: 'landing',
      title: 'Acme Jobs in Pune',
      url: `${ORIGIN}/companies/acme/jobs/in/pune`,
    });
  });
});

describe('recruitment agencies and plans', () => {
  const vendor: ApiVendor = {
    slug: 'abc-staffing',
    name: 'ABC Staffing',
    summary: 'Staff for IT firms.',
    services: ['Permanent staffing'],
    industries: ['IT'],
    places: ['Pune'],
    verified: true,
    years: 5,
    team: '11-50',
    rating: { average: 4.4, reviews: 9 },
    engine: 1,
  };

  it('answers with an agency and its facts', () => {
    const [first] = rankResults({
      question: 'abc staffing',
      api: api({ vendors: [vendor] }),
      types: ['companies'],
      limit: 5,
      origin: ORIGIN,
    });
    expect(first).toMatchObject({
      kind: 'vendor',
      title: 'ABC Staffing',
      url: `${ORIGIN}/vendors/abc-staffing`,
    });
    expect(first.facts).toEqual([
      ['Services', 'Permanent staffing'],
      ['Industries', 'IT'],
      ['Places', 'Pune'],
      ['In business', '5 years'],
      ['Team', '11-50'],
      ['Verified', 'Yes'],
      ['Rating', '4.4 out of 5 from 9 reviews'],
    ]);
  });

  const plan = (over: Partial<ApiPlan> = {}): ApiPlan => ({
    slug: 'employer-premium',
    name: 'Employer Premium',
    summary: 'Post 5 jobs for 30 days',
    category: 'EMPLOYER_JOB_POST',
    price: { amount: 4999, currency: 'INR', cycle: 'ONE_TIME' },
    trialDays: 0,
    ...over,
  });

  it('answers a price question with the plan, its price and who it’s for', () => {
    const results = rankResults({
      question: 'employer premium price',
      api: api({
        plans: [
          plan(),
          plan({
            slug: 'vendor-connect',
            name: 'Vendor Connect',
            category: 'VENDOR_CONNECT',
            price: null,
          }),
        ],
      }),
      types: ['pages'],
      limit: 5,
      origin: ORIGIN,
    });
    expect(results[0]).toMatchObject({
      kind: 'plan',
      title: 'Employer Premium',
      url: `${ORIGIN}/pricing/employer-premium`,
    });
    expect(results[0].facts).toEqual([
      ['For', 'Employers posting jobs'],
      ['Price', '₹4,999'],
      ['Billed', 'Once'],
    ]);
    // A plan that matches only "price" isn't worth offering
    expect(results.some((r) => r.url.endsWith('/pricing/vendor-connect'))).toBe(false);
  });

  it('says how a plan is paid: once for its days, or renewing every so many days', () => {
    const billed = (price: ApiPlan['price']) =>
      rankResults({
        question: 'employer premium price',
        api: api({ plans: [plan({ price })] }),
        types: ['pages'],
        limit: 5,
        origin: ORIGIN,
      })[0].facts.find(([label]) => label === 'Billed')?.[1];
    expect(billed({ amount: 199, currency: 'INR', cycle: 'ONE_TIME', days: 30 })).toBe(
      'Once, for 30 days',
    );
    // Vendor Connect: a custom cycle of 15 days, which read "As agreed" until 9 Dec 2026
    expect(billed({ amount: 499, currency: 'INR', cycle: 'CUSTOM', days: 15 })).toBe(
      'Every 15 days, renewing automatically',
    );
    // An older API, without the days
    expect(billed({ amount: 499, currency: 'INR', cycle: 'CUSTOM' })).toBe('As agreed');
    expect(billed({ amount: 499, currency: 'INR', cycle: 'MONTHLY', days: 30 })).toBe(
      'Every month',
    );
  });

  it('gives a plan’s longer options, each with its price and what it saves', () => {
    const [premium] = rankResults({
      question: 'candidate premium price',
      api: api({
        plans: [
          plan({
            slug: 'candidate-premium',
            name: 'Candidate Premium',
            category: 'CANDIDATE_PREMIUM',
            price: { amount: 199, currency: 'INR', cycle: 'ONE_TIME', days: 30 },
            longerOptions: [{ months: 3, days: 90, amount: 499 }],
          }),
        ],
      }),
      types: ['pages'],
      limit: 5,
      origin: ORIGIN,
    });
    expect(premium.facts).toContainEqual([
      'For 3 months',
      '₹499 for 90 days, 16% less than month by month, with 3 times the credits',
    ]);
  });

  it('says when a plan is priced on request', () => {
    const [first] = rankResults({
      question: 'vendor connect price',
      api: api({
        plans: [
          plan({
            slug: 'vendor-connect',
            name: 'Vendor Connect',
            category: 'VENDOR_CONNECT',
            price: null,
          }),
        ],
      }),
      types: ['pages'],
      limit: 5,
      origin: ORIGIN,
    });
    expect(first).toMatchObject({ kind: 'plan', url: `${ORIGIN}/pricing/vendor-connect` });
    expect(first.facts).toEqual([
      ['For', 'Recruitment agencies'],
      ['Price', 'On request'],
    ]);
  });

  it('says free and a trial as they are', () => {
    const [first] = rankResults({
      question: 'employer free plan',
      api: api({
        plans: [
          plan({
            slug: 'employer-free',
            name: 'Employer Free',
            price: { amount: 0, currency: 'INR', cycle: 'MONTHLY' },
            trialDays: 7,
          }),
        ],
      }),
      types: ['pages'],
      limit: 5,
      origin: ORIGIN,
    });
    expect(first.facts).toEqual([
      ['For', 'Employers posting jobs'],
      ['Price', 'Free'],
      ['Billed', 'Every month'],
      ['Free trial', '7 days'],
    ]);
  });
});

describe('rankResults with the whole site', () => {
  it('answers a companies question with the directory pages, best first', () => {
    const results = rankResults({
      question: 'it services companies in pune',
      api: api({
        pages: [
          { kind: 'companies-in', place: 'Pune', count: 40 },
          { kind: 'companies-industry', industry: 'IT Services', count: 120 },
          { kind: 'companies-industry-in', industry: 'IT Services', place: 'Pune', count: 12 },
        ],
      }),
      types: ['pages'],
      limit: 10,
      origin: ORIGIN,
    });
    expect(results[0].url).toBe(`${ORIGIN}/companies/industry/it-services/in/pune`);
    expect(results.filter((r) => r.kind === 'directory')).toHaveLength(3);
  });

  it('reads an API from before 8 Dec 2026, without the site’s pages, plans or agencies', () => {
    const old = api();
    delete old.pages;
    delete old.plans;
    delete old.vendors;
    expect(() =>
      rankResults({
        question: 'pricing',
        api: old,
        types: ['pages', 'companies'],
        limit: 5,
        origin: ORIGIN,
      }),
    ).not.toThrow();
  });
});
