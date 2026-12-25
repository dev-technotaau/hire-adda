import type { Request, Response, NextFunction } from 'express';
import { Router } from 'express';
import { prisma } from '../config/prisma';
import { JobStatus } from '@prisma/client';
import { cache } from '../middleware/cache';
import { etagCache } from '../middleware/etag';
import { CURATED_TAG, SEARCH_TAGS, companySlugTag, jobSlugTag } from '../services/cache-tags';
import { optionalAuth } from '../middleware/auth';
import {
  agentSearchLimiter,
  jobShareLimiter,
  publicLimiter,
  searchEventsLimiter,
  trackingLimiter,
} from '../middleware/rate-limit';
import { getTrendingJobs, getTrendingSearches } from '../utils/trending';
import * as publicCtrl from '../controllers/public.controller';
import * as searchHistoryCtrl from '../controllers/search-history.controller';
import * as searchEventsCtrl from '../controllers/search-events.controller';
import * as jobSharesCtrl from '../controllers/job-shares.controller';
import * as trackingCtrl from '../controllers/tracking.controller';
import * as curatedCtrl from '../controllers/curated.controller';
import * as publicStatsCtrl from '../controllers/public-stats.controller';
import * as agentSearchCtrl from '../controllers/agent-search.controller';
import { protect } from '../middleware/auth';
import { jobSurfaceWhere } from '../ingest/surface-scope';
import { landingStatCounts } from '../services/landing-catalogue.service';
import { maskConfidentialCompany } from '../services/public-sanitiser';

const router = Router();

// Public stats — cached for 10 minutes
router.get(
  '/stats',
  cache({ ttl: 600 }),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      // `applications` is the headline public metric: it counts something that
      // happens entirely ON the platform, so it is always accurate.
      //
      // `placements` (applications marked HIRED) is retained for API
      // compatibility but is NO LONGER SURFACED publicly — the final hire
      // happens off-platform, so employers seldom set that status and the
      // number understates reality badly. Don't put it back on a marketing
      // surface without a reliable way to capture outcomes.
      // Live jobs: native, and external ones whose source allows landing
      // counts. Companies: every company the public directory lists —
      // registered employers and the unclaimed profiles behind external
      // jobs until they opt out — the same rule as the directory's search
      // index (IN_DIRECTORY), minus hidden and merged ones. Until Oct 2026
      // only verified employers counted, under a "Verified companies" label,
      // and the homepage showed 0.
      // Candidates: registered candidate accounts, active, not suspended and
      // with their email confirmed, as the homepage's "Registered candidates"
      // says. Until 13 Nov 2026 this counted profile records, which exist only
      // once someone saves their profile (finishing or skipping onboarding, a
      // resume, a photo): 2 of 5 candidates then.
      const onLandingCounts = await jobSurfaceWhere('landingCounts');
      const [activeJobs, companies, candidates, applications, placements] =
        await prisma.$transaction([
          prisma.jobPost.count({ where: { status: JobStatus.OPEN, AND: [onLandingCounts] } }),
          prisma.companyProfile.count({
            where: {
              publicSearchable: true,
              mergedIntoId: null,
              OR: [{ claimStatus: { not: 'UNCLAIMED' } }, { seoIndexable: true }],
            },
          }),
          prisma.user.count({
            where: {
              role: 'CANDIDATE',
              isActive: true,
              isSuspended: false,
              isEmailVerified: true,
            },
          }),
          prisma.jobApplication.count(),
          prisma.jobApplication.count({ where: { status: 'HIRED' } }),
        ]);
      // Cities and job roles with open jobs, each with a page of its own (the
      // landing catalogue, rebuilt hourly): the counters the homepage and
      // About show in place of candidates and applications (13 Nov 2026).
      // Candidates and applications stay in the answer for anything reading them.
      const landing = await landingStatCounts().catch(() => null);

      res.status(200).json({
        status: 'success',
        data: {
          activeJobs,
          companies,
          cities: landing?.cities ?? 0,
          roles: landing?.roles ?? 0,
          candidates,
          applications,
          placements,
        },
      });
    } catch (error) {
      next(error);
    }
  }
);

// Job counts grouped by department — cached for 10 minutes
router.get(
  '/jobs/category-counts',
  cache({ ttl: 600 }),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const groups = await prisma.jobPost.groupBy({
        by: ['department'],
        where: {
          status: JobStatus.OPEN,
          department: { not: null },
          AND: [await jobSurfaceWhere('landingCounts')],
        },
        _count: { id: true },
      });

      const data: Record<string, number> = {};
      for (const g of groups) {
        if (g.department) {
          data[g.department] = g._count.id;
        }
      }

      res.status(200).json({ status: 'success', data });
    } catch (error) {
      next(error);
    }
  }
);

// What the Industry filters offer. IMPORTANT: above `/jobs/:slug`, which would take "industries" for a slug.
router.get(
  '/jobs/industries',
  publicLimiter,
  etagCache({ ttl: 600, publicCdnCache: true }),
  cache({ ttl: 600 }),
  publicStatsCtrl.jobIndustries
);

// Companies hiring on the job search, for its Company filter. Above `/jobs/:slug` too.
router.get(
  '/jobs/companies',
  publicLimiter,
  etagCache({ ttl: 300, publicCdnCache: true }),
  cache({ ttl: 300, tags: () => [SEARCH_TAGS.jobs] }),
  publicCtrl.jobCompanies
);

// Trending jobs & searches — cached for 60s
router.get(
  '/trending',
  cache({ ttl: 60 }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const limit = Math.min(Number(req.query.limit) || 10, 20);
      const [trendingJobs, trendingSearches] = await Promise.all([
        getTrendingJobs(limit),
        getTrendingSearches(limit),
      ]);

      // Enrich trending jobs with basic info
      const jobIds = trendingJobs.map((t) => t.jobId);
      const jobs =
        jobIds.length > 0
          ? await prisma.jobPost.findMany({
              // External jobs only where their source allows "trending".
              where: {
                id: { in: jobIds },
                status: JobStatus.OPEN,
                AND: [await jobSurfaceWhere('trending')],
              },
              select: {
                id: true,
                title: true,
                location: true,
                type: true,
                isConfidential: true,
                company: { select: { companyName: true, logo: true } },
              },
            })
          : [];
      const jobMap = new Map(jobs.map((j) => [j.id, j]));

      const enrichedJobs = trendingJobs
        .map((t) => {
          const job = jobMap.get(t.jobId);
          if (!job) return null;
          return { ...maskConfidentialCompany(job), viewCount: t.score };
        })
        .filter(Boolean);

      res.status(200).json({
        status: 'success',
        data: { trendingJobs: enrichedJobs, trendingSearches },
      });
    } catch (error) {
      next(error);
    }
  }
);

// ───────────────────────────────────────────────────────────────────────
// Public job-board + company-directory surfaces (added Phase 2 of the
// Public Jobs + Companies plan). Optional auth so authenticated users
// see the same surfaces without the guest-result soft-wall, and IP
// rate-limit so anonymous callers can't DDoS the search backend.
// ───────────────────────────────────────────────────────────────────────

router.get(
  '/jobs',
  publicLimiter,
  optionalAuth,
  etagCache({ ttl: 60, publicCdnCache: true }),
  // Cache key fragments by auth-state bucket — guests see the
  // 30-result soft-walled response, authed users see the uncapped
  // version, and server-side renders (BFF secret + `x-bff-caller: server`)
  // see the uncapped version without any signed-in detail. Without this
  // fragment one bucket could pull another's cached response.
  cache({
    ttl: 60,
    keyGenerator: (req) => `${req.originalUrl}::${publicCtrl.audienceBucket(req)}`,
    tags: () => [SEARCH_TAGS.jobs],
  }),
  publicCtrl.searchJobs
);
// The sitemaps' thin-landing check: job counts for up to 100 landing presets
// (server renders only; the controller checks).
router.post('/jobs/landing-counts', publicLimiter, publicCtrl.landingCounts);
// Search for AI agents (8 Dec 2026): what the website's /.well-known/search
// answers from. Jobs, companies, community posts and landing pages at once,
// as a signed-out visitor sees them; its own budget only (every agent counts
// for itself, server renders included). Until 11 Dec 2026 the public one
// counted it too, and its 60 a minute would now be the real limit. Cached inside.
router.get('/agent-search', agentSearchLimiter, agentSearchCtrl.search);
// An ended job's page: its title and city, so its 404 can show similar jobs.
router.get(
  '/jobs/:slug/ended',
  publicLimiter,
  etagCache({ ttl: 300, publicCdnCache: true }),
  cache({ ttl: 300, tags: (req) => [jobSlugTag(String(req.params.slug))] }),
  publicCtrl.getEndedJob
);
router.get(
  '/jobs/:slug',
  publicLimiter,
  optionalAuth,
  etagCache({ ttl: 300, publicCdnCache: true }),
  cache({ ttl: 300, tags: (req) => [jobSlugTag(String(req.params.slug))] }),
  publicCtrl.getJobBySlug
);
router.get(
  '/companies',
  publicLimiter,
  optionalAuth,
  etagCache({ ttl: 60, publicCdnCache: true }),
  cache({
    ttl: 60,
    keyGenerator: (req) => `${req.originalUrl}::${publicCtrl.audienceBucket(req)}`,
    tags: () => [SEARCH_TAGS.employers],
  }),
  publicCtrl.searchCompanies
);
// IMPORTANT: this MUST stay above `/companies/:slug` — Express matches
// routes in declaration order, and `:slug` would otherwise swallow the
// literal `featured` path (returning a 404 from getCompanyBySlug).
// Section 3 of the homepage: featured companies, ranked by recent
// posting activity. Cache-keyed identically to the slow query.
router.get(
  '/companies/featured',
  publicLimiter,
  etagCache({ ttl: 30 * 60, publicCdnCache: true }),
  cache({ ttl: 30 * 60 }),
  publicStatsCtrl.featuredCompanies
);
// What the /companies Industry filter offers (above `/companies/:slug`, as above).
router.get(
  '/companies/industries',
  publicLimiter,
  etagCache({ ttl: 600, publicCdnCache: true }),
  cache({ ttl: 600 }),
  publicStatsCtrl.companyIndustries
);
router.get(
  '/companies/:slug',
  publicLimiter,
  optionalAuth,
  etagCache({ ttl: 300, publicCdnCache: true }),
  cache({ ttl: 300, tags: (req) => [companySlugTag(String(req.params.slug))] }),
  publicCtrl.getCompanyBySlug
);
// Filterable + paginated jobs feed for the Jobs tab on the company
// detail page. Shorter TTL since this drives interactive filter UX.
router.get(
  '/companies/:slug/jobs',
  publicLimiter,
  optionalAuth,
  etagCache({ ttl: 60, publicCdnCache: true }),
  cache({ ttl: 60, tags: (req) => [companySlugTag(String(req.params.slug))] }),
  publicCtrl.getCompanyJobsBySlug
);

// ─── Search history (guest + auth) ─────────────────────────────────────
// Fed by the chip carousel on the homepage hero, listing pages, and
// candidate dashboard. Migration endpoint runs on login to promote
// guest sessions into the user's bound history.
router.get('/search-history', publicLimiter, optionalAuth, searchHistoryCtrl.list);
router.post('/search-history', publicLimiter, optionalAuth, searchHistoryCtrl.record);
router.delete('/search-history/:id', publicLimiter, optionalAuth, searchHistoryCtrl.remove);
router.post('/search-history/migrate', protect, searchHistoryCtrl.migrate);
// Search insights: a page of results shown, or a result opened from it
// (services/search-events.service.ts). Always 202; the body is checked there.
// Its own rate limit (searchEventsLimiter): reports never use up a person's
// budget for real requests.
router.post('/search-events', searchEventsLimiter, optionalAuth, searchEventsCtrl.record);
// Job shares: a link shared, a shared link opened, or a sign-in after one
// (services/job-share.service.ts). Always 202; its own rate limit, like the
// search reports.
router.post('/job-shares', jobShareLimiter, optionalAuth, jobSharesCtrl.record);

// Conversion tracking (src/tracking): the pages' funnel steps, form events,
// clicks and conversions, and the tag settings their tags read. Always 202;
// the batch is checked there. Its own rate limit (trackingLimiter).
router.post('/track', trackingLimiter, optionalAuth, trackingCtrl.record);
router.get('/tracking-config', publicLimiter, trackingCtrl.publicConfig);

// The most searched pages, the top 5,000: what the popular searches sitemap
// read whole before /sitemap/popular-searches (4 Dec 2026), kept for a
// frontend from before then. Cached for 24h, as it was.
router.get(
  '/search-aggregates',
  publicLimiter,
  etagCache({ ttl: 24 * 60 * 60, publicCdnCache: true }),
  cache({ ttl: 24 * 60 * 60 }),
  searchHistoryCtrl.aggregates
);

// What the sitemaps list: every job and company search engines may index, the
// company landing pages and the job landing pages worth indexing (server
// renders only; the controller checks).
router.get('/sitemap/jobs', publicLimiter, publicCtrl.sitemapJobs);
router.get('/sitemap/companies', publicLimiter, publicCtrl.sitemapCompanies);
router.get('/sitemap/company-reviews', publicLimiter, publicCtrl.sitemapCompanyReviews);
router.get('/sitemap/vendors', publicLimiter, publicCtrl.sitemapVendors);
router.get('/sitemap/popular-searches', publicLimiter, publicCtrl.sitemapPopularSearches);
router.get('/sitemap/company-landings', publicLimiter, publicCtrl.sitemapCompanyLandings);
router.get('/sitemap/job-landings', publicLimiter, publicCtrl.sitemapJobLandings);
router.get('/sitemap/job-landings/related', publicLimiter, publicCtrl.sitemapJobLandingsRelated);
router.get('/sitemap/vendor-landings', publicLimiter, publicCtrl.sitemapVendorLandings);
router.get('/sitemap/community', publicLimiter, publicCtrl.sitemapCommunity);

// Per-dataset newest-updatedAt, consumed by the sitemap index to stamp each
// child sitemap with a real <lastmod>. Cheap (indexed MAX per dataset) and
// cached for 10 minutes to match the sitemap index's own revalidate window.
router.get(
  '/sitemap-lastmod',
  publicLimiter,
  etagCache({ ttl: 600, publicCdnCache: true }),
  cache({ ttl: 600 }),
  publicStatsCtrl.sitemapLastmods
);

// ─── Curated listings (mega-menu + footer + SEO landings) ──────────────
// Dropped at once on any edit (the `curated` tag, which the frontend's
// menu and footer share): curated.service invalidateCache bumps it.
const curatedTags = () => [CURATED_TAG];
router.get(
  '/curated/menu',
  publicLimiter,
  etagCache({ ttl: 600, publicCdnCache: true }),
  cache({ ttl: 600, tags: curatedTags }),
  curatedCtrl.listAllForMenu
);
router.get(
  '/curated/footer',
  publicLimiter,
  etagCache({ ttl: 600, publicCdnCache: true }),
  cache({ ttl: 600, tags: curatedTags }),
  curatedCtrl.listForFooter
);
router.get(
  '/curated/by-slug/:slug',
  publicLimiter,
  etagCache({ ttl: 300, publicCdnCache: true }),
  cache({ ttl: 300, tags: curatedTags }),
  curatedCtrl.getBySlug
);
// How many results each page shows, for the cards that link to them.
// IMPORTANT: above `/curated/:type`, which would otherwise take "counts" for a type.
router.get(
  '/curated/counts',
  publicLimiter,
  etagCache({ ttl: 600, publicCdnCache: true }),
  cache({ ttl: 600, tags: curatedTags }),
  curatedCtrl.counts
);
router.get(
  '/curated/:type',
  publicLimiter,
  etagCache({ ttl: 600, publicCdnCache: true }),
  cache({ ttl: 600, tags: curatedTags }),
  curatedCtrl.listByType
);

// ─── Homepage discovery widgets — public-stats aggregates ───────────────
// Section 2: per-COMPANY_CATEGORY hiring stats (totals + sample logos).
router.get(
  '/company-categories/stats',
  publicLimiter,
  etagCache({ ttl: 60 * 60, publicCdnCache: true }),
  cache({ ttl: 60 * 60 }),
  publicStatsCtrl.companyCategoryStats
);
// Section 3 (/companies/featured) is declared earlier in this file —
// it must sit above the `/companies/:slug` route or Express matches the
// parameterized handler first and the homepage section returns empty.
// Section 4: per-role public-job counts (batched).
router.get(
  '/role-counts',
  publicLimiter,
  etagCache({ ttl: 30 * 60, publicCdnCache: true }),
  cache({ ttl: 30 * 60 }),
  publicStatsCtrl.roleCounts
);

export default router;
