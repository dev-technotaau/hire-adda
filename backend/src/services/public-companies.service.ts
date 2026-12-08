/**
 * Public-companies service. Mirrors `public-jobs.service.ts` for the
 * /companies surface.
 *
 * For listing, we go through ES (`searchService.searchCompanies` —
 * added in Phase 4). For detail, we hit Prisma + Cloudinary URLs and
 * include up to 6 active jobs from the same company.
 */
import {
  CompanyType,
  type CompanyClaimStatus,
  type CompanyProfile,
  type Prisma,
} from '@prisma/client';
import { prisma } from '../config/prisma';
import {
  applyGuestResultCap,
  guestCapExempt,
  isDrawnCover,
  sanitiseCompanyForPublic,
} from './public-sanitiser';
import { maskUndisclosedSalary, sanitiseJobForPublic } from './public-sanitiser';
import { NotFoundError } from '../exceptions';
import { searchService } from './search.service';
import logger from '../config/logger';
import { jobSurfaceWhere } from '../ingest/surface-scope';
import { EXTERNAL_JOB_INCLUDE, externalJobBlock } from '../ingest/job-page';
import { getBySlug } from './curated.service';
import { isCompanyListing } from './curated-filters';
import { placeLevelOf, placeNamesWithin } from '../ingest/geo/india-districts';
import { placeNamesOf, placeStatesOf } from './places/db';
import {
  locationPillFacet,
  locationPillIndex,
  locationPillMatch,
  type LocationPillIndex,
} from './places/location-pills';
import type { PlaceSearchSummary } from './places/summary';
import {
  LISTED_COMPANY_WHERE,
  companyIdsForPreset,
  companyIdsWithOpenJobs,
  openJobCounts,
} from './curated-companies';
import { enumCondition, picksOf, textPicksOf } from '../lib/filter-picks';
import { videoLink } from '../community/links';
import type { ListedVideo } from '../community/listed';

/**
 * What a company page's job cards read beyond the card fields: an external
 * job's source (for its chip) and its apply link (for the chip's wording;
 * never sent).
 */
export const COMPANY_JOB_CARD_SELECT = {
  applyMethod: true,
  origin: true,
  status: true,
  seoMode: true,
  sourcePostedAt: true,
  experienceKnown: true,
  jobTypeKnown: true,
  externalApplyUrl: true,
  // The card's snippet and up to 3 of what the job offers (28 Nov 2026)
  summary: true,
  benefitItems: true,
  jobPerks: true,
  accommodationProvided: true,
  relocationAssistance: true,
  ...EXTERNAL_JOB_INCLUDE,
} as const;

type CompanyJobRow = Parameters<typeof externalJobBlock>[0] & {
  source?: unknown;
  externalLink?: unknown;
  externalApplyUrl?: string | null;
  publishedAt: Date | null;
  createdAt: Date;
};

/** A company page's job card: an external job's source chip and real posted date. */
export function companyJobCard<T extends CompanyJobRow>(
  row: T,
  company: { companyName: string; claimStatus: CompanyClaimStatus }
) {
  const block = externalJobBlock({ ...row, company });
  const {
    source: _source,
    externalLink: _externalLink,
    externalApplyUrl: _externalApplyUrl,
    status: _status,
    seoMode: _seoMode,
    ...card
  } = row;
  // Pay the employer didn't disclose stays hidden wherever a card goes (the
  // followed companies' jobs too, which don't pass the public sanitiser)
  return maskUndisclosedSalary({
    ...card,
    sourceLabel: block?.attribution?.cardLabel ?? null,
    postedAt: block?.postedAt ?? card.publishedAt ?? card.createdAt,
  });
}

export interface PublicCompanySearchInput {
  query?: string;
  /** A curated page's slug: its saved filter, beneath the visitor's own choices. */
  curated?: string;
  industry?: string;
  /** The location box's entries, "|"-separated (services/places) */
  location?: string;
  /** The picked entries' place ids, aligned with `location`'s */
  place?: string;
  city?: string;
  cities?: string;
  size?: string;
  companyType?: string;
  /** The older name of `companyType`, which old links still send. */
  category?: string;
  isVerified?: boolean;
  hasOpenJobs?: boolean;
  /** Benefits (28 Nov 2026, D6): companies offering any of these catalogue keys */
  benefits?: string[];
  /**
   * "Featured" mode — when true, returns companies ranked by recent
   * posting activity (last 60 days). Drives /companies?featured=true
   * landings from the homepage Section 3 "View all companies" CTA.
   */
  featured?: boolean;
  sortBy?: 'relevance' | 'recency' | 'openJobsCount' | 'alphabetical';
  /**
   * These companies only (by id): a signed-in candidate's "companies hiring
   * for you" (matching/engine.ts, 20 Nov 2026). Never from the address.
   */
  ids?: string[];
  page?: number;
  limit?: number;
  /** A search that finds nothing is retried, corrected or loosened (the companies page). */
  correct?: boolean;
  /**
   * False: not counted as a search (a second page fetched for the same one:
   * "Best fit for you" reads two, matching/engine.ts). Never from the address.
   */
  track?: boolean;
  authenticated?: boolean;
  /**
   * A server-side render (feeds, sitemaps, landing pages; see
   * `isServerRender`): no guest cap, but sanitised like a guest.
   */
  serverRender?: boolean;
}

const GUEST_RESULT_CAP = 30;
const MAX_PAGE_SIZE = 30;

export async function searchPublicCompanies(input: PublicCompanySearchInput) {
  // The cap is a sign-in prompt for people searching by words; server renders
  // aren't people, and browsing pages through to the end for everyone
  const capExempt = guestCapExempt(input);
  const limit = Math.min(input.limit ?? 20, MAX_PAGE_SIZE);
  const page = Math.max(input.page ?? 1, 1);

  if (input.curated) {
    return finishCompanyList(await curatedCompanySearch(input.curated, input, page, limit), {
      page,
      limit,
      capExempt,
    });
  }

  // Featured mode — delegates to the public-stats featured ranker.
  // The ranker handles cold-start (when no recent posting activity
  // exists) by falling back to verified-company-by-recency, so this
  // path always returns a stable list.
  if (input.featured) {
    const { listFeaturedCompanies } = await import('./public-stats.service');
    const all = await listFeaturedCompanies(limit * page);
    const offset = (page - 1) * limit;
    const slice = all.slice(offset, offset + limit);
    const total = all.length;
    const sanitised = slice.map((c) => sanitiseCompanyForPublic(c));
    return applyGuestResultCap(
      sanitised,
      { page, limit, total },
      { authenticated: capExempt, guestResultCap: GUEST_RESULT_CAP }
    );
  }

  const filters: Record<string, unknown> = {
    page,
    limit,
    sortBy: input.sortBy ?? 'relevance',
    publicSearchable: true,
  };
  if (input.industry) filters.industry = input.industry;
  if (input.location) filters.location = input.location;
  if (input.place) filters.place = input.place;
  if (input.city) filters.city = input.city;
  if (input.cities) filters.cities = input.cities;
  if (input.size) filters.companySize = input.size;
  const companyType = input.companyType ?? input.category;
  if (companyType) filters.companyType = companyType;
  if (input.isVerified) filters.isVerified = input.isVerified;
  if (input.benefits?.length) filters.benefits = input.benefits;
  // The directory's index doesn't hold who is hiring: ask for them by id.
  if (input.hasOpenJobs) filters.ids = await companyIdsWithOpenJobs(1);
  // Given companies only; with "who is hiring" too, the ones in both
  if (input.ids) {
    const hiring = Array.isArray(filters.ids) ? new Set(filters.ids as string[]) : null;
    filters.ids = hiring ? input.ids.filter((id) => hiring.has(id)) : input.ids;
  }

  // Until Phase 4 ships `searchService.searchCompanies`, this falls
  // back to a Prisma query so the public surface still works on day 1.
  // Phase 4 swaps the body of this branch for the ES path.
  let result: { items: any[]; total: number };
  // What the location box was read as (services/places)
  let places: PlaceSearchSummary | undefined;
  // The words found nothing as typed: what was searched instead
  let search: { correctedQuery?: string; originalQuery?: string; relaxed: boolean } | null = null;
  try {
    const es = await searchService.searchCompanies(input.query || '', filters, {
      correct: input.correct,
      track: input.track,
    });
    result = { items: es.hits, total: es.total };
    places = es.places;
    if (es.correctedQuery || es.relaxed) {
      search = {
        correctedQuery: es.correctedQuery,
        originalQuery: es.originalQuery,
        relaxed: es.relaxed === true,
      };
    }
  } catch (err) {
    logger.warn('public-companies search — ES failed, falling back to Prisma', err);
    result = await prismaCompanyFallback(input, page, limit);
  }

  // ES employer docs indexed before the logo field was added have no `logo`
  // in their `_source`, so the card renders the Building2 placeholder. Hydrate
  // the logo (+ variants) from the DB for any hit missing it — reindex-free.
  const needLogo = (result.items as Array<{ id?: string; logo?: string | null }>).filter(
    (c) => c?.id && !c.logo
  );
  if (needLogo.length > 0) {
    const logoRows = await prisma.companyProfile.findMany({
      where: { id: { in: needLogo.map((c) => c.id as string) } },
      select: { id: true, logo: true, logoVariants: true },
    });
    const logoById = new Map(logoRows.map((r) => [r.id, r]));
    for (const c of result.items as Array<{
      id?: string;
      logo?: string | null;
      logoVariants?: unknown;
    }>) {
      if (c?.id && !c.logo) {
        const row = logoById.get(c.id);
        if (row) {
          c.logo = row.logo;
          c.logoVariants = row.logoVariants;
        }
      }
    }
  }

  const list = await finishCompanyList(result, { page, limit, capExempt });
  // The companies page's words that found nothing: how many listed companies
  // they find alone, with no filter (search insights: the words found
  // nothing, or the filters left nothing). 0 without filters.
  const words = input.query?.trim();
  let wordsAlone: number | undefined;
  if (input.correct && words && result.total === 0) {
    const narrowed = Object.keys(filters).some(
      (key) => !['page', 'limit', 'sortBy', 'publicSearchable'].includes(key)
    );
    wordsAlone = narrowed
      ? await searchService
          .searchCompanies(words, { page: 1, limit: 1 }, { track: false })
          .then((r) => r.total)
          .catch(() => undefined)
      : 0;
  }
  return {
    ...list,
    ...(search ? { search } : {}),
    ...(wordsAlone !== undefined ? { wordsAlone } : {}),
    // What the location box was read as
    ...(places ? { places } : {}),
  };
}

/** Sanitise a company list, attach ratings and apply the guest cap. */
async function finishCompanyList(
  result: { items: any[]; total: number },
  { page, limit, capExempt }: { page: number; limit: number; capExempt: boolean }
) {
  const sanitised = result.items.map((c) => sanitiseCompanyForPublic(c));
  // Attach averageRating + totalReviews per company so cards render the
  // rating badge without an N+1 fetch. Aggregate row may be missing
  // for companies with zero reviews — degrade to (0, 0).
  const companyIds = sanitised.map((c) => c.id).filter((id): id is string => !!id);
  if (companyIds.length > 0) {
    const { getAggregatesForCompanyIds } = await import('./review-aggregate.service');
    const aggMap = await getAggregatesForCompanyIds(companyIds);
    for (const c of sanitised) {
      const agg = c.id ? aggMap.get(c.id) : undefined;
      (c as Record<string, unknown>).averageRating = agg?.averageRating ?? 0;
      (c as Record<string, unknown>).totalReviews = agg?.totalReviews ?? 0;
    }
  }
  return applyGuestResultCap(
    sanitised,
    { page, limit, total: result.total },
    {
      authenticated: capExempt,
      guestResultCap: GUEST_RESULT_CAP,
    }
  );
}

/** What a visitor picked in the sidebar, as database conditions (lib/filter-picks.ts). */
function pickedCompanyConditions(input: PublicCompanySearchInput) {
  const conditions: Prisma.CompanyProfileWhereInput[] = [];
  const industries = textPicksOf(input.industry);
  if (industries.length > 0) {
    conditions.push({
      OR: industries.map((value) => ({
        industry: { equals: value, mode: 'insensitive' as const },
      })),
    });
  }
  const sizes = picksOf(input.size).picked;
  if (sizes.length > 0) conditions.push({ companySize: { in: sizes } });
  const companyType = input.companyType ?? input.category;
  if (companyType) {
    conditions.push({
      companyType: enumCondition(companyType, CompanyType) as Prisma.EnumCompanyTypeNullableFilter,
    });
  }
  if (input.isVerified) conditions.push({ isVerified: true });
  // Benefits: any of the picks in the company's list
  if (input.benefits?.length) {
    conditions.push({
      OR: input.benefits.map((key) => ({ benefitItems: { array_contains: [{ key }] } })),
    });
  }
  if (input.hasOpenJobs) {
    conditions.push({ jobs: { some: { status: 'OPEN', publicSearchable: true } } });
  }
  // A candidate's own list (no ids given means no such narrowing; none means none)
  if (input.ids) conditions.push({ id: { in: input.ids } });
  return conditions;
}

/** What a company card shows. */
const COMPANY_CARD_SELECT = {
  id: true,
  slug: true,
  companyName: true,
  tagline: true,
  logo: true,
  industry: true,
  companySize: true,
  city: true,
  state: true,
  headquarters: true,
  isVerified: true,
  companyType: true,
} as const;

/**
 * A curated company page: the same companies its count says, most open jobs
 * first (the directory's index holds neither what they are hiring for nor how
 * much), narrowed by whatever the visitor picked.
 */
/**
 * Companies in a place: a city by its name; a district or a state by any of
 * its towns (and a state by the company's own state), as the companies
 * search reads them (search.service companyLocationNames).
 */
function companyPlaceConditions(place: string): Prisma.CompanyProfileWhereInput[] {
  // Any town within the place it names (services/places): the more names
  // the place search knows (every district, India Post's towns), and a
  // location box's several entries ("Pune|Mumbai")
  const within = placeNamesOf(place, 300);
  if (within === null) return [{}];
  const extra: Prisma.CompanyProfileWhereInput[] =
    within.length > 0
      ? [
          { city: { in: within, mode: 'insensitive' } },
          { locations: { hasSome: within } },
          ...placeStatesOf(place).map((state) => ({
            state: { equals: state, mode: 'insensitive' as const },
          })),
        ]
      : [];
  return [...companyNameConditions(place), ...extra];
}

/** Companies in a place by its name as typed (and a district's or state's towns) */
function companyNameConditions(place: string): Prisma.CompanyProfileWhereInput[] {
  const level = placeLevelOf(place);
  if (level.level === 'district' || level.level === 'state') {
    const names = [
      ...placeNamesWithin(
        level.level === 'district' ? { district: level.district } : { state: level.state }
      ),
    ];
    return [
      { city: { in: names } },
      { locations: { hasSome: names } },
      ...(level.level === 'state'
        ? [{ state: { equals: level.state, mode: 'insensitive' as const } }]
        : []),
    ];
  }
  return [
    { city: { contains: place, mode: 'insensitive' as const } },
    { state: { contains: place, mode: 'insensitive' as const } },
    { headquarters: { contains: place, mode: 'insensitive' as const } },
    { locations: { has: place } },
  ];
}

async function curatedCompanySearch(
  slug: string,
  input: PublicCompanySearchInput,
  page: number,
  limit: number
): Promise<{ items: any[]; total: number }> {
  const row = /^[a-z0-9-]{1,120}$/.test(slug) ? await getBySlug(slug) : null;
  if (!row?.isPublic || !isCompanyListing(row.type)) return { items: [], total: 0 };
  let ids = await companyIdsForPreset(row.filterPreset);

  const narrowed = pickedCompanyConditions(input);
  if (input.query) {
    narrowed.push({
      OR: [
        { companyName: { contains: input.query, mode: 'insensitive' } },
        { description: { contains: input.query, mode: 'insensitive' } },
        { industry: { contains: input.query, mode: 'insensitive' } },
      ],
    });
  }
  const places = [input.location, input.city, ...(input.cities?.split(',') ?? [])]
    .map((place) => place?.trim())
    .filter((place): place is string => Boolean(place));
  if (places.length > 0) {
    narrowed.push({ OR: places.flatMap(companyPlaceConditions) });
  }
  if (narrowed.length > 0 && ids.length > 0) {
    const kept = await prisma.companyProfile.findMany({
      where: { id: { in: ids }, AND: narrowed },
      select: { id: true },
    });
    const keptIds = new Set(kept.map((k) => k.id));
    ids = ids.filter((id) => keptIds.has(id));
  }

  const pageIds = ids.slice((page - 1) * limit, page * limit);
  const [rows, open] = await Promise.all([
    prisma.companyProfile.findMany({
      where: { id: { in: pageIds } },
      select: COMPANY_CARD_SELECT,
    }),
    openJobCounts(pageIds),
  ]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  return {
    total: ids.length,
    items: pageIds.flatMap((id) => {
      const company = byId.get(id);
      return company ? [{ ...company, openJobsCount: open.get(id) ?? 0 }] : [];
    }),
  };
}

/**
 * Prisma fallback for company search — used when ES isn't ready or
 * fails. Fewer features than the ES path but still functional.
 */
async function prismaCompanyFallback(input: PublicCompanySearchInput, page: number, limit: number) {
  // Unclaimed profiles (external jobs) are listed until the employer opts out (§3.18).
  const where: any = {
    publicSearchable: true,
    OR: [{ claimStatus: { not: 'UNCLAIMED' } }, { seoIndexable: true }],
  };
  const conditions = pickedCompanyConditions(input);
  // Beside the listing rule above, not in its place: an opted-out unclaimed
  // profile came back whenever words were typed
  if (input.query) {
    conditions.push({
      OR: [
        { companyName: { contains: input.query, mode: 'insensitive' } },
        { description: { contains: input.query, mode: 'insensitive' } },
        { industry: { contains: input.query, mode: 'insensitive' } },
      ],
    });
  }
  if (input.city) where.city = input.city;
  where.AND = conditions;

  const [items, total] = await Promise.all([
    prisma.companyProfile.findMany({
      where,
      select: COMPANY_CARD_SELECT,
      orderBy:
        input.sortBy === 'alphabetical'
          ? { companyName: 'asc' }
          : input.sortBy === 'recency'
            ? { updatedAt: 'desc' }
            : { isVerified: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.companyProfile.count({ where }),
  ]);

  return { items, total };
}

/**
 * Detail page for `/companies/{slug}`. Includes up to 6 most-recent
 * public jobs from this company.
 */
export async function getPublicCompanyBySlug(
  slug: string,
  authenticated = false,
  viewerUserId: string | null = null
) {
  const company = await prisma.companyProfile.findFirst({
    where: {
      slug,
      publicSearchable: true,
    },
  });
  if (!company) {
    // A profile merged into a registered employer's own: its page moves there.
    const merged = await prisma.companyProfile.findFirst({
      where: { slug, mergedIntoId: { not: null } },
      select: { mergedInto: { select: { slug: true, publicSearchable: true } } },
    });
    if (merged?.mergedInto?.slug && merged.mergedInto.publicSearchable) {
      return { redirectTo: { slug: merged.mergedInto.slug } };
    }
    throw new NotFoundError('Company not found');
  }
  // Suppress lint for unused viewerUserId — kept on the function
  // signature for callers that want it; intentionally unused here.
  void viewerUserId;
  return buildPublicCompanyDetail(company, { authenticated });
}

/**
 * What the company page (`/companies/{slug}`) shows of a company: the
 * company as the public sees it, up to 6 of its open jobs, the counts, its
 * follower count and its review aggregate. The public page and the
 * employer's own preview (`getCompanyPreview`) both use it, so the preview
 * is the page.
 */
async function buildPublicCompanyDetail(
  company: CompanyProfile,
  { authenticated }: { authenticated: boolean }
) {
  // An unclaimed profile the external jobs engine created: shown with a
  // "hasn't joined Hire Adda" note, indexed and reviewed like any company
  // page until the employer opts out, unless a super-admin turned its
  // reviews off (external-jobs-free-routes-scope.md §3.18).
  const unclaimed = company.claimStatus === 'UNCLAIMED';
  const { getGlobalSettings } = await import('../ingest/policy/global-settings');
  const reviewsOpen = !unclaimed || (await getGlobalSettings()).unclaimedReviews !== 'off';
  const onCompanyPages = await jobSurfaceWhere('companyPages');

  // Confidential postings are never listed or counted under their employer:
  // the company page itself would name the company they hide.
  const jobs = await prisma.jobPost.findMany({
    where: {
      companyId: company.id,
      publicSearchable: true,
      status: 'OPEN',
      isConfidential: false,
      AND: [onCompanyPages],
    },
    select: {
      id: true,
      slug: true,
      title: true,
      location: true,
      workMode: true,
      experienceMin: true,
      experienceMax: true,
      type: true,
      salaryMin: true,
      salaryMax: true,
      salaryDisclosed: true,
      currency: true,
      createdAt: true,
      publishedAt: true,
      isFeatured: true,
      isPremium: true,
      urgencyLevel: true,
      ...COMPANY_JOB_CARD_SELECT,
    },
    orderBy: { publishedAt: 'desc' },
    take: 6,
  });
  const jobCards = jobs.map((row) => companyJobCard(row, company));

  // Follow stats — followersCount is public (same for all viewers,
  // safe to share through CDN/Redis caches). `isFollowing` is
  // intentionally NOT included in this response: it varies per-user
  // and would leak across cache entries if included. Frontend reads
  // it from the dedicated /companies/:slug/follow-status endpoint
  // which uses a per-user cache key.
  const { getStatus } = await import('./company-follow.service');
  const followStatus = await getStatus(null, company.id);

  // Review aggregate — populated by the BullMQ aggregate worker. Falls
  // back to zero when no reviews exist; same row is shared across all
  // viewers so it's safe under per-route CDN/Redis caches.
  const aggregate = await prisma.companyReviewAggregate.findUnique({
    where: { companyId: company.id },
    select: {
      totalReviews: true,
      averageOverall: true,
      topJobProfiles: true,
    },
  });

  // "Claim this company": an unclaimed profile, or a registered company whose
  // account was never verified (services/company-claim.service.ts).
  const { claimabilityOf } = await import('./company-claim.service');
  const owner = company.userId
    ? await prisma.user.findUnique({
        where: { id: company.userId },
        select: {
          id: true,
          role: true,
          email: true,
          firstName: true,
          lastName: true,
          isActive: true,
          isSuspended: true,
        },
      })
    : null;
  const claimable = claimabilityOf({ ...company, user: owner }).claimable;

  // A Vimeo video's picture, for the page's VideoObject (4 Dec 2026): asked of
  // Vimeo in the background, never while a visitor waits
  const video = company.companyVideoUrl ? videoLink(company.companyVideoUrl) : null;
  let videoPicture: string | null = null;
  if (video?.kind === 'vimeo') {
    const { vimeoThumbnail } = await import('../utils/vimeo-thumbnail');
    videoPicture = await vimeoThumbnail(video.id, video.hash, { wait: false });
  }

  return {
    company: sanitiseCompanyForPublic(company),
    unclaimed,
    claimable,
    videoPicture,
    // Search engines: an unclaimed profile is indexed until the employer opts out (§3.18).
    noindex: unclaimed && !company.seoIndexable,
    reviewsOpen,
    jobs: jobCards.map((j) => sanitiseJobForPublic(j, { authenticated })),
    openJobsCount: await prisma.jobPost.count({
      where: {
        companyId: company.id,
        publicSearchable: true,
        status: 'OPEN',
        isConfidential: false,
        AND: [onCompanyPages],
      },
    }),
    followersCount: followStatus.followersCount,
    averageRating: reviewsOpen ? (aggregate?.averageOverall ?? 0) : 0,
    totalReviews: reviewsOpen ? (aggregate?.totalReviews ?? 0) : 0,
    topJobProfiles:
      reviewsOpen && Array.isArray(aggregate?.topJobProfiles) ? aggregate.topJobProfiles : [],
  };
}

/**
 * The employer's own company page as candidates see it (Company profile →
 * Preview as candidate, 11 Nov 2026): the same data the public page gets,
 * as a signed-in candidate gets it, fresh (no page cache) and whether or not
 * the page is public just now. `preview` says if candidates can open it, and
 * why not: the company's "Show company profile" setting is off, or a review
 * holds the company.
 */
export async function getCompanyPreview(userId: string) {
  const { companyAccessWhere } = await import('./employer-context.service');
  const company = await prisma.companyProfile.findFirst({ where: companyAccessWhere(userId) });
  if (!company) throw new NotFoundError('Set up your company profile first');
  const detail = await buildPublicCompanyDetail(company, { authenticated: true });
  return {
    ...detail,
    preview: {
      slug: company.slug,
      visible: company.publicSearchable,
      hiddenReason: company.publicSearchable
        ? null
        : company.integrityStatus !== 'CLEAR'
          ? ('REVIEW' as const)
          : ('SETTING' as const),
    },
  };
}

/** The Jobs tab of the employer's own preview: the same feed, by company, public or not. */
export async function getCompanyPreviewJobs(
  userId: string,
  input: Omit<CompanyJobsFilterInput, 'slug'>
) {
  const { companyAccessWhere } = await import('./employer-context.service');
  const company = await prisma.companyProfile.findFirst({
    where: companyAccessWhere(userId),
    select: { id: true },
  });
  if (!company) throw new NotFoundError('Set up your company profile first');
  return getCompanyJobs({ ...input, slug: '', companyId: company.id, authenticated: true });
}

/**
 * Filterable, paginated company-jobs feed — used by the Jobs tab on
 * the public company-detail page (and the employer's own preview).
 *
 * Returns:
 *   - items: paginated, sanitised public job rows
 *   - pagination: page/limit/total
 *   - facets: per-filter distinct values + counts, scoped to THIS
 *     company's actively-posted public jobs. Empty values are
 *     omitted so the pill UI only shows options the visitor can
 *     actually pick.
 */

export interface CompanyJobsFilterInput {
  slug: string;
  /** The employer's own preview: the company by id, public or not (slug unused) */
  companyId?: string;
  jobType?: string | string[];
  workMode?: string | string[];
  location?: string | string[];
  experienceLevel?: string | string[];
  department?: string | string[];
  page?: number;
  limit?: number;
  authenticated?: boolean;
}

interface FacetBucket {
  value: string;
  count: number;
  /** What its pill says, when not the value (a place's name) */
  label?: string;
}

/** Most of a company's jobs with other locations read for its Location pills */
const MULTI_LOCATION_JOBS_READ = 5000;

/**
 * A company's Location pills by place (services/places/location-pills):
 * its open jobs' distinct locations, counted in one grouped query, and its
 * jobs with other locations besides their own.
 */
async function companyLocationPills(
  baseWhere: Prisma.JobPostWhereInput
): Promise<LocationPillIndex> {
  const [groups, multi] = await Promise.all([
    prisma.jobPost.groupBy({
      by: ['location'],
      where: baseWhere,
      _count: { _all: true },
    }),
    prisma.jobPost.findMany({
      where: { AND: [baseWhere, { additionalLocations: { isEmpty: false } }] },
      select: { id: true, location: true, additionalLocations: true },
      orderBy: { publishedAt: 'desc' },
      take: MULTI_LOCATION_JOBS_READ,
    }),
  ]);
  return locationPillIndex(
    groups.map((g) => ({ location: g.location, count: g._count._all })),
    multi
  );
}

export async function getCompanyJobs(input: CompanyJobsFilterInput) {
  const limit = Math.min(input.limit ?? 10, 30);
  const page = Math.max(input.page ?? 1, 1);

  const company = await prisma.companyProfile.findFirst({
    where: input.companyId ? { id: input.companyId } : { slug: input.slug, publicSearchable: true },
    select: { id: true, companyName: true, claimStatus: true },
  });
  if (!company) throw new NotFoundError('Company not found');

  // Codes (job type, work mode, experience) never hold a comma, so several can
  // come comma-separated
  const toArray = (v: string | string[] | undefined): string[] | undefined => {
    if (!v) return undefined;
    const arr = Array.isArray(v)
      ? v
      : v
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
    return arr.length > 0 ? arr : undefined;
  };
  // A location or a department is a name that can hold a comma ("Jaipur,
  // Rajasthan", "Sales, Marketing"): each is one value, exactly as its pill
  // sends it (the facet below). Until 11 Nov 2026 they were split too, so the
  // "Jaipur, Rajasthan" pill asked for "Jaipur" or "Rajasthan" and found none.
  // A Location pill sends its place's id since 3 Dec 2026; a link with a
  // location's text still finds it (locationPillMatch).
  const wholeValues = (v: string | string[] | undefined): string[] | undefined => {
    const arr = (Array.isArray(v) ? v : v ? [v] : []).filter((s) => s.trim() !== '');
    return arr.length > 0 ? arr : undefined;
  };

  const jobTypes = toArray(input.jobType);
  const workModes = toArray(input.workMode);
  const locations = wholeValues(input.location);
  const expLevels = toArray(input.experienceLevel);
  const departments = wholeValues(input.department);

  const baseWhere = {
    companyId: company.id,
    publicSearchable: true,
    status: 'OPEN' as const,
    isConfidential: false, // see getPublicCompanyBySlug
    // External jobs only where their source allows company pages.
    AND: [await jobSurfaceWhere('companyPages')],
  };

  // The Location pills by place, one per city whatever its spellings
  // (services/places/location-pills). Read first when one is picked: its
  // jobs are the ones it counts. Awaited below either way.
  const locationPills = companyLocationPills(baseWhere);
  locationPills.catch(() => undefined);
  let locationWhere: Prisma.JobPostWhereInput | null = null;
  if (locations) {
    const match = locationPillMatch(await locationPills, locations);
    locationWhere = {
      OR: [
        { location: { in: match.locations } },
        ...(match.ids.length > 0 ? [{ id: { in: match.ids } }] : []),
      ],
    };
  }

  // Filtered where — the actual results query.
  const filteredWhere = {
    ...baseWhere,
    // A job whose source states no job type isn't counted as one.
    ...(jobTypes ? { type: { in: jobTypes as any }, jobTypeKnown: true } : {}),
    ...(workModes ? { workMode: { in: workModes as any } } : {}),
    ...(locationWhere ? { AND: [...baseWhere.AND, locationWhere] } : {}),
    ...(expLevels ? { experienceLevel: { in: expLevels as any } } : {}),
    ...(departments ? { department: { in: departments } } : {}),
  } as Record<string, unknown>;

  // Page items + total count.
  const [items, total] = await prisma.$transaction([
    prisma.jobPost.findMany({
      where: filteredWhere,
      select: {
        id: true,
        slug: true,
        title: true,
        location: true,
        workMode: true,
        experienceMin: true,
        experienceMax: true,
        type: true,
        salaryMin: true,
        salaryMax: true,
        salaryDisclosed: true,
        currency: true,
        createdAt: true,
        publishedAt: true,
        isFeatured: true,
        isPremium: true,
        urgencyLevel: true,
        experienceLevel: true,
        department: true,
        ...COMPANY_JOB_CARD_SELECT,
      },
      orderBy: [{ isFeatured: 'desc' }, { publishedAt: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.jobPost.count({ where: filteredWhere }),
  ]);

  // Facet buckets — distinct values + counts across THIS company's
  // OPEN public jobs (NOT the filtered subset, so pills always show
  // every option the company has, even when the visitor has narrowed
  // results). One groupBy per facet, each on the same small base set so
  // latency stays low; the Location pills by place (above).
  const facetGroup = async (
    field: 'type' | 'workMode' | 'experienceLevel' | 'department'
  ): Promise<FacetBucket[]> => {
    const groups = await prisma.jobPost.groupBy({
      by: [field],
      where: field === 'type' ? { ...baseWhere, jobTypeKnown: true } : baseWhere,
      _count: { _all: true },
      orderBy: { _count: { id: 'desc' } },
    });
    return groups
      .filter((g) => g[field] != null && String(g[field]).length > 0)
      .map((g) => ({ value: String(g[field]), count: g._count._all }));
  };

  const [facetJobType, facetWorkMode, facetLocation, facetExperienceLevel, facetDepartment] =
    await Promise.all([
      facetGroup('type'),
      facetGroup('workMode'),
      locationPills.then((index): FacetBucket[] => locationPillFacet(index)),
      facetGroup('experienceLevel'),
      facetGroup('department'),
    ]);

  return {
    items: items.map((j) =>
      sanitiseJobForPublic(companyJobCard(j, company), { authenticated: input.authenticated })
    ),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
    facets: {
      jobType: facetJobType,
      workMode: facetWorkMode,
      location: facetLocation,
      experienceLevel: facetExperienceLevel,
      department: facetDepartment,
    },
  };
}

/** What the companies sitemap reads of a company */
const SITEMAP_COMPANY_SELECT = {
  slug: true,
  updatedAt: true,
  logo: true,
  coverImage: true,
  externalBranding: true,
  officePhotos: true,
  companyVideoUrl: true,
  companyName: true,
  tagline: true,
  createdAt: true,
} satisfies Prisma.CompanyProfileSelect;

type SitemapCompanyRow = Prisma.CompanyProfileGetPayload<{ select: typeof SITEMAP_COMPANY_SELECT }>;

/** A company's office photos a sitemap entry lists, at most */
const SITEMAP_OFFICE_PHOTOS = 20;

/** The office photos' addresses its JSON holds */
function officePhotoUrls(value: Prisma.JsonValue): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .flatMap((photo) => {
      const url =
        photo && typeof photo === 'object' && !Array.isArray(photo)
          ? (photo as { url?: unknown }).url
          : null;
      return typeof url === 'string' && url ? [url] : [];
    })
    .slice(0, SITEMAP_OFFICE_PHOTOS);
}

/**
 * A company's YouTube or Vimeo video as the video sitemap lists it (4 Dec
 * 2026), or null: none, a link to another site (nothing plays on the page),
 * or a Vimeo video Vimeo has no picture for. The same words and player as the
 * company page's VideoObject (frontend lib/json-ld.ts companyVideoSchema).
 */
async function sitemapCompanyVideo(row: SitemapCompanyRow): Promise<ListedVideo | null> {
  const link = row.companyVideoUrl ? videoLink(row.companyVideoUrl) : null;
  if (!link) return null;
  let thumbnail = `https://i.ytimg.com/vi/${link.id}/hqdefault.jpg`;
  if (link.kind === 'vimeo') {
    const { vimeoThumbnail } = await import('../utils/vimeo-thumbnail');
    const picture = await vimeoThumbnail(link.id, link.hash);
    if (!picture) return null;
    thumbnail = picture;
  }
  return {
    title: `${row.companyName} company video`.slice(0, 100),
    description: row.tagline?.trim() || `A video from ${row.companyName}`,
    thumbnail,
    content: null,
    player:
      link.kind === 'youtube'
        ? `https://www.youtube-nocookie.com/embed/${link.id}`
        : `https://player.vimeo.com/video/${link.id}${link.hash ? `?h=${link.hash}` : ''}`,
    duration: null,
    publishedAt: row.createdAt.toISOString(),
  };
}

/**
 * A company as the sitemap lists it: its address, when it changed, and the
 * pictures and video image and video search may take from its page (the
 * office photos and video since 4 Dec 2026, when the Overview tab began
 * showing them). A cover the jobs engine drew from the logo's colours is
 * decoration, not a picture of the company, so it is left out (isDrawnCover).
 */
async function sitemapCompany(row: SitemapCompanyRow) {
  return {
    slug: row.slug,
    updatedAt: row.updatedAt,
    logo: row.logo,
    coverImage: isDrawnCover(row.coverImage, row.externalBranding) ? null : row.coverImage,
    officePhotos: officePhotoUrls(row.officePhotos),
    video: await sitemapCompanyVideo(row),
  };
}

/**
 * A page of the companies sitemap's feed. Unclaimed profiles are in until the
 * employer opts out (tasks 1.20, 2.9).
 */
export async function listPublicCompaniesForSitemap({
  offset,
  limit,
}: {
  offset: number;
  limit: number;
}) {
  const rows = await prisma.companyProfile.findMany({
    where: LISTED_COMPANY_WHERE,
    select: SITEMAP_COMPANY_SELECT,
    orderBy: { id: 'asc' },
    skip: offset,
    take: limit,
  });
  return Promise.all(rows.map(sitemapCompany));
}

/**
 * A page of one sitemap file's companies, the file a fixed range of company
 * ids (utils/sitemap-buckets.ts, 6 Nov 2026): as the feed above lists them, by
 * id, after `after`. `cursor` is the last id when the page is full.
 */
export async function listPublicCompaniesInSitemapBucket({
  range,
  after,
  limit,
}: {
  range: { gte?: string; lt?: string };
  after: string | null;
  limit: number;
}) {
  const rows = await prisma.companyProfile.findMany({
    where: { AND: [LISTED_COMPANY_WHERE, { id: { ...range, ...(after ? { gt: after } : {}) } }] },
    select: { id: true, ...SITEMAP_COMPANY_SELECT },
    orderBy: { id: 'asc' },
    take: limit,
  });
  return {
    items: await Promise.all(rows.map(sitemapCompany)),
    cursor: rows.length === limit ? rows[rows.length - 1].id : null,
  };
}

export async function countPublicCompanies(): Promise<number> {
  return prisma.companyProfile.count({ where: LISTED_COMPANY_WHERE });
}

/**
 * A page of the company review pages search engines may index, with or
 * without reviews (owner decision, 3 Nov 2026): every company the directory
 * lists, while reviews are open to it (an unclaimed profile's follow a global
 * setting). The cursor is the last company's id.
 */
export async function listCompanyReviewPagesForSitemap({
  cursor,
  limit,
}: {
  cursor?: string;
  limit: number;
}): Promise<{ items: ReviewPage[]; cursor: string | null }> {
  const rows = await prisma.companyProfile.findMany({
    where: await reviewPagesWhere(),
    select: REVIEW_PAGE_COLUMNS,
    orderBy: { id: 'asc' },
    take: limit,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });
  return {
    items: rows.map(reviewPage),
    cursor: rows.length === limit ? rows[rows.length - 1].id : null,
  };
}

export interface ReviewPage {
  slug: string;
  totalReviews: number;
  refreshedAt: Date;
}

/** The companies whose reviews pages search engines may index (above) */
async function reviewPagesWhere() {
  const { getGlobalSettings } = await import('../ingest/policy/global-settings');
  const unclaimedOpen = (await getGlobalSettings()).unclaimedReviews !== 'off';
  return {
    ...LISTED_COMPANY_WHERE,
    ...(unclaimedOpen ? {} : { claimStatus: { not: 'UNCLAIMED' as const } }),
  };
}

/**
 * Which of these companies (by page slug) have review pages search engines
 * may index: the sitemap's rule above, for the search for AI agents, which
 * offers only those (8 Dec 2026).
 */
export async function companiesWithReviewPages(slugs: readonly string[]): Promise<Set<string>> {
  if (slugs.length === 0) return new Set();
  const rows = await prisma.companyProfile.findMany({
    where: { AND: [await reviewPagesWhere(), { slug: { in: [...slugs] } }] },
    select: { slug: true },
  });
  return new Set(rows.map((r) => r.slug).filter((slug): slug is string => Boolean(slug)));
}

const REVIEW_PAGE_COLUMNS = {
  id: true,
  slug: true,
  updatedAt: true,
  reviewAggregate: { select: { totalReviews: true, refreshedAt: true } },
} as const;

const reviewPage = (r: {
  slug: string | null;
  updatedAt: Date;
  reviewAggregate: { totalReviews: number; refreshedAt: Date } | null;
}): ReviewPage => ({
  slug: r.slug as string,
  totalReviews: r.reviewAggregate?.totalReviews ?? 0,
  refreshedAt: r.reviewAggregate?.refreshedAt ?? r.updatedAt,
});

/** The same, a page from `offset`: the sitemap feed's total, and a frontend that reads it whole */
export async function listCompanyReviewPagesByOffset({
  offset,
  limit,
}: {
  offset: number;
  limit: number;
}): Promise<ReviewPage[]> {
  const rows = await prisma.companyProfile.findMany({
    where: await reviewPagesWhere(),
    select: REVIEW_PAGE_COLUMNS,
    orderBy: { id: 'asc' },
    skip: offset,
    take: limit,
  });
  return rows.map(reviewPage);
}

/**
 * A page of one sitemap file's review pages (4 Dec 2026): the file is a fixed
 * range of company ids (utils/sitemap-buckets.ts), as each companies file is,
 * by id, after `after`. `cursor` is the last id when the page is full.
 */
export async function listCompanyReviewPagesInSitemapBucket({
  range,
  after,
  limit,
}: {
  range: { gte?: string; lt?: string };
  after: string | null;
  limit: number;
}): Promise<{ items: ReviewPage[]; cursor: string | null }> {
  const rows = await prisma.companyProfile.findMany({
    where: {
      AND: [await reviewPagesWhere(), { id: { ...range, ...(after ? { gt: after } : {}) } }],
    },
    select: REVIEW_PAGE_COLUMNS,
    orderBy: { id: 'asc' },
    take: limit,
  });
  return {
    items: rows.map(reviewPage),
    cursor: rows.length === limit ? rows[rows.length - 1].id : null,
  };
}

/** How many companies have review pages search engines may index (2 addresses each) */
export async function countCompanyReviewPages(): Promise<number> {
  return prisma.companyProfile.count({ where: await reviewPagesWhere() });
}
