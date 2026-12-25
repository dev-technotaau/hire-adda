import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import type {
  JobType,
  WorkMode,
  ShiftType,
  ExperienceLevel,
  EducationLevel,
  SalaryType,
  FunctionalArea,
  NoticePeriodPreference,
  SpecificDegree,
  GenderPreference,
  DrivingLicenseType,
  PostingVisibility,
  ApplyMethod,
} from '@prisma/client';
import {
  Prisma,
  JobOrigin,
  JobStatus,
  ApplicationStatus,
  Role,
  UrgencyLevel,
  JobType as JobTypes,
  WorkMode as WorkModes,
  ShiftType as ShiftTypes,
  ExperienceLevel as ExperienceLevels,
  EducationLevel as EducationLevels,
  CompanyType as CompanyTypes,
  FunctionalArea as FunctionalAreas,
  GenderPreference as GenderPreferences,
} from '@prisma/client';
import { enumCondition, picksOf, textPicksOf } from '../lib/filter-picks';
import { placeSpellings, searchService, type CandidateSearchPrefs } from './search.service';
import type { PlacesAsked, PlaceSearchSummary } from './public-jobs.service';
import { placeNamesOf } from './places/db';
import { placeById } from './places/model';
import { SHARED_COUNT } from './job-share.service';
import { canonicalizeForSave } from './suggestions/catalog';
import { resolveIndiaPlace } from '../ingest/geo/india-places';
import {
  candidateContactChannels,
  companyNameForCandidate,
  maskConfidentialCompany,
  maskUndisclosedSalary,
  sanitiseJobForCandidate,
  sanitiseJobForPublic,
  stripJobContacts,
} from './public-sanitiser';
import {
  RECRUITER_COMPANY_SELECT,
  directHrContactAvailable,
  hiringTeamFor,
  loadRecruiterContactForCandidate,
  recruiterContactFor,
} from './recruiter-contact.service';
import { PAGINATION } from '@/constants';
import {
  ASKED_NOW,
  answersToKeep,
  createScreeningQuestions,
  saveScreeningQuestions,
  type ScreeningAnswerInput,
  type ScreeningQuestionInput,
} from './screening-questions';
import {} from '../kafka/producer';
import { publishEvent } from '../kafka/producer';
import { KafkaTopics } from '../kafka/topics';
import { trackServerEvent } from '../tracking/ingest';
import { notificationService } from './notification.service';
import { JobCloseReason, statusChangePatch } from '../utils/job-publish';
import { assertAppliesOnPlatform } from '../utils/apply-guard';
import { isCompanyId, normaliseCompanyId } from '../utils/company-id';
import { applicantBand, COUNTED_APPLICATION } from '../utils/applicant-band';
import { JOB_SCREEN_SELECT, assertJobContentClean, touchesScreenedText } from './job-moderation';
import { isJobBenefitKey } from './benefits-catalog';
import {
  COMPANY_OFFER_SELECT,
  JOB_OFFER_SELECT,
  jobOfferNeedsCurrent,
  syncJobOffer,
  withCompanyOffer,
} from './job-benefits';
import { talentMatchingService } from './talent-matching.service';
import {
  activeHiringPriorities,
  applicantsByPriorities,
  applicationMatchScore,
  fillApplicationScores,
  filterSearchHits,
  forgetRecommendations,
  hasMatchFilters,
  matchJobRows,
  matchSearchHits,
  paidCandidateVisibility,
  rerankSearchHits,
  type MatchSummary,
  type SearchMatchFilters,
} from '../matching/engine';
import type { CoachStep } from '../matching/coach';
import { JOB_DOC_FIELDS, JOB_MATCH_SELECT, type JobMatchRow } from '../matching/features';
import { withLock } from '../utils/distributed-lock';
import { unlockForPipeline, type PipelineUnlock } from './cv-unlock.service';
import {
  applyPlanToEdit,
  applyPlanToRepost,
  clampExpiry,
  effectiveApplicationCap,
  jobPlanRules,
  locationsLimitError,
  paidPeriodEnd,
  spendJobCredit,
  staffGrantPatch,
  withinPaidPeriod,
} from './job-credit';
import {
  REVIEW_SUMMARY_SELECT,
  afterSentForReview,
  approveJobReview,
  daysUntil,
  goesToReview,
  latestReviewOf,
  needsReview,
  openReview,
  reviewDaysFrom,
  reviewSummary,
  schedulingNeedsVerification,
  spendReviewCredit,
  updateOpenReviewDays,
  type ReviewDays,
} from './job-review.service';
import { returnConsumption } from './entitlement.service';
import { randomUUID } from 'crypto';
import { moveJobVisits } from '../analytics/job-visits';
import { trackJobView } from '../utils/trending';
import { assertAccountStays } from '../account-deletion/terms';
import { withoutResumeAddresses, withoutSentAddress } from './resume-addresses';
import { EXTERNAL_JOB_INCLUDE, externalJobBlock } from '../ingest/job-page';
import {
  companyAccessWhere,
  findAccessibleCompany,
  getEmployerContext,
  hasTeamPermission,
  worksInCompany,
  canWorkIn,
} from './employer-context.service';

interface CreateJobDto {
  title: string;
  description: string;
  requirements?: string;
  benefits?: string;
  keyResponsibilities?: string;
  // The job fields of 28 Nov 2026 (docs/benefits-and-job-fields/PLAN.md §6)
  role?: string;
  summary?: string;
  keyTechnicalSkills?: string;
  preferredSkillsText?: string;
  /** What the job offers (benefits-catalog.ts); job-benefits.ts keeps jobPerks in step */
  benefitItems?: Prisma.InputJsonValue;
  type: JobType;
  industry?: string;
  department?: string;
  roleCategory?: string;
  location: string;
  isRemote?: boolean;
  workMode?: WorkMode;
  shiftType?: ShiftType;
  experienceMin?: number;
  experienceMax?: number;
  experienceLevel?: ExperienceLevel;
  educationRequired?: EducationLevel;
  preferredEducationField?: string;
  salaryMin?: number;
  salaryMax?: number;
  currency?: string;
  salaryType?: SalaryType;
  salaryDisclosed?: boolean;
  jobPerks?: string[];
  skillsRequired?: string[];
  niceToHaveSkills?: string[];
  certificationsRequired?: string[];
  languagesRequired?: any;
  tags?: string[];
  numberOfOpenings?: number;
  urgencyLevel?: UrgencyLevel;
  isFeatured?: boolean;
  isPremium?: boolean;
  travelRequired?: boolean;
  relocationAssistance?: boolean;
  expiresAt?: Date | string;
  applicationDeadline?: Date | string;
  interviewProcess?: string;
  isWalkIn?: boolean;
  walkInDetails?: any;
  contactPerson?: string;
  contactEmail?: string;
  contactPhone?: string;
  contactPersonDesignation?: string;
  allowDirectHrContact?: boolean;
  // Enterprise fields
  functionalArea?: FunctionalArea;
  ugRequired?: EducationLevel;
  pgRequired?: EducationLevel;
  specificDegrees?: SpecificDegree[];
  degreeSpecializations?: string[];
  /** Years of passing it's open to (STAGE-FEATURES H3) */
  eligibleBatches?: number[];
  salaryNegotiable?: boolean;
  noticePeriodPreference?: NoticePeriodPreference[];
  isConfidential?: boolean;
  referenceCode?: string;
  additionalLocations?: string[];
  accommodationProvided?: boolean;
  walkInStartDate?: string;
  walkInEndDate?: string;
  walkInTime?: string;
  walkInVenue?: string;
  walkInContactPerson?: string;
  walkInContactPhone?: string;
  walkInInstructions?: string;
  diversityTags?: string[];
  visaSponsorshipAvailable?: boolean;
  backgroundCheckRequired?: boolean;
  isPwdFriendly?: boolean;
  passportRequired?: boolean;
  bondDetails?: string;
  drivingLicenseRequired?: DrivingLicenseType;
  ageMin?: number;
  ageMax?: number;
  genderPreference?: GenderPreference;
  postingVisibility?: PostingVisibility;
  applyMethod?: ApplyMethod;
  externalApplyUrl?: string;
  scheduledPublishAt?: string;
  screeningQuestions?: ScreeningQuestionInput[];
  /**
   * Days instead of dates (job-review.service.ts): how long the job stays
   * live, and when applications close, counted from when it goes live. A
   * company that isn't verified picks these, because its job goes live when
   * our team approves it.
   */
  liveDays?: number | null;
  deadlineDays?: number | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

interface JobSearchFilters {
  keyword?: string;
  /** The location box's entries, "|"-separated (services/places) */
  location?: string;
  /** The picked entries' place ids, aligned with `location`'s */
  place?: string;
  /** A city's or state's search with the India-wide jobs too (the pan-India chip) */
  panIndia?: boolean;
  type?: JobType;
  industry?: string;
  department?: string;
  salaryMin?: number;
  salaryMax?: number;
  experience?: string | number;
  experienceLevel?: ExperienceLevel;
  educationRequired?: EducationLevel;
  isRemote?: boolean;
  workMode?: WorkMode;
  shiftType?: ShiftType;
  companyType?: string;
  companySize?: string;
  postedAfter?: string;
  postedBefore?: string;
  tags?: string[];
  urgencyLevel?: UrgencyLevel;
  isFeatured?: boolean;
  isWalkIn?: boolean;
  sortBy?: 'relevance' | 'date' | 'salary' | 'distance';
  latitude?: number;
  longitude?: number;
  radiusKm?: number;
  page?: number;
  limit?: number;
  // Enterprise filters
  functionalArea?: FunctionalArea;
  noticePeriodPreference?: NoticePeriodPreference[];
  // Career stage (docs/candidate-career-stage/STAGE-FEATURES.md; services/stage-job-filters.ts)
  /** F1: known experience from 0–1 year, or an internship */
  fresherFriendly?: boolean;
  /** E1: jobs at this many years' level, a year either side */
  atLevel?: number;
  /** E5: descriptions that welcome a career break or a returnship */
  returners?: boolean;
  /** H1: walk-in drives not yet over */
  walkInUpcoming?: boolean;
  /** H2: jobs that accept this notice period */
  noticeWithin?: NoticePeriodPreference;
  /** H3: open to this batch, degree and field of study (where the job states them) */
  openTo?: import('./stage-job-filters').Eligibility;
  isPwdFriendly?: boolean;
  visaSponsorshipAvailable?: boolean;
  genderPreference?: GenderPreference;
  diversityTags?: string[];
  postingVisibility?: PostingVisibility;
  // External jobs (external-jobs-free-routes-scope.md §3.8): NATIVE or
  // EXTERNAL only, or only jobs allowed on a surface (alerts, homepage…).
  origin?: 'NATIVE' | 'EXTERNAL';
  surface?: string;
  // Listed on Hire Adda in this window (publishedAt), where "posted" is
  // when the job was posted, at its source for an external job (§3.5).
  listedAfter?: string;
  listedBefore?: string;
  /** "Easy apply on Hire Adda": only jobs that take applications here */
  easyApply?: boolean;
  /** The Company filter (12 Nov 2026): one company's jobs, by its id */
  employer?: string;
  /** The Benefits filter (28 Nov 2026): jobs offering any of these catalogue keys */
  benefits?: string[];
}

/**
 * Seats filled on a posting = on-platform HIRED applications + hires the
 * employer recorded as happening off-platform.
 *
 * Kept as one helper because three call sites must agree on the definition:
 * the apply-time guard, the post-hire auto-close, and the employer's own
 * vacancy view. They used to each count HIRED applications inline, which meant
 * an off-platform hire was invisible to all of them.
 */
export async function getFilledSeats(jobId: string, offlineHiresCount = 0): Promise<number> {
  const hiredCount = await prisma.jobApplication.count({
    where: { jobId, status: 'HIRED' },
  });
  return hiredCount + Math.max(0, offlineHiresCount);
}

/**
 * Close a posting once every opening is filled.
 *
 * Previously a fully-filled job stayed OPEN: it kept appearing in search, job
 * alerts and cards while REJECTING every applicant with "All openings have
 * been filled" — the worst of both worlds. It now moves to CLOSED with
 * `closedReason: 'FILLED'`, which is the value the schema always documented
 * but which only the dev seed ever wrote.
 *
 * Safe to call repeatedly: it only acts on a job that is still OPEN and
 * genuinely full, so a second hire (or an offline-count edit) is a no-op.
 * Returns whether it closed anything, so callers can decide about notifying.
 */
export async function closeJobIfFilled(jobId: string): Promise<boolean> {
  const job = await prisma.jobPost.findUnique({
    where: { id: jobId },
    select: { id: true, status: true, numberOfOpenings: true, offlineHiresCount: true },
  });
  // No declared opening count means "unlimited" — nothing to fill up.
  if (!job || job.status !== 'OPEN' || !job.numberOfOpenings) return false;

  const filled = await getFilledSeats(jobId, job.offlineHiresCount);
  if (filled < job.numberOfOpenings) return false;

  // Search drops it within seconds: the database notes the change
  // (services/search-sync.ts).
  const closed = await prisma.jobPost.update({
    where: { id: jobId },
    data: { status: JobStatus.CLOSED, closedReason: JobCloseReason.FILLED, closedAt: new Date() },
    include: { company: { select: { companyName: true } } },
  });
  announceJobClosed(closed, JobCloseReason.FILLED);
  // The applicants still in the running hear it closed (11 Nov 2026: only
  // the employer's Close told them)
  notificationService
    .notifyJobClosed(closed.id, closed.title, companyNameForCandidate(closed))
    .catch(() => {});

  return true;
}

/**
 * What every path that ends a job does besides the status update (task 0.4):
 * a `job.closed` event with the reason (webhook subscribers, BigQuery), and
 * the job leaves Cloud Talent. Search and the cached pages follow the
 * database by themselves: the search sync bumps the job's cache tags.
 */
export function announceJobClosed(
  job: {
    id: string;
    title: string;
    skillsRequired?: string[] | null;
    salaryMin?: unknown;
    salaryMax?: unknown;
    industry?: string | null;
    location?: string | null;
  },
  reason: JobCloseReason,
  actorUserId?: string | null
): void {
  publishEvent(KafkaTopics.JOB_CLOSED, job.id, {
    jobId: job.id,
    ...(actorUserId ? { userId: actorUserId } : {}),
    reason,
    title: job.title,
    skills: job.skillsRequired ?? [],
    salary_min: job.salaryMin ? Number(job.salaryMin) : null,
    salary_max: job.salaryMax ? Number(job.salaryMax) : null,
    industry: job.industry ?? null,
    location: job.location ?? null,
  }).catch(() => {});
  talentMatchingService.deleteJobFromTalent(job.id).catch(() => {});
}

/**
 * The webhooks a job's status change sends (services/webhooks, 11 Nov 2026),
 * besides job.updated and job.closed: job.posted when a draft goes live for
 * the first time (posting a job live announces it by itself), job.paused, and
 * job.reopened when a paused, closed or expired job goes live again.
 */
export function announceStatusWebhooks(
  jobId: string,
  before: string | null | undefined,
  after: string,
  firstLive: boolean
): void {
  if (!before || before === after) return;
  void import('./webhooks/emit')
    .then(({ emitJobEvent }) => {
      // A draft going live is a job posted (a draft's publishedAt is set when
      // it is made, so `firstLive` alone would miss it)
      if (after === JobStatus.OPEN && (before === JobStatus.DRAFT || firstLive)) {
        return emitJobEvent('job.posted', jobId);
      }
      if (after === JobStatus.PAUSED && before === JobStatus.OPEN) {
        return emitJobEvent('job.paused', jobId, { previousStatus: before });
      }
      if (
        after === JobStatus.OPEN &&
        (before === JobStatus.PAUSED || before === JobStatus.CLOSED || before === JobStatus.EXPIRED)
      ) {
        return emitJobEvent('job.reopened', jobId, { previousStatus: before });
      }
      return undefined;
    })
    .catch(() => {});
}

/**
 * External jobs (origin EXTERNAL) come from their source through the ingest
 * engine, which would overwrite a direct edit on its next sync. They are
 * edited from the External Jobs console instead, where an edited field is
 * locked against syncs.
 */
function assertNotExternal(job: { origin: JobOrigin }): void {
  if (job.origin === JobOrigin.EXTERNAL) {
    throw new AppError(
      'This job comes from an external source. Edit it from External Jobs, where edited fields are locked against syncs.',
      409,
      'EXTERNAL_JOB_READ_ONLY'
    );
  }
}

/**
 * The employer's side of the same rule: a job synced from its own ATS
 * ("Connect your ATS") is edited and closed there; a change here would be
 * undone by the next sync.
 */
function assertNotSynced(job: { origin: JobOrigin }): void {
  if (job.origin === JobOrigin.EXTERNAL) {
    throw new AppError(
      'This job syncs from your applicant tracking system. Edit or close it there, or disconnect the ATS.',
      409,
      'EXTERNAL_JOB_READ_ONLY'
    );
  }
}

/**
 * Who hears about a job: the company's owner, and the team member who posted
 * it while they can work in the company and their role shows what the notice
 * is about (`permission`: applicants by default, as the notices name them).
 * A member whose seat the plan no longer covers (it ended), who was
 * suspended or who can't see applicants isn't told.
 */
async function jobRecipients(
  job: {
    companyId: string;
    createdById?: string | null;
    company: { userId: string | null };
  },
  permission: 'applications.view' | 'jobs.view' = 'applications.view'
): Promise<string[]> {
  const out = new Set<string>();
  if (job.company.userId) out.add(job.company.userId);
  if (
    job.createdById &&
    !out.has(job.createdById) &&
    (await canWorkIn(job.createdById, job.companyId, permission))
  ) {
    out.add(job.createdById);
  }
  return [...out];
}

/** A job search's settings that don't narrow it: its words, paging and order. */
const NOT_NARROWING = new Set(['keyword', 'page', 'limit', 'sortBy']);

/**
 * What a candidate's profile says about the jobs they want, for personal
 * ranking (search.service personalFunctions): skills, the places they want
 * or live in (under every name they go by), years of experience when the
 * profile states some, work modes, job types, functional area and
 * industries. Null without a profile or anything to rank by.
 */
async function personalPrefs(userId: string): Promise<CandidateSearchPrefs | null> {
  const profile = await prisma.candidateProfile.findUnique({
    where: { userId },
    select: {
      skills: true,
      preferredLocations: true,
      currentLocation: true,
      experienceYears: true,
      preferredJobType: true,
      preferredWorkMode: true,
      functionalArea: true,
      preferredIndustries: true,
    },
  });
  if (!profile) return null;
  const typedPlaces = [...profile.preferredLocations, profile.currentLocation ?? '']
    .map((p) => p.trim())
    .filter(Boolean)
    .slice(0, 8);
  const places = [...new Set(typedPlaces.flatMap((p) => placeSpellings(p)))].slice(0, 20);
  const cities = [
    ...new Set(
      typedPlaces.map((p) => resolveIndiaPlace(p)?.city).filter((c): c is string => Boolean(c))
    ),
  ];
  const prefs: CandidateSearchPrefs = {
    skills: [...new Set(profile.skills.map((s) => s.trim()).filter(Boolean))].slice(0, 30),
    places,
    cities,
    experienceYears: profile.experienceYears > 0 ? profile.experienceYears : null,
    jobTypes: profile.preferredJobType,
    workModes: profile.preferredWorkMode,
    functionalArea: profile.functionalArea?.trim() || null,
    industries: profile.preferredIndustries.map((i) => i.trim()).filter(Boolean),
  };
  const anything =
    prefs.skills.length +
      prefs.places.length +
      prefs.jobTypes.length +
      prefs.workModes.length +
      prefs.industries.length >
      0 ||
    prefs.experienceYears !== null ||
    prefs.functionalArea !== null;
  return anything ? prefs : null;
}

/**
 * The job fields the match reads (matching/features.ts JOB_MATCH_SELECT):
 * an edit to any of them scores the job's applicants again.
 */
const MATCH_FIELDS = [
  'title',
  // Another name for the job's role, beside the title (D9, 28 Nov 2026)
  'role',
  'roleCategory',
  'department',
  'skillsRequired',
  'niceToHaveSkills',
  'location',
  'additionalLocations',
  'workMode',
  'isRemote',
  'experienceMin',
  'experienceMax',
  'experienceKnown',
  'experienceLevel',
  'salaryMin',
  'salaryMax',
  'salaryType',
  'salaryDisclosed',
  'currency',
  'type',
  'jobTypeKnown',
  'functionalArea',
  'industry',
  'educationRequired',
  'specificDegrees',
  'shiftType',
  'noticePeriodPreference',
  'languagesRequired',
  'drivingLicenseRequired',
] as const;

/**
 * Store an application's match score (0–100, as the employer reads it,
 * matching/engine.ts) once the application exists: after the apply returns,
 * so it never slows or blocks one. One that can't be scored keeps none.
 */
export function scoreApplicationLater(
  applicationId: string,
  profileId: string,
  jobId: string
): void {
  void applicationMatchScore(profileId, jobId)
    .then(async (score) => {
      if (score === null) return null;
      // Both the match as the job reads now and as it was when they applied:
      // a later edit to the job scores the first again, never the second
      await prisma.jobApplication.update({
        where: { id: applicationId },
        data: { matchScore: score, appliedMatchScore: score },
      });
      // A strong applicant, told at once where the job's plan has instant
      // strong-match alerts (jobs/employer-match-alerts.ts, 20 Nov 2026)
      const { STRONG_ALERT, queueStrongApplicant } = await import('../jobs/employer-match-alerts');
      if (score >= STRONG_ALERT) await queueStrongApplicant(applicationId);
      return score;
    })
    .catch((err) =>
      logger.warn('Application match score failed', {
        applicationId,
        err: err instanceof Error ? err.message : err,
      })
    );
}

/** A search result with the signed-in candidate's match badge, when it has one. */
function withMatch<T extends { id?: unknown }>(
  job: T,
  badges: Map<string, MatchSummary> | null
): T {
  const match = typeof job.id === 'string' ? badges?.get(job.id) : undefined;
  return match ? { ...job, matchScore: match.score, match } : job;
}

/** How many of a candidate's best-match results are re-ranked by their match (6 pages of 20). */
const RERANK_WINDOW = 120;

/**
 * A page of a candidate's search results in their best-match order: the
 * first RERANK_WINDOW results read light (the fields scoring needs), ordered
 * by rerankSearchHits, external jobs capped in the first ten as the search
 * caps them, then the page's jobs read whole with the same words, so their
 * marks and "+N more locations" come back. Total and facets are the search's.
 * Null when the search found nothing (the usual path corrects the words) or
 * the candidate has no profile.
 */
async function searchReranked(
  keyword: string | undefined,
  esFilters: Record<string, unknown>,
  o: {
    page: number;
    limit: number;
    skip: number;
    userId: string;
    personalize: CandidateSearchPrefs | null;
    nameCompanies?: boolean;
  }
) {
  const window = await searchService.searchJobs(
    keyword,
    { ...esFilters, from: 0, size: RERANK_WINDOW },
    {
      personalize: o.personalize,
      nameCompanies: o.nameCompanies,
      // What scoring reads, and the paid placement the order keeps
      sourceFields: [...JOB_DOC_FIELDS, 'sourceKey', 'isPremium', 'isFeatured'],
    }
  );
  if (!window.total || !window.hits.length) return null;
  const ranked = await rerankSearchHits(o.userId, window.hits, { hasWords: !!keyword?.trim() });
  if (!ranked) return null;
  const byId = new Map(window.hits.map((h: any) => [h.id as string, h]));
  const ordered = await searchService.capExternalShare(
    ranked.order.map((id) => byId.get(id)).filter((h): h is any => !!h),
    new Set(window.namedCompany ? [window.namedCompany.id] : [])
  );
  const pageIds = ordered.slice(o.skip, o.skip + o.limit).map((h: any) => h.id as string);
  let jobs: any[] = [];
  if (pageIds.length) {
    const found = await searchService.searchJobs(
      keyword,
      { ...esFilters, ids: pageIds, from: 0, size: pageIds.length },
      { personalize: o.personalize, nameCompanies: o.nameCompanies }
    );
    const cards = new Map(found.hits.map((h: any) => [h.id as string, h]));
    jobs = pageIds.map((id) => cards.get(id)).filter(Boolean);
  }
  return {
    // As the usual search answers: contacts stripped, hidden pay masked
    jobs: jobs.map((hit: any) =>
      withMatch(
        maskUndisclosedSalary(maskConfidentialCompany(stripJobContacts(hit))),
        ranked.badges
      )
    ),
    pagination: {
      total: window.total,
      page: o.page,
      limit: o.limit,
      pages: Math.ceil(window.total / o.limit),
    },
    facets: window.facets || {},
    // Never corrected or loosened here (that search goes the usual way)
    search: undefined,
    related: window.relatedSearches?.length ? window.relatedSearches : undefined,
    // Ranked for the candidate's profile
    personalized: true as const,
    namedCompany: window.namedCompany ?? undefined,
    wordsAlone: undefined,
  };
}

/** How many of the search's results a Premium candidate's match filters read (10 pages of 20). */
const FILTER_WINDOW = 200;

/** A job with the one profile step that would lift it ("one step away"), when it has one. */
function withStep<T extends { id?: unknown }>(job: T, steps: Map<string, CoachStep>) {
  const step = typeof job.id === 'string' ? steps.get(job.id) : undefined;
  return step
    ? { ...job, oneStep: { title: step.title, detail: step.detail, projected: step.projected } }
    : job;
}

/**
 * A page of a Candidate Premium search kept by their match filters (20 Nov
 * 2026; matching/engine.ts filterSearchHits): the first FILTER_WINDOW results
 * for the words and filters, in the order asked (their best-match order when
 * by relevance, else the search's: newest, highest pay), those their match
 * filters keep, a page at a time with the page's jobs read whole. The total
 * counts what was kept; `matchFiltered` says how many results were read.
 * Null when the search found nothing or the candidate has no profile.
 */
async function searchMatchFiltered(
  keyword: string | undefined,
  esFilters: Record<string, unknown>,
  o: {
    page: number;
    limit: number;
    skip: number;
    userId: string;
    personalize: CandidateSearchPrefs | null;
    nameCompanies?: boolean;
    filters: SearchMatchFilters;
    byFit: boolean;
  }
) {
  const window = await searchService.searchJobs(
    keyword,
    { ...esFilters, from: 0, size: FILTER_WINDOW },
    {
      personalize: o.personalize,
      nameCompanies: o.nameCompanies,
      sourceFields: [...JOB_DOC_FIELDS, 'sourceKey', 'isPremium', 'isFeatured'],
    }
  );
  if (!window.total || !window.hits.length) return null;
  const kept = await filterSearchHits(o.userId, window.hits, {
    hasWords: !!keyword?.trim(),
    byFit: o.byFit,
    filters: o.filters,
  });
  if (!kept) return null;
  const byId = new Map(window.hits.map((h: any) => [h.id as string, h]));
  const keptHits = kept.order.map((id) => byId.get(id)).filter((h): h is any => !!h);
  // External jobs capped in the first ten, as the search caps them, in its own order too
  const ordered = await searchService.capExternalShare(
    keptHits,
    new Set(window.namedCompany ? [window.namedCompany.id] : [])
  );
  const pageIds = ordered.slice(o.skip, o.skip + o.limit).map((h: any) => h.id as string);
  let jobs: any[] = [];
  if (pageIds.length) {
    const found = await searchService.searchJobs(
      keyword,
      { ...esFilters, ids: pageIds, from: 0, size: pageIds.length },
      { personalize: o.personalize, nameCompanies: o.nameCompanies }
    );
    const cards = new Map(found.hits.map((h: any) => [h.id as string, h]));
    jobs = pageIds.map((id) => cards.get(id)).filter(Boolean);
  }
  const total = ordered.length;
  return {
    jobs: jobs.map((hit: any) =>
      withStep(
        withMatch(
          maskUndisclosedSalary(maskConfidentialCompany(stripJobContacts(hit))),
          kept.badges
        ),
        kept.steps
      )
    ),
    pagination: { total, page: o.page, limit: o.limit, pages: Math.ceil(total / o.limit) },
    facets: window.facets || {},
    search: undefined,
    related: window.relatedSearches?.length ? window.relatedSearches : undefined,
    personalized: o.byFit ? (true as const) : undefined,
    namedCompany: window.namedCompany ?? undefined,
    wordsAlone: undefined,
    // The match filters read the first `window` of the `searched` results
    matchFiltered: { window: FILTER_WINDOW, searched: window.total },
  };
}

export class JobService {
  /**
   * Create a new job post
   */
  async createJob(userId: string, data: CreateJobDto) {
    // 1. The company the employer works in (theirs, or their team's)
    const company = await findAccessibleCompany(userId, {
      id: true,
      isVerified: true,
      integrityStatus: true,
      integrityReason: true,
    });

    if (!company) {
      throw new AppError(
        'Company profile not found. Please complete your employer profile first.',
        404
      );
    }

    // Company integrity: a company held for an identity check, or restricted,
    // can't put a job live (company-integrity.service).
    const { assertCanPublishJobs } = await import('./company-integrity.service');
    assertCanPublishJobs(company);
    await assertAccountStays(userId, 'post jobs');

    // The plan's rules for a job (job-credit.ts; edits and reposts follow
    // the same ones).
    const rules = await jobPlanRules(userId);

    // Plan-promise enforcement: respect feature.job_locations countable
    // (Free plan = 1 Location). Total locations = primary + additional.
    // Skipped when the user's plan doesn't declare a cap (= no limit).
    const additional = Array.isArray(
      (data as { additionalLocations?: string[] }).additionalLocations
    )
      ? (data as { additionalLocations?: string[] }).additionalLocations!.length
      : 0;
    const totalLocations = 1 + additional;

    // Locations cap (Free=1)
    if (totalLocations > 1 && rules.locationsCap !== null && totalLocations > rules.locationsCap) {
      throw locationsLimitError(rules.locationsCap);
    }

    // Urgent Hiring Badge — gated to Premium ₹999 plan (feature.urgent_hiring_badge).
    // If user requested URGENT/IMMEDIATE without entitlement, downgrade to NORMAL
    // so the post still goes through but doesn't get the priority badge unfairly.
    const requestedUrgency = (data as { urgencyLevel?: UrgencyLevel }).urgencyLevel;
    if (
      (requestedUrgency === UrgencyLevel.URGENT || requestedUrgency === UrgencyLevel.IMMEDIATE) &&
      !rules.urgentBadge
    ) {
      (data as { urgencyLevel?: UrgencyLevel }).urgencyLevel = UrgencyLevel.NORMAL;
    }

    // A company without the Verified badge (GST, or identity for an individual
    // or proprietor) sends the job to our team instead of putting it live
    // (job-review.service.ts, 10 Nov 2026). It can't be scheduled, and instead
    // of dates the employer picks days, counted from the approval: no expiry
    // or deadline is set until then. The job credit is spent now and given
    // back if the job isn't approved.
    if (await goesToReview(company)) {
      if (data.scheduledPublishAt) throw schedulingNeedsVerification();
      return this._persistNewJob({
        companyId: company.id,
        data: {
          ...data,
          expiresAt: undefined,
          applicationDeadline: undefined,
          scheduledPublishAt: undefined,
        },
        expiresAt: undefined,
        isFeatured: rules.featured,
        isPremium: rules.premium,
        actorUserId: userId,
        notifyUserId: userId,
        createdById: userId,
        consumeQuota: true,
        jobCreditAt: null,
        paidUntil: null,
        applicationCap: rules.applicationCap,
        review: { days: reviewDaysFrom(data, rules.validityDays), rules },
      });
    }

    // Plan-derived `expiresAt` — Free=7d, Standard=15d, Premium=30d (the
    // highest feature.job_validity of the active plans). No expiry when no
    // plan declares a validity cap. It is also the end of the job's paid
    // period (paidUntil): editing can't push the expiry past it.
    // The validity counts from going live: now, or the scheduled publish time
    // (before 9 Nov 2026 a scheduled job's ran from when it was written, so
    // one scheduled past its validity expired as it went out)
    const postedAt = new Date();
    const scheduledFor = data.scheduledPublishAt ? new Date(data.scheduledPublishAt) : null;
    const liveFrom =
      scheduledFor && !Number.isNaN(scheduledFor.getTime()) && scheduledFor > postedAt
        ? scheduledFor
        : postedAt;
    const planExpiry = paidPeriodEnd(rules, liveFrom) ?? undefined;

    /* The employer's chosen expiry, CLAMPED to what their plan allows.
       Previously the form had an "Expires on" date picker whose value was
       simply dropped on this path — the plan value always won, so the control
       was decorative and silently lied to the employer. Now:
         · pick a date inside the plan window  -> honoured (shorter is fine)
         · pick a date beyond the plan window  -> clamped to the plan cap
         · pick nothing                        -> plan cap, as before
       A plan with no validity cap means no expiry, so a chosen date is
       honoured as-is there. Past dates are ignored rather than creating a
       job that is born expired.
       Days instead of dates (a form opened before the company was verified)
       count from going live. */
    const requestedExpiry = data.expiresAt
      ? new Date(data.expiresAt)
      : data.liveDays
        ? new Date(liveFrom.getTime() + data.liveDays * DAY_MS)
        : undefined;
    if (!data.applicationDeadline && data.deadlineDays) {
      data.applicationDeadline = new Date(
        liveFrom.getTime() + data.deadlineDays * DAY_MS
      ).toISOString();
    }
    const requestedIsUsable =
      requestedExpiry && !Number.isNaN(requestedExpiry.getTime()) && requestedExpiry > new Date();
    const expiresAtFromPlan = !requestedIsUsable
      ? planExpiry
      : planExpiry && requestedExpiry! > planExpiry
        ? planExpiry
        : requestedExpiry;

    // Plan-derived listing/search visibility. Standard=Top Listing Boost
    // (isFeatured=true → +15 ES weight). Premium=Top Search Visibility
    // (isPremium=true → +20 ES weight). Both keys are BOOLEAN features, and
    // only the plan sets them: the form's own flags used to turn them on for
    // any employer (9 Nov 2026).
    return this._persistNewJob({
      companyId: company.id,
      data,
      expiresAt: expiresAtFromPlan,
      isFeatured: rules.featured,
      isPremium: rules.premium,
      actorUserId: userId,
      notifyUserId: userId,
      createdById: userId,
      consumeQuota: true,
      // The credit this spends, the period it pays for and its application limit
      jobCreditAt: postedAt,
      paidUntil: planExpiry ?? null,
      applicationCap: rules.applicationCap,
    });
  }

  /**
   * Create a job ON BEHALF of a company (super-admin tool).
   *
   * Differs from the employer `createJob` only in the framing, not the
   * downstream effects: the company is chosen explicitly (not derived from
   * the actor) and plan-gating is bypassed entirely (admin override) — no
   * job-post quota is consumed, location/validity/urgency caps don't apply,
   * and `isFeatured`/`isPremium` honour the form's explicit values. All the
   * real work (moderation, slug, indexing, geocoding, matching, follower
   * notifications, IndexNow, Kafka, Cloud Talent sync) runs identically via
   * the shared `_persistNewJob`. The company OWNER is notified, and the
   * acting super-admin is recorded for analytics/audit.
   */
  async createJobForCompany(companyId: string, data: CreateJobDto, actorUserId: string) {
    const company = await prisma.companyProfile.findUnique({
      where: { id: companyId },
      select: { id: true, userId: true },
    });
    if (!company) {
      throw new AppError('Company not found', 404, 'COMPANY_NOT_FOUND');
    }
    return this._persistNewJob({
      companyId: company.id,
      data,
      // Admin override — no plan to derive validity/visibility from; honour
      // whatever the form set (expiry optional, featured/premium explicit).
      expiresAt: (data as { expiresAt?: string }).expiresAt
        ? new Date((data as { expiresAt?: string }).expiresAt as string)
        : undefined,
      isFeatured: Boolean(data.isFeatured),
      isPremium: Boolean(data.isPremium),
      actorUserId,
      notifyUserId: company.userId, // tell the company owner a job was posted for them
      createdById: company.userId,
      consumeQuota: false,
      // Staff grant the paid period: until the expiry they set (or none)
      jobCreditAt: new Date(),
      paidUntil: (data as { expiresAt?: string }).expiresAt
        ? new Date((data as { expiresAt?: string }).expiresAt as string)
        : null,
      applicationCap: null,
    });
  }

  /**
   * Shared core for job creation — persists the record + screening questions
   * and fires every downstream side effect. Both the employer (`createJob`,
   * plan-gated) and super-admin (`createJobForCompany`, plan-bypassed) paths
   * funnel through here so the indexing / Kafka / Cloud-Talent / notification
   * logic lives in exactly one place.
   */
  private async _persistNewJob(params: {
    companyId: string;
    data: CreateJobDto;
    expiresAt: Date | undefined;
    isFeatured: boolean;
    isPremium: boolean;
    actorUserId: string;
    /** Employer/company owner to notify + (optionally) charge quota against. */
    notifyUserId: string | null;
    /** When true, consume 1 JOB_POST credit from `notifyUserId`'s pool. */
    consumeQuota: boolean;
    /** Who posted it for the company: the owner or a team member */
    createdById: string | null;
    /** The job's paid period (job-credit.ts): when it was paid, until when
     *  (null for a job sent for review: its period starts at the approval) */
    jobCreditAt: Date | null;
    paidUntil: Date | null;
    /** The applications that period allows (null: no limit recorded) */
    applicationCap: number | null;
    /** Send it to our team instead of putting it live (job-review.service.ts):
     *  the days it asks for, and the plan whose credit sending it spends */
    review?: { days: ReviewDays; rules: Awaited<ReturnType<typeof jobPlanRules>> };
  }): Promise<{ job: any; suggestedFilters: any; inReview: boolean }> {
    // Typed values in their lists' spelling (skills "reactjs" → "React", a
    // merged spelling → its entry); never the title: services/suggestions
    const data = await canonicalizeForSave('JOB', params.data);
    const {
      companyId,
      expiresAt,
      isFeatured,
      isPremium,
      actorUserId,
      notifyUserId,
      consumeQuota,
      createdById,
      jobCreditAt,
      paidUntil,
      applicationCap,
      review,
    } = params;

    // What it offers: the list, its names in jobPerks and the accommodation
    // and relocation switches kept in step (job-benefits.ts)
    syncJobOffer(data as unknown as Record<string, unknown>);

    // Content moderation: everything candidates will read (job-moderation.ts;
    // before 28 Nov 2026 only the title, description and requirements)
    assertJobContentClean(data as unknown as Record<string, unknown>);

    // Extract screening questions (created separately), and the day pickers
    // (not columns: a job sent for review keeps them on its JobReview)
    const {
      screeningQuestions: sqInput,
      liveDays: _liveDays,
      deadlineDays: _deadlineDays,
      ...jobData
    } = data;

    // Convert date strings to Date objects
    const dateFields: Record<string, Date | undefined> = {};
    if (jobData.walkInStartDate) dateFields.walkInStartDate = new Date(jobData.walkInStartDate);
    if (jobData.walkInEndDate) dateFields.walkInEndDate = new Date(jobData.walkInEndDate);
    if (jobData.scheduledPublishAt) {
      dateFields.scheduledPublishAt = new Date(jobData.scheduledPublishAt);
    }

    // Waiting for review (a company that isn't verified); if scheduled for
    // the future, kept as DRAFT
    const statusOverride = review
      ? { status: JobStatus.PENDING_REVIEW }
      : jobData.scheduledPublishAt
        ? { status: JobStatus.DRAFT }
        : {};
    const live = !statusOverride.status;

    // SEO slug — kebab-cased {title}-{company}-{city}-{shortid8}. The
    // shortid suffix makes collisions effectively impossible without
    // needing a DB pre-check, while keeping URLs human-readable.
    // Reused on the public /jobs/{slug} route for canonical detail pages.
    const { buildJobSlug } = await import('../lib/slugs');
    // A confidential posting's public URL must not name the employer.
    const companyForSlug = data.isConfidential
      ? null
      : await prisma.companyProfile.findUnique({
          where: { id: companyId },
          select: { slug: true, companyName: true },
        });
    const jobSlug = buildJobSlug({
      title: data.title,
      companyName: companyForSlug?.companyName,
      companySlug: companyForSlug?.slug,
      city: data.location,
    });

    // A job sent for review spends its credit before it is written, so a plan
    // with none left refuses the post (402) and nothing is created. The id is
    // made here to tie the credit to it; the credit goes back if the job
    // isn't approved, or if writing it fails.
    const reviewJobId = review ? randomUUID() : null;

    // A job posted without an industry takes its company's: the job search's
    // Industry filter reads the job's own, and would miss it.
    const industry =
      jobData.industry?.trim() ||
      (
        await prisma.companyProfile.findUnique({
          where: { id: companyId },
          select: { industry: true },
        })
      )?.industry ||
      undefined;

    const creditLedgerId =
      review && reviewJobId && consumeQuota && notifyUserId
        ? await spendReviewCredit(notifyUserId, review.rules, {
            id: reviewJobId,
            title: data.title,
          })
        : null;

    let job;
    try {
      job = await prisma.jobPost.create({
        data: {
          ...(reviewJobId ? { id: reviewJobId } : {}),
          companyId,
          createdById,
          ...jobData,
          ...dateFields,
          ...statusOverride,
          salaryMin: jobData.salaryMin ? Number(jobData.salaryMin) : undefined,
          salaryMax: jobData.salaryMax ? Number(jobData.salaryMax) : undefined,
          experienceMin: jobData.experienceMin ? Number(jobData.experienceMin) : 0,
          experienceMax: jobData.experienceMax ? Number(jobData.experienceMax) : undefined,
          industry,
          // The work mode decides "remote" (the search's Remote filter), and
          // walk-in applications show the walk-in details
          isRemote: jobData.workMode ? jobData.workMode === 'REMOTE' : Boolean(jobData.isRemote),
          isWalkIn: jobData.applyMethod === 'WALK_IN' ? true : jobData.isWalkIn,
          expiresAt,
          jobCreditAt,
          paidUntil,
          applicationCap,
          isFeatured,
          isPremium,
          slug: jobSlug,
          // Live now, or — for a scheduled post or one waiting for review —
          // not yet: it is stamped when the job actually goes out.
          publishedAt: live ? new Date() : null,
        },
      });
    } catch (err) {
      if (creditLedgerId && reviewJobId) {
        await returnConsumption({
          consumeLedgerId: creditLedgerId,
          refType: 'JOB_REVIEW',
          refId: reviewJobId,
          notes: `Job not saved: ${data.title}`,
        }).catch(() => {});
      }
      throw err;
    }

    // The review it waits on: the days asked for, and the credit to give back
    let reviewId: string | null = null;
    if (review) {
      const opened = await prisma.$transaction((tx) =>
        openReview(tx, {
          jobId: job.id,
          submittedById: createdById ?? notifyUserId,
          days: review.days,
          creditLedgerId,
          paidDays: review.rules.validityDays,
        })
      );
      reviewId = opened.id;
    }

    // Its screening questions
    if (sqInput) await createScreeningQuestions(prisma, job.id, sqInput);

    // Fetch full job for Cloud Talent sync + Kafka enrichment
    const jobForIndex = await prisma.jobPost.findUnique({
      where: { id: job.id },
      include: {
        company: {
          select: { id: true, companyName: true },
        },
      },
    });

    // Trigger geocoding if location provided
    if (data.location) {
      import('../jobs/geocoding.queue')
        .then(({ addGeocodingJob }) =>
          addGeocodingJob({ entityType: 'job', entityId: job.id, address: data.location })
        )
        .catch(() => {});
    }

    // Trigger candidate matching. Not for a job waiting for review: the match
    // digest drops matches to a job that isn't open, so they would never be
    // sent; the approval starts matching instead (job-review.service.ts).
    if (!review) {
      try {
        const { matchingQueue } = await import('../jobs/matching.queue');
        await matchingQueue.add('match-candidates', { jobId: job.id });
      } catch (err) {
        logger.error('Failed to enqueue matching job', err);
      }
    }

    // Fan-out follow notifications — every candidate following this
    // company gets an in-app notification ("New job from {company}").
    // Fire-and-forget; failures don't block the job-creation response.
    if (job.status === 'OPEN' && job.publicSearchable) {
      try {
        const { enqueueFollowerNotify } = await import('../jobs/follower-notify.queue');
        await enqueueFollowerNotify({ companyId, jobId: job.id });
      } catch (err) {
        logger.warn('Failed to enqueue follower-notify (non-fatal)', err);
      }

      // Instant-indexing ping — Bing/Yandex/Naver pick up the new job
      // within minutes instead of waiting for the next sitemap crawl.
      try {
        const { notifyJobChanged } = await import('./indexnow.service');
        notifyJobChanged(job.slug);
      } catch {
        // never fatal — IndexNow is best-effort
      }
    }

    // Publish Kafka event (enriched for BigQuery analytics). A job waiting for
    // review has it when it's approved: the event starts matching and tells
    // webhook subscribers a job was posted.
    if (!review) {
      publishEvent(KafkaTopics.JOB_POSTED, job.id, {
        jobId: job.id,
        companyId,
        title: data.title,
        skills: data.skillsRequired || [],
        salary_min: data.salaryMin ? Number(data.salaryMin) : null,
        salary_max: data.salaryMax ? Number(data.salaryMax) : null,
        industry: industry ?? null,
        location: data.location || null,
      });
    }

    // Consume JOB_POST quota — Phase 13 plan-gating wiring. Skipped for the
    // super-admin override path (consumeQuota=false). Best-effort: if the
    // user has no entitlement, the consume call throws 402 PAYMENT_REQUIRED
    // but we swallow it here because the gate runs upstream in middleware/UI.
    // A job sent for review spent its credit before it was written.
    if (consumeQuota && notifyUserId && !review) {
      const quotaUserId = notifyUserId;
      void (async () => {
        try {
          const { consumeResource } = await import('./entitlement.service');
          await consumeResource({
            userId: quotaUserId,
            unit: 'JOB_POST',
            amount: 1,
            refType: 'JOB_POST',
            refId: job.id,
            notes: `Job created: ${data.title}`,
          });
        } catch (err) {
          // Don't break job creation on quota errors; log for the audit trail.
          logger.warn('JOB_POST quota consumption skipped', {
            userId: quotaUserId,
            jobId: job.id,
            err: err instanceof Error ? err.message : err,
          });
        }
      })();
    }

    // Conversion: job_posted, once per job (attributed to the actor — employer
    // or staff; a staff member's isn't a conversion and goes to no ad platform)
    void trackServerEvent(
      actorUserId,
      { name: 'job_posted', params: { job_id: job.id, job_type: data.type } },
      { dedupeKey: `job_posted:${job.id}`, subject: data.type ?? null }
    );

    // Notify the employer/company owner (email + in-app). A job waiting for
    // review: staff are told it's there, and the employer that it's with them.
    if (reviewId) {
      afterSentForReview(reviewId, job.id).catch(() => {});
    } else if (notifyUserId) {
      notificationService.notifyJobPosted(notifyUserId, data.title, job.id).catch(() => {});
    }

    // Sync to Cloud Talent for AI recommendations (a job waiting for review:
    // when it's approved)
    if (jobForIndex && !review) {
      talentMatchingService
        .syncJobToTalent({
          id: jobForIndex.id,
          title: jobForIndex.title,
          description: jobForIndex.description,
          location: jobForIndex.location,
          company: jobForIndex.company
            ? { id: jobForIndex.company.id, companyName: jobForIndex.company.companyName }
            : null,
          skills: (jobForIndex as any).skillsRequired || [],
          jobType: (jobForIndex as any).type || '',
          workMode: (jobForIndex as any).workMode,
          experienceLevel: (jobForIndex as any).experienceLevel,
          industry: (jobForIndex as any).industry,
          salaryMin: (jobForIndex as any).salaryMin ? Number((jobForIndex as any).salaryMin) : null,
          salaryMax: (jobForIndex as any).salaryMax ? Number((jobForIndex as any).salaryMax) : null,
          currency: (jobForIndex as any).currency,
        })
        .catch(() => {});
    }

    // Build suggested candidate search filters from job requirements
    const suggestedFilters = {
      skills: data.skillsRequired || [],
      location: data.location,
      experienceMin: data.experienceMin,
      experienceMax: data.experienceMax,
      experienceLevel: data.experienceLevel,
      educationRequired: data.educationRequired,
      preferredWorkMode: data.workMode,
      preferredJobType: data.type,
      industry: data.industry,
      department: data.department,
      noticePeriod: data.noticePeriodPreference,
      expectedSalaryMax: data.salaryMax ? Number(data.salaryMax) : undefined,
    };

    // inReview: it went to our team, not live (the post form says so)
    return { job, suggestedFilters, inReview: Boolean(review) };
  }

  /**
   * Get a single job by ID.
   *
   * The route is public, so only the posting employer and admins get the full
   * record (any status, internal contact fields). Everyone else gets OPEN jobs
   * through the public sanitiser, the same as /api/v1/public/jobs.
   */
  async getJob(id: string, viewer?: { id: string; role: Role }) {
    const job = await prisma.jobPost.findUnique({
      where: { id },
      include: {
        company: {
          select: {
            id: true,
            slug: true,
            companyName: true,
            companyType: true,
            logo: true,
            coverImage: true,
            tagline: true,
            industry: true,
            subIndustry: true,
            companySize: true,
            employeeCount: true,
            foundedYear: true,
            website: true,
            headquarters: true,
            city: true,
            state: true,
            locations: true,
            description: true,
            isVerified: true,
            userId: true,
            // false: the company's page is hidden (its owner's choice, or a
            // review), so the job page names the company without linking it
            publicSearchable: true,
            ...RECRUITER_COMPANY_SELECT,
            // What it offers: read for companyBenefitItems, then taken off
            ...COMPANY_OFFER_SELECT,
          },
        },
        screeningQuestions: {
          where: ASKED_NOW,
          orderBy: { displayOrder: 'asc' },
        },
        ...EXTERNAL_JOB_INCLUDE,
      },
    });

    if (!job) {
      throw new AppError('Job not found', 404);
    }

    const canSeeFullRecord =
      !!viewer &&
      (viewer.role === Role.ADMIN ||
        viewer.role === Role.SUPER_ADMIN ||
        job.company?.userId === viewer.id ||
        // A team member whose seat works and who may see the company's jobs
        (viewer.role === Role.EMPLOYER &&
          (await canWorkIn(viewer.id, job.companyId, 'jobs.view'))));
    // A soft-hidden external job keeps its page, with a notice (master §6.4).
    const softHiddenExternal = job.origin === JobOrigin.EXTERNAL && job.status === JobStatus.PAUSED;
    if (!canSeeFullRecord && job.status !== JobStatus.OPEN && !softHiddenExternal) {
      if (job.status === JobStatus.CLOSED || job.status === JobStatus.EXPIRED) {
        // A job that has ended says so (alerts and saved lists link here),
        // with just enough to look for similar open ones.
        const closed = new AppError(
          'This job is no longer accepting applications',
          410,
          'JOB_CLOSED'
        );
        Object.assign(closed, {
          details: {
            title: job.title,
            location: job.location,
            companyName: job.isConfidential ? null : (job.company?.companyName ?? null),
          },
        });
        throw closed;
      }
      throw new AppError('Job not found', 404);
    }

    // For the trending jobs. Its visits are counted from the visitor records
    // (analytics/job-visits.ts), not here.
    trackJobView(id).catch(() => {});

    // Hired so far, and how many have applied as a band ("20+"; the header
    // shows it). None for an external job: people apply on the employer's site.
    const [_hiredCount, applicants] = await Promise.all([
      prisma.jobApplication.count({
        where: { jobId: id, status: 'HIRED' },
      }),
      job.origin === JobOrigin.EXTERNAL
        ? Promise.resolve(null)
        : prisma.jobApplication.count({ where: { jobId: id, ...COUNTED_APPLICATION } }),
    ]);

    // The company's contact fields only feed the hiring team and the Call-HR
    // flag, then leave the payload: a job record carries no company contact,
    // whoever views it (admins read those under their own permission).
    // An external job: its attribution and the apply route through /go/job;
    // the raw apply link stays server-side (free-routes §3.8).
    const { source: _source, externalLink: _externalLink, ...jobRow } = job;
    const external = externalJobBlock(job);
    if (external && !canSeeFullRecord) {
      delete (jobRow as { externalApplyUrl?: string | null }).externalApplyUrl;
    }
    const hiringTeam = external ? null : hiringTeamFor(job);
    const directHrContact = external ? false : directHrContactAvailable(job);
    const {
      contactPersonName: _contactPersonName,
      contactPersonDesignation: _contactPersonDesignation,
      contactEmail: _contactEmail,
      contactPhone: _contactPhone,
      ...company
    } = job.company;

    // Attach company review aggregate so the Company tab on the
    // candidate job-detail page can render the rating badge.
    let companyWithReviews = company as typeof company & {
      averageRating?: number;
      totalReviews?: number;
    };
    if (company.id) {
      const { getAggregatesForCompanyIds } = await import('./review-aggregate.service');
      const aggMap = await getAggregatesForCompanyIds([company.id]);
      const agg = aggMap.get(company.id);
      companyWithReviews = {
        ...company,
        averageRating: agg?.averageRating ?? 0,
        totalReviews: agg?.totalReviews ?? 0,
      };
    }

    // What the company offers, as the job shows it ("Also at {Company}";
    // job-benefits.ts), its raw benefit fields off the company
    const result = withCompanyOffer({
      ...jobRow,
      company: companyWithReviews,
      _hiredCount,
      applicantsBand: applicants === null ? null : applicantBand(applicants),
      hiringTeam,
      directHrContact,
      external,
    });
    if (canSeeFullRecord) {
      // Its latest review before going live (a job from a company that isn't
      // verified, job-review.service.ts): waiting, or sent back with a reason
      // How many times it was shared (job-share.service), beside its views.
      // The hiring team and staff only: never in the public payload.
      const [review, shareCount, _applicationCount] = await Promise.all([
        job.origin === JobOrigin.NATIVE ? latestReviewOf(job.id) : Promise.resolve(null),
        prisma.jobShare.count({ where: { jobId: job.id, status: 'SHARED' } }).catch(() => 0),
        // Every application, as the job's Applications tab lists them
        prisma.jobApplication.count({ where: { jobId: job.id } }),
      ]);
      // Admins edit an external job through its warehouse record (edits there
      // are locked against syncs), so they get its id.
      const admin = viewer?.role === Role.ADMIN || viewer?.role === Role.SUPER_ADMIN;
      return admin
        ? {
            ...result,
            review,
            shareCount,
            _applicationCount,
            externalLinkId: job.externalLink?.id ?? null,
            externalSourceUrl: job.externalLink?.sourceUrl ?? null,
          }
        : { ...result, review, shareCount, _applicationCount };
    }

    const publicJob = sanitiseJobForPublic(result, { authenticated: !!viewer });
    // Logged-in candidates also get the contact channels the employer published
    // for applicants: the apply-by-email address and the walk-in coordinator.
    return viewer?.role === Role.CANDIDATE
      ? { ...publicJob, ...candidateContactChannels(result) }
      : publicJob;
  }

  /**
   * Search Jobs with Filters (Elasticsearch + Prisma Fallback)
   */
  async searchJobs(
    filters: JobSearchFilters,
    /**
     * `correct`: a search that finds nothing is retried with the words
     * corrected, else any of them (the search page; never job alerts).
     * `personalizeFor`: a signed-in candidate's user id; jobs that fit their
     * profile rank higher in the best-match order (the search page only).
     * `nameCompanies`: words that name a company bring its jobs first, and
     * the answer names it with its open jobs (the search page only).
     */
    options: {
      correct?: boolean;
      personalizeFor?: string;
      nameCompanies?: boolean;
      /**
       * A signed-in candidate's user id: each job carries their match
       * (`matchScore`, `match`: matching/engine.ts), whatever the order.
       */
      matchFor?: string;
      /**
       * A Candidate Premium's match filters (the caller checks the plan):
       * the lowest match, only jobs they qualify for, jobs one step away.
       */
      matchFilters?: SearchMatchFilters;
    } = {}
  ) {
    const page = filters.page || PAGINATION.DEFAULT_PAGE;
    const limit = filters.limit || PAGINATION.DEFAULT_LIMIT;
    const skip = (page - 1) * limit;

    // The Company filter names a company by its id; anything else names none
    if (filters.employer !== undefined && !isCompanyId(filters.employer)) {
      return { jobs: [], pagination: { total: 0, page, limit, pages: 0 }, facets: {} };
    }
    const employer = filters.employer ? normaliseCompanyId(filters.employer) : undefined;

    // 1. Try Elasticsearch — use ES whenever any filter is set (not just keyword/location)
    const ignoreKeys = new Set(['page', 'limit', 'sortBy']);
    const hasSearchCriteria = Object.entries(filters).some(
      ([key, val]) => !ignoreKeys.has(key) && val !== undefined && val !== null && val !== ''
    );
    if (hasSearchCriteria) {
      try {
        const esFilters: Record<string, unknown> = { ...filters, from: skip, size: limit };
        // One company's jobs, as the index files them (a confidential job under none)
        delete esFilters.employer;
        if (employer) esFilters.companyId = employer;
        // A place as the index files it, as the public search reads it:
        // "Bangalore" finds Bengaluru's jobs, a district or a state every town
        // in it, "Delhi NCR" its cities, and jobs naming it among their other
        // locations (public-jobs.service locationFilters)
        // The place search (3 Dec 2026, services/places): "India" every job
        // in India, a state or district every town in it, "Remote" remote
        // jobs, picked places by their ids; each typed entry also matching
        // as above, so none finds less than it did
        delete esFilters.place;
        delete esFilters.panIndia;
        let placesAsked: PlacesAsked | undefined;
        if ((filters.location || filters.place) && !(filters as { cities?: unknown }).cities) {
          const { jobPlaceFilter } = await import('./public-jobs.service');
          const placed = await jobPlaceFilter(
            {
              location: filters.location,
              place: filters.place,
              // true from the search page, "true" from an alert's stored filters
              panIndia: filters.panIndia === true || (filters.panIndia as unknown) === 'true',
            },
            { correct: options.correct }
          );
          delete esFilters.location;
          if (placed.filter) esFilters.places = placed.filter;
          if (placed.resolution) {
            placesAsked = {
              resolution: placed.resolution,
              idsIndexed: placed.idsIndexed,
              hybrid: placed.resolution.hybrid,
            };
          }
        }
        // What the location box was read as, with the chips' counts (the search page only)
        // (Typed as the search's own answer: `places` is read with `in`)
        const withPlaces = async <T extends { pagination: { total: number } }>(
          found: T
        ): Promise<T> => {
          if (!placesAsked) return found;
          const { placeSearchSummary } = await import('./public-jobs.service');
          const places = await placeSearchSummary(placesAsked, found.pagination.total, {
            count: options.correct
              ? (placeFilter) =>
                  searchService
                    .searchJobs(
                      filters.keyword,
                      { ...esFilters, places: placeFilter, from: 0, size: 0 },
                      { countOnly: true }
                    )
                    .then((r) => r.total)
              : undefined,
            panIndiaIncluded: filters.panIndia === true || (filters.panIndia as unknown) === 'true',
            // The narrow chips: read from this search's own Location counts
            facets: (found as { facets?: Record<string, unknown> }).facets,
          }).catch(() => undefined);
          return places
            ? ({ ...found, places } satisfies T & { places: PlaceSearchSummary })
            : found;
        };
        const personalize = options.personalizeFor
          ? await personalPrefs(options.personalizeFor)
          : null;
        // A signed-in candidate's best-match order (20 Nov 2026): the first
        // RERANK_WINDOW results for the words, ordered by how well each also
        // fits their profile (matching/engine.ts), a page at a time. A date,
        // pay or distance order, a deeper page, or a search that needs its
        // words corrected searches as before.
        const byScore = !filters.sortBy || String(filters.sortBy) === 'relevance';
        // A Candidate Premium's match filters (20 Nov 2026): the first
        // FILTER_WINDOW results kept by their match, in any order
        if (options.matchFor && hasMatchFilters(options.matchFilters)) {
          const filtered = await searchMatchFiltered(filters.keyword, esFilters, {
            page,
            limit,
            skip,
            userId: options.matchFor,
            personalize,
            nameCompanies: options.nameCompanies,
            filters: options.matchFilters as SearchMatchFilters,
            byFit: byScore && Boolean(options.personalizeFor),
          }).catch((err) => {
            logger.warn('Match-filtered job search failed; searching as usual', {
              err: err instanceof Error ? err.message : err,
            });
            return null;
          });
          if (filtered) return withPlaces(filtered);
        }
        if (
          options.matchFor &&
          options.personalizeFor &&
          byScore &&
          skip + limit <= RERANK_WINDOW
        ) {
          const ranked = await searchReranked(filters.keyword, esFilters, {
            page,
            limit,
            skip,
            userId: options.matchFor,
            personalize,
            nameCompanies: options.nameCompanies,
          }).catch((err) => {
            logger.warn('Re-ranked job search failed; searching as usual', {
              err: err instanceof Error ? err.message : err,
            });
            return null;
          });
          if (ranked) return withPlaces(ranked);
        }
        const {
          hits,
          total,
          facets,
          correctedQuery,
          originalQuery,
          relaxed,
          relatedSearches,
          personalized,
          namedCompany,
        } = await searchService.searchJobs(filters.keyword, esFilters, {
          correct: options.correct,
          personalize,
          nameCompanies: options.nameCompanies,
        });
        // A search page's words that found nothing: what they find alone, with
        // no filter (search insights: the words found nothing, or the filters
        // left nothing). 0 without filters, as that is what was searched.
        const words = filters.keyword?.trim();
        let wordsAlone: number | undefined;
        if (options.correct && words && total === 0) {
          const narrowed = Object.entries(filters).some(
            ([key, value]) =>
              !NOT_NARROWING.has(key) &&
              value !== undefined &&
              value !== null &&
              value !== '' &&
              !(Array.isArray(value) && value.length === 0)
          );
          wordsAlone = narrowed
            ? await searchService
                .searchJobs(words, {}, { countOnly: true })
                .then((r) => r.total)
                .catch(() => undefined)
            : 0;
        }

        // The candidate's match on each job, read from the documents found
        // (before the masking below: hidden pay counts, unnamed)
        const badges = options.matchFor
          ? await matchSearchHits(options.matchFor, hits).catch(() => null)
          : null;

        return withPlaces({
          // Results reach the public search and job-alert emails.
          // Pay the employer didn't disclose leaves too (the index kept it to filter on)
          jobs: hits.map((hit: any) =>
            withMatch(maskUndisclosedSalary(maskConfidentialCompany(stripJobContacts(hit))), badges)
          ),
          pagination: { total, page, limit, pages: Math.ceil(total / limit) },
          facets: facets || {},
          // The words found nothing as typed: what was searched instead
          search:
            correctedQuery || relaxed
              ? { correctedQuery, originalQuery, relaxed: relaxed === true }
              : undefined,
          // Titles that stand out among the matches ("related searches")
          related: relatedSearches?.length ? relatedSearches : undefined,
          // Ranked for the candidate's profile
          personalized: personalized === true ? true : undefined,
          // The listed company the words name, with its open jobs
          namedCompany: namedCompany ?? undefined,
          // Found nothing: what the words find with no filter
          wordsAlone,
        });
      } catch (error) {
        logger.warn('Elasticsearch failed, falling back to database search', error);
      }
    }

    // 2. Prisma Fallback
    const where: any = { status: JobStatus.OPEN };
    // The database doesn't know an external job's surfaces: a surface-limited
    // query (alerts, homepage…) falls back to native jobs only.
    if (filters.easyApply) where.applyMethod = 'IN_PLATFORM';
    // One company's jobs; a confidential posting never shows under its company
    if (employer) {
      where.companyId = employer;
      where.isConfidential = false;
    }
    if (filters.origin === 'EXTERNAL') where.origin = JobOrigin.EXTERNAL;
    else if (filters.origin === 'NATIVE' || filters.surface) where.origin = JobOrigin.NATIVE;

    if (filters.keyword) {
      where.OR = [
        { title: { contains: filters.keyword, mode: 'insensitive' } },
        { description: { contains: filters.keyword, mode: 'insensitive' } },
        // Never a confidential job by its company's real name: that would give it away
        {
          isConfidential: false,
          company: { companyName: { contains: filters.keyword, mode: 'insensitive' } },
        },
      ];
    }
    if (filters.location || filters.place) {
      // While search is down: each entry as typed, and any town within the
      // place it names or was picked (services/places); India narrows nothing
      const entries = [
        ...(filters.location ?? '').split('|'),
        ...(filters.place ?? '').split('|').map((id) => placeById(id.trim())?.name ?? ''),
      ]
        .map((e) => e.trim())
        .filter(Boolean);
      const names = new Set<string>();
      let anywhere = false;
      for (const entry of entries) {
        const within = placeNamesOf(entry, 40);
        if (within === null) anywhere = true;
        names.add(entry);
        for (const name of within ?? []) names.add(name);
      }
      if (!anywhere && names.size > 0) {
        const where_location = [...names].slice(0, 60).map((name) => ({
          location: { contains: name, mode: 'insensitive' as const },
        }));
        where.AND = [
          ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
          { OR: where_location },
        ];
      }
    }
    // One value per job: several picks mean any of them, as in the search (lib/filter-picks.ts).
    if (filters.type) {
      where.type = enumCondition(filters.type, JobTypes);
      // A job whose source states no job type isn't counted as one.
      where.jobTypeKnown = true;
    }
    const industries = textPicksOf(filters.industry);
    if (industries.length > 0) {
      where.AND = [
        // (after the place's, which may be there already)
        ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
        { OR: industries.map((value) => ({ industry: { equals: value, mode: 'insensitive' } })) },
      ];
    }
    if (filters.isRemote) {
      // The switch or the work mode (they were two controls on the posting form)
      const remote = { OR: [{ isRemote: true }, { workMode: WorkModes.REMOTE }] };
      where.AND = Array.isArray(where.AND)
        ? [...where.AND, remote]
        : where.AND
          ? [where.AND, remote]
          : [remote];
    }
    if (filters.workMode) {
      where.workMode = enumCondition(filters.workMode, WorkModes);
    }
    if (filters.shiftType) {
      where.shiftType = enumCondition(filters.shiftType, ShiftTypes);
    }
    if (filters.experienceLevel) {
      where.experienceLevel = enumCondition(filters.experienceLevel, ExperienceLevels);
    }
    if (filters.educationRequired) {
      where.educationRequired = enumCondition(filters.educationRequired, EducationLevels);
    }
    if (filters.companyType) {
      where.company = { companyType: enumCondition(filters.companyType, CompanyTypes) };
    }
    if (filters.salaryMin) {
      where.salaryMax = { ...where.salaryMax, gte: filters.salaryMin };
    }
    if (filters.salaryMax) {
      where.salaryMin = { ...where.salaryMin, lte: filters.salaryMax };
    }
    if (filters.experience !== undefined) {
      const expStr = String(filters.experience);
      const rangeMatch = expStr.match(/^(\d+)-(\d+)$/);
      const plusMatch = expStr.match(/^(\d+)\+$/);
      if (rangeMatch) {
        where.experienceMin = { lte: Number(rangeMatch[2]) };
        where.experienceMax = { gte: Number(rangeMatch[1]) };
      } else if (plusMatch) {
        where.experienceMax = { gte: Number(plusMatch[1]) };
      } else {
        const num = Number(expStr);
        if (!isNaN(num)) where.experienceMin = { lte: num };
      }
      // A job that states no experience would match every value (stored as 0).
      where.experienceKnown = true;
    }
    if (filters.urgencyLevel) {
      where.urgencyLevel = enumCondition(filters.urgencyLevel, UrgencyLevel);
    }
    if (filters.isFeatured !== undefined) {
      where.isFeatured = filters.isFeatured;
    }
    if (filters.isWalkIn !== undefined) {
      where.isWalkIn = filters.isWalkIn;
    }
    if (filters.department) {
      where.department = { contains: filters.department, mode: 'insensitive' };
    }
    // "Posted" means went live (publishedAt), not written: a scheduled job is
    // new on the day it's published.
    if (filters.postedAfter) {
      where.publishedAt = { ...where.publishedAt, gte: new Date(filters.postedAfter) };
    }
    if (filters.postedBefore) {
      where.publishedAt = { ...where.publishedAt, lte: new Date(filters.postedBefore) };
    }
    if (filters.listedAfter) {
      where.publishedAt = { ...where.publishedAt, gte: new Date(filters.listedAfter) };
    }
    if (filters.listedBefore) {
      where.publishedAt = { ...where.publishedAt, lte: new Date(filters.listedBefore) };
    }
    if (filters.tags && filters.tags.length > 0) {
      where.tags = { hasSome: filters.tags };
    }
    // Enterprise filters (Prisma fallback)
    if (filters.functionalArea) {
      where.functionalArea = enumCondition(filters.functionalArea, FunctionalAreas);
    }
    if (filters.noticePeriodPreference && filters.noticePeriodPreference.length > 0) {
      where.noticePeriodPreference = { hasSome: filters.noticePeriodPreference };
    }
    if (filters.isPwdFriendly !== undefined) {
      where.isPwdFriendly = filters.isPwdFriendly;
    }
    if (filters.visaSponsorshipAvailable !== undefined) {
      where.visaSponsorshipAvailable = filters.visaSponsorshipAvailable;
    }
    if (filters.genderPreference) {
      where.genderPreference = enumCondition(filters.genderPreference, GenderPreferences);
    }
    if (filters.diversityTags && filters.diversityTags.length > 0) {
      where.diversityTags = { hasSome: filters.diversityTags };
    }
    // Benefits (28 Nov 2026): any of the picks, in the job's own list or its
    // company's where the job shows it (not a confidential or client job)
    const benefitKeys = picksOf(filters.benefits).picked.filter(isJobBenefitKey);
    if (benefitKeys.length > 0) {
      const offers = benefitKeys.flatMap((key) => [
        { benefitItems: { array_contains: [{ key }] } },
        {
          isConfidential: false,
          OR: [{ clientCompanyName: null }, { clientCompanyName: '' }],
          company: { benefitItems: { array_contains: [{ key }] } },
        },
      ]);
      const offered = { OR: offers };
      where.AND = Array.isArray(where.AND)
        ? [...where.AND, offered]
        : where.AND
          ? [where.AND, offered]
          : [offered];
    }
    // Filter out INTERNAL-only postings for non-employer searches
    if (!filters.postingVisibility) {
      where.postingVisibility = { in: ['PUBLIC', 'BOTH'] };
    } else {
      where.postingVisibility = filters.postingVisibility;
    }

    // Sort — 'relevance' and 'distance' need ES; in DB fallback, default to newest
    const newest = { publishedAt: { sort: 'desc', nulls: 'last' } };
    let orderBy: any = newest;
    if (filters.sortBy === 'salary') {
      orderBy = { salaryMax: 'desc' };
    } else if (filters.sortBy === 'date') {
      orderBy = newest;
    }

    const [rawJobs, total] = await prisma.$transaction([
      prisma.jobPost.findMany({
        where,
        include: {
          company: {
            select: {
              companyName: true,
              slug: true,
              logo: true,
              id: true,
              industry: true,
              companyType: true,
              companySize: true,
              isVerified: true,
              locations: true,
            },
          },
          applications: { where: { status: 'HIRED' }, select: { id: true } },
        },
        orderBy,
        skip,
        take: limit,
      }),
      prisma.jobPost.count({ where }),
    ]);

    const badges = options.matchFor
      ? await matchJobRows(options.matchFor, rawJobs as unknown as JobMatchRow[]).catch(() => null)
      : null;
    const jobs = rawJobs.map(({ applications, ...job }) =>
      withMatch(
        maskUndisclosedSalary(
          maskConfidentialCompany(stripJobContacts({ ...job, _hiredCount: applications.length }))
        ),
        badges
      )
    );

    return {
      jobs,
      pagination: { total, page, limit, pages: Math.ceil(total / limit) },
    };
  }

  /**
   * Apply to a Job
   */
  async applyToJob(
    userId: string,
    jobId: string,
    coverLetter?: string,
    screeningAnswers?: ScreeningAnswerInput[]
  ) {
    // Check job exists and is accepting applications
    const jobPost = await prisma.jobPost.findUnique({
      where: { id: jobId },
      select: {
        status: true,
        applyMethod: true,
        numberOfOpenings: true,
        offlineHiresCount: true,
        companyId: true,
        applicationCap: true,
        company: { select: { userId: true } },
      },
    });
    if (!jobPost) throw new AppError('Job not found', 404);
    if (jobPost.status !== 'OPEN') {
      throw new AppError('This job is no longer accepting applications', 400);
    }
    await assertAccountStays(userId, 'apply to jobs');
    // Only jobs that take applications here (task 0.6, rule L8).
    assertAppliesOnPlatform(jobPost.applyMethod);
    if (jobPost.numberOfOpenings) {
      // Counts offline hires as well — previously an employer who filled the
      // role off-platform still had to accept applications for a seat that no
      // longer existed.
      const filled = await getFilledSeats(jobId, jobPost.offlineHiresCount);
      if (filled >= jobPost.numberOfOpenings) {
        throw new AppError('All openings for this position have been filled', 400);
      }
    }

    // Plan-promise enforcement: per-job applications cap. Free=50, Standard=250.
    // Premium ₹999 grants `feature.unlimited_applications` which bypasses.
    // The job keeps the cap it was paid with (applicationCap, job-credit.ts):
    // the higher of that and the poster's current plan, so it holds after the
    // plan lapses (before 9 Nov 2026 a lapsed plan meant no cap at all). A job
    // with none recorded and a poster with no plan has no cap (legacy data).
    if (jobPost.company?.userId) {
      try {
        const { getActiveEntitlementsForUser } = await import('./entitlement.service');
        const posterSnap = await getActiveEntitlementsForUser(jobPost.company.userId);
        const unlimited = Boolean(posterSnap.features['feature.unlimited_applications']);
        if (!unlimited) {
          const planCap = posterSnap.entitlements
            .flatMap((e) => e.features)
            .filter(
              (f) => f.key === 'feature.applications' && f.included && f.countableLimit !== null
            )
            .reduce<number | null>((max, f) => {
              const v = f.countableLimit ?? 0;
              return max == null ? v : Math.max(max, v);
            }, null);
          const cap = effectiveApplicationCap(jobPost.applicationCap, {
            unlimited: false,
            cap: planCap,
          });
          if (cap !== null) {
            const currentApps = await prisma.jobApplication.count({ where: { jobId } });
            if (currentApps >= cap) {
              throw new AppError(
                'This job has reached the maximum number of applications.',
                400,
                'JOB_APP_CAP_REACHED'
              );
            }
          }
        }
      } catch (err) {
        if (err instanceof AppError) throw err;
        // Snapshot lookup failure shouldn't block applies — log and continue.
        logger.warn('applyToJob — application cap check failed', {
          jobId,
          err: err instanceof Error ? err.message : err,
        });
      }
    }

    const candidate = await prisma.candidateProfile.findUnique({
      where: { userId },
      select: { id: true, resume: true },
    });

    if (!candidate) {
      throw new AppError('Candidate profile not found. Please complete your profile first.', 404);
    }

    // Saved with its answers, together or not at all: written after it, an
    // answer that failed left an application without any
    const answers = await answersToKeep(prisma, jobId, screeningAnswers);
    let application;
    try {
      application = await prisma.jobApplication.create({
        data: {
          jobId,
          candidateId: candidate.id,
          coverLetter,
          resumeSnapshot: candidate.resume || null,
          status: ApplicationStatus.APPLIED,
          ...(answers.length > 0 ? { screeningAnswers: { create: answers } } : {}),
        },
      });
    } catch (err) {
      // Unique constraint on jobId_candidateId catches concurrent duplicate applies
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new AppError('You have already applied to this job', 400);
      }
      throw err;
    }

    // How well they fit (matching/engine.ts), for the applicants' "Match"
    // column and sort; their recommendations drop the job
    scoreApplicationLater(application.id, candidate.id, jobId);
    void forgetRecommendations(userId);

    // Publish Kafka event
    publishEvent(KafkaTopics.APPLICATION_SUBMITTED, application.id, {
      applicationId: application.id,
      jobId,
      candidateId: candidate.id,
      userId,
    });

    // Decrement the poster's APPLICATIONS pool. Best-effort and never
    // blocks a candidate's apply — the per-job cap above is the
    // enforcement; this keeps the employer's credits page truthful.
    const posterUserId = jobPost.company?.userId;
    if (posterUserId) {
      void (async () => {
        try {
          const { consumeResource } = await import('./entitlement.service');
          await consumeResource({
            userId: posterUserId,
            unit: 'APPLICATIONS',
            amount: 1,
            refType: 'APPLICATION',
            refId: application.id,
            notes: `Application received on job ${jobId}`,
          });
        } catch (err) {
          logger.warn('APPLICATIONS quota consumption skipped', {
            jobId,
            applicationId: application.id,
            err: err instanceof Error ? err.message : err,
          });
        }
      })();
    }

    // Conversion: application_submitted, once per application (src/tracking)
    void trackServerEvent(
      userId,
      { name: 'application_submitted', params: { job_id: jobId } },
      { role: 'CANDIDATE', dedupeKey: `application_submitted:${application.id}` }
    );

    // Notify employer about the new application
    const jobWithCompany = await prisma.jobPost.findUnique({
      where: { id: jobId },
      select: {
        title: true,
        companyId: true,
        createdById: true,
        isConfidential: true,
        company: { select: { userId: true, companyName: true } },
      },
    });
    if (jobWithCompany?.company?.userId) {
      const candidateUser = await prisma.user.findUnique({
        where: { id: userId },
        select: { firstName: true, lastName: true },
      });
      const candidateName =
        [candidateUser?.firstName, candidateUser?.lastName].filter(Boolean).join(' ') ||
        'A candidate';
      for (const recipient of await jobRecipients(jobWithCompany)) {
        notificationService
          .notifyNewApplication(
            recipient,
            candidateName,
            jobWithCompany.title,
            jobId,
            application.id
          )
          .catch(() => {});
      }

      // Confirm submission to candidate
      notificationService
        .notifyApplicationSubmitted(
          userId,
          jobWithCompany.title,
          companyNameForCandidate(jobWithCompany),
          jobId
        )
        .catch(() => {});

      // "More roles like this" — DELAYED, and keyed on the candidate so a
      // burst of applications in one session collapses into a single
      // follow-up. Sending it instantly would land on top of the submission
      // confirmation, which reads as spam rather than help.
      void (async () => {
        try {
          const [{ matchingQueue }, { safeJobId }] = await Promise.all([
            import('../jobs/matching.queue'),
            import('../jobs/job-id'),
          ]);
          await matchingQueue.add(
            'notify-similar-jobs',
            { userId, jobId, reason: 'applied' },
            { jobId: safeJobId('similar-jobs', userId), delay: 24 * 60 * 60 * 1000 }
          );
        } catch {
          /* best effort — a missed nudge must never fail the application */
        }
      })();
    }

    return application;
  }

  /**
   * Get Applications for a Job (Employer)
   */
  async getJobApplications(
    userId: string,
    jobId: string,
    page: number = PAGINATION.DEFAULT_PAGE,
    limit: number = PAGINATION.DEFAULT_LIMIT,
    status?: ApplicationStatus,
    /**
     * newest (the default), oldest, or match (20 Nov 2026, every plan): the
     * best match first, those not scored yet last; a job whose plan has
     * hiring priorities leans on them (matching/hiring-priorities.ts)
     */
    sortBy: 'newest' | 'oldest' | 'match' = 'newest'
  ) {
    const job = await prisma.jobPost.findFirst({
      where: { id: jobId, company: companyAccessWhere(userId) },
      select: { ...JOB_MATCH_SELECT, matchPriorities: true },
    });

    if (!job) {
      throw new AppError('Job not found or access denied', 404);
    }

    const cappedLimit = Math.min(limit, PAGINATION.MAX_LIMIT);
    const skip = (page - 1) * cappedLimit;
    const where = { jobId, ...(status ? { status } : {}) };
    const include = {
      candidate: {
        include: {
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
              avatar: true,
            },
          },
        },
      },
      screeningAnswers: {
        include: { question: true },
      },
    } satisfies Prisma.JobApplicationInclude;

    // Best match with the job's hiring priorities: the order is made over all
    // its applications, then read a page at a time
    const priorities =
      sortBy === 'match' ? await activeHiringPriorities(userId, job).catch(() => []) : [];
    const leaning = priorities.length
      ? await applicantsByPriorities(job, where, priorities).catch(() => null)
      : null;

    let applications: Array<Prisma.JobApplicationGetPayload<{ include: typeof include }>>;
    let total: number;
    if (leaning) {
      const pageIds = leaning.slice(skip, skip + cappedLimit);
      const rows = pageIds.length
        ? await prisma.jobApplication.findMany({ where: { id: { in: pageIds } }, include })
        : [];
      const byId = new Map(rows.map((r) => [r.id, r]));
      applications = pageIds
        .map((id) => byId.get(id))
        .filter((r): r is NonNullable<typeof r> => !!r);
      total = leaning.length;
    } else {
      [applications, total] = await prisma.$transaction([
        prisma.jobApplication.findMany({
          where,
          include,
          // By match: not scored yet last (Postgres puts NULLs first in a
          // descending order), the newest first among equals
          orderBy:
            sortBy === 'match'
              ? [{ matchScore: { sort: 'desc', nulls: 'last' } }, { appliedAt: 'desc' }]
              : { appliedAt: sortBy === 'oldest' ? 'asc' : 'desc' },
          skip,
          take: cappedLimit,
        }),
        prisma.jobApplication.count({ where }),
      ]);
      // Candidate Premium's "matched first": its holders lead equal scores on the page
      if (sortBy === 'match' && applications.length > 1) {
        const { top } = await paidCandidateVisibility();
        const paidFirst = (a: (typeof applications)[number]) =>
          top.has(a.candidate.userId) ? 0 : 1;
        applications = applications
          .map((a, i) => ({ a, i }))
          .sort(
            (x, y) =>
              (y.a.matchScore ?? -1) - (x.a.matchScore ?? -1) ||
              paidFirst(x.a) - paidFirst(y.a) ||
              x.i - y.i
          )
          .map(({ a }) => a);
      }
    }

    // Strip raw R2 URLs — employers must use the signed download endpoint;
    // add each applicant's verifications ("ID verified", verified jobs)
    const trusted = await withApplicantTrust(applications.map(withoutResumeAddresses));
    // Each applicant's contact only while the company may contact them: their
    // own application to a job still open, or an unlock (22 Nov 2026)
    const { withApplicantContactPaywall } = await import('./candidate-visibility');
    const items = await withApplicantContactPaywall(userId, trusted);

    // How many stand at each stage, whatever the page and the filter: the job's
    // page counted the few it had fetched (24 Dec 2026)
    const stages = await prisma.jobApplication.groupBy({
      by: ['status'],
      where: { jobId },
      _count: { _all: true },
    });
    const statusCounts = Object.fromEntries(stages.map((s) => [s.status, s._count._all]));

    const totalPages = Math.ceil(total / cappedLimit) || 1;
    return {
      items,
      total,
      page,
      limit: cappedLimit,
      totalPages,
      hasMore: page < totalPages,
      statusCounts,
    };
  }

  /**
   * Get Single Application by ID
   */
  async getApplicationById(userId: string, applicationId: string, userRole: Role) {
    const application = await prisma.jobApplication.findUnique({
      where: { id: applicationId },
      include: {
        job: {
          include: {
            company: {
              // shareContactWithShortlisted: the employer's page says whether
              // this candidate sees their contact (the candidate path strips it).
              select: {
                id: true,
                userId: true,
                companyName: true,
                logo: true,
                shareContactWithShortlisted: true,
              },
            },
          },
        },
        candidate: {
          include: {
            user: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
                avatar: true,
              },
            },
          },
        },
        screeningAnswers: {
          include: { question: true },
          orderBy: { question: { displayOrder: 'asc' } },
        },
      },
    });

    if (!application) {
      throw new AppError('Application not found', 404);
    }

    // Authorization
    const isAdmin = userRole === Role.ADMIN || userRole === Role.SUPER_ADMIN;
    const isCandidate = application.candidate.userId === userId;
    let isEmployer = application.job.company.userId === userId;
    if (!isEmployer && userRole === Role.EMPLOYER) {
      // A team member who may see applicants
      const ctx = await getEmployerContext(userId);
      isEmployer =
        ctx?.companyId === application.job.company.id &&
        hasTeamPermission(ctx, 'applications.view');
    }

    if (!isAdmin && !isCandidate && !isEmployer) {
      throw new AppError('Not authorized to view this application', 403);
    }

    // Strip R2 URLs for non-candidate access
    if (!isCandidate) {
      const forReviewer = withoutResumeAddresses(application);
      if (isAdmin) return forReviewer;
      // The employer's view: the applicant's contact only while the company
      // may contact them, their own application to a job still open or an
      // unlock (22 Nov 2026)
      const { withApplicantContactPaywall } = await import('./candidate-visibility');
      const [paywalled] = await withApplicantContactPaywall(userId, [forReviewer]);
      // Opening it is looking at it: a new application is viewed from now on
      const { markApplicationsSeen } = await import('./application-seen');
      const seen = await markApplicationsSeen(application.job.company.id, { applicationId });
      return seen.length
        ? { ...paywalled, status: ApplicationStatus.VIEWED, viewedAt: new Date() }
        : paywalled;
    }

    // The candidate's own view: internal contacts stripped, confidential employer
    // masked, plus the recruiter's contact once they are shortlisted or further
    // (paid plan; a free candidate gets `recruiterContactLocked` instead).
    return {
      ...application,
      job: sanitiseJobForCandidate(application.job),
      ...(await loadRecruiterContactForCandidate(userId, application.jobId, application.status)),
    };
  }

  /**
   * Update Application Status (Employer)
   */
  /**
   * Record hires made OFF the platform for a posting.
   *
   * The only way an employer can represent a seat filled by a walk-in,
   * referral or agency placement — those have no application row, so there is
   * nothing to mark HIRED. Absolute count, not a delta, so repeated saves from
   * a form are idempotent.
   *
   * Guards:
   *  · ownership — only the posting company's own user may set it
   *  · cannot exceed numberOfOpenings, and cannot drop below the number of
   *    on-platform hires already recorded (that would claim seats back that
   *    real candidates hold)
   * Closes the job when this tips it to full, exactly like an on-platform hire.
   */
  async updateOfflineHires(userId: string, jobId: string, offlineHiresCount: number) {
    const job = await prisma.jobPost.findUnique({
      where: { id: jobId },
      select: {
        id: true,
        numberOfOpenings: true,
        company: { select: { id: true, userId: true, companyName: true } },
        title: true,
      },
    });
    if (!job) throw new AppError('Job not found', 404);
    if (!(await worksInCompany(userId, job.company.id))) {
      throw new AppError('Not authorized to update this job', 403);
    }
    if (offlineHiresCount < 0) {
      throw new AppError('Offline hires cannot be negative', 400);
    }

    const onPlatformHires = await prisma.jobApplication.count({
      where: { jobId, status: 'HIRED' },
    });

    if (job.numberOfOpenings) {
      const maxOffline = job.numberOfOpenings - onPlatformHires;
      if (offlineHiresCount > maxOffline) {
        throw new AppError(
          `Only ${Math.max(0, maxOffline)} opening(s) remain after ${onPlatformHires} on-platform hire(s)`,
          400
        );
      }
    }

    const updated = await prisma.jobPost.update({
      where: { id: jobId },
      data: { offlineHiresCount },
      select: { id: true, numberOfOpenings: true, offlineHiresCount: true, status: true },
    });

    // May tip the posting to fully filled — same close path as a platform hire.
    const closed = await closeJobIfFilled(jobId).catch((err) => {
      logger.error('Auto-close after offline-hire update failed', err);
      return false;
    });

    return { ...updated, status: closed ? JobStatus.CLOSED : updated.status, onPlatformHires };
  }

  async updateApplicationStatus(
    userId: string,
    applicationId: string,
    status: ApplicationStatus,
    rejectionReason?: string
  ) {
    // Distributed lock prevents concurrent status updates on the same application
    const result = await withLock(`lock:app:${applicationId}`, 30, async () => {
      const application = await prisma.jobApplication.findUnique({
        where: { id: applicationId },
        include: { job: { include: { company: true } } },
      });

      if (!application) {
        throw new AppError('Application not found', 404);
      }

      if (!(await worksInCompany(userId, application.job.company.id))) {
        throw new AppError('Not authorized to update this application', 403);
      }

      const updated = await prisma.jobApplication.update({
        where: { id: applicationId },
        data: {
          status,
          ...(status === 'REJECTED' && rejectionReason ? { rejectionReason } : {}),
          // Whatever the stage, they have looked at it by now
          ...(application.viewedAt ? {} : { viewedAt: new Date() }),
          ...(status === 'SELECTED' ? { selectedAt: new Date() } : {}),
          ...(status === 'OFFERED' ? { offeredAt: new Date() } : {}),
          ...(status === 'HIRED' ? { hiredAt: new Date() } : {}),
        },
      });

      // Publish Kafka event
      publishEvent(KafkaTopics.APPLICATION_STATUS_CHANGED, applicationId, {
        applicationId,
        status,
        previousStatus: application.status,
        jobId: application.job.id,
        candidateId: application.candidateId,
      });

      // Notify Candidate (multi-channel: in_app, fcm, web_push, email, whatsapp)
      const appWithCandidate = await prisma.jobApplication.findUnique({
        where: { id: applicationId },
        include: { candidate: true, job: { include: { company: true } } },
      });

      if (appWithCandidate) {
        void import('./notification.service')
          .then(({ notificationService: ns }) => {
            return ns.notifyApplicationStatusChange(
              appWithCandidate.candidate.userId,
              appWithCandidate.job.title,
              companyNameForCandidate(appWithCandidate.job),
              status,
              appWithCandidate.job.id
            );
          })
          .catch((err: any) => logger.error('Failed to send status notification', err));
      }

      // ── Rejection: point them at other live roles ──
      // A rejection is the moment a candidate is most likely to disengage
      // entirely, and it is where Naukri/LinkedIn surface alternatives. Same
      // delayed, candidate-keyed, policy-gated nudge as the apply path — so a
      // recruiter clearing ten applications at once still produces at most one
      // message, and never on top of the rejection itself.
      if (status === 'REJECTED' && appWithCandidate) {
        void (async () => {
          try {
            const [{ matchingQueue }, { safeJobId }] = await Promise.all([
              import('../jobs/matching.queue'),
              import('../jobs/job-id'),
            ]);
            await matchingQueue.add(
              'notify-similar-jobs',
              {
                userId: appWithCandidate.candidate.userId,
                jobId: appWithCandidate.job.id,
                reason: 'rejected',
              },
              {
                jobId: safeJobId('similar-jobs', appWithCandidate.candidate.userId),
                delay: 24 * 60 * 60 * 1000,
              }
            );
          } catch {
            /* best effort — never fail a status change over a nudge */
          }
        })();
      }

      // Check if all openings are now filled and notify employer
      if (status === 'HIRED' && application.job.numberOfOpenings) {
        const filled = await getFilledSeats(application.job.id, application.job.offlineHiresCount);
        if (filled >= application.job.numberOfOpenings) {
          // Close the listing before notifying. It used to only notify and
          // leave the job OPEN, so it kept being surfaced while rejecting
          // every applicant.
          await closeJobIfFilled(application.job.id).catch((err) =>
            logger.error('Auto-close after hire failed', err)
          );
          for (const recipient of await jobRecipients(application.job, 'jobs.view')) {
            notificationService
              .notifyAllOpeningsFilled(
                recipient,
                application.job.title,
                application.job.id,
                filled,
                application.job.numberOfOpenings
              )
              .catch(() => {});
          }
        }
      }

      return withoutSentAddress(updated);
    });

    if (result === null) {
      throw new AppError(
        'Application is currently being updated by another request',
        409,
        'RESOURCE_LOCKED'
      );
    }

    return result;
  }

  /**
   * Get Applied Jobs (Candidate)
   */
  /**
   * Every job the candidate applied to here, and every external job they
   * told us they applied to on the employer's site: ids only, for the
   * "Applied" badges. The paged list caps at 100, which left candidates with
   * more applications seeing "Apply" on jobs they had applied to.
   */
  async getAppliedJobIds(
    userId: string
  ): Promise<{ applied: string[]; appliedElsewhere: string[] }> {
    const candidate = await prisma.candidateProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!candidate) return { applied: [], appliedElsewhere: [] };
    const [applications, external] = await Promise.all([
      prisma.jobApplication.findMany({
        where: { candidateId: candidate.id },
        select: { jobId: true },
        orderBy: { appliedAt: 'desc' },
        take: 10_000,
      }),
      prisma.externalApplication.findMany({
        where: { userId, status: 'APPLIED' },
        select: { jobPostId: true },
        take: 10_000,
      }),
    ]);
    return {
      applied: applications.map((a) => a.jobId),
      appliedElsewhere: external.map((e) => e.jobPostId),
    };
  }

  async getAppliedJobs(
    userId: string,
    page: number = PAGINATION.DEFAULT_PAGE,
    limit: number = PAGINATION.DEFAULT_LIMIT,
    status?: ApplicationStatus
  ) {
    const candidate = await prisma.candidateProfile.findUnique({ where: { userId } });
    if (!candidate) throw new AppError('Candidate profile not found', 404);

    const cappedLimit = Math.min(limit, PAGINATION.MAX_LIMIT);
    const skip = (page - 1) * cappedLimit;
    const where = { candidateId: candidate.id, ...(status ? { status } : {}) };

    const [items, total] = await prisma.$transaction([
      prisma.jobApplication.findMany({
        where,
        include: {
          job: {
            include: {
              company: {
                select: {
                  id: true,
                  companyName: true,
                  logo: true,
                  locations: true,
                  ...RECRUITER_COMPANY_SELECT,
                },
              },
            },
          },
        },
        orderBy: { appliedAt: 'desc' },
        skip,
        take: cappedLimit,
      }),
      prisma.jobApplication.count({ where }),
    ]);

    const totalPages = Math.ceil(total / cappedLimit) || 1;
    return {
      // Internal contacts stripped (the company's too); a confidential posting
      // keeps its employer hidden. The recruiter contact itself is shown only on
      // the application page, to paid candidates; the list just says whether it
      // is there, which free candidates see as the upgrade prompt.
      items: items.map((a) => ({
        ...a,
        job: sanitiseJobForCandidate(a.job),
        recruiterContactAvailable: recruiterContactFor(a.status, a.job) !== null,
      })),
      total,
      page,
      limit: cappedLimit,
      totalPages,
      hasMore: page < totalPages,
    };
  }

  /**
   * Save a job or take it off the saved list (Candidate). `saved` says which,
   * and asking twice changes nothing: signing in to save a job that was saved
   * already used to remove it (22 Dec 2026). Without it, the other way round
   * from now, as pages opened before the change still ask.
   */
  async toggleSaveJob(userId: string, jobId: string, saved?: boolean): Promise<{ saved: boolean }> {
    const existing = await prisma.savedJob.findUnique({
      where: { userId_jobId: { userId, jobId } },
      select: { id: true },
    });
    const next = saved ?? !existing;
    if (next === Boolean(existing)) return { saved: next };
    if (!next) {
      await prisma.savedJob.deleteMany({ where: { userId, jobId } });
      return { saved: false };
    }
    try {
      await prisma.savedJob.create({ data: { userId, jobId } });
    } catch (err) {
      const code = err instanceof Prisma.PrismaClientKnownRequestError ? err.code : null;
      if (code === 'P2003') throw new AppError('Job not found', 404);
      // Saved a moment ago by another tab or a second click
      if (code !== 'P2002') throw err;
    }
    return { saved: true };
  }

  /**
   * Every job the candidate has saved: ids only, for the filled bookmark on
   * each card and page (the paged list below caps at 100).
   */
  async getSavedJobIds(userId: string): Promise<{ saved: string[] }> {
    const rows = await prisma.savedJob.findMany({
      where: { userId },
      select: { jobId: true },
      orderBy: { createdAt: 'desc' },
      take: 10_000,
    });
    return { saved: rows.map((r) => r.jobId) };
  }

  /**
   * Get Saved Jobs (Candidate)
   */
  async getSavedJobs(
    userId: string,
    page: number = PAGINATION.DEFAULT_PAGE,
    limit: number = PAGINATION.DEFAULT_LIMIT
  ) {
    const cappedLimit = Math.min(limit, PAGINATION.MAX_LIMIT);
    const skip = (page - 1) * cappedLimit;

    const [saved, total] = await prisma.$transaction([
      prisma.savedJob.findMany({
        where: { userId },
        include: {
          job: {
            include: {
              // An external job's attribution and soft-hidden state.
              ...EXTERNAL_JOB_INCLUDE,
              company: {
                select: {
                  id: true,
                  companyName: true,
                  logo: true,
                  locations: true,
                  claimStatus: true,
                },
              },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: cappedLimit,
      }),
      prisma.savedJob.count({ where: { userId } }),
    ]);

    const items = saved.map((s) => {
      const { source: _source, externalLink: _externalLink, ...job } = s.job;
      return sanitiseJobForCandidate({
        ...job,
        external: externalJobBlock(s.job),
        savedAt: s.createdAt,
        savedJobId: s.id,
      });
    });
    const totalPages = Math.ceil(total / cappedLimit) || 1;
    return { items, total, page, limit: cappedLimit, totalPages, hasMore: page < totalPages };
  }

  /**
   * Withdraw Application (Candidate)
   */
  async withdrawApplication(userId: string, applicationId: string) {
    const candidate = await prisma.candidateProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!candidate) throw new AppError('Candidate profile not found', 404);

    const application = await prisma.jobApplication.findFirst({
      where: { id: applicationId, candidateId: candidate.id },
      include: {
        job: {
          select: {
            title: true,
            companyId: true,
            createdById: true,
            company: { select: { userId: true } },
          },
        },
      },
    });

    if (!application) throw new AppError('Application not found', 404);
    if (['WITHDRAWN', 'HIRED', 'REJECTED'].includes(application.status)) {
      throw new AppError(`Cannot withdraw application with status: ${application.status}`, 400);
    }

    const updated = await prisma.jobApplication.update({
      where: { id: applicationId },
      data: { status: ApplicationStatus.WITHDRAWN },
    });

    // Notify employer about withdrawal
    try {
      const { notificationService } = await import('./notification.service');
      const candidateUser = await prisma.user.findUnique({
        where: { id: userId },
        select: { firstName: true, lastName: true },
      });
      const candidateName =
        [candidateUser?.firstName, candidateUser?.lastName].filter(Boolean).join(' ') ||
        'A candidate';
      for (const recipient of await jobRecipients(application.job)) {
        await notificationService.notifyApplicationWithdrawn(
          recipient,
          candidateName,
          application.job.title,
          application.jobId
        );
      }
    } catch {
      /* non-critical */
    }

    publishEvent(KafkaTopics.APPLICATION_STATUS_CHANGED, applicationId, {
      applicationId,
      status: 'WITHDRAWN',
      previousStatus: application.status,
      jobId: application.jobId,
    });

    return updated;
  }

  /**
   * Get employer's posted jobs with pagination
   */
  async getEmployerJobs(
    userId: string,
    filters: { status?: JobStatus; page?: number; limit?: number }
  ) {
    const company = await findAccessibleCompany(userId, { id: true });
    if (!company) throw new AppError('Company profile not found', 404);

    const page = filters.page || PAGINATION.DEFAULT_PAGE;
    const cappedLimit = Math.min(filters.limit || PAGINATION.DEFAULT_LIMIT, PAGINATION.MAX_LIMIT);
    const skip = (page - 1) * cappedLimit;
    const where: any = { companyId: company.id };
    if (filters.status) where.status = filters.status;

    const [rawJobs, total] = await prisma.$transaction([
      prisma.jobPost.findMany({
        where,
        include: {
          // Links people shared (job-share.service), shown beside its views
          _count: { select: { applications: true, shares: SHARED_COUNT } },
          applications: { where: { status: 'HIRED' }, select: { id: true } },
          // Its latest review before going live: waiting, or sent back with
          // a reason (the list's badges)
          reviews: { orderBy: { submittedAt: 'desc' }, take: 1, select: REVIEW_SUMMARY_SELECT },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: cappedLimit,
      }),
      prisma.jobPost.count({ where }),
    ]);
    const jobs = rawJobs.map(({ applications, reviews, ...job }) => ({
      ...job,
      _hiredCount: applications.length,
      _applicationCount: job._count.applications,
      shareCount: job._count.shares,
      review: reviewSummary(reviews[0]),
    }));
    return {
      jobs,
      pagination: { total, page, limit: cappedLimit, pages: Math.ceil(total / cappedLimit) },
    };
  }

  /**
   * Update a job post (employer must own it)
   */
  async updateJob(userId: string, jobId: string, data: any) {
    const job = await prisma.jobPost.findFirst({
      where: { id: jobId, company: companyAccessWhere(userId) },
      include: {
        company: { select: { integrityStatus: true, integrityReason: true, isVerified: true } },
      },
    });
    if (!job) throw new AppError('Job not found or access denied', 404);
    assertNotSynced(job);
    // Publishing (or reopening) goes live: not for a held or restricted company
    if (
      data?.status === JobStatus.OPEN &&
      job.status !== JobStatus.OPEN &&
      job.status !== JobStatus.PENDING_REVIEW
    ) {
      const { assertCanPublishJobs } = await import('./company-integrity.service');
      assertCanPublishJobs(job.company);
      await assertAccountStays(userId, 'post jobs');
    }

    const update: Record<string, any> = { ...(data ?? {}) };
    // Days instead of dates (job-review.service.ts): not columns
    const dayPicks = { liveDays: update.liveDays, deadlineDays: update.deadlineDays };
    delete update.liveDays;
    delete update.deadlineDays;
    const rules = await jobPlanRules(userId);

    // A job waiting for our team: it keeps waiting, with the edit
    if (job.status === JobStatus.PENDING_REVIEW) {
      return this._updateJobInReview(userId, job, update, dayPicks, rules);
    }
    // A company that isn't verified (job-review.service.ts, 10 Nov 2026): it
    // can't schedule, and putting a job live sends it to our team instead
    if (await goesToReview(job.company)) {
      if (update.scheduledPublishAt) throw schedulingNeedsVerification();
      if (update.status === JobStatus.OPEN && job.status !== JobStatus.OPEN) {
        return this._sendForReview(userId, job, update, dayPicks, rules);
      }
    }

    // What the edit may do under the employer's plan (job-credit.ts, 9 Nov
    // 2026). Going live is publishing a draft, reopening a closed or expired
    // job, or scheduling a draft (the scheduler publishes it): free inside
    // the job's paid period, a new job credit outside it. Before, only
    // posting took a credit, so copies and old jobs went live for nothing.
    const now = new Date();
    const goingLive =
      (update.status === JobStatus.OPEN && job.status !== JobStatus.OPEN) ||
      (Boolean(update.scheduledPublishAt) && (update.status ?? job.status) === JobStatus.DRAFT);
    // When it goes live: now, or the time it's scheduled for. A schedule past
    // the paid period's end needs a new one, or the job would never go out.
    const scheduledFor = update.scheduledPublishAt ? new Date(update.scheduledPublishAt) : null;
    const liveFrom =
      scheduledFor && !Number.isNaN(scheduledFor.getTime()) && scheduledFor > now
        ? scheduledFor
        : now;
    // Days instead of dates (a form opened before the company was verified)
    // count from going live
    if (dayPicks.liveDays && update.expiresAt === undefined) {
      update.expiresAt = new Date(liveFrom.getTime() + dayPicks.liveDays * DAY_MS).toISOString();
    }
    if (dayPicks.deadlineDays && update.applicationDeadline === undefined) {
      update.applicationDeadline = new Date(
        liveFrom.getTime() + dayPicks.deadlineDays * DAY_MS
      ).toISOString();
    }

    if (goingLive && !withinPaidPeriod(job, liveFrom)) {
      // A new paid period on the current plan: its boosts, badge, locations,
      // validity and application limit. Checked before the credit is spent.
      applyPlanToRepost(update, job, rules);
      await spendJobCredit(userId, rules, job);
      const paidUntil = paidPeriodEnd(rules, liveFrom);
      update.jobCreditAt = now;
      update.paidUntil = paidUntil;
      update.applicationCap = rules.applicationCap;
      update.expiresAt = clampExpiry(update.expiresAt ?? null, paidUntil);
    } else {
      // Boosts, badge and locations only as the plan allows
      applyPlanToEdit(update, job, rules);
      if (job.jobCreditAt !== null) {
        // The expiry can't pass the paid period
        if (update.expiresAt !== undefined) {
          update.expiresAt = clampExpiry(update.expiresAt, job.paidUntil);
        }
        // Back live inside the period with an expiry already past: the rest
        // of the period, or the expiry worker would close it again at once
        if (goingLive) {
          const expiry = update.expiresAt !== undefined ? update.expiresAt : job.expiresAt;
          if (expiry && new Date(expiry) <= liveFrom) update.expiresAt = job.paidUntil;
        }
      }
    }
    return this._persistJobUpdate(jobId, update, userId, JobCloseReason.BY_EMPLOYER);
  }

  /**
   * An employer's edit to a job waiting for review (job-review.service.ts):
   * it keeps waiting, and the reviewer sees the latest version. The days it
   * asks for can change (dates from an older form become days); scheduling
   * stays off. Taking it back (status DRAFT) withdraws it and gives its credit
   * back; it can't be closed while it waits. If the company was verified
   * meanwhile, saving it puts it live, as the company's jobs now go.
   */
  private async _updateJobInReview(
    userId: string,
    job: Prisma.JobPostGetPayload<{
      include: {
        company: { select: { integrityStatus: true; integrityReason: true; isVerified: true } };
      };
    }>,
    update: Record<string, any>,
    dayPicks: { liveDays?: number | null; deadlineDays?: number | null },
    rules: Awaited<ReturnType<typeof jobPlanRules>>
  ) {
    const nextStatus = update.status;
    delete update.status;
    if (nextStatus === JobStatus.CLOSED || nextStatus === JobStatus.EXPIRED) {
      throw new AppError(
        "This job is waiting for our team's review, so it can't be closed. Take it back from review instead.",
        409,
        'JOB_IN_REVIEW'
      );
    }
    if (update.scheduledPublishAt && needsReview(job.company)) {
      throw schedulingNeedsVerification();
    }
    delete update.scheduledPublishAt;
    // Set from the days when it's approved
    const dates = { expiresAt: update.expiresAt, applicationDeadline: update.applicationDeadline };
    delete update.expiresAt;
    delete update.applicationDeadline;
    // Boosts, badge and locations only as the plan allows
    applyPlanToEdit(update, job, rules);

    const updated = await this._persistJobUpdate(
      job.id,
      update,
      userId,
      JobCloseReason.BY_EMPLOYER
    );
    await updateOpenReviewDays(job.id, { ...dayPicks, ...dates }, job, rules.validityDays);

    if (nextStatus === JobStatus.DRAFT) {
      const { withdrawJobReview } = await import('./job-review.service');
      return (await withdrawJobReview(userId, job.id)).job;
    }
    if (!needsReview(job.company)) {
      try {
        return await approveJobReview(job.id, {
          userId: null,
          auto: true,
          note: 'The company is verified, so the job went live without review.',
        });
      } catch (err) {
        // A hold keeps it waiting; Company Integrity decides that
        logger.warn('Job review: a verified company job stayed waiting', {
          jobId: job.id,
          err: err instanceof Error ? err.message : err,
        });
      }
    }
    return updated;
  }

  /**
   * An employer whose company isn't verified puts a job live (publishes a
   * draft, or reopens a closed or expired job): it goes to our team instead
   * (job-review.service.ts). Inside the job's paid period nothing is spent
   * and that period goes on; outside it a job credit is spent now, its period
   * starting at the approval, and given back if the job isn't approved.
   */
  private async _sendForReview(
    userId: string,
    job: Prisma.JobPostGetPayload<{
      include: {
        company: { select: { integrityStatus: true; integrityReason: true; isVerified: true } };
      };
    }>,
    update: Record<string, any>,
    dayPicks: { liveDays?: number | null; deadlineDays?: number | null },
    rules: Awaited<ReturnType<typeof jobPlanRules>>
  ) {
    const now = new Date();
    let creditLedgerId: string | null = null;
    let maxDays: number | null;
    if (withinPaidPeriod(job, now)) {
      // Boosts, badge and locations only as the plan allows
      applyPlanToEdit(update, job, rules);
      maxDays = job.paidUntil ? daysUntil(job.paidUntil, now) : null;
    } else {
      // A new paid period on the current plan, from the approval: its
      // boosts, badge, locations, validity and application limit. Checked
      // before the credit is spent.
      applyPlanToRepost(update, job, rules);
      creditLedgerId = await spendReviewCredit(userId, rules, job);
      update.applicationCap = rules.applicationCap;
      maxDays = rules.validityDays;
    }
    const days = reviewDaysFrom(
      { ...dayPicks, expiresAt: update.expiresAt, applicationDeadline: update.applicationDeadline },
      maxDays,
      now
    );
    // Set from the days when it's approved; a schedule it still had (from
    // before the company lost the badge) ends: our team puts it live
    delete update.expiresAt;
    delete update.applicationDeadline;
    update.scheduledPublishAt = null;
    update.status = JobStatus.PENDING_REVIEW;
    const sentBefore = (await prisma.jobReview.count({ where: { jobId: job.id } })) > 0;

    let updated;
    try {
      updated = await this._persistJobUpdate(job.id, update, userId, JobCloseReason.BY_EMPLOYER);
    } catch (err) {
      if (creditLedgerId) {
        await returnConsumption({
          consumeLedgerId: creditLedgerId,
          refType: 'JOB_REVIEW',
          refId: `${job.id}:${now.getTime()}`,
          notes: `Job not saved: ${job.title}`,
        }).catch(() => {});
      }
      throw err;
    }
    const opened = await prisma.$transaction((tx) =>
      openReview(tx, {
        jobId: job.id,
        submittedById: userId,
        days,
        creditLedgerId,
        paidDays: rules.validityDays,
      })
    );
    afterSentForReview(opened.id, job.id, { resent: sentBefore }).catch(() => {});
    return updated;
  }

  /**
   * Update ANY job (super-admin tool) — same effects as the employer update
   * but without the `company: { userId }` ownership scope, since a super-admin
   * edits on behalf of the company. The acting super-admin is recorded on the
   * Kafka event for audit.
   */
  async updateJobForCompany(jobId: string, data: any, actorUserId: string) {
    const job = await prisma.jobPost.findFirst({
      where: { id: jobId },
      include: { company: { select: { companyName: true, integrityStatus: true } } },
    });
    if (!job) throw new AppError('Job not found', 404);
    assertNotExternal(job);
    // A job waiting for review is decided in the review queue, where the
    // employer is told the outcome; the edit itself is fine. Putting it live
    // here approves it.
    if (job.status === JobStatus.PENDING_REVIEW && data?.status !== undefined) {
      const { status: nextStatus, ...edit } = data;
      if (nextStatus === JobStatus.OPEN) {
        await this._persistJobUpdate(jobId, edit, actorUserId, JobCloseReason.BY_ADMIN);
        return approveJobReview(jobId, { userId: actorUserId });
      }
      if (nextStatus !== JobStatus.PENDING_REVIEW) {
        throw new AppError(
          'This job is waiting for review: approve it, or send it back with a reason, from Jobs → Waiting for review.',
          409,
          'JOB_IN_REVIEW'
        );
      }
      data = edit;
    }
    // A held or restricted company's job goes live only with its hold
    // cleared or restriction lifted (Company Integrity), never one by one
    if (data?.status === JobStatus.OPEN && job.status !== JobStatus.OPEN) {
      const { assertAdminCanPublish } = await import('./company-integrity.service');
      assertAdminCanPublish(job.company);
      // Staff putting it live grant its paid period, if none is running
      // (job-credit.ts): no credit, and the employer's edits stay inside it
      data = { ...data, ...staffGrantPatch(job, data?.expiresAt) };
    }
    return this._persistJobUpdate(jobId, data, actorUserId, JobCloseReason.BY_ADMIN);
  }

  /**
   * Shared core for job updates — used by both employer + super-admin paths.
   * `closeReason` is recorded if the update closes the job.
   */
  private async _persistJobUpdate(
    jobId: string,
    input: any,
    actorUserId: string,
    closeReason: JobCloseReason
  ) {
    // Typed values in their lists' spelling; never the title (services/suggestions)
    const data = await canonicalizeForSave('JOB', input);
    // Extract screening questions for separate handling. The day pickers
    // (job-review.service.ts) aren't columns.
    const {
      screeningQuestions: sqInput,
      liveDays: _liveDays,
      deadlineDays: _deadlineDays,
      ...updateData
    } = data;

    // Convert date strings to Date objects
    if (updateData.walkInStartDate) {
      updateData.walkInStartDate = new Date(updateData.walkInStartDate);
    }
    if (updateData.walkInEndDate) updateData.walkInEndDate = new Date(updateData.walkInEndDate);
    if (updateData.scheduledPublishAt) {
      updateData.scheduledPublishAt = new Date(updateData.scheduledPublishAt);
    }

    // The work mode decides "remote" (the search's Remote filter reads it);
    // a cleared work mode isn't remote. Walk-in applications show the
    // walk-in details.
    if (updateData.workMode !== undefined) {
      updateData.isRemote = updateData.workMode === 'REMOTE';
    }
    if (updateData.applyMethod === 'WALK_IN') updateData.isWalkIn = true;

    // Making a job confidential re-derives its slug (the public /jobs/{slug}
    // URL) without the company name, keeping the same short id.
    let addressBefore: string | null = null;
    if (updateData.isConfidential === true) {
      const current = await prisma.jobPost.findUnique({
        where: { id: jobId },
        select: { slug: true, title: true, location: true, isConfidential: true },
      });
      if (current && !current.isConfidential) {
        const { buildJobSlug, extractJobSlugShortId } = await import('../lib/slugs');
        updateData.slug = buildJobSlug({
          title: updateData.title ?? current.title,
          city: updateData.location ?? current.location,
          shortIdOverride: (current.slug && extractJobSlugShortId(current.slug)) || undefined,
        });
        addressBefore = current.slug;
      }
    }

    // What it offers kept in step (job-benefits.ts): an edit that sends no
    // list but perks or the accommodation and relocation switches has the
    // list follow, so it reads the job's list as it is
    syncJobOffer(
      updateData,
      jobOfferNeedsCurrent(updateData)
        ? await prisma.jobPost.findUnique({ where: { id: jobId }, select: JOB_OFFER_SELECT })
        : null
    );

    // Moderation (job-moderation.ts): an edit that changes what candidates
    // read, or puts the job live, is screened as the whole job will be.
    // Closing, pausing or any other edit is never held up by it.
    const textChanged = touchesScreenedText(updateData) || sqInput !== undefined;
    if (textChanged || updateData.status === JobStatus.OPEN) {
      const current = await prisma.jobPost.findUnique({
        where: { id: jobId },
        select: JOB_SCREEN_SELECT,
      });
      if (current && (textChanged || current.status !== JobStatus.OPEN)) {
        assertJobContentClean({
          ...(current as Record<string, unknown>),
          ...updateData,
          ...(sqInput !== undefined ? { screeningQuestions: sqInput } : {}),
        });
      }
    }

    // Publishing a draft: it goes live now, which is when alerts count it as
    // new. Closing records when and why; reopening clears that (task 0.4).
    const statusPatch = await statusChangePatch(jobId, updateData.status, closeReason);
    Object.assign(updateData, statusPatch);
    // The status before, for the webhooks a status change sends (below)
    const statusBefore =
      updateData.status !== undefined
        ? (await prisma.jobPost.findUnique({ where: { id: jobId }, select: { status: true } }))
            ?.status
        : undefined;

    // The questions are saved with the job, and keep the answers applicants
    // gave (services/screening-questions.ts)
    const updated =
      sqInput === undefined
        ? await prisma.jobPost.update({ where: { id: jobId }, data: updateData })
        : await prisma.$transaction(async (tx) => {
            const job = await tx.jobPost.update({ where: { id: jobId }, data: updateData });
            await saveScreeningQuestions(tx, job, sqInput);
            return job;
          });
    if (addressBefore && updated.slug && updated.slug !== addressBefore) {
      await moveJobVisits(addressBefore, updated.slug).catch((err: Error) =>
        logger.warn(`Visits to job ${jobId} stay at its old address: ${err.message}`)
      );
    }
    if (statusPatch.closedReason) {
      announceJobClosed(updated, closeReason, actorUserId);
      // Closed from the edit form (employer or staff): the applicants still in
      // the running hear it, as with the Close button (deactivateJob)
      const company = updated.companyId
        ? await prisma.companyProfile.findUnique({
            where: { id: updated.companyId },
            select: { companyName: true },
          })
        : null;
      notificationService
        .notifyJobClosed(
          jobId,
          updated.title,
          companyNameForCandidate({ isConfidential: updated.isConfidential, company })
        )
        .catch(() => {});
    }
    announceStatusWebhooks(jobId, statusBefore, updated.status, Boolean(statusPatch.publishedAt));

    // What the job asks changed: its applicants' match scores are worked out
    // again (matching/engine.ts rescoreApplications, 20 Nov 2026). Before, a
    // score stayed as it was the day they applied, and the best-match order
    // with it. One run per job, shortly after the last of a quick run of edits.
    if (MATCH_FIELDS.some((field) => updateData[field] !== undefined)) {
      import('../jobs/matching.queue')
        .then(({ matchingQueue }) =>
          matchingQueue.add(
            'rescore-applications',
            { jobId },
            {
              delay: 30_000,
              deduplication: { id: `rescore-applications-${jobId}` },
              removeOnComplete: true,
              removeOnFail: 100,
            }
          )
        )
        .catch((err) =>
          logger.warn('Applicant re-score could not be queued', {
            jobId,
            err: err instanceof Error ? err.message : err,
          })
        );
    }

    // Fetch full job for Cloud Talent sync + Kafka enrichment
    const jobForIndex = await prisma.jobPost.findUnique({
      where: { id: jobId },
      include: {
        company: {
          select: { id: true, companyName: true },
        },
      },
    });

    // Trigger geocoding if location changed
    if (data.location) {
      import('../jobs/geocoding.queue')
        .then(({ addGeocodingJob }) =>
          addGeocodingJob({ entityType: 'job', entityId: jobId, address: data.location })
        )
        .catch(() => {});
    }

    publishEvent(KafkaTopics.JOB_UPDATED, jobId, {
      jobId,
      userId: actorUserId,
      title: jobForIndex?.title || data.title,
      skills: data.skillsRequired ?? jobForIndex?.skillsRequired ?? [],
      salary_min: data.salaryMin
        ? Number(data.salaryMin)
        : jobForIndex?.salaryMin
          ? Number(jobForIndex.salaryMin)
          : null,
      salary_max: data.salaryMax
        ? Number(data.salaryMax)
        : jobForIndex?.salaryMax
          ? Number(jobForIndex.salaryMax)
          : null,
      industry: data.industry ?? jobForIndex?.industry ?? null,
      location: data.location ?? jobForIndex?.location ?? null,
    });

    // Re-sync to Cloud Talent
    if (jobForIndex) {
      talentMatchingService
        .syncJobToTalent({
          id: jobForIndex.id,
          title: jobForIndex.title,
          description: jobForIndex.description,
          location: jobForIndex.location,
          company: jobForIndex.company
            ? { id: jobForIndex.company.id, companyName: jobForIndex.company.companyName }
            : null,
          skills: (jobForIndex as any).skillsRequired || [],
          jobType: (jobForIndex as any).type || '',
          workMode: (jobForIndex as any).workMode,
          experienceLevel: (jobForIndex as any).experienceLevel,
          industry: (jobForIndex as any).industry,
          salaryMin: (jobForIndex as any).salaryMin ? Number((jobForIndex as any).salaryMin) : null,
          salaryMax: (jobForIndex as any).salaryMax ? Number((jobForIndex as any).salaryMax) : null,
          currency: (jobForIndex as any).currency,
        })
        .catch(() => {});
    }

    return updated;
  }

  /**
   * Deactivate/close a job
   */
  async deactivateJob(userId: string, jobId: string) {
    const job = await prisma.jobPost.findFirst({
      where: { id: jobId, company: companyAccessWhere(userId) },
      select: {
        id: true,
        title: true,
        origin: true,
        status: true,
        isConfidential: true,
        company: { select: { companyName: true } },
      },
    });
    if (!job) throw new AppError('Job not found or access denied', 404);
    assertNotSynced(job);
    // Waiting for review: taken back from review (its credit returns), not closed
    if (job.status === JobStatus.PENDING_REVIEW) {
      throw new AppError(
        "This job is waiting for our team's review, so it can't be closed. Take it back from review instead.",
        409,
        'JOB_IN_REVIEW'
      );
    }

    const patch = await statusChangePatch(jobId, JobStatus.CLOSED, JobCloseReason.BY_EMPLOYER);
    const updated = await prisma.jobPost.update({
      where: { id: jobId },
      data: { status: JobStatus.CLOSED, ...patch },
    });
    // A job that had already ended keeps its first closure; nothing to announce.
    if (!patch.closedReason) return updated;

    // job.closed event + out of Cloud Talent
    announceJobClosed(updated, JobCloseReason.BY_EMPLOYER, userId);

    // Tracking: job_closed (src/tracking)
    void trackServerEvent(userId, { name: 'job_closed', params: { job_id: jobId } });

    // Notify applicants (email + in-app)
    notificationService
      .notifyJobClosed(jobId, job.title, companyNameForCandidate(job))
      .catch(() => {});

    return updated;
  }

  /**
   * Clone/duplicate an existing job as DRAFT
   */
  async cloneJob(userId: string, jobId: string) {
    const company = await findAccessibleCompany(userId, { id: true });
    if (!company) throw new AppError('Company profile not found', 404);

    const original = await prisma.jobPost.findFirst({
      where: { id: jobId, companyId: company.id },
      include: { screeningQuestions: { where: ASKED_NOW, orderBy: { displayOrder: 'asc' } } },
    });
    if (!original) throw new AppError('Job not found or access denied', 404);

    const origQuestions = original.screeningQuestions;

    // Build a fresh slug for the clone — preserves SEO friendliness while
    // avoiding any conflict with the original's unique slug.
    const { buildJobSlug: _buildJobSlugForClone } = await import('../lib/slugs');
    const companyForClone = original.isConfidential
      ? null
      : await prisma.companyProfile.findUnique({
          where: { id: company.id },
          select: { slug: true, companyName: true },
        });
    const clonedSlug = _buildJobSlugForClone({
      title: `${original.title} (Copy)`,
      companyName: companyForClone?.companyName,
      companySlug: companyForClone?.slug,
      city: original.location,
    });

    const cloned = await prisma.jobPost.create({
      data: {
        companyId: company.id,
        createdById: userId,
        status: JobStatus.DRAFT,
        publishedAt: null, // stamped when the employer publishes the copy
        title: `${original.title} (Copy)`,
        slug: clonedSlug,
        publicSearchable: original.publicSearchable,
        description: original.description,
        keyResponsibilities: original.keyResponsibilities,
        requirements: original.requirements,
        benefits: original.benefits,
        // The job fields and offer of 28 Nov 2026 (docs/benefits-and-job-fields)
        role: original.role,
        summary: original.summary,
        keyTechnicalSkills: original.keyTechnicalSkills,
        preferredSkillsText: original.preferredSkillsText,
        benefitItems: original.benefitItems !== null ? original.benefitItems : undefined,
        type: original.type,
        workMode: original.workMode,
        shiftType: original.shiftType,
        industry: original.industry,
        department: original.department,
        roleCategory: original.roleCategory,
        experienceMin: original.experienceMin,
        experienceMax: original.experienceMax,
        experienceLevel: original.experienceLevel,
        educationRequired: original.educationRequired,
        preferredEducationField: original.preferredEducationField,
        location: original.location,
        isRemote: original.isRemote,
        salaryMin: original.salaryMin,
        salaryMax: original.salaryMax,
        currency: original.currency,
        salaryType: original.salaryType,
        salaryDisclosed: original.salaryDisclosed,
        skillsRequired: original.skillsRequired,
        niceToHaveSkills: original.niceToHaveSkills,
        certificationsRequired: original.certificationsRequired,
        languagesRequired:
          original.languagesRequired !== null ? original.languagesRequired : undefined,
        numberOfOpenings: original.numberOfOpenings,
        urgencyLevel: original.urgencyLevel,
        isFeatured: original.isFeatured,
        isPremium: original.isPremium,
        tags: original.tags,
        jobPerks: original.jobPerks,
        travelRequired: original.travelRequired,
        relocationAssistance: original.relocationAssistance,
        interviewProcess: original.interviewProcess,
        isWalkIn: original.isWalkIn,
        walkInDetails: original.walkInDetails !== null ? original.walkInDetails : undefined,
        contactPerson: original.contactPerson,
        contactEmail: original.contactEmail,
        contactPhone: original.contactPhone,
        contactPersonDesignation: original.contactPersonDesignation,
        allowDirectHrContact: original.allowDirectHrContact,
        // Enterprise fields
        functionalArea: original.functionalArea,
        ugRequired: original.ugRequired,
        pgRequired: original.pgRequired,
        specificDegrees: original.specificDegrees,
        degreeSpecializations: original.degreeSpecializations,
        eligibleBatches: original.eligibleBatches,
        salaryNegotiable: original.salaryNegotiable,
        noticePeriodPreference: original.noticePeriodPreference,
        isConfidential: original.isConfidential,
        referenceCode: original.referenceCode,
        additionalLocations: original.additionalLocations,
        accommodationProvided: original.accommodationProvided,
        diversityTags: original.diversityTags,
        visaSponsorshipAvailable: original.visaSponsorshipAvailable,
        backgroundCheckRequired: original.backgroundCheckRequired,
        isPwdFriendly: original.isPwdFriendly,
        passportRequired: original.passportRequired,
        bondDetails: original.bondDetails,
        drivingLicenseRequired: original.drivingLicenseRequired,
        ageMin: original.ageMin,
        ageMax: original.ageMax,
        genderPreference: original.genderPreference,
        postingVisibility: original.postingVisibility,
        applyMethod: original.applyMethod,
        externalApplyUrl: original.externalApplyUrl,
      },
    });

    // Clone screening questions
    if (origQuestions.length > 0) {
      await prisma.screeningQuestion.createMany({
        data: origQuestions.map((q) => ({
          jobId: cloned.id,
          question: q.question,
          questionType: q.questionType,
          isRequired: q.isRequired,
          isDealBreaker: q.isDealBreaker,
          options: q.options || undefined,
          idealAnswer: q.idealAnswer,
          displayOrder: q.displayOrder,
        })),
      });
    }

    return cloned;
  }

  /**
   * The candidate being shortlisted or selected for a job, by their profile
   * id (search results, a candidate's page) or their user id (the saved list,
   * whose items carry the user id as `id`). Only the profile id was taken
   * before, so the saved list's Shortlist and Select found no one.
   */
  private async pipelineCandidate(candidateRef: string) {
    const candidate = await prisma.candidateProfile.findFirst({
      where: { OR: [{ id: candidateRef }, { userId: candidateRef }] },
      select: { id: true, userId: true },
    });
    if (!candidate) throw new AppError('Candidate not found', 404);
    return candidate;
  }

  /**
   * Employer shortlists a candidate for a specific job
   */
  async shortlistCandidateForJob(employerUserId: string, candidateRef: string, jobId: string) {
    const job = await prisma.jobPost.findFirst({
      where: { id: jobId, company: companyAccessWhere(employerUserId) },
      include: { company: { select: { companyName: true, userId: true } } },
    });
    if (!job) throw new AppError('Job not found or access denied', 404);

    const candidate = await this.pipelineCandidate(candidateRef);
    const candidateProfileId = candidate.id;
    // Not a candidate kept away from this employer (deactivated, suspended or
    // hiding from its company), unless they applied to one of its jobs
    // (candidate-visibility.ts): shortlisting must not undo their choice
    const { assertCandidateOpenTo } = await import('./candidate-visibility');
    await assertCandidateOpenTo(employerUserId, candidate.id);

    // Lock the application to prevent concurrent shortlist/select race conditions
    const lockKey = `lock:app:${jobId}:${candidateProfileId}`;
    const result = await withLock(lockKey, 30, async () => {
      const existing = await prisma.jobApplication.findUnique({
        where: { jobId_candidateId: { jobId, candidateId: candidateProfileId } },
      });

      let application;
      let cvUnlock: PipelineUnlock = { used: false, contact: null };
      if (existing) {
        if (
          ['SHORTLISTED', 'SELECTED', 'INTERVIEW_SCHEDULED', 'OFFERED', 'HIRED'].includes(
            existing.status
          )
        ) {
          throw new AppError(
            `Candidate is already ${existing.status.toLowerCase().replace('_', ' ')} for this job`,
            400
          );
        }
        application = await prisma.jobApplication.update({
          where: { id: existing.id },
          data: {
            status: ApplicationStatus.SHORTLISTED,
            ...(existing.viewedAt ? {} : { viewedAt: new Date() }),
          },
        });
      } else {
        // From the CV database, not an applicant to this job: the company
        // gets their contact, so it costs a CV unlock unless it already has
        // it (cv-unlock.service unlockForPipeline). Before anything is made.
        cvUnlock = await unlockForPipeline({ employerUserId, candidateUserId: candidate.userId });
        application = await prisma.jobApplication.create({
          data: {
            jobId,
            candidateId: candidateProfileId,
            status: ApplicationStatus.SHORTLISTED,
            source: 'EMPLOYER_SHORTLISTED',
          },
        });
        scoreApplicationLater(application.id, candidateProfileId, jobId);
      }

      publishEvent(KafkaTopics.APPLICATION_STATUS_CHANGED, application.id, {
        applicationId: application.id,
        status: 'SHORTLISTED',
        previousStatus: existing?.status ?? null,
        jobId,
        candidateId: candidateProfileId,
      });

      notificationService
        .notifyApplicationStatusChange(
          candidate.userId,
          job.title,
          companyNameForCandidate(job),
          'SHORTLISTED',
          jobId
        )
        .catch((err: any) => logger.error('Failed to send shortlist notification', err));

      return { application: withoutSentAddress(application), cvUnlock };
    });

    if (result === null) {
      throw new AppError(
        'Application is currently being updated by another request',
        409,
        'RESOURCE_LOCKED'
      );
    }

    return result;
  }

  /**
   * Employer selects a candidate for a specific job
   */
  async selectCandidateForJob(employerUserId: string, candidateRef: string, jobId: string) {
    const job = await prisma.jobPost.findFirst({
      where: { id: jobId, company: companyAccessWhere(employerUserId) },
      include: { company: { select: { companyName: true, userId: true } } },
    });
    if (!job) throw new AppError('Job not found or access denied', 404);

    const candidate = await this.pipelineCandidate(candidateRef);
    const candidateProfileId = candidate.id;
    // Not a candidate kept away from this employer (deactivated, suspended or
    // hiding from its company), unless they applied to one of its jobs
    // (candidate-visibility.ts): shortlisting must not undo their choice
    const { assertCandidateOpenTo } = await import('./candidate-visibility');
    await assertCandidateOpenTo(employerUserId, candidate.id);

    // Lock the application to prevent concurrent select/shortlist race conditions
    const lockKey = `lock:app:${jobId}:${candidateProfileId}`;
    const result = await withLock(lockKey, 30, async () => {
      const existing = await prisma.jobApplication.findUnique({
        where: { jobId_candidateId: { jobId, candidateId: candidateProfileId } },
      });

      let application;
      let cvUnlock: PipelineUnlock = { used: false, contact: null };
      if (existing) {
        if (['SELECTED', 'INTERVIEW_SCHEDULED', 'OFFERED', 'HIRED'].includes(existing.status)) {
          throw new AppError(
            `Candidate is already ${existing.status.toLowerCase().replace('_', ' ')} for this job`,
            400
          );
        }
        application = await prisma.jobApplication.update({
          where: { id: existing.id },
          data: {
            status: ApplicationStatus.SELECTED,
            selectedAt: new Date(),
            ...(existing.viewedAt ? {} : { viewedAt: new Date() }),
          },
        });
      } else {
        // From the CV database: as when shortlisting, a CV unlock unless the
        // company already has their contact (unlockForPipeline)
        cvUnlock = await unlockForPipeline({ employerUserId, candidateUserId: candidate.userId });
        application = await prisma.jobApplication.create({
          data: {
            jobId,
            candidateId: candidateProfileId,
            status: ApplicationStatus.SELECTED,
            selectedAt: new Date(),
            source: 'EMPLOYER_SELECTED',
          },
        });
        scoreApplicationLater(application.id, candidateProfileId, jobId);
      }

      publishEvent(KafkaTopics.APPLICATION_STATUS_CHANGED, application.id, {
        applicationId: application.id,
        status: 'SELECTED',
        previousStatus: existing?.status ?? null,
        jobId,
        candidateId: candidateProfileId,
      });

      notificationService
        .notifyApplicationStatusChange(
          candidate.userId,
          job.title,
          companyNameForCandidate(job),
          'SELECTED',
          jobId
        )
        .catch((err: any) => logger.error('Failed to send select notification', err));

      return { application: withoutSentAddress(application), cvUnlock };
    });

    if (result === null) {
      throw new AppError(
        'Application is currently being updated by another request',
        409,
        'RESOURCE_LOCKED'
      );
    }

    return result;
  }

  /**
   * Get all applications across employer's jobs with pagination and filters
   */
  async getAllEmployerApplications(
    employerUserId: string,
    filters: {
      status?: ApplicationStatus;
      jobId?: string;
      candidateId?: string;
      search?: string;
      sortBy?: 'newest' | 'oldest' | 'matchScore';
      page?: number;
      limit?: number;
    }
  ) {
    const company = await findAccessibleCompany(employerUserId, { id: true });
    if (!company) throw new AppError('Company profile not found', 404);

    const page = filters.page || PAGINATION.DEFAULT_PAGE;
    const cappedLimit = Math.min(filters.limit || PAGINATION.DEFAULT_LIMIT, PAGINATION.MAX_LIMIT);
    const skip = (page - 1) * cappedLimit;

    const where: any = { job: { companyId: company.id } };
    if (filters.status) where.status = filters.status;
    if (filters.jobId) where.jobId = filters.jobId;
    // By profile id or user id: a candidate's page opens with either, and
    // with a user id it showed no applications
    if (filters.candidateId) {
      where.AND = [
        {
          candidate: { OR: [{ id: filters.candidateId }, { userId: filters.candidateId }] },
        },
      ];
    }
    if (filters.search) {
      where.candidate = {
        user: {
          OR: [
            { firstName: { contains: filters.search, mode: 'insensitive' } },
            { lastName: { contains: filters.search, mode: 'insensitive' } },
            { email: { contains: filters.search, mode: 'insensitive' } },
          ],
        },
      };
    }

    // By match: applications not scored yet last (Postgres puts NULLs first
    // in a descending order), the newest first among equals
    const orderBy: any =
      filters.sortBy === 'oldest'
        ? { appliedAt: 'asc' }
        : filters.sortBy === 'matchScore'
          ? [{ matchScore: { sort: 'desc', nulls: 'last' } }, { appliedAt: 'desc' }]
          : { appliedAt: 'desc' };

    const [applications, total] = await prisma.$transaction([
      prisma.jobApplication.findMany({
        where,
        include: {
          job: { select: { id: true, title: true, location: true, status: true } },
          candidate: {
            include: {
              user: {
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  email: true,
                  avatar: true,
                },
              },
            },
          },
        },
        orderBy,
        skip,
        take: cappedLimit,
      }),
      prisma.jobApplication.count({ where }),
    ]);

    // Candidate Premium's "matched first" (20 Nov 2026): by match, its holders
    // lead equal scores on the page; a better match always stays ahead
    let ordered = applications;
    if (filters.sortBy === 'matchScore' && applications.length > 1) {
      const { top } = await paidCandidateVisibility();
      const paidFirst = (a: (typeof applications)[number]) => (top.has(a.candidate.userId) ? 0 : 1);
      ordered = applications
        .map((a, i) => ({ a, i }))
        .sort(
          (x, y) =>
            (y.a.matchScore ?? -1) - (x.a.matchScore ?? -1) ||
            paidFirst(x.a) - paidFirst(y.a) ||
            x.i - y.i
        )
        .map(({ a }) => a);
    }

    // Each applicant's contact only while the company may contact them: their
    // own application to a job still open, or an unlock (22 Nov 2026)
    const { withApplicantContactPaywall } = await import('./candidate-visibility');
    return {
      applications: await withApplicantContactPaywall(
        employerUserId,
        await withApplicantTrust(ordered.map(withoutResumeAddresses))
      ),
      pagination: { total, page, limit: cappedLimit, pages: Math.ceil(total / cappedLimit) },
    };
  }
}

/**
 * Each applicant's verifications as employers see them (candidate-trust.ts):
 * "ID verified" and the verified jobs, on the application's candidate.
 * Best-effort: without them if the lookup fails.
 */
async function withApplicantTrust<T extends { candidate: { userId: string } }>(apps: T[]) {
  const { candidateTrustFor } = await import('./candidate-trust');
  const [trust, scores] = await Promise.all([
    candidateTrustFor(apps.map((a) => a.candidate.userId)).catch(() => new Map<string, never>()),
    // Match scores for applications from before they were stored (matching/engine.ts)
    fillApplicationScores(apps as unknown as Array<Record<string, unknown>>).catch(
      () => new Map<string, number>()
    ),
  ]);
  return apps.map((a) => {
    const t = trust.get(a.candidate.userId);
    const id = (a as { id?: unknown }).id;
    const filled = typeof id === 'string' ? scores.get(id) : undefined;
    return {
      ...a,
      ...(filled !== undefined && { matchScore: filled }),
      candidate: {
        ...a.candidate,
        idVerified: Boolean(t?.idVerified),
        verifiedEmployments: t?.verifiedEmployments ?? [],
      },
    };
  });
}

export const jobService = new JobService();
