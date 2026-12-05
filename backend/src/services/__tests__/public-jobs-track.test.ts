/**
 * Which job lists count as a person's search (Kafka `search.performed`),
 * 23 Nov 2026. Every list used to: ~320k a day, 99.98% of them pages our
 * server rendered for crawlers with no words, and each one also kept as a
 * replay copy in KafkaEvent. Now: words typed, or a list a visitor's browser
 * asked for; never a surface (related, homepage, feeds) or our own lookups.
 */
const searchJobs = jest.fn();

jest.mock('../search.service', () => ({
  searchService: {
    searchJobs: (...args: unknown[]) => searchJobs(...args),
    jobPlacesIndexed: jest.fn(async () => false),
  },
}));
jest.mock('../curated.service', () => ({ getBySlug: jest.fn(async () => null) }));
jest.mock('../curated-companies', () => ({ companyIdsWithOpenJobs: jest.fn(async () => []) }));
jest.mock('../../config/prisma', () => ({ prisma: {} }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../recruiter-contact.service', () => ({
  RECRUITER_COMPANY_SELECT: {},
  directHrContactAvailable: jest.fn(),
  hiringTeamFor: jest.fn(),
}));
jest.mock('../public-sanitiser', () => ({
  sanitiseJobForPublic: (job: unknown) => job,
  applyGuestResultCap: (items: unknown[], pagination: unknown) => ({ items, pagination }),
  guestCapExempt: jest.requireActual('../public-sanitiser').guestCapExempt,
}));
jest.mock('../../ingest/surface-scope', () => ({
  INDEXABLE_JOB_WHERE: {},
  jobSurfaceWhere: jest.fn(async () => ({})),
}));
jest.mock('../../ingest/job-page', () => ({
  EXTERNAL_JOB_INCLUDE: {},
  externalJobBlock: jest.fn(),
}));

import { countsAsSearch, searchPublicJobs } from '../public-jobs.service';

beforeEach(() => {
  searchJobs.mockReset();
  searchJobs.mockResolvedValue({ hits: [], total: 0, facets: {} });
});

describe('countsAsSearch', () => {
  it('a page our server rendered without words is not a search', () => {
    expect(countsAsSearch({ serverRender: true })).toBe(false);
    expect(countsAsSearch({ serverRender: true, query: '   ' })).toBe(false);
  });
  it('words typed are a search, rendered by our server or asked by a browser', () => {
    expect(countsAsSearch({ serverRender: true, query: 'python developer' })).toBe(true);
    expect(countsAsSearch({ query: 'cashier' })).toBe(true);
  });
  it("a visitor's browser asking for a list (filters, next page) still counts", () => {
    expect(countsAsSearch({})).toBe(true);
  });
  it('a list shown on a page never counts, words or not', () => {
    expect(countsAsSearch({ surface: 'related' as never })).toBe(false);
    expect(countsAsSearch({ surface: 'homepage' as never, query: 'sales' })).toBe(false);
  });
  it('an explicit answer wins (our own lookups pass false)', () => {
    expect(countsAsSearch({ track: false, query: 'sales' })).toBe(false);
    expect(countsAsSearch({ track: true, serverRender: true })).toBe(true);
  });
});

describe('searchPublicJobs passes it to the search', () => {
  const trackOf = () => (searchJobs.mock.calls[0][2] as { track?: boolean }).track;

  it('a landing page render: not tracked', async () => {
    await searchPublicJobs({ serverRender: true, cities: 'Pune' });
    expect(trackOf()).toBe(false);
  });
  it('a search with words: tracked', async () => {
    await searchPublicJobs({ serverRender: true, query: 'accountant' });
    expect(trackOf()).toBe(true);
  });
  it('our own lookup: not tracked, even with words', async () => {
    await searchPublicJobs({ serverRender: true, query: 'accountant', track: false });
    expect(trackOf()).toBe(false);
  });
});
