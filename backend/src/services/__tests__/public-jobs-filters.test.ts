const searchJobs = jest.fn();
const getBySlug = jest.fn();
const jobPlacesIndexed = jest.fn();

jest.mock('../search.service', () => ({
  searchService: {
    searchJobs: (...args: unknown[]) => searchJobs(...args),
    jobPlacesIndexed: (...args: unknown[]) => jobPlacesIndexed(...args),
  },
}));
jest.mock('../curated.service', () => ({
  getBySlug: (...args: unknown[]) => getBySlug(...args),
}));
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
}));
jest.mock('../../ingest/surface-scope', () => ({
  INDEXABLE_JOB_WHERE: {},
  jobSurfaceWhere: jest.fn(async () => ({})),
}));
jest.mock('../../ingest/job-page', () => ({
  EXTERNAL_JOB_INCLUDE: {},
  externalJobBlock: jest.fn(),
}));

import { countPublicJobsMatching, type PublicJobSearchInput } from '../public-jobs.service';

/** What a search asks the index for. */
async function planOf(input: PublicJobSearchInput) {
  searchJobs.mockClear();
  await countPublicJobsMatching(input);
  const [, filters, options] = searchJobs.mock.calls[0];
  return {
    filters: filters as Record<string, unknown>,
    clauses: (options.scope?.clauses ?? []) as unknown[],
    mustNot: (options.scope?.mustNot ?? []) as unknown[],
    none: Boolean(options.scope?.none),
  };
}

beforeEach(() => {
  searchJobs.mockReset();
  searchJobs.mockResolvedValue({ hits: [], total: 0, facets: {} });
  getBySlug.mockReset();
  getBySlug.mockResolvedValue(null);
  // The index files no places yet: a city matches its name in the location text.
  jobPlacesIndexed.mockReset();
  jobPlacesIndexed.mockResolvedValue(false);
});

describe('the /jobs sidebar filters', () => {
  it.each([
    ['experienceLevel', 'SENIOR|LEAD', 'experienceLevel'],
    ['educationRequired', 'BACHELORS', 'educationRequired'],
    ['companyType', 'MNC|STARTUP', 'companyType'],
    ['workMode', 'REMOTE|HYBRID', 'workMode'],
    ['shiftType', 'NIGHT', 'shiftType'],
    ['jobType', 'FULL_TIME|CONTRACT', 'type'],
    ['industry', 'Banking|Health, Wellness and Fitness', 'industry'],
  ] as const)('%s=%s reaches the search as %s', async (param, value, field) => {
    const { filters } = await planOf({ [param]: value });
    expect(filters[field]).toBe(value);
  });

  it('goes by the Education filter over the older parameter', async () => {
    expect((await planOf({ qualification: 'BACHELORS' })).filters.educationRequired).toBe(
      'BACHELORS'
    );
    const both = await planOf({ qualification: 'BACHELORS', educationRequired: 'MASTERS' });
    expect(both.filters.educationRequired).toBe('MASTERS');
  });

  it('adds nothing when none is picked', async () => {
    const { filters, clauses, mustNot } = await planOf({});
    expect(filters.workMode).toBeUndefined();
    expect(clauses).toEqual([]);
    expect(mustNot).toEqual([]);
  });
});

describe('on a curated page', () => {
  const page = (filterPreset: Record<string, unknown>) => ({
    isPublic: true,
    type: 'JOB_DEMAND',
    filterPreset,
  });

  it('shows the page’s company type until the visitor picks one', async () => {
    getBySlug.mockResolvedValue(page({ companyType: 'MNC' }));
    expect((await planOf({ curated: 'mnc-jobs' })).filters.companyType).toBe('MNC');
    const picked = await planOf({ curated: 'mnc-jobs', companyType: 'STARTUP' });
    expect(picked.filters.companyType).toBe('STARTUP');
  });

  it('narrows a page by experience level', async () => {
    getBySlug.mockResolvedValue(page({ experienceLevel: ['SENIOR', 'LEAD'] }));
    const { filters, clauses } = await planOf({
      curated: 'senior-level-jobs',
      experienceLevel: 'LEAD',
    });
    expect(clauses).toEqual([{ terms: { experienceLevel: ['SENIOR', 'LEAD'] } }]);
    expect(filters.experienceLevel).toBe('LEAD');
  });

  it('shows nothing for a page that doesn’t exist', async () => {
    expect((await planOf({ curated: 'no-such-page', experienceLevel: 'LEAD' })).none).toBe(true);
  });
});

describe('experience in years', () => {
  it('overlaps a range, and a job with no upper limit stays in it', async () => {
    const { clauses, mustNot } = await planOf({ experienceMin: 3, experienceMax: 5 });
    expect(clauses).toEqual([
      { range: { experienceMin: { lte: 5 } } },
      {
        bool: {
          should: [
            { range: { experienceMax: { gte: 3 } } },
            { bool: { must_not: [{ exists: { field: 'experienceMax' } }] } },
          ],
          minimum_should_match: 1,
        },
      },
    ]);
    expect(mustNot).toEqual([{ term: { experienceKnown: false } }]);
  });

  it('reads a minimum alone as a job’s own range reaching it', async () => {
    const { clauses } = await planOf({ experienceMin: 5 });
    expect(clauses).toEqual([
      {
        bool: {
          should: [
            { range: { experienceMin: { gte: 5 } } },
            { range: { experienceMax: { gte: 5 } } },
          ],
          minimum_should_match: 1,
        },
      },
    ]);
  });
});

describe('places', () => {
  it('makes a region its cities', async () => {
    const { filters } = await planOf({ location: 'Delhi NCR' });
    expect(filters.location).toBeUndefined();
    expect(filters.cities).toContain('Gurugram');
  });

  it('finds a city by its old name and its current one', async () => {
    const { filters } = await planOf({ location: 'Bangalore' });
    expect(filters.cities).toBe('Bengaluru,Bangalore');
  });

  it('leaves a place from the suggestions as written', async () => {
    const { filters } = await planOf({ location: 'Noida, Uttar Pradesh' });
    expect(filters.location).toBe('Noida, Uttar Pradesh');
  });

  it('reads a district and a state by the places in them, whatever the index files', async () => {
    expect((await planOf({ location: 'Pune District' })).filters).toMatchObject({
      placeDistrict: 'Pune, Maharashtra',
    });
    expect((await planOf({ location: 'Maharashtra' })).filters).toMatchObject({
      placeState: 'Maharashtra',
    });
  });

  describe('once the index files places', () => {
    beforeEach(() => jobPlacesIndexed.mockResolvedValue(true));

    it('finds a city by the place the job names, under its current name', async () => {
      const { filters } = await planOf({ location: 'Bangalore' });
      expect(filters).toMatchObject({ placeCity: 'Bengaluru' });
      expect(filters.cities).toBeUndefined();
      expect(filters.location).toBeUndefined();
    });

    it('makes a region its cities, and the region itself', async () => {
      const { filters } = await planOf({ location: 'Delhi NCR' });
      expect(filters.placeCityAny).toEqual(
        expect.arrayContaining(['Delhi', 'Gurugram', 'Noida', 'Delhi NCR'])
      );
      expect(filters.cities).toBeUndefined();
    });

    it('still leaves a place from the suggestions as written', async () => {
      const { filters } = await planOf({ location: 'Noida, Uttar Pradesh' });
      expect(filters.location).toBe('Noida, Uttar Pradesh');
    });
  });
});
