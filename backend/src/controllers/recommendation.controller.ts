import { companyAccessWhere, findAccessibleCompany } from '../services/employer-context.service';
import type { Request, Response, NextFunction } from 'express';
import { sanitiseJobForCandidate } from '../services/public-sanitiser';
import { AppError } from '../middleware/error';
import prisma from '../config/prisma';
import { EXTERNAL_JOB_INCLUDE, externalJobBlock } from '../ingest/job-page';
import { jobSurfaceWhere } from '../ingest/surface-scope';
import { getContactVisibilitySet } from '../services/cv-unlock.service';
import { blocksCompany } from '../utils/blocked-companies';
import {
  CANDIDATE_CARD_SELECT,
  DISCOVERABLE_CANDIDATE,
  toCandidateCard,
  withContactPaywall,
} from '../services/candidate-visibility';
import { meterCandidateResults } from '../services/search-metering';
import { ExperienceLevel, JobType, WorkMode } from '@prisma/client';
import { enumFilter } from '../utils/enum-filter';
import {
  COMPANY_FIT_MIN,
  MATCH_BATCH,
  RECOMMEND_MIN,
  VIEWABLE_JOB_STATUSES,
  activeHiringPriorities,
  applicantStandings,
  candidatesForJob,
  companiesForCandidate,
  companyFit,
  forgetRecommendations,
  holdsPremium,
  loadCandidate,
  matchJobIds,
  oneStepAwayJobs,
  orderCompaniesByFit,
  paidCandidateVisibility,
  profileGaps,
  recommendJobIds,
  skillGapReport,
  suggestedSearches,
  summarise,
  type CandidateMatchItem,
  type CompanyFit,
  type RecommendationFilters,
} from '../matching/engine';
import { coachMatch, coachPreview } from '../matching/coach';
import { MAX_PRIORITIES, PRIORITY_OPTIONS, cleanPriorities } from '../matching/priorities';
import {
  searchPublicCompanies,
  type PublicCompanySearchInput,
} from '../services/public-companies.service';
import { JOB_MATCH_SELECT, jobFeaturesFromRow, type JobMatchRow } from '../matching/features';
import { scoreMatch } from '../matching/score';
import { DISMISS_REASONS, contextReason, type DismissReason } from '../matching/signals';
import { benefitKeysFromQuery } from '../services/job-benefit-filter';

const POSTED_WITHIN = new Set([1, 3, 7, 14, 30]);
const SORTS = new Set(['match', 'newest', 'salary']);

/**
 * GET /api/v1/recommendations/jobs
 * The candidate's recommended jobs (matching/engine.ts, 19 Nov 2026): every
 * open job that fits them at least `minMatch` (45 by default), best first,
 * a page at a time. Filters (work mode, job type, level, place, posted
 * within) narrow the whole set of matches, not a first page of them; `sort`
 * orders by match, newest or pay. Each job carries its match (score, label,
 * reasons, gaps, skills); `meta` says what the profile could add.
 *
 * Before, the engine returned its 20 best and the filters and pages worked
 * on those, so a filter often showed nothing; and the percentages were each
 * job's share of the best one's search score (the best always near 100%,
 * external jobs scaled down to 5–60%), not how well they fit.
 */
export const getRecommendedJobs = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);

    const page = Math.max(1, Math.floor(Number(req.query.page) || 1));
    const limit = Math.min(50, Math.max(1, Math.floor(Number(req.query.limit) || 20)));
    // Checked before any work is done
    const workMode = enumFilter(req.query.workMode, WorkMode, 'work mode');
    const jobType = enumFilter(req.query.type, JobType, 'job type');
    const experienceLevel = enumFilter(
      req.query.experienceLevel,
      ExperienceLevel,
      'experience level'
    );
    const location =
      typeof req.query.location === 'string' ? req.query.location.trim().slice(0, 100) : '';
    const postedWithin = Number(req.query.postedWithin);
    const minMatch = Number(req.query.minMatch);
    const sort =
      typeof req.query.sort === 'string' && SORTS.has(req.query.sort)
        ? (req.query.sort as RecommendationFilters['sort'])
        : 'match';

    const filters: RecommendationFilters = {
      ...(workMode && { workMode }),
      ...(jobType && { type: jobType }),
      ...(experienceLevel && { experienceLevel }),
      ...(location && { location }),
      ...(POSTED_WITHIN.has(postedWithin) && { postedWithin }),
      ...(Number.isFinite(minMatch) &&
        minMatch > 0 && { minMatch: Math.min(95, Math.round(minMatch)) }),
      sort,
    };
    const shownMin = filters.minMatch ?? RECOMMEND_MIN;

    const found = await recommendJobIds(req.user.id, filters, page, limit);
    if (!found) {
      res.status(200).json({
        status: 'success',
        data: {
          items: [],
          total: 0,
          page,
          limit,
          totalPages: 0,
          hasMore: false,
          meta: {
            minMatch: shownMin,
            profileGaps: [{ key: 'profile', label: 'Create your profile to get matched jobs' }],
          },
        },
      });
      return;
    }

    const { ids, total, candidate } = found;
    const c = candidate.features;
    const meta = {
      minMatch: shownMin,
      profileGaps: profileGaps(c),
      basis: {
        roles: c.roles
          .filter((r) => r.desired || r.weight >= 0.95)
          .map((r) => r.text)
          .slice(0, 4),
        skills: c.skills.length,
        places: [c.currentPlace, ...c.preferredPlaces]
          .filter((p): p is NonNullable<typeof p> => !!p)
          .map((p) => p.label)
          .filter((label, i, all) => all.indexOf(label) === i)
          .slice(0, 4),
      },
    };

    // The page's jobs as the candidate may see them. External jobs only
    // where their source allows recommendations.
    const rows = ids.length
      ? await prisma.jobPost.findMany({
          where: {
            id: { in: ids.map((i) => i.id) },
            status: 'OPEN',
            AND: [await jobSurfaceWhere('recommendations')],
          },
          include: {
            // An external job's source and apply route (it's applied to on the employer's site).
            ...EXTERNAL_JOB_INCLUDE,
            company: { select: { companyName: true, logo: true, claimStatus: true } },
          },
        })
      : [];
    const byId = new Map(rows.map((row) => [row.id, row]));

    // Internal contacts stripped; a confidential posting hides its employer.
    const items = ids
      .map(({ id }) => {
        const row = byId.get(id);
        if (!row) return null;
        const features = jobFeaturesFromRow(row as unknown as JobMatchRow);
        const match = scoreMatch(c, features);
        const { source: _source, externalLink: _externalLink, ...job } = row;
        return sanitiseJobForCandidate({
          ...job,
          external: externalJobBlock(row),
          matchScore: match.score,
          match: summarise(match),
          // Why it's here beyond its fit: "Like your search “data analyst”"
          because: contextReason(features, found.signals) ?? undefined,
        });
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    const totalPages = Math.ceil(total / limit);
    res.status(200).json({
      status: 'success',
      data: { items, total, page, limit, totalPages, hasMore: page < totalPages, meta },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/recommendations/jobs/:jobId/match
 * How the signed-in candidate fits one job: the score, each part, reasons,
 * gaps and the job's skills they have or don't list. `data` is null without
 * a profile; `meta.profileGaps` says what would sharpen it.
 */
export const getJobMatch = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const jobId = req.params.jobId as string;
    const [candidate, job] = await Promise.all([
      loadCandidate(req.user.id),
      // Only a job whose page they may open: never a draft's requirements
      prisma.jobPost.findFirst({
        where: { id: jobId, status: { in: [...VIEWABLE_JOB_STATUSES] } },
        select: JOB_MATCH_SELECT,
      }),
    ]);
    if (!job) throw new AppError('Job not found', 404, 'JOB_NOT_FOUND');
    if (!candidate) {
      res.status(200).json({
        status: 'success',
        data: null,
        meta: {
          profileGaps: [{ key: 'profile', label: 'Create your profile to see how you match' }],
        },
      });
      return;
    }
    const match = scoreMatch(candidate.features, jobFeaturesFromRow(job));
    res.status(200).json({
      status: 'success',
      data: match,
      meta: { profileGaps: profileGaps(candidate.features) },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/recommendations/jobs/:jobId/dismiss
 * Turn a recommended job down, with why when given (ROLE, LOCATION, SALARY,
 * COMPANY, SENIORITY, OTHER): later recommendations sink jobs like it.
 */
export const dismissRecommendation = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);

    const jobId = req.params.jobId as string;
    const given = (req.body as { reason?: unknown } | undefined)?.reason;
    const reason =
      typeof given === 'string' && (DISMISS_REASONS as readonly string[]).includes(given)
        ? (given as DismissReason)
        : null;

    // Verify job exists
    const job = await prisma.jobPost.findUnique({ where: { id: jobId }, select: { id: true } });
    if (!job) throw new AppError('Job not found', 404, 'JOB_NOT_FOUND');

    await prisma.dismissedRecommendation.upsert({
      where: { userId_jobId: { userId: req.user.id, jobId } },
      create: { userId: req.user.id, jobId, reason },
      update: reason ? { reason } : {},
    });
    // Their lists are made again with it
    void forgetRecommendations(req.user.id);

    res.status(200).json({ status: 'success', message: 'Recommendation dismissed' });
  } catch (error) {
    next(error);
  }
};

/** Card fields the job page's matched candidates show. */
const MATCHED_CARD_SELECT = {
  id: true,
  userId: true,
  headline: true,
  currentRole: true,
  currentCompany: true,
  experienceYears: true,
  skills: true,
  currentLocation: true,
  user: { select: { firstName: true, lastName: true } },
} as const;

/**
 * GET /api/v1/recommendations/candidates/:jobId
 * Candidates who fit one of the employer's jobs (its page), best first, each
 * with their match: the same score the candidate sees on the job. Live jobs
 * only; never the job's applicants, anyone who keeps the company away, or
 * accounts employers may not find. Says whose contact the company already
 * has (the page offers an unlock for the rest, paid from the plan's CV
 * unlocks).
 */
export const getRecommendedCandidates = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);

    const jobId = req.params.jobId as string;
    const job = await prisma.jobPost.findFirst({
      where: { id: jobId, company: companyAccessWhere(req.user.id) },
      select: { status: true, matchPriorities: true, isPremium: true, isFeatured: true },
    });
    if (!job) {
      throw new AppError('Job not found', 404, 'JOB_NOT_FOUND');
    }
    // Matches are for a live job: a draft, closed or expired one has none
    if (job.status !== 'OPEN') {
      res.status(200).json({ status: 'success', data: [] });
      return;
    }

    // Already in this job's applicants
    const [applied, priorities] = await Promise.all([
      prisma.jobApplication.findMany({ where: { jobId }, select: { candidateId: true } }),
      // The job's hiring priorities lean the order, when its plan has them
      activeHiringPriorities(req.user.id, job).catch(() => []),
    ]);
    const found = await candidatesForJob(jobId, {
      discoverableOnly: true,
      minScore: 40,
      limit: 30,
      exclude: new Set(applied.map((a) => a.candidateId)),
      perspective: 'employer',
      priorities,
    });
    if (found.length === 0) {
      res.status(200).json({ status: 'success', data: [] });
      return;
    }

    const cards = await prisma.candidateProfile.findMany({
      where: { id: { in: found.map((f) => f.row.id) } },
      select: MATCHED_CARD_SELECT,
    });
    const cardById = new Map(cards.map((card) => [card.id, card]));

    // Whose contacts the company already has (unlocked, applied to another of
    // its jobs, or delivered by Assisted Hiring): the job page offers an
    // unlock, paid from the plan's CV unlocks, only for the rest
    const { all, visible } = await getContactVisibilitySet(
      req.user.id,
      found.map((f) => f.row.userId)
    );

    const data = found
      .map(({ row, match }) => {
        const card = cardById.get(row.id);
        if (!card) return null;
        return {
          id: card.id,
          userId: card.userId,
          headline: card.headline,
          currentRole: card.currentRole,
          currentCompany: card.currentCompany,
          experienceYears: card.experienceYears,
          skills: card.skills,
          currentLocation: card.currentLocation,
          matchScore: match.score,
          match: summarise(match),
          contactUnlocked: all || visible.has(card.userId),
          user: card.user
            ? { firstName: card.user.firstName, lastName: card.user.lastName }
            : undefined,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    // Anonymous candidates the employer may not see: the stand-in (anonymous-profile.service.ts)
    const { withIdentityMask } = await import('../services/anonymous-profile.service');
    res.status(200).json({ status: 'success', data: await withIdentityMask(req.user.id, data) });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/recommendations/candidates
 * "Recommended for you" on the Find Candidates page: the candidates who fit
 * the employer's recent open jobs best, each at their best job's match (and
 * which job). Part of the CV database: the route checks the plan, as the
 * search's does.
 *
 * Sent like a search result (9 Nov 2026): the fields the cards show, with
 * `contactUnlocked`, and the email and phones only when the company may see
 * them (cv-unlock.service getContactVisibilitySet: unlocked, applied to one
 * of its jobs, delivered by Assisted Hiring, or an unlimited-unlock plan).
 * Live accounts only, and never anyone who blocked the company.
 */
export const getRecommendedCandidatesForEmployer = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);

    const limit = Math.min(Number(req.query.limit) || 10, 20);

    // Get employer's company
    const company = await findAccessibleCompany(req.user.id, {
      id: true,
      companyName: true,
    });

    if (!company) {
      res.status(200).json({ status: 'success', data: [] });
      return;
    }

    // Recent open jobs
    const recentJobs = await prisma.jobPost.findMany({
      where: { companyId: company.id, status: 'OPEN' },
      take: 5,
      orderBy: { createdAt: 'desc' },
      select: { id: true, title: true },
    });

    if (recentJobs.length === 0) {
      res.status(200).json({ status: 'success', data: [] });
      return;
    }

    // Each candidate at their best fitting job
    const best = new Map<
      string,
      { item: CandidateMatchItem; job: { id: string; title: string } }
    >();
    for (const job of recentJobs) {
      const found = await candidatesForJob(job.id, {
        discoverableOnly: true,
        minScore: 45,
        limit: 40,
        perspective: 'employer',
      });
      for (const item of found) {
        const had = best.get(item.row.id);
        if (!had || item.match.score > had.item.match.score) best.set(item.row.id, { item, job });
      }
    }
    if (best.size === 0) {
      res.status(200).json({ status: 'success', data: [] });
      return;
    }

    // Every match, so the ones left out below don't leave the list short
    const profiles = await prisma.candidateProfile.findMany({
      // Only accounts that are live (a deactivated or suspended one can't be
      // contacted) and that employers may find: not private, resume search on
      where: { id: { in: [...best.keys()] }, ...DISCOVERABLE_CANDIDATE },
      select: CANDIDATE_CARD_SELECT,
    });

    // Candidate Premium's "matched first": its holders lead equal fits, never a better one
    const { top: paid } = await paidCandidateVisibility();
    const paidFirst = (userId: string) => (paid.has(userId) ? 0 : 1);
    const shown = profiles
      // Nor anyone who asked to be kept away from this company
      .filter((c) => !blocksCompany(c.blockedCompanies ?? [], company.companyName))
      .map((c) => ({ ...c, matchScore: best.get(c.id)?.item.match.score ?? 0 }))
      .sort((a, b) => b.matchScore - a.matchScore || paidFirst(a.userId) - paidFirst(b.userId))
      .slice(0, limit);

    // Search results, as the search uses them (search-metering.ts): each new
    // candidate shown uses one; past what's left they're left out
    const metered = await meterCandidateResults(
      req.user.id,
      shown,
      (c) => c.userId,
      (n) => `Recommended candidates — ${n} new result(s) charged`
    );
    // The contact paywall, as on search results (fails closed), then what a
    // card shows (candidate-visibility.ts), with the match and its job
    const cards = (await withContactPaywall(req.user.id, metered)).map((c) => {
      const chosen = best.get(c.id);
      return {
        ...toCandidateCard(c),
        ...(chosen && { match: summarise(chosen.item.match), matchedJob: chosen.job }),
      };
    });
    // Anonymous candidates the employer may not see: the stand-in (anonymous-profile.service.ts)
    const { withIdentityMask } = await import('../services/anonymous-profile.service');
    const data = await withIdentityMask(req.user.id, cards);

    res.status(200).json({
      status: 'success',
      data,
    });
  } catch (error) {
    next(error);
  }
};

// ── Search pages (20 Nov 2026) ─────────────────────────────────────────

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `?ids=a,b,…`: the ids named, each once, at most MATCH_BATCH. */
function idsOf(value: unknown): string[] {
  if (typeof value !== 'string') return [];
  const ids = value
    .split(',')
    .map((id) => id.trim())
    .filter((id) => UUID.test(id));
  return [...new Set(ids)].slice(0, MATCH_BATCH);
}

/** A company card with its fit, when one of its jobs fits well. */
function withFit<T extends { id?: unknown }>(company: T, fits?: Map<string, CompanyFit>) {
  const fit = typeof company.id === 'string' ? fits?.get(company.id) : undefined;
  return fit && fit.score >= COMPANY_FIT_MIN ? { ...company, fit } : company;
}

/**
 * GET /api/v1/recommendations/jobs/match?ids=a,b,…
 * The candidate's match on up to 60 jobs a page lists (the public jobs
 * directory, a company's jobs tab), by job id. Those pages are the same for
 * everyone, so their badges come after them. `data` is null without a profile.
 */
export const matchListedJobs = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const matches = await matchJobIds(req.user.id, idsOf(req.query.ids));
    res.status(200).json({
      status: 'success',
      data: matches ? Object.fromEntries(matches) : null,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/recommendations/searches
 * Searches to offer the candidate on the job search ("Searches for you"):
 * the roles they want where they want them, then their recent searches.
 */
export const getSuggestedSearches = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const items = await suggestedSearches(req.user.id);
    res.status(200).json({ status: 'success', data: { items } });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/recommendations/companies/fit?ids=a,b,…
 * How up to 60 listed companies' open jobs fit the candidate, by company id:
 * only those with a job that fits well (a Good match or better). `data` is
 * null without a profile.
 */
export const getCompanyFits = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const found = await companyFit(req.user.id, idsOf(req.query.ids));
    res.status(200).json({
      status: 'success',
      data: found
        ? Object.fromEntries([...found.fits].filter(([, fit]) => fit.score >= COMPANY_FIT_MIN))
        : null,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/recommendations/companies?limit=8
 * "Companies hiring for you": the companies whose open jobs fit the
 * candidate best, as the companies search shows them, each with its fit
 * (its best job, how many fit). Companies not listed publicly are left out.
 */
export const getCompaniesForYou = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const limit = Math.min(12, Math.max(1, Math.floor(Number(req.query.limit) || 8)));
    // A few spare: a company not listed publicly drops out below
    const picks = await companiesForCandidate(req.user.id, limit + 6);
    if (!picks.length) {
      res.status(200).json({ status: 'success', data: { items: [] } });
      return;
    }
    const listed = await searchPublicCompanies({
      ids: picks.map((p) => p.companyId),
      limit: 30,
      authenticated: true,
      track: false,
    });
    const byId = new Map(
      (listed.items as Array<{ id?: string }>).map((company) => [company.id, company])
    );
    const items = picks
      .flatMap(({ companyId, fit }) => {
        const company = byId.get(companyId);
        return company ? [{ ...company, fit }] : [];
      })
      .slice(0, limit);
    res.status(200).json({ status: 'success', data: { items } });
  } catch (error) {
    next(error);
  }
};

/** How many of the companies search's first results "Best fit for you" orders. */
const FIT_WINDOW = 60;

/**
 * GET /api/v1/recommendations/companies/search
 * The companies search in the candidate's best-fit order ("Best fit for
 * you"): its first 60 (the words and filters /public/companies reads), each
 * placed by its place there blended with how its open jobs fit them; pages
 * past those keep the search's order. The /public/companies answer, each
 * company with its `fit` when one of its jobs fits well.
 */
export const searchCompaniesForYou = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const q = req.query;
    const text = (value: unknown) =>
      typeof value === 'string' && value.trim() ? value.trim().slice(0, 200) : undefined;
    const page = Math.max(1, Math.floor(Number(q.page) || 1));
    const limit = Math.min(30, Math.max(1, Math.floor(Number(q.limit) || 20)));
    const input: PublicCompanySearchInput = {
      query: text(q.q),
      curated: text(q.curated),
      industry: text(q.industry),
      location: text(q.location),
      city: text(q.city),
      cities: text(q.cities),
      size: text(q.size),
      companyType: text(q.companyType),
      category: text(q.category),
      isVerified: q.isVerified === 'true',
      hasOpenJobs: q.hasOpenJobs === 'true',
      // Benefits (28 Nov 2026, D6): companies offering any of these
      benefits: benefitKeysFromQuery(q.benefits, { forJobs: false }),
      // The companies page: nothing found is retried, and the answer says so
      correct: true,
      authenticated: true,
    };
    const start = (page - 1) * limit;

    // Past the window: the search's own page, with the fits for its badges
    if (start + limit > FIT_WINDOW) {
      const result = await searchPublicCompanies({ ...input, page, limit });
      const found = await companyFit(
        req.user.id,
        (result.items as Array<{ id?: string }>).map((c) => c.id ?? '')
      ).catch(() => null);
      res.status(200).json({
        status: 'success',
        data: { ...result, items: result.items.map((c) => withFit(c, found?.fits)) },
      });
      return;
    }

    const first = await searchPublicCompanies({ ...input, page: 1, limit: 30 });
    // The same search's second page: not counted as another search
    const second =
      first.pagination.total > 30
        ? await searchPublicCompanies({ ...input, page: 2, limit: 30, track: false })
        : null;
    const window = [...first.items, ...(second?.items ?? [])] as Array<{ id?: string }>;
    const byId = new Map(window.map((company) => [company.id ?? '', company]));
    const ordered = await orderCompaniesByFit(req.user.id, [...byId.keys()].filter(Boolean), {
      hasWords: Boolean(input.query),
    }).catch(() => null);
    const order = ordered?.order ?? [...byId.keys()];
    const items = order.slice(start, start + limit).flatMap((id) => {
      const company = byId.get(id);
      return company ? [withFit(company, ordered?.fits)] : [];
    });
    res.status(200).json({
      status: 'success',
      data: {
        items,
        pagination: { page, limit, total: first.pagination.total },
        ...('search' in first && first.search ? { search: first.search } : {}),
        ...('wordsAlone' in first && first.wordsAlone !== undefined
          ? { wordsAlone: first.wordsAlone }
          : {}),
      },
    });
  } catch (error) {
    next(error);
  }
};

// ── Candidate Premium (20 Nov 2026) ────────────────────────────────────

/**
 * GET /api/v1/recommendations/jobs/:jobId/coach
 * The match coach for one job (matching/coach.ts). Everyone gets the match;
 * a holder of Candidate Premium's coach also gets the whole coach (each
 * requirement checked, what holds the score down, the steps that would lift
 * it with the score each reaches, a verdict, an application note) and, when
 * they applied, where they stand among the job's applicants. Anyone else
 * gets how many steps there are and how high they'd reach. `data` is null
 * without a profile.
 */
export const getJobCoach = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const jobId = req.params.jobId as string;
    const [candidate, job, premium, standingOn] = await Promise.all([
      loadCandidate(req.user.id),
      prisma.jobPost.findFirst({
        where: { id: jobId, status: { in: [...VIEWABLE_JOB_STATUSES] } },
        select: JOB_MATCH_SELECT,
      }),
      holdsPremium(req.user.id, 'coach'),
      holdsPremium(req.user.id, 'standing'),
    ]);
    if (!job) throw new AppError('Job not found', 404, 'JOB_NOT_FOUND');
    if (!candidate) {
      res.status(200).json({
        status: 'success',
        data: null,
        meta: {
          premium,
          profileGaps: [{ key: 'profile', label: 'Create your profile to see how you match' }],
        },
      });
      return;
    }
    const features = jobFeaturesFromRow(job);
    const name = [req.user.firstName, req.user.lastName].filter(Boolean).join(' ') || null;
    const coach = coachMatch(candidate.features, features, { name });
    // Where they stand among its applicants: its own Premium feature
    const standing =
      premium && standingOn
        ? ((await applicantStandings(req.user.id, [jobId]).catch(() => null))?.get(jobId) ?? null)
        : null;
    res.status(200).json({
      status: 'success',
      data: {
        match: scoreMatch(candidate.features, features),
        ...(premium ? { coach, standing } : { preview: coachPreview(coach) }),
      },
      meta: { premium, profileGaps: profileGaps(candidate.features) },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/recommendations/jobs/one-step?page=&limit=
 * "One step away" (Candidate Premium): open jobs the candidate fits a little
 * that one profile step, if it's true, would lift to a 60% match or more,
 * each with that step; the highest they'd reach first. For anyone else
 * `locked` and nothing worked out (it costs real work to find them).
 */
export const getOneStepJobs = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const page = Math.max(1, Math.floor(Number(req.query.page) || 1));
    const limit = Math.min(50, Math.max(1, Math.floor(Number(req.query.limit) || 20)));
    const empty = { items: [], total: 0, page, limit, totalPages: 0, hasMore: false };
    if (!(await holdsPremium(req.user.id, 'oneStep'))) {
      res.status(200).json({ status: 'success', data: { ...empty, locked: true } });
      return;
    }
    const found = await oneStepAwayJobs(req.user.id, page, limit);
    const candidate = found ? await loadCandidate(req.user.id) : null;
    if (!found || !candidate) {
      res.status(200).json({ status: 'success', data: empty });
      return;
    }
    // The page's jobs as the candidate may see them, as their recommendations show them
    const rows = found.items.length
      ? await prisma.jobPost.findMany({
          where: {
            id: { in: found.items.map((i) => i.id) },
            status: 'OPEN',
            AND: [await jobSurfaceWhere('recommendations')],
          },
          include: {
            ...EXTERNAL_JOB_INCLUDE,
            company: { select: { companyName: true, logo: true, claimStatus: true } },
          },
        })
      : [];
    const byId = new Map(rows.map((row) => [row.id, row]));
    const items = found.items
      .map(({ id, step }) => {
        const row = byId.get(id);
        if (!row) return null;
        const match = scoreMatch(
          candidate.features,
          jobFeaturesFromRow(row as unknown as JobMatchRow)
        );
        const { source: _source, externalLink: _externalLink, ...job } = row;
        return sanitiseJobForCandidate({
          ...job,
          external: externalJobBlock(row),
          matchScore: match.score,
          match: summarise(match),
          step,
        });
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
    const totalPages = Math.ceil(found.total / limit);
    res.status(200).json({
      status: 'success',
      data: { items, total: found.total, page, limit, totalPages, hasMore: page < totalPages },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/recommendations/skill-gaps
 * Skill gaps for the candidate's target role (Candidate Premium): the skills
 * its open jobs ask most that they don't list, with how many jobs each would
 * make a Good match, and their strengths. `locked` for anyone else.
 */
export const getSkillGaps = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    if (!(await holdsPremium(req.user.id, 'skillGaps'))) {
      res.status(200).json({ status: 'success', data: null, meta: { locked: true } });
      return;
    }
    res.status(200).json({ status: 'success', data: await skillGapReport(req.user.id) });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/recommendations/priorities
 * The candidate's priorities (what matters most to them, in order), the
 * choices, and whether they're in use (Candidate Premium's smart ranking).
 */
export const getMatchPriorities = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const [profile, active] = await Promise.all([
      prisma.candidateProfile.findUnique({
        where: { userId: req.user.id },
        select: { matchPriorities: true },
      }),
      holdsPremium(req.user.id, 'ranking'),
    ]);
    res.status(200).json({
      status: 'success',
      data: {
        priorities: cleanPriorities(profile?.matchPriorities),
        options: PRIORITY_OPTIONS,
        max: MAX_PRIORITIES,
        active,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/v1/recommendations/priorities  { priorities: [...] }
 * Save the candidate's priorities, in order (at most three). Candidate
 * Premium's smart ranking; their recommendations are ordered again with them.
 */
export const setMatchPriorities = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    if (!(await holdsPremium(req.user.id, 'ranking'))) {
      throw new AppError('Your priorities come with Candidate Premium', 403, 'PREMIUM_REQUIRED');
    }
    const priorities = cleanPriorities((req.body as { priorities?: unknown }).priorities);
    const profile = await prisma.candidateProfile.findUnique({
      where: { userId: req.user.id },
      select: { id: true },
    });
    if (!profile) throw new AppError('Create your profile first', 404, 'PROFILE_NOT_FOUND');
    await prisma.candidateProfile.update({
      where: { id: profile.id },
      data: { matchPriorities: priorities },
    });
    // Their lists are made again in the new order
    void forgetRecommendations(req.user.id);
    res.status(200).json({ status: 'success', data: { priorities } });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/recommendations/applications/standing?jobIds=a,b,…
 * "How you compare" (Candidate Premium): for jobs the candidate applied to,
 * where their match sits among each job's applicants, as a band (never a
 * count), by job id. `data` is null for anyone else.
 */
/**
 * GET /api/v1/recommendations/stage-coach
 * Candidate Premium's matching for their career stage (services/stage-coach.service.ts):
 * the skills that open the most entry-level jobs near a fresher (FP1), the
 * next-level roles an experienced candidate is close to (EP2). `locked`
 * without their stage's toolkit.
 */
export const getStageCoach = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { stageCoach } = await import('../services/stage-coach.service');
    const data = await stageCoach(req.user.id);
    if (!data) throw new AppError('Candidate profile not found', 404);
    res.status(200).json({ status: 'success', data });
  } catch (error) {
    next(error);
  }
};

export const getApplicantStandings = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    if (!(await holdsPremium(req.user.id, 'standing'))) {
      res.status(200).json({ status: 'success', data: null, meta: { locked: true } });
      return;
    }
    const jobIds = idsOf(req.query.jobIds);
    const standings = await applicantStandings(req.user.id, jobIds);
    // Among their peers too (STAGE-FEATURES FP3, EP3): freshers among
    // freshers, the rest among similar years, with their stage's toolkit
    const { peerStandings } = await import('../services/stage-coach.service');
    const peers = await peerStandings(req.user.id, jobIds).catch(() => null);
    res.status(200).json({
      status: 'success',
      data: Object.fromEntries(
        [...standings].map(([jobId, standing]) => [
          jobId,
          peers?.standings.has(jobId)
            ? { ...standing, peers: { label: peers.label, ...peers.standings.get(jobId)! } }
            : standing,
        ])
      ),
    });
  } catch (error) {
    next(error);
  }
};
