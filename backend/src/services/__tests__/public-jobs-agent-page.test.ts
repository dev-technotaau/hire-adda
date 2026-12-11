/**
 * The agent search's page of jobs (11 Dec 2026; owner: 20 results an answer
 * was "too low"). It may hold up to MAX_AGENT_PAGE_SIZE jobs, past the 30 a
 * guest's search by words stops at: an agent can't sign in, and each job is
 * one a signed-out visitor can open. A guest's own search keeps its wall.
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
// The real wall (applyGuestResultCap, guestCapExempt); the jobs as they come
jest.mock('../public-sanitiser', () => ({
  ...jest.requireActual('../public-sanitiser'),
  sanitiseJobForPublic: (job: unknown) => job,
}));
jest.mock('../../ingest/surface-scope', () => ({
  INDEXABLE_JOB_WHERE: {},
  jobSurfaceWhere: jest.fn(async () => ({})),
}));
jest.mock('../../ingest/job-page', () => ({
  EXTERNAL_JOB_INCLUDE: {},
  externalJobBlock: jest.fn(),
}));

import { AGENT_LIMIT_MAX } from '../agent-search/query';
import { MAX_AGENT_PAGE_SIZE, searchPublicJobs } from '../public-jobs.service';

const MATCHING = 400;

beforeEach(() => {
  searchJobs.mockReset();
  // As many jobs as the page asks for, of MATCHING
  searchJobs.mockImplementation(async (_words: string, filters: { size: number }) => ({
    hits: Array.from({ length: filters.size }, (_, i) => ({
      id: `job-${i}`,
      slug: `job-${i}`,
      title: `Job ${i}`,
    })),
    total: MATCHING,
    facets: {},
  }));
});

/** The page the search was asked for */
const asked = () => searchJobs.mock.calls[0][1] as { size: number; from: number };

describe('the agent search’s page of jobs', () => {
  it('is as big as an answer may be', () => {
    expect(MAX_AGENT_PAGE_SIZE).toBe(AGENT_LIMIT_MAX);
    expect(MAX_AGENT_PAGE_SIZE).toBe(50);
  });

  it('holds up to 50 jobs for its words, past a guest’s 30', async () => {
    const result = await searchPublicJobs({
      query: 'python developer',
      limit: 50,
      agentSearch: true,
      authenticated: false,
      serverRender: false,
    });
    expect(asked()).toMatchObject({ size: 50, from: 0 });
    expect(result.items).toHaveLength(50);
    expect(result.pagination).toMatchObject({ total: MATCHING });
    expect(result.pagination).not.toHaveProperty('loginRequired');
  });

  it('never more than that', async () => {
    await searchPublicJobs({ query: 'python developer', limit: 80, agentSearch: true });
    expect(asked().size).toBe(MAX_AGENT_PAGE_SIZE);
  });

  it('leaves a guest’s own search by words at its wall of 30', async () => {
    const result = await searchPublicJobs({ query: 'python developer', limit: 50 });
    expect(asked().size).toBe(30);
    expect(result.items).toHaveLength(30);
    expect(result.pagination).toMatchObject({
      total: 30,
      loginRequired: true,
      totalMatching: MATCHING,
    });
  });
});
