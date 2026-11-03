const findJobs = jest.fn();
const findCurated = jest.fn();
const redisGet = jest.fn();
const redisSet = jest.fn();
const redisDel = jest.fn();
const count = jest.fn();
const ping = jest.fn();

jest.mock('../../config/prisma', () => ({
  prisma: {
    jobPost: { findMany: (...args: unknown[]) => findJobs(...args) },
    curatedListing: { findMany: (...args: unknown[]) => findCurated(...args) },
  },
}));
jest.mock('../../config/redis', () => ({
  redis: {
    get: (...args: unknown[]) => redisGet(...args),
    set: (...args: unknown[]) => redisSet(...args),
    del: (...args: unknown[]) => redisDel(...args),
  },
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../../config/env', () => ({ env: { NEXT_PUBLIC_APP_URL: 'https://hireadda.in' } }));
jest.mock('../public-jobs.service', () => ({
  countPublicJobsMatching: (...args: unknown[]) => count(...args),
}));
jest.mock('../indexnow.service', () => ({
  INDEXNOW_SHARED_ENDPOINT: 'https://api.indexnow.org/IndexNow',
  pingIndexNow: (...args: unknown[]) => ping(...args),
}));

import { CuratedType } from '@prisma/client';
import {
  buildJobLandingCatalogue,
  getJobLandingCatalogue,
  landingWorthIndexing,
  titleRolesOf,
} from '../landing-catalogue.service';

const jobs = (n: number, title: string, location: string) =>
  Array.from({ length: n }, () => ({ title, location }));

/** What each page counts, by the search input its preset gives. */
function counts(input: Record<string, unknown>): number {
  const { role, location, experienceMin } = input;
  if (role === undefined && location === undefined && experienceMin === undefined) return 100;
  const key = `${String(role ?? '')}|${String(location ?? '')}|${String(experienceMin ?? '')}`;
  return (
    {
      '|Thane|': 8,
      '|Pune|': 6,
      'relationship-manager||': 8,
      'relationship-manager|Thane|': 8,
      'software-engineer||': 6,
      'software-engineer|Pune|': 6,
      'it||': 12,
      'it|Pune|': 3,
      'work-from-home||': 20,
    }[key] ?? 0
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  findJobs.mockResolvedValue([
    ...jobs(8, 'Relationship Manager - Home Loans', 'Thane, Maharashtra'),
    ...jobs(6, 'Software Engineer II', 'Pune, Maharashtra'),
    ...jobs(2, 'Banker', 'Maharashtra'),
  ]);
  findCurated.mockResolvedValue([
    { slug: 'it-jobs', type: CuratedType.JOB_CATEGORY, filterPreset: {} },
    { slug: 'jobs-in-pune', type: CuratedType.JOB_LOCATION, filterPreset: {} },
    {
      slug: 'software-engineer-jobs',
      type: CuratedType.JOB_COLLECTION,
      filterPreset: { titles: ['software engineer'] },
    },
    {
      slug: 'work-from-home',
      type: CuratedType.JOB_DEMAND,
      filterPreset: { canonical: '/jobs/remote-jobs' },
    },
    { slug: 'top-companies-hiring', type: CuratedType.JOB_COLLECTION, filterPreset: {} },
  ]);
  count.mockImplementation(async (input: Record<string, unknown>) => counts(input));
  redisGet.mockResolvedValue(null);
  redisSet.mockResolvedValue('OK');
  redisDel.mockResolvedValue(1);
  ping.mockResolvedValue(undefined);
});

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
    expect(titleRolesOf(title)).toEqual(roles);
  });

  it.each([
    'Manager',
    'Vice President, Full-Stack Engineer',
    'E-Commerce Manager',
    'Hiring Sales Executive Jobs in Pune',
  ])('names no page of its own: %s', (title) => {
    expect(titleRolesOf(title)).toEqual([]);
  });
});

describe('when a landing page is worth indexing', () => {
  it('needs five jobs, and not nearly every job under another name', () => {
    expect(landingWorthIndexing(4, 100)).toBe(false);
    expect(landingWorthIndexing(5, 100)).toBe(true);
    expect(landingWorthIndexing(90, 100)).toBe(false);
    // A small site's filtered page isn't compared with the whole.
    expect(landingWorthIndexing(40, 40)).toBe(true);
    expect(landingWorthIndexing(null, 100)).toBe(true);
  });
});

describe('the job landing catalogue', () => {
  it('lists the cities, roles and combinations whose pages index themselves', async () => {
    const catalogue = await buildJobLandingCatalogue();
    expect(catalogue.everyJob).toBe(100);
    expect(catalogue.landings).toEqual([
      { path: '/jobs/in/thane', kind: 'city', city: 'thane', count: 8 },
      {
        path: '/jobs/relationship-manager-jobs',
        kind: 'role',
        role: 'relationship-manager',
        count: 8,
      },
      {
        path: '/jobs/relationship-manager-jobs-in-thane',
        kind: 'role-city',
        role: 'relationship-manager',
        city: 'thane',
        count: 8,
      },
      { path: '/jobs/in/pune', kind: 'city', city: 'pune', count: 6 },
      {
        path: '/jobs/software-engineer-jobs-in-pune',
        kind: 'role-city',
        role: 'software-engineer',
        city: 'pune',
        count: 6,
      },
    ]);
  });

  it('counts each page by the search its page shows', async () => {
    await buildJobLandingCatalogue();
    expect(count).toHaveBeenCalledWith({ location: 'Thane', surface: 'landingCounts' });
    expect(count).toHaveBeenCalledWith({ role: 'it', location: 'Pune', surface: 'landingCounts' });
    // "0 years" is a fresher's page.
    expect(count).toHaveBeenCalledWith({
      role: 'it',
      experienceMin: 0,
      experienceMax: 1,
      surface: 'landingCounts',
    });
  });

  it('gives no role page to a role a curated page is named after, and keeps the old roles', async () => {
    const { landings } = await buildJobLandingCatalogue();
    // Six jobs would be enough, but the curated page is that role's page.
    expect(landings.map((l) => l.path)).not.toContain('/jobs/software-engineer-jobs');
    const roles = count.mock.calls.map(([input]) => input as Record<string, unknown>);
    // A theme collection doesn't name a kind of job; work-from-home was on the old list.
    expect(roles.some((r) => r.role === 'top-companies-hiring')).toBe(false);
    expect(roles).toContainEqual({
      role: 'work-from-home',
      location: 'Pune',
      surface: 'landingCounts',
    });
    // Only cities: a state names none.
    expect(roles.some((r) => r.location === 'Maharashtra')).toBe(false);
  });

  it('crosses departments with a page of their own, and no role too small for it', async () => {
    findCurated.mockResolvedValue([
      { slug: 'jobs-in-pune', type: CuratedType.JOB_LOCATION, filterPreset: {} },
      { slug: 'dept-finance-jobs', type: CuratedType.JOB_DEPARTMENT, filterPreset: {} },
      { slug: 'dept-legal-jobs', type: CuratedType.JOB_DEPARTMENT, filterPreset: {} },
      // Credits the sales category, whose own pages are listed already.
      {
        slug: 'dept-sales-jobs',
        type: CuratedType.JOB_DEPARTMENT,
        filterPreset: { canonical: '/jobs/category/sales' },
      },
    ]);
    count.mockImplementation(async (input: Record<string, unknown>) => {
      if (input.role === 'dept-finance') return Object.keys(input).length === 2 ? 30 : 6;
      if (input.role === 'dept-legal') return 2;
      return Object.keys(input).length === 1 ? 100 : 0;
    });
    const { landings } = await buildJobLandingCatalogue();
    expect(landings.map((l) => l.path)).toEqual(
      expect.arrayContaining([
        '/jobs/dept-finance-jobs-in-pune',
        '/jobs/dept-finance-jobs-for-2-years-experience',
      ])
    );
    const inputs = count.mock.calls.map(([input]) => input as Record<string, unknown>);
    // Two jobs in all: no city or level of it could hold five, so none is counted.
    expect(inputs.filter((input) => input.role === 'dept-legal')).toEqual([
      { role: 'dept-legal', surface: 'landingCounts' },
    ]);
    expect(inputs.some((input) => input.role === 'dept-sales')).toBe(false);
  });

  it('gives a role found only inside a longer one no page of its own', async () => {
    findJobs.mockResolvedValue([
      ...jobs(6, 'Business Development Executive', 'Pune, Maharashtra'),
      ...jobs(9, 'Area Sales Manager', 'Pune, Maharashtra'),
      ...jobs(7, 'Sales Manager', 'Pune, Maharashtra'),
    ]);
    count.mockImplementation(async (input: Record<string, unknown>) =>
      Object.keys(input).length === 1 ? 100 : 10
    );
    const { landings } = await buildJobLandingCatalogue();
    const roles = landings.filter((l) => l.kind === 'role').map((l) => l.role);
    expect(roles).toContain('business-development-executive');
    expect(roles).not.toContain('development-executive');
    // "Sales Manager" holds seven jobs more than "Area Sales Manager": its own page.
    expect(roles).toEqual(expect.arrayContaining(['area-sales-manager', 'sales-manager']));
  });

  it('keeps the catalogue in Redis and tells IndexNow what changed', async () => {
    redisGet.mockResolvedValueOnce(
      JSON.stringify({
        version: 1,
        builtAt: '2026-11-03T00:00:00.000Z',
        everyJob: 100,
        landings: [{ path: '/jobs/in/patna', kind: 'city', city: 'patna', count: 5 }],
      })
    );
    await buildJobLandingCatalogue();
    expect(redisSet).toHaveBeenCalledWith('public:job-landings:v1', expect.any(String));
    const [urls] = ping.mock.calls[0];
    expect(urls).toContain('https://hireadda.in/jobs/in/thane');
    expect(urls).toContain('https://hireadda.in/jobs/in/patna');
  });
});

describe('reading the catalogue', () => {
  it('answers from Redis while it is fresh', async () => {
    const fresh = { version: 1, builtAt: new Date().toISOString(), everyJob: 1, landings: [] };
    redisGet.mockResolvedValue(JSON.stringify(fresh));
    await expect(getJobLandingCatalogue()).resolves.toEqual(fresh);
    expect(findJobs).not.toHaveBeenCalled();
  });

  it('answers at once the first time, and builds it meanwhile', async () => {
    const first = await getJobLandingCatalogue();
    expect(first.landings).toEqual([]);
    expect(redisSet).toHaveBeenCalledWith(
      'public:job-landings:v1:building',
      '1',
      'EX',
      expect.any(Number),
      'NX'
    );
    await untilBuilt();
    expect(redisSet).toHaveBeenCalledWith('public:job-landings:v1', expect.any(String));
  });

  it('answers with a stale one while a new one builds', async () => {
    const stale = { version: 1, builtAt: '2026-01-01T00:00:00.000Z', everyJob: 1, landings: [] };
    redisGet.mockResolvedValue(JSON.stringify(stale));
    await expect(getJobLandingCatalogue()).resolves.toEqual(stale);
    await untilBuilt();
    expect(findJobs).toHaveBeenCalled();
  });
});

/** Lets a background build run to its end (it frees its lock last). */
async function untilBuilt(): Promise<void> {
  for (let i = 0; i < 500 && redisDel.mock.calls.length === 0; i++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  expect(redisDel).toHaveBeenCalledWith('public:job-landings:v1:building');
}
