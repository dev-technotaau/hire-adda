/**
 * Public-jobs service. Wraps the existing ES-backed `searchService` and
 * the Prisma single-row reads, then runs every response through
 * `public-sanitiser` before returning.
 *
 * Used by:
 *   - `/api/v1/public/jobs` (list/search)
 *   - `/api/v1/public/jobs/:slug` (detail)
 *   - Sitemap generators (`listPublicJobsForSitemap`)
 */
import { prisma } from '../config/prisma';
import { searchService } from './search.service';
import { sanitiseJobForPublic, applyGuestResultCap } from './public-sanitiser';
import {
  RECRUITER_COMPANY_SELECT,
  directHrContactAvailable,
  hiringTeamFor,
} from './recruiter-contact.service';
import { NotFoundError } from '../exceptions';
import logger from '../config/logger';
import { decodeSearchCursor } from '../utils/search-cursor';
import { type SearchSurface } from '../ingest/search-profile';
import { INDEXABLE_JOB_WHERE, jobSurfaceWhere } from '../ingest/surface-scope';
import { EXTERNAL_JOB_INCLUDE, externalJobBlock } from '../ingest/job-page';
import { resolveIndiaPlace } from '../ingest/geo/india-places';

export interface PublicJobSearchInput {
  /** Free-text. */
  query?: string;
  /** Comma-separated. Operators: `,` AND, `|` OR, `!` NOT prefix. */
  skills?: string;
  designation?: string;
  cities?: string;
  location?: string;
  experienceMin?: number;
  experienceMax?: number;
  workMode?: string;
  jobType?: string;
  industry?: string;
  department?: string;
  category?: string;
  qualification?: string;
  shiftType?: string;
  salaryMin?: number;
  salaryMax?: number;
  postedAfter?: string;
  sortBy?: 'relevance' | 'date' | 'salary' | 'salary_asc' | 'distance';
  page?: number;
  limit?: number;
  /**
   * The previous page's `nextCursor`, for pages past OpenSearch's result
   * window (`search_after`). Takes the place of `page`.
   */
  cursor?: string;
  /** Provided by the route handler from req.user — drives sanitisation. */
  authenticated?: boolean;
  /**
   * A server-side render (listing pages, feeds, sitemaps; see
   * `isServerRender`): no guest cap and pages up to 100, sanitised like a guest.
   */
  serverRender?: boolean;
  /**
   * Where the list is shown (homepage, trending, related, companyPages,
   * rssFeeds, landingCounts…): external jobs appear only where their source
   * allows (external-jobs-free-routes-scope.md §3.8).
   */
  surface?: SearchSurface;
  /** NATIVE or EXTERNAL jobs only */
  origin?: 'NATIVE' | 'EXTERNAL';
  /** Listed on Hire Adda since (publishedAt): the saved-search "new" count */
  listedAfter?: string;
  /** "Easy apply on Hire Adda": only jobs that take applications here */
  easyApply?: boolean;
}

const GUEST_RESULT_CAP = 30;
const MAX_PAGE_SIZE = 30;
/** Feeds and sitemaps fetch up to this many per call. */
const MAX_SERVER_PAGE_SIZE = 100;
/** OpenSearch's `max_result_window`: `from + size` beyond it needs a cursor. */
const RESULT_WINDOW = 10_000;

/**
 * Search public jobs. Always restricts to `publicSearchable: true` and
 * `status: OPEN` so guests never see closed/expired/private jobs.
 */
export async function searchPublicJobs(input: PublicJobSearchInput) {
  const capExempt = Boolean(input.authenticated || input.serverRender);
  const limit = Math.max(
    1,
    Math.min(input.limit ?? 20, input.serverRender ? MAX_SERVER_PAGE_SIZE : MAX_PAGE_SIZE)
  );
  const page = Math.max(input.page ?? 1, 1);
  // Guests can't page past the cap, so a cursor would only help them around it.
  const searchAfter = capExempt && input.cursor ? decodeSearchCursor(input.cursor) : undefined;
  const maxPage = Math.max(1, Math.floor(RESULT_WINDOW / limit));
  if (!searchAfter && page > maxPage) {
    // Beyond the result window page numbers can't be served; the cursor can.
    return {
      items: [],
      pagination: { page, limit, total: 0, maxPage, cursorRequired: true },
    };
  }

  // Compose filters for the existing ES search. `searchJobs` pages with
  // from/size; page/limit were passed alone until Oct 2026, so every page
  // returned page 1.
  const filters: Record<string, unknown> = {
    page,
    limit,
    from: searchAfter ? 0 : (page - 1) * limit,
    size: limit,
    sortBy: input.sortBy ?? 'relevance',
    ...(searchAfter ? { searchAfter } : {}),
    ...(await publicSearchFilters(input)),
  };

  const result = await searchService.searchJobs(input.query || '', filters);
  return finishPublicSearch(result, input, { page, limit, capExempt, maxPage });
}

/**
 * How many jobs a search shows (the sitemap's thin-landing check, task
 * 1.20): the same filters as `searchPublicJobs`, counted without hits.
 */
export async function countPublicJobsMatching(input: PublicJobSearchInput): Promise<number> {
  const result = await searchService.searchJobs(
    input.query || '',
    await publicSearchFilters(input),
    {
      countOnly: true,
    }
  );
  return result.total;
}

/** A public search's filters: what the visitor asked for, and only public, open jobs. */
async function publicSearchFilters(input: PublicJobSearchInput): Promise<Record<string, unknown>> {
  const filters: Record<string, unknown> = {};
  // Operator-aware skills parsing — `,` AND (default), `|` OR, `!` NOT.
  if (input.skills) {
    const { parseMultiValue, hasOperatorChars } = await import('../lib/operator-parser');
    if (hasOperatorChars(input.skills)) {
      filters.skillsBool = parseMultiValue(input.skills);
    } else {
      filters.skills = input.skills;
    }
  }
  if (input.designation) filters.designation = input.designation;
  if (input.cities) filters.cities = input.cities;
  if (input.location) filters.location = input.location;
  if (input.experienceMin != null) filters.experienceMin = input.experienceMin;
  if (input.experienceMax != null) filters.experienceMax = input.experienceMax;
  if (input.workMode) filters.workMode = input.workMode;
  if (input.jobType) filters.type = input.jobType;
  if (input.industry) filters.industry = input.industry;
  if (input.department) filters.department = input.department;
  if (input.category) filters.roleCategory = input.category;
  if (input.qualification) filters.educationRequired = input.qualification;
  if (input.shiftType) filters.shiftType = input.shiftType;
  if (input.salaryMin != null) filters.salaryMin = input.salaryMin;
  if (input.salaryMax != null) filters.salaryMax = input.salaryMax;
  if (input.postedAfter) filters.postedAfter = input.postedAfter;
  if (input.surface) filters.surface = input.surface;
  if (input.listedAfter) filters.listedAfter = input.listedAfter;
  if (input.easyApply) filters.easyApply = true;
  if (input.origin) filters.origin = input.origin;
  // Public-only filter — excludes private/confidential jobs from the board.
  filters.publicSearchable = true;
  filters.status = 'OPEN';
  return filters;
}

/** Sanitise a public search's hits, attach ratings and apply the guest cap. */
async function finishPublicSearch(
  result: Awaited<ReturnType<typeof searchService.searchJobs>>,
  input: PublicJobSearchInput,
  {
    page,
    limit,
    capExempt,
    maxPage,
  }: { page: number; limit: number; capExempt: boolean; maxPage: number }
) {
  // Sanitise + apply guest cap.
  const sanitisedItems = (result.hits as any[]).map((j) =>
    sanitiseJobForPublic(j, { authenticated: input.authenticated })
  );

  // Attach averageRating + totalReviews per job's company so the cards
  // can render the rating badge inline.
  await attachCompanyRatings(sanitisedItems);

  const capped = applyGuestResultCap(
    sanitisedItems,
    {
      page,
      limit,
      total: result.total,
    },
    {
      authenticated: capExempt,
      guestResultCap: GUEST_RESULT_CAP,
    }
  );
  return {
    ...capped,
    pagination: {
      ...capped.pagination,
      maxPage,
      // Only for those who may page on; null on the last page.
      ...(capExempt
        ? { nextCursor: (result as { nextCursor?: string | null }).nextCursor ?? null }
        : {}),
    },
  };
}

/**
 * Hydrates `company.averageRating` + `company.totalReviews` on a list
 * of job rows. Bulk one-shot fetch — no N+1.
 */
async function attachCompanyRatings(rows: Array<{ company?: { id?: string } }>): Promise<void> {
  const ids: string[] = [];
  for (const r of rows) {
    const id = r.company?.id;
    if (id && !ids.includes(id)) ids.push(id);
  }
  if (ids.length === 0) return;
  const { getAggregatesForCompanyIds } = await import('./review-aggregate.service');
  const aggMap = await getAggregatesForCompanyIds(ids);
  for (const r of rows) {
    if (!r.company || !r.company.id) continue;
    const agg = aggMap.get(r.company.id);
    (r.company as Record<string, unknown>).averageRating = agg?.averageRating ?? 0;
    (r.company as Record<string, unknown>).totalReviews = agg?.totalReviews ?? 0;
  }
}

/**
 * Fetch a single public job by slug. Strips contact + internal fields.
 *   - 404 when no matching job, expired, or `publicSearchable: false`.
 *   - Includes hiring company's public summary in `company`.
 *   - Includes top 3 related jobs from the same company / role category.
 */
export async function getPublicJobBySlug(slug: string, authenticated = false) {
  const job = await prisma.jobPost.findFirst({
    where: {
      slug,
      publicSearchable: true,
      // A soft-hidden external job (its source went quiet, or reports hid it)
      // keeps its page, with a notice, while it is out of search (master §6.4).
      OR: [{ status: 'OPEN' }, { status: 'PAUSED', origin: 'EXTERNAL' }],
    },
    include: {
      ...EXTERNAL_JOB_INCLUDE,
      company: {
        select: {
          id: true,
          slug: true,
          companyName: true,
          claimStatus: true,
          origin: true,
          tagline: true,
          logo: true,
          industry: true,
          companySize: true,
          city: true,
          state: true,
          headquarters: true,
          isVerified: true,
          companyType: true,
          website: true,
          // Read for the hiring team and Call-HR flag; the sanitiser strips them.
          ...RECRUITER_COMPANY_SELECT,
        },
      },
      screeningQuestions: {
        select: {
          id: true,
          question: true,
          questionType: true,
          isRequired: true,
          options: true,
          displayOrder: true,
        },
        orderBy: { displayOrder: 'asc' },
      },
    },
  });
  if (!job) throw new NotFoundError('Job not found or no longer accepting applications');

  // An external job: its attribution and the apply route through /go/job
  // (the raw apply link stays server-side: aggregator links are paid clicks).
  const { source: _source, externalLink: _externalLink, ...jobRow } = job;
  const external = externalJobBlock(job);
  if (external) delete (jobRow as Record<string, unknown>).externalApplyUrl;

  // Related jobs (up to 3): OpenSearch's more-like-this, native employers
  // first (master §8 row 26); when search is off, the same role category or
  // city from the database, native first. Best-effort; failures don't break
  // the response. They render as job cards, so they carry what a card shows
  // (experience, posted date, salary, an external job's source chip).
  let related: Array<Record<string, unknown>> = [];
  try {
    const relatedSelect = {
      id: true,
      slug: true,
      title: true,
      location: true,
      workMode: true,
      type: true,
      experienceMin: true,
      experienceMax: true,
      salaryMin: true,
      salaryMax: true,
      salaryDisclosed: true,
      salaryNegotiable: true,
      salaryType: true,
      currency: true,
      urgencyLevel: true,
      isFeatured: true,
      applyMethod: true,
      // Read for an external job's attribution ("Apply on acme.com"); never sent.
      externalApplyUrl: true,
      publishedAt: true,
      createdAt: true,
      origin: true,
      seoMode: true,
      status: true,
      sourcePostedAt: true,
      experienceKnown: true,
      jobTypeKnown: true,
      isConfidential: true, // lets sanitiseJobForPublic mask the employer
      ...EXTERNAL_JOB_INCLUDE,
      company: {
        select: {
          id: true,
          slug: true,
          companyName: true,
          logo: true,
          isVerified: true,
          claimStatus: true,
        },
      },
    } as const;
    // External jobs only where their source allows "related".
    const onRelated = await jobSurfaceWhere('related');
    const ids = await searchService.relatedJobIds({
      id: job.id,
      title: job.title,
      skillsRequired: job.skillsRequired,
      roleCategory: job.roleCategory,
      location: job.location,
    });
    const rows = ids?.length
      ? (
          await prisma.jobPost.findMany({
            where: {
              id: { in: ids },
              publicSearchable: true,
              status: 'OPEN',
              AND: [onRelated],
            },
            select: relatedSelect,
          })
        ).sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
      : await prisma.jobPost.findMany({
          where: {
            publicSearchable: true,
            status: 'OPEN',
            id: { not: job.id },
            OR: [
              job.roleCategory ? { roleCategory: job.roleCategory } : {},
              { location: job.location },
            ],
            AND: [onRelated],
          },
          select: relatedSelect,
          orderBy: [{ origin: 'asc' }, { publishedAt: 'desc' }],
          take: 3,
        });
    related = rows.map((row) => {
      const block = externalJobBlock(row);
      const {
        source: _source,
        externalLink: _externalLink,
        externalApplyUrl: _externalApplyUrl,
        seoMode: _seoMode,
        status: _status,
        ...card
      } = row;
      return {
        ...card,
        sourceLabel: block?.attribution?.cardLabel ?? null,
        postedAt: block?.postedAt ?? card.publishedAt ?? card.createdAt,
      };
    });
  } catch (err) {
    logger.warn('public-jobs.related fetch failed', err);
  }

  const sanitisedJob = sanitiseJobForPublic(
    {
      ...jobRow,
      // An external job shows its attribution, not a hiring team.
      hiringTeam: external ? null : hiringTeamFor(job),
      directHrContact: external ? false : directHrContactAvailable(job),
      external,
      // The state for the JobPosting address (the job keeps only its city).
      region: resolveIndiaPlace(job.location)?.state ?? null,
    },
    { authenticated }
  );
  const sanitisedRelated = related.map((r) => sanitiseJobForPublic(r, { authenticated }));
  await attachCompanyRatings([sanitisedJob, ...sanitisedRelated]);

  return {
    job: sanitisedJob,
    related: sanitisedRelated,
  };
}

/**
 * A job page that has ended (closed or expired): what its 404 needs to show
 * similar open jobs. Nothing for a job that never had a public page.
 */
export async function getEndedJobSummary(slug: string) {
  const job = await prisma.jobPost.findFirst({
    where: { slug, publicSearchable: true, status: { in: ['CLOSED', 'EXPIRED'] } },
    select: {
      title: true,
      location: true,
      isConfidential: true,
      company: { select: { companyName: true } },
    },
  });
  if (!job) throw new NotFoundError('Job not found');
  return {
    title: job.title,
    location: job.location,
    companyName: job.isConfidential ? null : (job.company?.companyName ?? null),
  };
}

/** Jobs with a public page: open ones, and soft-hidden external ones. */
const SITEMAP_JOB_WHERE = {
  publicSearchable: true,
  slug: { not: null },
  OR: [{ status: 'OPEN' as const }, { status: 'PAUSED' as const, origin: 'EXTERNAL' as const }],
};

/**
 * Cursor-paginated job list for sitemap shards. Returns 50k IDs at most
 * per call. `lastModified` reflects `updatedAt` so the sitemap honours
 * per-job freshness.
 */
export async function listPublicJobsForSitemap(opts: { cursor?: string; pageSize?: number } = {}) {
  const pageSize = Math.min(opts.pageSize ?? 50_000, 50_000);
  const rows = await prisma.jobPost.findMany({
    // Only jobs search engines may index: an external job that failed the
    // quality gate, or waits for a place in the day's quota, stays out (task
    // 1.20). A soft-hidden one keeps its entry: its page stays up and it is
    // usually back within hours.
    where: { ...SITEMAP_JOB_WHERE, ...INDEXABLE_JOB_WHERE },
    select: { id: true, slug: true, updatedAt: true },
    orderBy: { id: 'asc' },
    take: pageSize,
    ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
  });
  return rows;
}

/**
 * Count total public jobs — used by sitemap shard planner to determine
 * how many shards to allocate.
 */
export async function countPublicJobs(): Promise<number> {
  return prisma.jobPost.count({
    where: { ...SITEMAP_JOB_WHERE, ...INDEXABLE_JOB_WHERE },
  });
}
