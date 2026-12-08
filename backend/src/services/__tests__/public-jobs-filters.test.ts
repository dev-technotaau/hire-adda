const searchJobs = jest.fn();
const getBySlug = jest.fn();
const jobPlacesIndexed = jest.fn();
const placeIdsIndexed = jest.fn();

jest.mock('../search.service', () => ({
  searchService: {
    searchJobs: (...args: unknown[]) => searchJobs(...args),
    jobPlacesIndexed: (...args: unknown[]) => jobPlacesIndexed(...args),
    placeIdsIndexed: (...args: unknown[]) => placeIdsIndexed(...args),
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
  guestCapExempt: jest.requireActual('../public-sanitiser').guestCapExempt,
}));
jest.mock('../../ingest/surface-scope', () => ({
  INDEXABLE_JOB_WHERE: {},
  INDEXABLE_SEO_MODES: ['INDEX_MARKUP', 'INDEX_NO_MARKUP'],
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
  // …nor the place search's ids (services/places): typed places match as before
  placeIdsIndexed.mockReset();
  placeIdsIndexed.mockResolvedValue(false);
});

describe('only jobs search engines may index (the agent search, 8 Dec 2026)', () => {
  it('keeps to the indexable SEO modes, and to jobs indexed before the field', async () => {
    const { clauses } = await planOf({ indexableOnly: true });
    expect(clauses).toEqual([
      {
        bool: {
          should: [
            { terms: { seoMode: ['INDEX_MARKUP', 'INDEX_NO_MARKUP'] } },
            { bool: { must_not: { exists: { field: 'seoMode' } } } },
          ],
          minimum_should_match: 1,
        },
      },
    ]);
  });

  it('adds nothing for any other search', async () => {
    expect((await planOf({ query: 'sales' })).clauses).toEqual([]);
  });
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

/** The place search's filter (services/places) a search sends: any of `should` or `legacy` */
const placesOf = (filters: Record<string, unknown>) =>
  filters.places as {
    should: unknown[];
    legacy: Array<Record<string, unknown>>;
    and: unknown[];
  };

describe('places', () => {
  // Each typed entry keeps the match it always had (public-jobs locationFilters),
  // now beside the place search's (filters.places.legacy)
  it('makes a region its cities', async () => {
    const { filters } = await planOf({ location: 'Delhi NCR' });
    expect(filters.location).toBeUndefined();
    expect(placesOf(filters).legacy[0]?.cities).toContain('Gurugram');
  });

  it('finds a city by its old name and its current one', async () => {
    const { filters } = await planOf({ location: 'Bangalore' });
    expect(placesOf(filters).legacy).toEqual([{ cities: 'Bengaluru,Bangalore' }]);
  });

  it('leaves a place from the suggestions as written', async () => {
    const { filters } = await planOf({ location: 'Noida, Uttar Pradesh' });
    expect(placesOf(filters).legacy).toEqual([{ location: 'Noida, Uttar Pradesh' }]);
  });

  it('reads a district and a state by the places in them, whatever the index files', async () => {
    expect(placesOf((await planOf({ location: 'Pune District' })).filters).legacy).toEqual([
      { placeDistrict: 'Pune, Maharashtra' },
    ]);
    expect(placesOf((await planOf({ location: 'Maharashtra' })).filters).legacy).toEqual([
      { placeState: 'Maharashtra' },
    ]);
  });

  it('keeps the old words match beside the old multi-city filter', async () => {
    const { filters } = await planOf({ location: 'Pune', cities: 'Mumbai' });
    expect(filters.location).toBe('Pune');
    expect(filters.places).toBeUndefined();
  });

  it('searches a picked place by its name until the index has place ids', async () => {
    const { filters } = await planOf({ location: 'Maharashtra', place: 'in.maharashtra' });
    expect(placesOf(filters).should).toEqual([]);
    expect(placesOf(filters).legacy).toEqual([{ placeState: 'Maharashtra' }]);
  });

  describe('once the index files places', () => {
    beforeEach(() => jobPlacesIndexed.mockResolvedValue(true));

    it('finds a city by the place the job names, under its current name', async () => {
      const { filters } = await planOf({ location: 'Bangalore' });
      expect(placesOf(filters).legacy).toEqual([{ placeCity: 'Bengaluru' }]);
      expect(filters.cities).toBeUndefined();
      expect(filters.location).toBeUndefined();
    });

    it('makes a region its cities, and the region itself', async () => {
      const { filters } = await planOf({ location: 'Delhi NCR' });
      expect(placesOf(filters).legacy[0]?.placeCityAny).toEqual(
        expect.arrayContaining(['Delhi', 'Gurugram', 'Noida', 'Delhi NCR'])
      );
      expect(filters.cities).toBeUndefined();
    });

    it('still leaves a place from the suggestions as written', async () => {
      const { filters } = await planOf({ location: 'Noida, Uttar Pradesh' });
      expect(placesOf(filters).legacy).toEqual([{ location: 'Noida, Uttar Pradesh' }]);
    });
  });

  describe('once the index files place ids (3 Dec 2026)', () => {
    beforeEach(() => {
      jobPlacesIndexed.mockResolvedValue(true);
      placeIdsIndexed.mockResolvedValue(true);
    });

    it('finds every job in India for "India" and "Pan India", as well as the words', async () => {
      for (const location of ['India', 'Pan India']) {
        const places = placesOf((await planOf({ location })).filters);
        expect(places.should).toEqual([{ term: { placeIds: 'in' } }]);
        expect(places.legacy).toEqual([{ location }]);
      }
    });

    it('finds every town of a state, district or region by its id', async () => {
      expect(placesOf((await planOf({ location: 'Maharashtra' })).filters).should).toEqual([
        { term: { placeIds: 'in.maharashtra' } },
      ]);
      expect(placesOf((await planOf({ location: 'Raigad' })).filters).should).toEqual([
        { term: { placeIds: 'in.maharashtra.raigad-district' } },
      ]);
      expect(placesOf((await planOf({ location: 'NCR' })).filters).should).toEqual([
        { term: { placeIds: 'in.region.delhi-ncr' } },
      ]);
    });

    it('takes several places, picked and typed, as any of them', async () => {
      const places = placesOf(
        (await planOf({ location: 'Pune, Maharashtra|Remote', place: 'in.maharashtra.pune|' }))
          .filters
      );
      expect(places.should).toEqual([
        { term: { placeIds: 'in.maharashtra.pune' } },
        expect.objectContaining({ bool: expect.any(Object) }),
      ]);
      // Only the typed entry also matches as words
      expect(places.legacy).toEqual([{ location: 'Remote' }]);
    });

    it('corrects a misspelt place on the search page only', async () => {
      expect(
        placesOf((await planOf({ location: 'maharastra', correct: true })).filters).should
      ).toEqual([{ term: { placeIds: 'in.maharashtra' } }]);
      expect(placesOf((await planOf({ location: 'maharastra' })).filters).should).toEqual([]);
    });

    it('adds the India-wide jobs when asked (the pan-India chip)', async () => {
      const places = placesOf((await planOf({ location: 'Pune', panIndia: true })).filters);
      expect(places.should).toContainEqual({
        bool: { filter: [{ term: { placeIds: 'in' } }, { term: { placeScope: 'country' } }] },
      });
    });

    it('turns "Hybrid" into the hybrid work mode', async () => {
      const places = placesOf((await planOf({ location: 'Hybrid' })).filters);
      expect(places.and).toEqual([{ term: { workMode: 'HYBRID' } }]);
      expect(places.should).toEqual([]);
      expect(places.legacy).toEqual([]);
    });
  });
});
