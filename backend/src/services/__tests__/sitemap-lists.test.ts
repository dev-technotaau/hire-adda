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
  isDrawnCover: jest.requireActual('../public-sanitiser').isDrawnCover,
  guestCapExempt: jest.requireActual('../public-sanitiser').guestCapExempt,
}));
jest.mock('../../ingest/surface-scope', () => ({
  INDEXABLE_JOB_WHERE: { seoMode: { in: ['INDEX_MARKUP', 'INDEX_NO_MARKUP'] } },
  jobSurfaceWhere: jest.fn(async () => ({})),
}));
jest.mock('../../ingest/job-page', () => ({
  EXTERNAL_JOB_INCLUDE: {},
  externalJobBlock: jest.fn(),
}));
const vimeoThumbnail = jest.fn();
jest.mock('../../utils/vimeo-thumbnail', () => ({
  vimeoThumbnail: (...args: unknown[]) => vimeoThumbnail(...args),
}));

import {
  listCompanyReviewPagesForSitemap,
  listPublicCompaniesForSitemap,
  listPublicCompaniesInSitemapBucket,
} from '../public-companies.service';
import { listPublicJobsForSitemap, listPublicJobsInSitemapBucket } from '../public-jobs.service';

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

describe('a sitemap file by id range (6 Nov 2026)', () => {
  it("reads one file's jobs by id, after the last page's last", async () => {
    const updatedAt = new Date('2026-11-06T00:00:00Z');
    findJobs.mockResolvedValue([
      { id: '3a', slug: 'a-1', updatedAt, isConfidential: false, company: { logo: 'a.png' } },
      { id: '3b', slug: 'b-2', updatedAt, isConfidential: true, company: { logo: 'b.png' } },
    ]);
    const page = await listPublicJobsInSitemapBucket({
      range: { gte: '3', lt: '4' },
      after: '39',
      limit: 2,
    });
    // A confidential posting's employer stays hidden; a full page has a cursor.
    expect(page).toEqual({
      items: [
        { slug: 'a-1', updatedAt, logo: 'a.png' },
        { slug: 'b-2', updatedAt, logo: null },
      ],
      cursor: '3b',
    });
    const query = findJobs.mock.calls[0][0];
    expect(query.where.AND[0].seoMode).toEqual({ in: ['INDEX_MARKUP', 'INDEX_NO_MARKUP'] });
    expect(query.where.AND[0].publicSearchable).toBe(true);
    expect(query.where.AND[1]).toEqual({ id: { gte: '3', lt: '4', gt: '39' } });
    expect(query.orderBy).toEqual({ id: 'asc' });
    expect(query.skip).toBeUndefined();
    expect(query.take).toBe(2);
  });

  it('ends a file on a page that is not full', async () => {
    findJobs.mockResolvedValue([
      { id: 'f1', slug: 'z', updatedAt: new Date(), isConfidential: false, company: null },
    ]);
    const page = await listPublicJobsInSitemapBucket({
      range: { gte: 'f' },
      after: null,
      limit: 2000,
    });
    expect(page.cursor).toBeNull();
    expect(findJobs.mock.calls[0][0].where.AND[1]).toEqual({ id: { gte: 'f' } });
  });

  it("reads one file's companies the same way", async () => {
    const updatedAt = new Date('2026-11-06T00:00:00Z');
    findCompanies.mockResolvedValue([
      { id: '0a', slug: 'acme', updatedAt, logo: null, coverImage: null, externalBranding: null },
    ]);
    const page = await listPublicCompaniesInSitemapBucket({
      range: { lt: '1' },
      after: null,
      limit: 1,
    });
    expect(page).toEqual({
      items: [
        { slug: 'acme', updatedAt, logo: null, coverImage: null, officePhotos: [], video: null },
      ],
      cursor: '0a',
    });
    const { where, orderBy, take } = findCompanies.mock.calls[0][0];
    expect(where.AND[0].publicSearchable).toBe(true);
    expect(where.AND[1]).toEqual({ id: { lt: '1' } });
    expect(orderBy).toEqual({ id: 'asc' });
    expect(take).toBe(1);
  });

  it('leaves out a cover the jobs engine drew, not one the employer uploaded (4 Dec 2026)', async () => {
    const updatedAt = new Date('2026-12-04T00:00:00Z');
    const drawn = { cover: { kind: 'generated', publicId: 'external/cover-acme' } };
    findCompanies.mockResolvedValue([
      {
        id: '0a',
        slug: 'acme',
        updatedAt,
        logo: 'logo.png',
        coverImage: 'https://res.cloudinary.com/x/external/cover-acme.png',
        externalBranding: drawn,
      },
      {
        id: '0b',
        slug: 'beta',
        updatedAt,
        logo: null,
        // Uploaded since the pattern was drawn: another address
        coverImage: 'https://res.cloudinary.com/x/employer/beta-office.jpg',
        externalBranding: drawn,
      },
    ]);
    const page = await listPublicCompaniesForSitemap({ offset: 0, limit: 10 });
    expect(page.map((c) => c.coverImage)).toEqual([
      null,
      'https://res.cloudinary.com/x/employer/beta-office.jpg',
    ]);
    expect(findCompanies.mock.calls[0][0].select.externalBranding).toBe(true);
  });

  it('lists the office photos and the video the page shows (4 Dec 2026)', async () => {
    const updatedAt = new Date('2026-12-04T00:00:00Z');
    const createdAt = new Date('2026-06-01T00:00:00Z');
    const company = (over: object) => ({
      id: '0a',
      slug: 'acme',
      updatedAt,
      createdAt,
      companyName: 'Acme Logistics',
      tagline: 'Warehousing across Maharashtra',
      logo: null,
      coverImage: null,
      externalBranding: null,
      officePhotos: null,
      companyVideoUrl: null,
      ...over,
    });
    vimeoThumbnail.mockResolvedValueOnce('https://i.vimeocdn.com/video/1-d_1280');
    vimeoThumbnail.mockResolvedValueOnce(null);
    findCompanies.mockResolvedValue([
      company({
        officePhotos: [
          { url: 'https://res.cloudinary.com/x/office-1.jpg', caption: 'Front desk' },
          { caption: 'No picture' },
          { url: 'https://res.cloudinary.com/x/office-2.jpg' },
        ],
        companyVideoUrl: 'https://youtu.be/dQw4w9WgXcQ',
      }),
      company({ companyVideoUrl: 'https://vimeo.com/76979871', tagline: null }),
      // Vimeo has no picture for it: not a video a sitemap can list
      company({ companyVideoUrl: 'https://vimeo.com/11111111' }),
      // Another site: nothing plays on the page
      company({ companyVideoUrl: 'https://example.com/our-video' }),
    ]);
    const [youtube, vimeo, noPicture, elsewhere] = await listPublicCompaniesForSitemap({
      offset: 0,
      limit: 10,
    });
    expect(youtube.officePhotos).toEqual([
      'https://res.cloudinary.com/x/office-1.jpg',
      'https://res.cloudinary.com/x/office-2.jpg',
    ]);
    expect(youtube.video).toEqual({
      title: 'Acme Logistics company video',
      description: 'Warehousing across Maharashtra',
      thumbnail: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
      content: null,
      player: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
      duration: null,
      publishedAt: createdAt.toISOString(),
    });
    expect(vimeo.video).toMatchObject({
      description: 'A video from Acme Logistics',
      thumbnail: 'https://i.vimeocdn.com/video/1-d_1280',
      player: 'https://player.vimeo.com/video/76979871',
    });
    expect(vimeoThumbnail).toHaveBeenCalledWith('76979871', null);
    expect(noPicture.video).toBeNull();
    expect(elsewhere.video).toBeNull();
  });
});
