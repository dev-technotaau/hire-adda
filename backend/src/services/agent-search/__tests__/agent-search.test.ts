/**
 * The agent search (services/agent-search, 8 Dec 2026): what a signed-out
 * visitor may see and less, every text with its contacts hidden, community
 * posts only while the feed is on and always read afresh, one failing source
 * never taking the others down, and only whole answers kept.
 */
const mockJobs = jest.fn();
const mockCompanies = jest.fn();
const mockLandings = jest.fn();
const mockFeedPage = jest.fn();
const mockSettings = jest.fn();
const mockRedisGet = jest.fn();
const mockRedisSet = jest.fn();
const mockVersions = jest.fn();
const mockListed = jest.fn();
const mockReviewPages = jest.fn();
const mockSitePages = jest.fn();
const mockVendors = jest.fn();

jest.mock('../../public-jobs.service', () => ({
  searchPublicJobs: (input: unknown) => mockJobs(input),
}));
jest.mock('../../public-companies.service', () => ({
  searchPublicCompanies: (input: unknown) => mockCompanies(input),
  companiesWithReviewPages: (slugs: string[]) => mockReviewPages(slugs),
}));
jest.mock('../../landing-catalogue.service', () => ({
  jobPageLandings: (input: unknown) => mockLandings(input),
  landingsAt: (paths: string[]) => mockListed(paths),
}));
// The rest of the site's pages and the vendors: their own tests (site-pages.test.ts)
jest.mock('../site-pages', () => ({
  searchSitePages: (query: unknown) => mockSitePages(query),
  searchVendors: (query: unknown) => mockVendors(query),
}));
jest.mock('../../search.service', () => ({
  jobPlaceFields: (location: string | null) => ({
    placeCities: location ? [location.toLowerCase()] : [],
    placeDistricts: [],
    placeStates: [],
  }),
}));
jest.mock('../../../community/feed', () => ({ feedPage: (f: unknown) => mockFeedPage(f) }));
jest.mock('../../../community/feed-filters', () => ({ feedQuery: { parse: (f: unknown) => f } }));
jest.mock('../../../community/settings', () => ({ getSettings: () => mockSettings() }));
jest.mock('../../../config/redis', () => ({
  redis: {
    get: (key: string) => mockRedisGet(key),
    set: (...args: unknown[]) => mockRedisSet(...args),
  },
}));
jest.mock('../../cache-tags', () => ({
  SEARCH_TAGS: { jobs: 'search:jobs', employers: 'search:employers' },
  tagVersions: (tags: string[]) => mockVersions(tags),
}));
jest.mock('../../places/locate', () => ({
  placesInText: (text: string) => ({
    places: /pune|jaipur/i.test(text) ? [{ id: 'p', level: 'city', name: text }] : [],
    remote: false,
  }),
}));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { warn: jest.fn(), info: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));

import { agentSearch, readAgentQuery, snippetOf, type AgentQuery } from '..';

const PHONE = '98765 43210';

const job = (over: Record<string, unknown> = {}) => ({
  id: 'j1',
  slug: 'python-developer-acme-pune-abc123',
  title: 'Python Developer',
  company: { id: 'c1', companyName: 'Acme' },
  location: 'Pune, Maharashtra',
  additionalLocations: ['Mumbai'],
  workMode: 'HYBRID',
  type: 'FULL_TIME',
  experienceMin: 1,
  experienceMax: 3,
  salaryMin: 400000,
  salaryMax: 600000,
  salaryType: 'ANNUAL',
  currency: 'INR',
  summary: null,
  description: `<p>Build APIs in Python. Call ${PHONE} or write to hr@acme.com to apply.</p>`,
  skillsRequired: ['Python', 'Django'],
  postedAt: '2026-12-05T10:00:00.000Z',
  origin: 'NATIVE',
  _score: 10,
  ...over,
});

const company = (over: Record<string, unknown> = {}) => ({
  id: 'c1',
  slug: 'acme',
  companyName: 'Acme',
  tagline: 'We build things',
  industry: 'Software',
  city: 'Pune',
  state: 'Maharashtra',
  companySize: '51-200',
  isVerified: true,
  averageRating: 4.26,
  totalReviews: 12,
  _score: 3,
  ...over,
});

const post = (over: Record<string, unknown> = {}) => ({
  id: 'p1',
  slug: 'walk-in-for-telecallers-123',
  title: 'Walk-in for telecallers',
  excerpt: `Walk in on Monday. Call ${PHONE}.`,
  place: 'Jaipur',
  closed: false,
  publishedAt: '2026-12-07T09:00:00.000Z',
  requirement: {
    company: 'Brightline',
    companyHidden: false,
    roles: [
      {
        title: 'Telecaller',
        pay: '₹15,000 a month',
        experience: 'Freshers',
        places: ['Jaipur'],
      },
    ],
    walkIn: { from: '2026-12-09', to: '2026-12-10', over: false },
  },
  contacts: [{ name: 'Ravi', phone: PHONE, whatsapp: PHONE, email: 'ravi@brightline.in' }],
  ...over,
});

function question(q: string, extra: Record<string, unknown> = {}): AgentQuery {
  const read = readAgentQuery({ q, ...extra });
  if (!read.ok) throw new Error(read.message);
  return read.query;
}

beforeEach(() => {
  for (const mock of [
    mockJobs,
    mockCompanies,
    mockLandings,
    mockFeedPage,
    mockSettings,
    mockRedisGet,
    mockRedisSet,
    mockVersions,
    mockListed,
    mockReviewPages,
    mockSitePages,
    mockVendors,
  ]) {
    mock.mockReset();
  }
  mockJobs.mockResolvedValue({ items: [job(), job({ slug: 'second-xyz', _score: 5 })] });
  mockCompanies.mockResolvedValue({ items: [company(), company({ slug: null, id: 'c2' })] });
  mockLandings.mockImplementation(async (input: { company?: string }) =>
    input.company
      ? {
          home: null,
          roles: [],
          places: [],
          curatedPlaces: [],
          company: [
            {
              path: `/companies/${input.company}/jobs`,
              kind: 'company',
              company: input.company,
              count: 3,
            },
          ],
        }
      : {
          home: { path: '/jobs/in/pune', kind: 'city', city: 'pune', place: 'city', count: 120 },
          roles: [
            {
              path: '/jobs/python-developer-jobs-in-pune',
              kind: 'role-city',
              role: 'python-developer',
              city: 'pune',
              count: 14,
            },
            { path: '/jobs/in/pune', kind: 'city', city: 'pune', count: 120 },
            // Never from these lists: only from the company's own lookup
            { path: '/companies/other/jobs', kind: 'company', company: 'other', count: 3 },
          ],
          places: [],
          curatedPlaces: [],
          company: [],
        }
  );
  mockListed.mockImplementation(async (paths: string[]) =>
    paths
      .filter((path) => path === '/companies/acme/jobs')
      .map((path) => ({ path, kind: 'company', company: 'acme', count: 3 }))
  );
  mockReviewPages.mockResolvedValue(new Set(['acme']));
  mockSitePages.mockResolvedValue({ pages: [], plans: [], curatedRoles: [], failed: false });
  mockVendors.mockResolvedValue([]);
  mockFeedPage.mockResolvedValue({ posts: [post(), post({ slug: 'old', closed: true })] });
  mockSettings.mockResolvedValue({ page: { on: true } });
  mockVersions.mockResolvedValue('v1.2');
  mockRedisGet.mockResolvedValue(null);
  mockRedisSet.mockResolvedValue('OK');
});

describe('agentSearch', () => {
  it('searches jobs as a guest sees them, licence and search-engine rules applied', async () => {
    await agentSearch(question('python developer in Pune'));
    expect(mockJobs).toHaveBeenCalledTimes(1);
    expect(mockJobs.mock.calls[0][0]).toMatchObject({
      query: 'python developer',
      location: 'Pune',
      surface: 'rssFeeds',
      indexableOnly: true,
      authenticated: false,
      serverRender: false,
      track: false,
      limit: 10,
      agentSearch: true,
    });
  });

  it('asks for as many jobs as the agent wants, up to AGENT_LIMIT_MAX (11 Dec 2026)', async () => {
    await agentSearch(question('python developer', { limit: '50' }));
    expect(mockJobs.mock.calls[0][0]).toMatchObject({ limit: 50, agentSearch: true });
  });

  it('searches the words as typed when nothing is in the place', async () => {
    mockJobs.mockResolvedValueOnce({ items: [] });
    const answer = await agentSearch(question('python developer in Pune'));
    expect(mockJobs).toHaveBeenCalledTimes(2);
    expect(mockJobs.mock.calls[1][0]).toMatchObject({ query: 'python developer in Pune' });
    expect(mockJobs.mock.calls[1][0]).not.toHaveProperty('location');
    expect(answer.placeSearched).toBe(false);
    expect(answer.jobs).toHaveLength(2);
  });

  it('passes on a job’s facts, never its contacts or hidden pay', async () => {
    mockJobs.mockResolvedValue({
      items: [
        job(),
        job({
          slug: 'secret-pay-1',
          salaryDisclosed: false,
          salaryNotDisclosed: true,
          isConfidential: true,
          company: { companyName: 'Hidden Co' },
          origin: 'EXTERNAL',
          sourceLabel: 'via Greenhouse',
          experienceKnown: false,
          _score: 5,
        }),
      ],
    });
    const answer = await agentSearch(question('python developer'));
    const [first, second] = answer.jobs;
    expect(first).toMatchObject({
      slug: 'python-developer-acme-pune-abc123',
      company: 'Acme',
      morePlaces: 1,
      pay: { min: 400000, max: 600000, currency: 'INR', period: 'year' },
      experience: { min: 1, max: 3 },
      source: null,
      engine: 1,
    });
    expect(second).toMatchObject({
      company: null,
      pay: null,
      experience: null,
      source: 'via Greenhouse',
      engine: 0.5,
    });
    const json = JSON.stringify(answer);
    expect(json).not.toContain('98765');
    expect(json).not.toContain('hr@acme.com');
    expect(first.snippet).toContain('[contact hidden]');
  });

  it('lists companies with a page, and their rating only when reviewed', async () => {
    mockCompanies.mockResolvedValue({
      items: [
        company(),
        company({ slug: 'quiet', totalReviews: 0, _score: 1.5 }),
        company({ slug: null }),
      ],
    });
    const answer = await agentSearch(question('acme'));
    expect(answer.companies.map((c) => c.slug)).toEqual(['acme', 'quiet']);
    expect(answer.companies[0]).toMatchObject({
      name: 'Acme',
      location: 'Pune, Maharashtra',
      verified: true,
      rating: { average: 4.3, reviews: 12 },
      engine: 1,
    });
    expect(answer.companies[1]).toMatchObject({ rating: null, engine: 0.5 });
  });

  it('reads community posts only while the feed is on, never their contacts', async () => {
    const on = await agentSearch(question('telecaller in Jaipur'));
    expect(mockFeedPage.mock.calls[0][0]).toMatchObject({ q: 'telecaller', place: 'Jaipur' });
    expect(on.communityOn).toBe(true);
    expect(on.community.map((p) => p.slug)).toEqual(['walk-in-for-telecallers-123']);
    expect(on.community[0]).toMatchObject({
      company: 'Brightline',
      roles: [{ title: 'Telecaller', pay: '₹15,000 a month', places: ['Jaipur'] }],
      walkIn: { from: '2026-12-09', to: '2026-12-10' },
    });
    const json = JSON.stringify(on.community);
    expect(json).not.toContain('98765');
    expect(json).not.toContain('ravi@brightline.in');
    expect(json).not.toContain('contacts');

    mockSettings.mockResolvedValue({ page: { on: false } });
    mockFeedPage.mockClear();
    const off = await agentSearch(question('telecaller'));
    expect(mockFeedPage).not.toHaveBeenCalled();
    expect(off).toMatchObject({ communityOn: false, community: [] });
  });

  it('keeps a hidden company name hidden', async () => {
    mockFeedPage.mockResolvedValue({
      posts: [post({ requirement: { ...post().requirement, company: null, companyHidden: true } })],
    });
    const answer = await agentSearch(question('telecaller'));
    expect(answer.community[0].company).toBeNull();
  });

  it('lists landing pages once each, and a company’s own pages only for a company found', async () => {
    const answer = await agentSearch(question('python developer in Pune'));
    expect(mockLandings.mock.calls[0][0]).toMatchObject({ title: 'python developer' });
    expect(answer.landings.map((l) => l.path)).toEqual([
      '/jobs/in/pune',
      '/jobs/python-developer-jobs-in-pune',
      '/companies/acme/jobs',
    ]);
    // Named as the company search names it, for the page's heading
    expect(answer.landings[2]).toMatchObject({ kind: 'company', company: 'acme', name: 'Acme' });
    expect(mockLandings).toHaveBeenCalledWith(expect.objectContaining({ company: 'acme' }));
  });

  it('says which of a company’s pages are listed: its jobs page, and its reviews by the sitemap’s rule', async () => {
    mockCompanies.mockResolvedValue({
      items: [company(), company({ slug: 'quiet', companyName: 'Quiet', _score: 1 })],
    });
    const answer = await agentSearch(question('acme'));
    expect(mockListed).toHaveBeenCalledWith(['/companies/acme/jobs', '/companies/quiet/jobs']);
    expect(mockReviewPages).toHaveBeenCalledWith(['acme', 'quiet']);
    expect(answer.companies.map((c) => [c.slug, c.jobsPage, c.reviewPages])).toEqual([
      ['acme', true, true],
      ['quiet', false, false],
    ]);
  });

  it('offers neither page when it can’t tell, and still answers with the company', async () => {
    mockListed.mockRejectedValue(new Error('catalogue down'));
    mockReviewPages.mockRejectedValue(new Error('db down'));
    const answer = await agentSearch(question('acme'));
    expect(answer.companies[0]).toMatchObject({
      slug: 'acme',
      jobsPage: false,
      reviewPages: false,
    });
    expect(answer.unavailable).toEqual([]);
  });

  it('passes on the rest of the site’s pages, the plans and the vendors', async () => {
    const pages = [{ kind: 'companies-in', place: 'Pune', count: 40 }];
    const plans = [
      {
        slug: 'employer-premium',
        name: 'Employer Premium',
        summary: null,
        category: 'EMPLOYER_JOB_POST',
        price: { amount: 4999, currency: 'INR', cycle: 'ONE_TIME', days: 30 },
        trialDays: 0,
      },
    ];
    mockSitePages.mockResolvedValue({ pages, plans, curatedRoles: ['it'], failed: false });
    mockVendors.mockResolvedValue([{ slug: 'abc-staffing', name: 'ABC Staffing' }]);
    const answer = await agentSearch(question('it companies in Pune'));
    expect(answer.pages).toEqual(pages);
    expect(answer.plans).toEqual(plans);
    expect(answer.vendors).toEqual([{ slug: 'abc-staffing', name: 'ABC Staffing' }]);
    // The curated job pages' roles reach the catalogue's role-in-place pages
    expect(mockLandings.mock.calls[0][0]).toMatchObject({ curatedRoles: ['it'] });
  });

  it('says so when a page list couldn’t be read, and keeps nothing', async () => {
    mockSitePages.mockResolvedValue({ pages: [], plans: [], curatedRoles: [], failed: true });
    const answer = await agentSearch(question('it companies in Pune'));
    expect(answer.unavailable).toEqual(['landings']);
    expect(mockRedisSet).not.toHaveBeenCalled();
  });

  it('names the companies when the vendors can’t be searched', async () => {
    mockVendors.mockRejectedValue(new Error('db down'));
    const answer = await agentSearch(question('acme'));
    expect(answer.unavailable).toEqual(['companies']);
    expect(answer.companies.map((c) => c.slug)).toEqual(['acme']);
  });

  it('looks up companies for their pages when only pages are asked for, and lists none', async () => {
    const answer = await agentSearch(question('acme', { sources: 'landings' }));
    expect(mockCompanies).toHaveBeenCalledTimes(1);
    expect(mockVendors).not.toHaveBeenCalled();
    expect(answer.companies).toEqual([]);
    expect(answer.landings.map((l) => l.path)).toContain('/companies/acme/jobs');
  });

  it('answers from the sources that worked when one fails, and keeps nothing', async () => {
    mockCompanies.mockRejectedValue(new Error('index down'));
    const answer = await agentSearch(question('python developer'));
    expect(answer.unavailable).toEqual(['companies']);
    expect(answer.jobs).toHaveLength(2);
    expect(answer.companies).toEqual([]);
    expect(mockRedisSet).not.toHaveBeenCalled();
  });

  it('names a failed community search, and the rest still answers', async () => {
    mockFeedPage.mockRejectedValue(new Error('db down'));
    const answer = await agentSearch(question('python developer'));
    expect(answer.unavailable).toEqual(['community']);
    expect(answer.jobs).toHaveLength(2);
  });

  it('keeps a whole answer, and answers from it with the community read afresh', async () => {
    const first = await agentSearch(question('python developer'));
    expect(first.cached).toBe(false);
    expect(mockRedisSet).toHaveBeenCalledTimes(1);
    const [key, value, ex, seconds] = mockRedisSet.mock.calls[0];
    // v2 since the answer gained vendors, the site's pages and plans (8 Dec 2026)
    expect(key).toMatch(/^cache:agent-search:v2:[0-9a-f]{64}:v1\.2$/);
    expect(ex).toBe('EX');
    expect(seconds).toBe(120);
    expect(JSON.parse(value)).not.toHaveProperty('community');

    mockRedisGet.mockResolvedValue(value);
    mockJobs.mockClear();
    mockFeedPage.mockClear();
    const second = await agentSearch(question('Python   Developer'));
    expect(second.cached).toBe(true);
    expect(mockJobs).not.toHaveBeenCalled();
    expect(mockFeedPage).toHaveBeenCalledTimes(1);
    expect(second.jobs).toEqual(first.jobs);
  });

  it('keeps nothing when the cache versions can’t be read', async () => {
    mockVersions.mockResolvedValue(null);
    await agentSearch(question('python developer'));
    expect(mockRedisGet).not.toHaveBeenCalled();
    expect(mockRedisSet).not.toHaveBeenCalled();
  });

  it('searches only the sources asked for', async () => {
    const answer = await agentSearch(question('python developer', { sources: 'jobs' }));
    expect(mockCompanies).not.toHaveBeenCalled();
    expect(mockLandings).not.toHaveBeenCalled();
    expect(mockFeedPage).not.toHaveBeenCalled();
    expect(mockSitePages).not.toHaveBeenCalled();
    expect(mockVendors).not.toHaveBeenCalled();
    expect(answer.jobs).toHaveLength(2);
  });

  it('searches and keeps nothing for a question only to be counted ("none")', async () => {
    const answer = await agentSearch(question('how do I reset my password', { sources: 'none' }));
    for (const source of [
      mockJobs,
      mockCompanies,
      mockLandings,
      mockFeedPage,
      mockSettings,
      mockSitePages,
      mockVendors,
      mockListed,
      mockReviewPages,
    ]) {
      expect(source).not.toHaveBeenCalled();
    }
    expect(mockVersions).not.toHaveBeenCalled();
    expect(mockRedisGet).not.toHaveBeenCalled();
    expect(mockRedisSet).not.toHaveBeenCalled();
    expect(answer).toMatchObject({
      jobs: [],
      companies: [],
      vendors: [],
      community: [],
      landings: [],
      pages: [],
      plans: [],
      unavailable: [],
      cached: false,
    });
    expect(answer.query.sources).toEqual([]);
    expect(answer.query.q).toBe('how do I reset my password');
  });
});

describe('snippetOf', () => {
  it('keeps a short text whole', () => {
    expect(snippetOf('Build APIs in Python.', 'python')).toBe('Build APIs in Python.');
  });

  it('shows the part around the first word asked for', () => {
    const text = `${'Lorem ipsum dolor sit amet. '.repeat(20)}You will write Django services. ${'More text here. '.repeat(20)}`;
    const snippet = snippetOf(text, 'django developer');
    expect(snippet.startsWith('…')).toBe(true);
    expect(snippet.endsWith('…')).toBe(true);
    expect(snippet).toContain('Django');
    expect(snippet.length).toBeLessThanOrEqual(322);
  });

  it('masks the whole text before cutting it, so no number is half shown', () => {
    const text = `${'x '.repeat(150)}call ${PHONE} now ${'y '.repeat(150)}`;
    const snippet = snippetOf(text, 'call');
    expect(snippet).not.toMatch(/\d{3}/);
  });
});
