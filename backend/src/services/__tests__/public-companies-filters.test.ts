const searchCompanies = jest.fn();
const companyIdsWithOpenJobs = jest.fn();
const findMany = jest.fn();
const count = jest.fn();

jest.mock('../search.service', () => ({
  searchService: { searchCompanies: (...args: unknown[]) => searchCompanies(...args) },
}));
jest.mock('../curated.service', () => ({ getBySlug: jest.fn(async () => null) }));
jest.mock('../curated-companies', () => ({
  companyIdsForPreset: jest.fn(async () => []),
  companyIdsWithOpenJobs: (...args: unknown[]) => companyIdsWithOpenJobs(...args),
  openJobCounts: jest.fn(async () => new Map()),
}));
jest.mock('../../config/prisma', () => ({
  prisma: {
    companyProfile: {
      findMany: (...args: unknown[]) => findMany(...args),
      count: (...args: unknown[]) => count(...args),
    },
  },
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { warn: jest.fn(), info: jest.fn(), error: jest.fn() },
}));
jest.mock('../public-sanitiser', () => ({
  sanitiseCompanyForPublic: (company: unknown) => company,
  sanitiseJobForPublic: (job: unknown) => job,
  applyGuestResultCap: (items: unknown[], pagination: unknown) => ({ items, pagination }),
  guestCapExempt: jest.requireActual('../public-sanitiser').guestCapExempt,
}));
jest.mock('../../ingest/surface-scope', () => ({ jobSurfaceWhere: jest.fn(async () => ({})) }));
jest.mock('../../ingest/job-page', () => ({
  EXTERNAL_JOB_INCLUDE: {},
  externalJobBlock: jest.fn(),
}));

import { searchPublicCompanies, type PublicCompanySearchInput } from '../public-companies.service';

async function filtersFor(input: PublicCompanySearchInput) {
  searchCompanies.mockClear();
  await searchPublicCompanies(input);
  return searchCompanies.mock.calls[0][1] as Record<string, unknown>;
}

beforeEach(() => {
  jest.clearAllMocks();
  searchCompanies.mockResolvedValue({ hits: [], total: 0 });
  companyIdsWithOpenJobs.mockResolvedValue(['c1', 'c2']);
  findMany.mockResolvedValue([]);
  count.mockResolvedValue(0);
});

describe('the /companies sidebar filters', () => {
  it('searches by Company Type', async () => {
    expect((await filtersFor({ companyType: 'MNC|STARTUP' })).companyType).toBe('MNC|STARTUP');
  });

  it('still takes the older name of it, from old links', async () => {
    expect((await filtersFor({ category: 'MNC' })).companyType).toBe('MNC');
    expect((await filtersFor({ category: 'MNC', companyType: 'NGO' })).companyType).toBe('NGO');
  });

  it('searches by Company Size and Industry', async () => {
    const filters = await filtersFor({ size: '1-10|11-50', industry: 'Banking|Internet' });
    expect(filters.companySize).toBe('1-10|11-50');
    expect(filters.industry).toBe('Banking|Internet');
  });

  it('asks for those hiring now by id, as the index doesn’t hold it', async () => {
    expect((await filtersFor({ hasOpenJobs: true })).ids).toEqual(['c1', 'c2']);
    expect(companyIdsWithOpenJobs).toHaveBeenCalledWith(1);
    expect((await filtersFor({})).ids).toBeUndefined();
  });
});

describe('when the search index is down', () => {
  it('applies the same picks in the database, without passing Prisma a bad value', async () => {
    searchCompanies.mockRejectedValue(new Error('down'));
    await searchPublicCompanies({
      companyType: 'MNC|UNICORN',
      size: '1-10|11-50',
      industry: 'Banking|Health, Wellness and Fitness',
      isVerified: true,
      hasOpenJobs: true,
    });
    expect(findMany.mock.calls[0][0].where.AND).toEqual([
      {
        OR: [
          { industry: { equals: 'Banking', mode: 'insensitive' } },
          { industry: { equals: 'Health, Wellness and Fitness', mode: 'insensitive' } },
        ],
      },
      { companySize: { in: ['1-10', '11-50'] } },
      { companyType: { in: ['MNC'] } },
      { isVerified: true },
      { jobs: { some: { status: 'OPEN', publicSearchable: true } } },
    ]);
  });
});
