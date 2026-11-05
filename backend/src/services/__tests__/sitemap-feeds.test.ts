const isServerRender = jest.fn();
const listJobs = jest.fn();
const listCompanies = jest.fn();
const countJobs = jest.fn();
const countCompanies = jest.fn();
const landings = jest.fn();
const legacy = jest.fn();
const feed = jest.fn();
const neighbours = jest.fn();

jest.mock('../../utils/server-render', () => ({
  isServerRender: (...args: unknown[]) => isServerRender(...args),
}));
jest.mock('../public-jobs.service', () => ({
  searchPublicJobs: jest.fn(),
  getPublicJobBySlug: jest.fn(),
  getEndedJobSummary: jest.fn(),
  countPublicJobsMatching: jest.fn(),
  listPublicJobsForSitemap: (...args: unknown[]) => listJobs(...args),
  countPublicJobs: (...args: unknown[]) => countJobs(...args),
}));
jest.mock('../public-companies.service', () => ({
  searchPublicCompanies: jest.fn(),
  getPublicCompanyBySlug: jest.fn(),
  getCompanyJobs: jest.fn(),
  listPublicCompaniesForSitemap: (...args: unknown[]) => listCompanies(...args),
  countPublicCompanies: (...args: unknown[]) => countCompanies(...args),
}));
jest.mock('../public-stats.service', () => ({
  listCompanyLandings: (...args: unknown[]) => landings(...args),
}));
jest.mock('../../ingest/search-profile', () => ({ SEARCH_SURFACES: [] }));
jest.mock('../landing-catalogue.service', () => ({
  LANDING_KINDS: [
    'city',
    'district',
    'state',
    'role',
    'role-city',
    'role-experience',
    'experience',
    'company',
  ],
  legacyLandings: (...args: unknown[]) => legacy(...args),
  landingFeed: (...args: unknown[]) => feed(...args),
  landingNeighbours: (...args: unknown[]) => neighbours(...args),
}));

import type { Request, Response } from 'express';
import {
  sitemapCompanies,
  sitemapCompanyLandings,
  sitemapJobLandings,
  sitemapJobLandingsRelated,
  sitemapJobs,
} from '../../controllers/public.controller';

function run(handler: typeof sitemapJobs, query: Record<string, string> = {}) {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  const next = jest.fn();
  return handler({ query } as unknown as Request, res as unknown as Response, next).then(() => ({
    res,
    next,
  }));
}

beforeEach(() => {
  jest.clearAllMocks();
  isServerRender.mockReturnValue(true);
  listJobs.mockResolvedValue([{ slug: 'a-1' }]);
  listCompanies.mockResolvedValue([{ slug: 'b' }]);
  countJobs.mockResolvedValue(3953);
  countCompanies.mockResolvedValue(187);
  landings.mockResolvedValue({ cities: [], industries: [] });
  legacy.mockResolvedValue({
    builtAt: '2026-11-03T06:00:00.000Z',
    landings: [{ path: '/jobs/in/thane', kind: 'city', city: 'thane', count: 82 }],
  });
  feed.mockResolvedValue({
    builtAt: '2026-11-03T06:00:00.000Z',
    total: 46837,
    landings: [{ path: '/jobs/it-jobs', kind: 'role', role: 'it', count: 900 }],
  });
  neighbours.mockResolvedValue({ listed: true, landings: [] });
});

describe('the sitemap feeds', () => {
  it('answers with a page and the whole total, not a guest’s 30', async () => {
    const { res } = await run(sitemapJobs);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      status: 'success',
      data: {
        items: [{ slug: 'a-1' }],
        pagination: { total: 3953, offset: 0, limit: 2000 },
      },
    });
  });

  it('serves companies the same way', async () => {
    const { res } = await run(sitemapCompanies, { offset: '2000', limit: '500' });
    expect(listCompanies).toHaveBeenCalledWith({ offset: 2000, limit: 500 });
    expect(res.json.mock.calls[0][0].data.pagination.total).toBe(187);
  });

  it('keeps a page within bounds, whatever is asked', async () => {
    await run(sitemapJobs, { offset: '-5', limit: '1000000' });
    expect(listJobs).toHaveBeenLastCalledWith({ offset: 0, limit: 2000 });
    await run(sitemapJobs, { offset: 'x', limit: '0' });
    expect(listJobs).toHaveBeenLastCalledWith({ offset: 0, limit: 1 });
    await run(sitemapJobs, { offset: '1.5', limit: '2.5' });
    expect(listJobs).toHaveBeenLastCalledWith({ offset: 1, limit: 2 });
  });

  it('gives a frontend that reads the catalogue whole its biggest pages', async () => {
    const { res } = await run(sitemapJobLandings);
    expect(res.json).toHaveBeenCalledWith({
      status: 'success',
      data: {
        landings: [{ path: '/jobs/in/thane', kind: 'city', city: 'thane', count: 82 }],
        builtAt: '2026-11-03T06:00:00.000Z',
      },
    });
    expect(feed).not.toHaveBeenCalled();
  });

  it('pages through the catalogue by kind, 2,000 at most at a time', async () => {
    const { res } = await run(sitemapJobLandings, {
      kinds: 'role,company,nonsense',
      offset: '4000',
      limit: '5000',
    });
    expect(feed).toHaveBeenCalledWith({
      kinds: ['role', 'company'],
      plain: false,
      offset: 4000,
      limit: 2000,
    });
    expect(res.json).toHaveBeenCalledWith({
      status: 'success',
      data: {
        landings: [{ path: '/jobs/it-jobs', kind: 'role', role: 'it', count: 900 }],
        builtAt: '2026-11-03T06:00:00.000Z',
        pagination: { total: 46837, offset: 4000, limit: 2000 },
      },
    });
  });

  it("gives a landing page its neighbours, by what it's about", async () => {
    const { res } = await run(sitemapJobLandingsRelated, {
      path: '/jobs/IT-jobs-in-pune',
      role: 'IT',
      city: 'pune',
      years: '5',
    });
    expect(neighbours).toHaveBeenCalledWith({
      path: '/jobs/it-jobs-in-pune',
      role: 'it',
      city: 'pune',
      company: undefined,
      years: 5,
    });
    expect(res.json).toHaveBeenCalledWith({
      status: 'success',
      data: { listed: true, landings: [] },
    });
  });

  it('asks for a page path before it looks for neighbours', async () => {
    const { next } = await run(sitemapJobLandingsRelated, { path: 'https://elsewhere.example' });
    expect(neighbours).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  });

  it.each([
    ['jobs', sitemapJobs],
    ['companies', sitemapCompanies],
    ['company landings', sitemapCompanyLandings],
    ['job landings', sitemapJobLandings],
    ['job landing neighbours', sitemapJobLandingsRelated],
  ])('refuses anyone but a server render: %s', async (_, handler) => {
    isServerRender.mockReturnValue(false);
    const { res } = await run(handler);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(listJobs).not.toHaveBeenCalled();
    expect(listCompanies).not.toHaveBeenCalled();
    expect(landings).not.toHaveBeenCalled();
    expect(legacy).not.toHaveBeenCalled();
    expect(feed).not.toHaveBeenCalled();
    expect(neighbours).not.toHaveBeenCalled();
  });

  it('passes a failure on', async () => {
    countJobs.mockRejectedValue(new Error('down'));
    const { next } = await run(sitemapJobs);
    expect(next).toHaveBeenCalled();
  });
});
