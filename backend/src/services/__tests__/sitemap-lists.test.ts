const findJobs = jest.fn();
const findCompanies = jest.fn();
const settings = jest.fn();

jest.mock('../../config/prisma', () => ({
  prisma: {
    jobPost: {
      findMany: (...args: unknown[]) => findJobs(...args),
      count: jest.fn(),
    },
    companyProfile: { findMany: (...args: unknown[]) => findCompanies(...args), count: jest.fn() },
  },
}));
jest.mock('../../ingest/policy/global-settings', () => ({
  getGlobalSettings: (...args: unknown[]) => settings(...args),
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { warn: jest.fn(), info: jest.fn(), error: jest.fn() },
}));
jest.mock('../search.service', () => ({ searchService: {} }));
jest.mock('../curated.service', () => ({ getBySlug: jest.fn() }));
jest.mock('../recruiter-contact.service', () => ({
  RECRUITER_COMPANY_SELECT: {},
  directHrContactAvailable: jest.fn(),
  hiringTeamFor: jest.fn(),
}));
jest.mock('../public-sanitiser', () => ({
  sanitiseJobForPublic: jest.fn(),
  sanitiseCompanyForPublic: jest.fn(),
  applyGuestResultCap: jest.fn(),
}));
jest.mock('../../ingest/surface-scope', () => ({
  INDEXABLE_JOB_WHERE: { seoMode: { in: ['INDEX_MARKUP', 'INDEX_NO_MARKUP'] } },
  jobSurfaceWhere: jest.fn(async () => ({})),
}));
jest.mock('../../ingest/job-page', () => ({
  EXTERNAL_JOB_INCLUDE: {},
  externalJobBlock: jest.fn(),
}));

import {
  listCompanyReviewPagesForSitemap,
  listPublicCompaniesForSitemap,
} from '../public-companies.service';
import { listPublicJobsForSitemap } from '../public-jobs.service';

beforeEach(() => {
  jest.clearAllMocks();
  findJobs.mockResolvedValue([]);
  findCompanies.mockResolvedValue([]);
  settings.mockResolvedValue({ unclaimedReviews: 'on' });
});

describe('the jobs sitemap', () => {
  it('holds only jobs search engines may index, in a fixed order', async () => {
    await listPublicJobsForSitemap({ offset: 4000, limit: 2000 });
    const query = findJobs.mock.calls[0][0];
    expect(query.where.seoMode).toEqual({ in: ['INDEX_MARKUP', 'INDEX_NO_MARKUP'] });
    expect(query.where.publicSearchable).toBe(true);
    expect(query.orderBy).toEqual({ id: 'asc' });
    expect(query.skip).toBe(4000);
    expect(query.take).toBe(2000);
  });

  it('keeps a confidential posting’s employer hidden', async () => {
    const updatedAt = new Date('2026-11-03T00:00:00Z');
    findJobs.mockResolvedValue([
      { slug: 'open-1', updatedAt, isConfidential: false, company: { logo: 'a.png' } },
      { slug: 'hidden-2', updatedAt, isConfidential: true, company: { logo: 'b.png' } },
    ]);
    expect(await listPublicJobsForSitemap({ offset: 0, limit: 10 })).toEqual([
      { slug: 'open-1', updatedAt, logo: 'a.png' },
      { slug: 'hidden-2', updatedAt, logo: null },
    ]);
  });
});

describe('the companies sitemap', () => {
  it('holds the companies the directory lists, unclaimed ones included', async () => {
    await listPublicCompaniesForSitemap({ offset: 0, limit: 2000 });
    const { where, orderBy, take } = findCompanies.mock.calls[0][0];
    expect(where.publicSearchable).toBe(true);
    expect(where.mergedIntoId).toBeNull();
    expect(where.slug).toEqual({ not: null });
    expect(where.OR).toContainEqual({ seoIndexable: true });
    expect(orderBy).toEqual({ id: 'asc' });
    expect(take).toBe(2000);
  });
});

describe('the company review pages', () => {
  it('lists every company the directory lists, reviews or not', async () => {
    const updatedAt = new Date('2026-11-01T00:00:00Z');
    const refreshedAt = new Date('2026-11-02T00:00:00Z');
    findCompanies.mockResolvedValue([
      { id: 'c1', slug: 'acme', updatedAt, reviewAggregate: null },
      { id: 'c2', slug: 'beta', updatedAt, reviewAggregate: { totalReviews: 3, refreshedAt } },
    ]);
    const page = await listCompanyReviewPagesForSitemap({ limit: 2 });
    expect(page.items).toEqual([
      { slug: 'acme', totalReviews: 0, refreshedAt: updatedAt },
      { slug: 'beta', totalReviews: 3, refreshedAt },
    ]);
    // A full page: there may be more after the last company.
    expect(page.cursor).toBe('c2');
    const { where } = findCompanies.mock.calls[0][0];
    expect(where.publicSearchable).toBe(true);
    expect(where.OR).toContainEqual({ seoIndexable: true });
    expect(where.claimStatus).toBeUndefined();
  });

  it('leaves out unclaimed profiles while their reviews are switched off, and pages on', async () => {
    settings.mockResolvedValue({ unclaimedReviews: 'off' });
    const page = await listCompanyReviewPagesForSitemap({ cursor: 'c9', limit: 1000 });
    const query = findCompanies.mock.calls[0][0];
    expect(query.where.claimStatus).toEqual({ not: 'UNCLAIMED' });
    expect(query.cursor).toEqual({ id: 'c9' });
    expect(query.skip).toBe(1);
    expect(page.cursor).toBeNull();
  });
});
