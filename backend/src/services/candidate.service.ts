import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { CandidateProfileVisibility, type CandidateProfile, type Prisma } from '@prisma/client';
import { uploadImage, uploadOptions, deleteImage, extractPublicId } from '../config/cloudinary';
import { searchService } from './search.service';
import { PAGINATION } from '@/constants';
import {} from '../kafka/producer';
import { publishEvent } from '../kafka/producer';
import { KafkaTopics } from '../kafka/topics';
import { trackServerEvent } from '../tracking/ingest';
import { moderationService } from './moderation.service';
import { canonicalizeForSave } from './suggestions/catalog';
import {
  getProfileCompleteness as completenessOf,
  refreshProfileCompleteness,
  refreshProfileCompletenessLater,
} from './profile-completeness';
import {
  assertCandidateOpenTo,
  companyNameFor,
  toCandidateCard,
  withoutHiddenCandidates,
} from './candidate-visibility';
import { meterCandidateResults } from './search-metering';
import { companyNameForCandidate } from './public-sanitiser';
import {
  CANDIDATE_BADGE_FEATURE,
  candidateTrustFor,
  idVerifiedCandidateIds,
  verifiedBadgeHolders,
  type VerifiedEmployment,
} from './candidate-trust';
import {
  hasCandidateMatchFilters,
  rankCandidatesForEmployer,
  rankCandidatesForJob,
  type CandidateMatchFilters,
} from '../matching/engine';
import type { HiringPriority } from '../matching/hiring-priorities';
import { placeNamesOf, placeStatesOf } from './places/db';

/** How many of a search's results are ordered by fit for a job (5 pages of 20). */
const RANK_WINDOW = 100;
/** The results the CV search's match filters read (20 Nov 2026). */
const FILTER_WINDOW = 200;

/**
 * The account fields a candidate's profile comes with. Never `user: true`:
 * until 30 Nov 2026 saving a profile answered with the whole account, its
 * password hash, two-factor secret and code hashes included.
 */
const PROFILE_USER = {
  select: {
    id: true,
    email: true,
    firstName: true,
    lastName: true,
    role: true,
    avatar: true,
  },
} satisfies Prisma.UserDefaultArgs;

export class CandidateService {
  /**
   * Get candidate profile by User ID
   */
  async getProfile(userId: string) {
    const profile = await prisma.candidateProfile.findUnique({
      where: { userId },
      include: { user: PROFILE_USER },
    });

    if (!profile) {
      throw new AppError('Candidate profile not found', 404);
    }

    return profile;
  }

  /**
   * Create or Update Candidate Profile
   */
  async updateProfile(
    userId: string,
    input: Partial<CandidateProfile> & { onboarding?: 'completed' | 'skipped' }
  ) {
    // The onboarding wizard's Finish or "Skip for now" (22 Nov 2026): kept on
    // the profile, so the dashboard knows on every browser and device. Before,
    // only a flag in the browser that ran the wizard remembered.
    const { onboarding, ...fields } = input;
    const onboardingStamp =
      onboarding === 'completed'
        ? { onboardingCompletedAt: new Date() }
        : onboarding === 'skipped'
          ? { onboardingSkippedAt: new Date() }
          : {};
    // Typed values in their lists' spelling ("reactjs" → "React", a merged
    // spelling → the entry it belongs to): services/suggestions/catalog.ts
    const data = await canonicalizeForSave('CANDIDATE', fields);
    // No longer serving notice: its last working day goes with it (STAGE-FEATURES E4)
    if ((data as { servingNoticePeriod?: boolean }).servingNoticePeriod === false) {
      (data as { lastWorkingDay?: Date | null }).lastWorkingDay = null;
    }
    // The career stage before this save (27 Nov 2026): a change is recorded
    const stageBefore =
      'experienceLevel' in data
        ? await prisma.candidateProfile.findUnique({
            where: { userId },
            select: { experienceLevel: true },
          })
        : undefined;
    // Content moderation screening for text fields
    const screenableFields = [data.bio, data.headline].filter(Boolean).join(' ');
    if (screenableFields) {
      const modResult = moderationService.screenContent(screenableFields);
      if (modResult.severity === 'high' || modResult.severity === 'medium') {
        throw new AppError(
          'Profile content contains prohibited terms. Please revise your bio or headline.',
          400,
          'CONTENT_FLAGGED'
        );
      }
    }

    const profile = await prisma.candidateProfile.upsert({
      where: { userId },
      create: {
        userId,
        ...(data as any),
        ...onboardingStamp,
      },
      update: {
        ...(() => {
          const { userId: _userId, ...rest } = data as any;
          return rest;
        })(),
        ...onboardingStamp,
      },
      include: { user: PROFILE_USER },
    });

    // The stored score, refreshed (services/profile-completeness.ts: version 2
    // since 27 Nov 2026; it records profile_completed at 100%, once)
    await refreshProfileCompleteness(userId);

    // A new career stage (fresher ↔ experienced), for the funnels by stage
    if (stageBefore !== undefined) {
      const stageOf = (level: string | null | undefined) =>
        !level ? 'unset' : level === 'FRESHER' ? 'fresher' : 'experienced';
      const from = stageOf(stageBefore?.experienceLevel);
      const to = stageOf(profile.experienceLevel);
      if (from !== to) {
        void trackServerEvent(
          userId,
          {
            name: 'career_stage_changed',
            params: { from, to, via: onboarding ? 'onboarding' : 'profile' },
          },
          { role: 'CANDIDATE' }
        );
      }
    }

    // Trigger geocoding if location fields changed
    const locationAddress = [data.currentLocation, data.city, data.state, data.country]
      .filter(Boolean)
      .join(', ');
    if (locationAddress) {
      import('../jobs/geocoding.queue')
        .then(({ addGeocodingJob }) =>
          addGeocodingJob({ entityType: 'candidate', entityId: userId, address: locationAddress })
        )
        .catch(() => {});
    }

    // Trigger job matching — the only place it's queued for a profile save, and
    // debounced per candidate (see enqueueCandidateMatching).
    try {
      const { enqueueCandidateMatching } = await import('../jobs/matching.queue');
      await enqueueCandidateMatching(userId);
    } catch (err) {
      logger.error('Failed to enqueue matching job', err);
    }

    // Publish Kafka event
    publishEvent(KafkaTopics.PROFILE_UPDATED, userId, { userId, profileId: profile.id });

    return profile;
  }

  /**
   * Upload Resume to R2
   */
  async uploadResume(userId: string, file: Express.Multer.File) {
    const { uploadFileToR2 } = await import('./storage.service');

    const existing = await prisma.candidateProfile.findUnique({
      where: { userId },
      select: { id: true, resume: true, generatedResumeUrl: true },
    });
    // The uploaded resume this replaces (a generated one stays the generated resume)
    const replaced =
      existing?.resume && existing.resume !== existing.generatedResumeUrl ? existing.resume : null;

    const { url } = await uploadFileToR2(file.buffer, file.originalname, 'resumes', file.mimetype);

    const profile = await prisma.candidateProfile.upsert({
      where: { userId },
      create: {
        userId,
        resume: url,
        resumeOriginalName: file.originalname,
        resumeSize: file.size,
        resumeMimeType: file.mimetype,
        resumeUploadedAt: new Date(),
      },
      update: {
        resume: url,
        resumeOriginalName: file.originalname,
        resumeSize: file.size,
        resumeMimeType: file.mimetype,
        resumeUploadedAt: new Date(),
      },
      include: { user: PROFILE_USER },
    });

    // The old file goes, unless an application was sent with it
    if (existing && replaced) {
      const { deleteResumeFileUnlessSent } = await import('./resume-file-retention');
      void deleteResumeFileUnlessSent(existing.id, replaced);
    }

    // Conversion: resume_uploaded (src/tracking)
    void trackServerEvent(userId, { name: 'resume_uploaded' }, { role: 'CANDIDATE' });
    // A resume is an essential of the score (27 Nov 2026: it went stale here)
    refreshProfileCompletenessLater(userId);

    // Publish Kafka event
    publishEvent(KafkaTopics.RESUME_UPLOADED, userId, { userId }).catch(() => {});

    return profile;
  }

  /**
   * Upload Profile Image (Avatar)
   */
  async uploadProfileImage(userId: string, file: Express.Multer.File) {
    // Fetch old image URL before uploading new one
    const existing = await prisma.candidateProfile.findUnique({
      where: { userId },
      select: { profileImage: true },
    });

    const uploadResult = await uploadImage(
      profileImageBufferOrPath(file),
      uploadOptions.profileImage
    );

    // Delete old image from Cloudinary
    if (existing?.profileImage) {
      const oldPublicId = extractPublicId(existing.profileImage);
      if (oldPublicId) deleteImage(oldPublicId).catch(() => {});
    }

    // Transaction to ensure both update
    const [candidateProfile] = await prisma.$transaction([
      prisma.candidateProfile.upsert({
        where: { userId },
        create: {
          userId,
          profileImage: uploadResult.secure_url,
        },
        update: {
          profileImage: uploadResult.secure_url,
        },
        include: { user: PROFILE_USER },
      }),
      prisma.user.update({
        where: { id: userId },
        data: { avatar: uploadResult.secure_url },
      }),
    ]);

    // Publish Kafka event
    publishEvent(KafkaTopics.AVATAR_CHANGED, userId, { userId }).catch(() => {});

    // Queue image variant generation (fire-and-forget)
    import('../jobs/image-processing.queue')
      .then(({ addImageJob }) =>
        addImageJob({
          entityType: 'candidate',
          entityId: candidateProfile.id,
          userId,
          imageUrl: candidateProfile.profileImage || uploadResult.secure_url,
          field: 'avatar',
        })
      )
      .catch(() => {});
    refreshProfileCompletenessLater(userId);

    return candidateProfile;
  }

  /**
   * Remove Profile Image (Avatar)
   */
  async removeProfileImage(userId: string) {
    // Fetch current image URL for cleanup
    const existing = await prisma.candidateProfile.findUnique({
      where: { userId },
      select: { profileImage: true },
    });

    await prisma.$transaction([
      prisma.candidateProfile.update({
        where: { userId },
        data: { profileImage: null },
      }),
      prisma.user.update({
        where: { id: userId },
        data: { avatar: null },
      }),
    ]);

    // Delete from Cloudinary
    if (existing?.profileImage) {
      const publicId = extractPublicId(existing.profileImage);
      if (publicId) deleteImage(publicId).catch(() => {});
    }
    refreshProfileCompletenessLater(userId);
  }

  /**
   * Delete Resume (both uploaded and generated)
   */
  async deleteResume(userId: string, resumeType: 'uploaded' | 'generated' | 'both' = 'both') {
    // Fetch current resume URLs for cleanup
    const existing = await prisma.candidateProfile.findUnique({
      where: { userId },
      select: {
        id: true,
        resume: true,
        generatedResumeUrl: true,
        resumeOriginalName: true,
      },
    });

    if (!existing) {
      throw new AppError('Candidate profile not found', 404);
    }

    // Determine which resumes to delete
    const deleteUploadedResume = resumeType === 'uploaded' || resumeType === 'both';
    const deleteGeneratedResume = resumeType === 'generated' || resumeType === 'both';

    const updateData: any = {};
    // Files the profile lets go of: deleted once it's updated, unless an
    // application was sent with one (it keeps the resume it was sent with)
    const letGo: string[] = [];

    // A profile resume that is a generated PDF: the latest, or a version's own
    // (each version keeps its PDF since 26 Nov 2026)
    const versionHolds = async (url: string | null) =>
      url ? (await prisma.resumeDesign.count({ where: { userId, generatedUrl: url } })) > 0 : false;

    // Handle uploaded resume deletion
    if (deleteUploadedResume && existing.resume) {
      const isGeneratedResume =
        existing.resume === existing.generatedResumeUrl || (await versionHolds(existing.resume));

      if (!isGeneratedResume) {
        // It's a manually uploaded resume: its file goes (below)
        letGo.push(existing.resume);

        // Clear uploaded resume fields
        updateData.resume = null;
        updateData.resumeOriginalName = null;
        updateData.resumeSize = null;
        updateData.resumeMimeType = null;
        updateData.resumeUploadedAt = null;
      } else {
        // The profile resume is a generated PDF: it comes off the profile, and
        // the PDF stays with its version (the generated one is handled below
        // for "both")
        updateData.resume = null;
      }
    }

    // Handle generated resume deletion: the latest PDF, taken off the version
    // that holds it too; "the generated resume" moves to the newest other
    // version's PDF
    let releasedFromVersion = false;
    if (deleteGeneratedResume && existing.generatedResumeUrl) {
      const url = existing.generatedResumeUrl;
      letGo.push(url);
      const { newestVersionPdf } = await import('./resume-file-retention');
      const next = await newestVersionPdf(userId, url);
      releasedFromVersion = await versionHolds(url);

      updateData.generatedResumeUrl = next?.url ?? null;
      updateData.generatedResumeAt = next?.at ?? null;

      // If active resume is the generated one, clear it too
      if (existing.resume === url) {
        updateData.resume = null;
      }
    }

    // Update database
    const profile = await prisma.candidateProfile.update({
      where: { userId },
      data: updateData,
      include: { user: PROFILE_USER },
    });
    if (releasedFromVersion && existing.generatedResumeUrl) {
      await prisma.resumeDesign.updateMany({
        where: { userId, generatedUrl: existing.generatedResumeUrl },
        data: { generatedUrl: null, generatedHash: null },
      });
    }

    if (letGo.length > 0) {
      const { deleteResumeFileUnlessSent } = await import('./resume-file-retention');
      for (const url of letGo) void deleteResumeFileUnlessSent(existing.id, url);
    }
    refreshProfileCompletenessLater(userId);

    // Tracking: resume_deleted (src/tracking)
    void trackServerEvent(
      userId,
      { name: 'resume_deleted', params: { resumeType } },
      { role: 'CANDIDATE' }
    );

    // Publish Kafka event
    publishEvent(KafkaTopics.PROFILE_UPDATED, userId, {
      userId,
      profileId: profile.id,
      action: 'resume_deleted',
      resumeType,
    });

    return profile;
  }

  /**
   * Search Candidates (Employer Only)
   */
  async searchCandidates(
    query: string,
    filters: {
      skills?: string[];
      location?: string;
      excludeLocation?: string[];
      experienceMin?: number;
      experienceMax?: number;
      salaryMin?: number;
      salaryMax?: number;
      salaryCurrency?: string;
      includeSalaryNotDisclosed?: boolean;
      keyword?: string;
      keywordScope?: string;
      excludeKeywords?: string[];
      workStatus?: string;
      noticePeriod?: string;
      servingNoticePeriod?: boolean;
      gender?: string;
      willingToRelocate?: boolean;
      preferredWorkMode?: string;
      preferredJobType?: string;
      lastActiveWithin?: string;
      currentIndustry?: string;
      currentCompany?: string;
      excludeCompany?: string[];
      designation?: string;
      department?: string;
      ageMin?: number;
      ageMax?: number;
      hasCareerBreak?: boolean;
      hasResume?: boolean;
      verifiedMobile?: boolean;
      verifiedEmail?: boolean;
      /** Only candidates whose identity check stands (candidate-trust.ts) */
      idVerified?: boolean;
      registeredAfter?: string;
      modifiedAfter?: string;
      education?: string;
      certifications?: string;
      disabilityType?: string;
      openToWork?: string;
      category?: string;
      isVeteran?: string;
      careerBreakType?: string;
      /** FRESHER or EXPERIENCED (services/career-stage.ts) */
      careerStage?: string;
      /** Still studying: a qualification ends after today */
      studying?: boolean;
      /** The year their latest qualification ends, from and to */
      graduationYearFrom?: number;
      graduationYearTo?: number;
      keywordOperator?: string;
      itSkill?: string;
      workPermit?: string;
      educationLevel?: string;
      experienceLevel?: string;
      highestEducationLevel?: string;
      drivingLicenseType?: string;
      functionalArea?: string;
      latitude?: number;
      longitude?: number;
      radiusKm?: number;
      sortBy?: string;
      page?: number;
      limit?: number;
    },
    /**
     * Searcher's userId — used to enforce the plan-level
     * `feature.search_result` countable cap. CV Lite caps at 500 results,
     * CV Pro at 1500, a CV Enterprise offer at the number the super-admin set
     * or unlimited (`feature.search_unlimited`).
     * Optional so super-admin / internal callers stay uncapped.
     */
    searcherUserId?: string,
    /** Searcher's role — ADMIN/SUPER_ADMIN skip metering + contact paywall. */
    searcherRole?: string,
    /**
     * `correct`: a search that finds nothing is retried with the words
     * corrected, else any of them (the search page; never digests).
     * `rankForJob`: one of the searcher's jobs (checked by the caller): in the
     * best-match order, the first RANK_WINDOW results are ordered by how well
     * they fit it (matching/engine.ts), each carrying that match (20 Nov 2026)
     */
    options: {
      correct?: boolean;
      rankForJob?: string;
      /**
       * An employer (user id): with no job picked, the best-match order
       * follows how candidates fit its live jobs (20 Nov 2026)
       */
      rankForEmployer?: string;
      /**
       * The CV search's match tools the searcher's plan allows (20 Nov 2026,
       * matching/engine.ts CandidateMatchFilters): kept over the first
       * FILTER_WINDOW results for the words, whatever the order
       */
      matchFilters?: CandidateMatchFilters;
      /** The picked job's hiring priorities, when the plan has them */
      hiringPriorities?: HiringPriority[];
    } = {}
  ) {
    const page = filters.page || PAGINATION.DEFAULT_PAGE;
    const cappedLimit = Math.min(filters.limit || PAGINATION.DEFAULT_LIMIT, PAGINATION.MAX_LIMIT);
    const skip = (page - 1) * cappedLimit;

    // Resolve the searcher's plan-level result cap. Returns `null` when
    // no cap applies (no plan, or plan grants `feature.search_unlimited`).
    const resultCap = searcherUserId ? await getSearchResultCap(searcherUserId) : null;

    // CV Pro / Enterprise unlock advanced filters (age, salary, current
    // company, last active, etc.). CV Lite or no-plan callers get the
    // basic filter set — advanced keys are stripped silently before they
    // reach ES / Prisma so results are correct for the plan they bought.
    if (searcherUserId) {
      const canUseAdvanced = await hasAdvancedFilters(searcherUserId);
      if (!canUseAdvanced) {
        filters = stripAdvancedFilters(filters) as typeof filters;
      }
    }

    const isPrivilegedSearcher = searcherRole === 'ADMIN' || searcherRole === 'SUPER_ADMIN';

    // The company candidates' "Hide from these companies" lists are matched
    // against (candidate-visibility.ts). Staff search everyone.
    const hiddenFromCompany =
      !isPrivilegedSearcher && searcherUserId ? await companyNameFor(searcherUserId) : null;

    /**
     * Post-process a page of results before it leaves the service:
     *
     *  1. SEARCH_RESULT metering — plans sell a consumable pool of
     *     viewable results (CV Lite 500, CV Pro 1500). Every row served
     *     burns 1 unit; when the pool can't cover the page we clamp the
     *     page to what's left. Searchers with `feature.search_unlimited`
     *     or no SEARCH_RESULT pool at all (admins, legacy accounts) are
     *     not metered. The route-level 60s cache means an identical
     *     repeat search isn't double-charged.
     *  2. Contact paywall — strip email/phone from every candidate the
     *     searcher hasn't unlocked (and who hasn't applied to them), the
     *     same rule as the detail endpoint. Without this, search results
     *     hand out contacts for free and CV unlocks never get consumed.
     *
     * Before both (9 Nov 2026): candidates kept away from this employer
     * (deactivated or suspended, or hiding from its company), read from the
     * database as they are now, are never shown nor charged for. After both:
     * each row is cut to what a card shows (candidate-visibility.ts
     * toCandidateCard), not the whole profile.
     */
    const finalizeResultsPage = async (rows: any[]): Promise<any[]> => {
      if (isPrivilegedSearcher || !searcherUserId || rows.length === 0) return rows;
      let out = await withoutHiddenCandidates(
        searcherUserId,
        rows,
        (r) => r.userId ?? r.user?.id,
        hiddenFromCompany
      );

      // SEARCH_RESULT metering (search-metering.ts, shared with
      // recommendations and similar candidates)
      out = await meterCandidateResults(
        searcherUserId,
        out,
        (r) => r.userId ?? r.user?.id,
        (n) => `Candidate search — ${n} new result(s) charged (page ${page})`
      );

      try {
        const { getContactVisibilitySet } = await import('./cv-unlock.service');
        const ids = out.map((r) => r.userId ?? r.user?.id).filter(Boolean) as string[];
        const { all, visible } = await getContactVisibilitySet(searcherUserId, ids);
        out = out.map((r) => {
          const cid: string | undefined = r.userId ?? r.user?.id;
          const ok = all || (cid ? visible.has(cid) : false);
          if (ok) return { ...r, contactUnlocked: true };
          return {
            ...r,
            // ES hits carry flat copies of these alongside the nested user
            email: null,
            mobileNumber: null,
            whatsappNumber: null,
            phone: null,
            alternatePhone: null,
            alternateEmail: null,
            user: r.user
              ? { ...r.user, email: null, mobileNumber: null, whatsappNumber: null }
              : r.user,
            contactUnlocked: false,
          };
        });
      } catch (err) {
        // Fail closed — hide contacts on every row rather than leak them.
        logger.warn('Contact visibility lookup failed — stripping all contacts', {
          searcherUserId,
          err: err instanceof Error ? err.message : err,
        });
        out = out.map((r) => ({
          ...r,
          email: null,
          mobileNumber: null,
          whatsappNumber: null,
          phone: null,
          alternatePhone: null,
          alternateEmail: null,
          user: r.user
            ? { ...r.user, email: null, mobileNumber: null, whatsappNumber: null }
            : r.user,
          contactUnlocked: false,
        }));
      }

      // Anonymous candidates the employer may not see: the stand-in
      // (anonymous-profile.service.ts; STAGE-FEATURES §9.4)
      const { withIdentityMask } = await import('./anonymous-profile.service');
      const { withResumeSentAt } = await import('./sent-resume');
      return withIdentityMask(
        searcherUserId,
        await withResumeSentAt(searcherUserId, out.map(toCandidateCard))
      );
    };

    // "ID-verified only": the candidates whose identity check stands, read
    // from the requests now (candidate-trust.ts). A saved search replays its
    // filters as stored, so the string form counts too.
    const idVerifiedOnly =
      (filters.idVerified as unknown) === true || (filters.idVerified as unknown) === 'true';
    let onlyUserIds: string[] | undefined;
    if (idVerifiedOnly) {
      onlyUserIds = await idVerifiedCandidateIds();
      if (onlyUserIds.length === 0) {
        return {
          candidates: [],
          pagination: { total: 0, page, limit: cappedLimit, pages: 1, cap: resultCap },
          facets: {},
        };
      }
    }

    // 1. Try Elasticsearch — only when actual search criteria exist (not just page/limit/sortBy)
    const ignoreKeys = new Set(['page', 'limit', 'sortBy']);
    const hasSearchCriteria = Object.entries(filters).some(
      ([key, val]) => !ignoreKeys.has(key) && val !== undefined && val !== null && val !== ''
    );
    if (query || hasSearchCriteria) {
      try {
        // "Best fit for <job>": the first RANK_WINDOW results by the words,
        // ordered by their fit for the job; a page of them is shown (and
        // only that page uses search results). Another order, or a deeper
        // page, searches as before.
        // Without a job picked, an employer's best-match order follows its
        // live jobs the same way (the best of them for each candidate)
        // Match filters (20 Nov 2026) read a wider window, in any order
        const canRank = Boolean(options.rankForJob || options.rankForEmployer);
        const filtering = canRank && hasCandidateMatchFilters(options.matchFilters);
        const window = filtering ? FILTER_WINDOW : RANK_WINDOW;
        const fitOrder = !filters.sortBy || filters.sortBy === 'relevance';
        const byFit = (filtering || fitOrder) && skip + cappedLimit <= window && canRank;
        const searched = await searchService.searchCandidates(
          query || filters.keyword,
          {
            ...filters,
            from: byFit ? 0 : skip,
            size: byFit ? window : cappedLimit,
            hiddenFromCompany: hiddenFromCompany ?? undefined,
            // Private profiles and those with the resume search off
            discoverableOnly: !isPrivilegedSearcher,
            onlyUserIds,
          },
          { correct: options.correct }
        );
        const { total, facets, correctedQuery, originalQuery, relaxed } = searched;
        let hits = searched.hits;
        type RankedHit = { userId?: string; _score?: number };
        const userIds = (hits as RankedHit[])
          .map((h) => h.userId)
          .filter((id): id is string => !!id);
        // The search's own scores (its words, paid weights) go into the blend
        const rankOpts = {
          scores: new Map(
            (hits as RankedHit[])
              .filter((h) => h.userId)
              .map((h) => [h.userId as string, Number(h._score) || 0])
          ),
          hasWords: Boolean((query || filters.keyword || '').trim()),
        };
        const matchFilters = filtering ? options.matchFilters : undefined;
        // Each ranked candidate's match, the job it's for, and (a close fit) its change
        let ranking: {
          order: string[];
          matches: Map<
            string,
            {
              match: unknown;
              job: { id: string; title: string };
              closeFit?: { title: string; projected: number };
            }
          >;
          filtered: boolean;
        } | null = null;
        if (byFit && options.rankForJob) {
          const forJob = await rankCandidatesForJob(options.rankForJob, userIds, {
            ...rankOpts,
            filters: matchFilters,
            priorities: options.hiringPriorities,
          }).catch(() => null);
          if (forJob) {
            ranking = {
              order: forJob.order,
              matches: new Map(
                [...forJob.matches].map(([id, match]) => [
                  id,
                  { match, job: forJob.job, closeFit: forJob.closeFits.get(id) },
                ])
              ),
              filtered: forJob.filtered,
            };
          }
        } else if (byFit && options.rankForEmployer) {
          ranking = await rankCandidatesForEmployer(options.rankForEmployer, userIds, {
            ...rankOpts,
            minMatch: matchFilters?.minMatch,
          }).catch(() => null);
        }
        // Filtered in the search's own order (newest, recently active…): the
        // kept ones as the search had them
        if (ranking?.filtered && !fitOrder) {
          const kept = new Set(ranking.order);
          ranking.order = userIds.filter((id) => kept.has(id));
        }
        if (byFit) {
          if (ranking) {
            const byUser = new Map((hits as RankedHit[]).map((h) => [h.userId, h]));
            hits = ranking.order
              .slice(skip, skip + cappedLimit)
              .map((id) => byUser.get(id))
              .filter((h): h is NonNullable<typeof h> => !!h) as typeof hits;
          } else {
            hits = hits.slice(skip, skip + cappedLimit);
          }
        }
        // The match filters keep part of the window: its count is the total
        const matchKept = ranking?.filtered ? ranking.order.length : null;

        // The ES `_source` doesn't carry the profile image, so the hit
        // serialiser returns user.avatar = null and every result card falls
        // back to the placeholder icon. Hydrate avatars from the User table in
        // one batch query — matches exactly what the Prisma fallback selects.
        type AvatarHit = { user?: { id?: string; avatar?: string | null } };
        const avatarUserIds = (hits as AvatarHit[])
          .map((h) => h.user?.id)
          .filter((id): id is string => !!id);
        if (avatarUserIds.length > 0) {
          const avatarUsers = await prisma.user.findMany({
            where: { id: { in: avatarUserIds } },
            select: { id: true, avatar: true },
          });
          const avatarById = new Map(avatarUsers.map((u) => [u.id, u.avatar]));
          for (const h of hits as AvatarHit[]) {
            if (h.user?.id && !h.user.avatar) {
              h.user.avatar = avatarById.get(h.user.id) ?? null;
            }
          }
        }

        // Inject Premium markers for each candidate hit (single batch query).
        // ES hits include `userId` per the existing serialiser.
        const enrichedHits = await finalizeResultsPage(await enrichWithVerifiedBadge(hits));

        // Plan-level result cap — if the searcher's plan limits
        // SEARCH_RESULT, clamp total + pages so they can't paginate past it.
        const shownTotal = matchKept ?? total;
        const cappedTotal = resultCap !== null ? Math.min(shownTotal, resultCap) : shownTotal;

        // A search page's words that found nothing: how many profiles they
        // find alone, with none of the searcher's filters but the same
        // rules on who they may see (search insights: the words found
        // nothing, or the filters left nothing). 0 without filters.
        const words = (query || filters.keyword || '').trim();
        let wordsAlone: number | undefined;
        if (options.correct && words && total === 0) {
          const narrowed = Object.entries(filters).some(
            ([key, value]) =>
              !['keyword', 'page', 'limit', 'sortBy'].includes(key) &&
              value !== undefined &&
              value !== null &&
              value !== '' &&
              !(Array.isArray(value) && value.length === 0)
          );
          wordsAlone = narrowed
            ? await searchService
                .searchCandidates(
                  words,
                  {
                    from: 0,
                    size: 1,
                    hiddenFromCompany: hiddenFromCompany ?? undefined,
                    discoverableOnly: !isPrivilegedSearcher,
                  },
                  { track: false }
                )
                .then((r) => r.total)
                .catch(() => undefined)
            : 0;
        }
        return {
          // Ranked by fit: each carries their match, and the job it's for
          candidates: ranking
            ? enrichedHits.map((c: any) => {
                const found = ranking.matches.get(c.userId);
                return found
                  ? {
                      ...c,
                      match: found.match,
                      matchedJob: found.job,
                      ...(found.closeFit ? { closeFit: found.closeFit } : {}),
                    }
                  : c;
              })
            : enrichedHits,
          // The match filters kept these from the first FILTER_WINDOW results
          matchFiltered: matchKept !== null ? { window: FILTER_WINDOW } : undefined,
          pagination: {
            total: cappedTotal,
            page,
            limit: cappedLimit,
            pages: Math.ceil(cappedTotal / cappedLimit) || 1,
            cap: resultCap,
          },
          facets,
          // The words found nothing as typed: what was searched instead
          search:
            correctedQuery || relaxed
              ? { correctedQuery, originalQuery, relaxed: relaxed === true }
              : undefined,
          // Found nothing: what the words find with none of the filters
          wordsAlone,
          // What the location box was read as, and the anywhere-in-India count
          ...(searched.places ? { places: searched.places } : {}),
        };
      } catch (error) {
        logger.warn('Elasticsearch candidate search failed, falling back to DB', error);
      }
    }

    // 2. Prisma DB fallback — used when no search criteria or when ES fails
    {
      // Employers find live accounts only, whose profile isn't private and
      // who let employers search their resume (candidate-visibility.ts
      // DISCOVERABLE_CANDIDATE); the filters below add to `user.is`
      const where: any = isPrivilegedSearcher
        ? {}
        : {
            user: { is: { isActive: true, isSuspended: false, deletionRequestedAt: null } },
            profileVisibility: CandidateProfileVisibility.EMPLOYERS,
            resumeSearchable: true,
          };

      if (filters.keyword) {
        const kw = filters.keyword;
        const scopeMap: Record<string, any[]> = {
          all: [
            { user: { firstName: { contains: kw, mode: 'insensitive' } } },
            { user: { lastName: { contains: kw, mode: 'insensitive' } } },
            { bio: { contains: kw, mode: 'insensitive' } },
            { headline: { contains: kw, mode: 'insensitive' } },
            { currentRole: { contains: kw, mode: 'insensitive' } },
            { currentCompany: { contains: kw, mode: 'insensitive' } },
          ],
          title: [
            { headline: { contains: kw, mode: 'insensitive' } },
            { currentRole: { contains: kw, mode: 'insensitive' } },
          ],
          skills: [], // skills are string[] — handled by hasSome below
          designation: [
            { currentRole: { contains: kw, mode: 'insensitive' } },
            { headline: { contains: kw, mode: 'insensitive' } },
          ],
          company: [{ currentCompany: { contains: kw, mode: 'insensitive' } }],
        };
        const scope = filters.keywordScope || 'all';
        if (scope === 'skills') {
          // For skills scope, add keyword as a skill filter
          where.skills = { ...where.skills, hasSome: [kw] };
        } else {
          where.OR = scopeMap[scope] || scopeMap.all;
        }
      }
      // While search is down: each place as typed, and any town within it,
      // where they live or would work (services/places, as the search reads
      // it); India or "Anywhere" narrows nothing
      const placeEntries = (value: unknown): string[] =>
        (Array.isArray(value) ? value : [value])
          .flatMap((v) => String(v ?? '').split('|'))
          .map((v) => v.trim())
          .filter(Boolean);
      const wanted = placeEntries(filters.location);
      if (wanted.length > 0 && !wanted.some((entry) => placeNamesOf(entry, 1) === null)) {
        where.AND = [
          ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
          {
            OR: wanted.flatMap((entry) => {
              const names = placeNamesOf(entry, 300) ?? [];
              return [
                { currentLocation: { contains: entry, mode: 'insensitive' as const } },
                { city: { contains: entry, mode: 'insensitive' as const } },
                ...(names.length > 0
                  ? [{ city: { in: names, mode: 'insensitive' as const } }]
                  : []),
                ...placeStatesOf(entry).map((state) => ({
                  state: { equals: state, mode: 'insensitive' as const },
                })),
                ...names.slice(0, 30).map((name) => ({
                  currentLocation: { contains: name, mode: 'insensitive' as const },
                })),
                { preferredLocations: { hasSome: [entry, ...names.slice(0, 300)] } },
              ];
            }),
          },
        ];
      }
      const excluded = placeEntries(filters.excludeLocation);
      if (excluded.length > 0) {
        // Everyone living anywhere in the place ("Maharashtra": every town in it)
        const locNots = excluded.flatMap((entry) => {
          const names = placeNamesOf(entry, 300) ?? [];
          return [
            { currentLocation: { contains: entry, mode: 'insensitive' as const } },
            ...(names.length > 0 ? [{ city: { in: names, mode: 'insensitive' as const } }] : []),
            ...placeStatesOf(entry).map((state) => ({
              state: { equals: state, mode: 'insensitive' as const },
            })),
          ];
        });
        where.NOT = [...(where.NOT || []), ...locNots];
      }
      if (filters.experienceMin) {
        where.experienceYears = { ...where.experienceYears, gte: filters.experienceMin };
      }
      if (filters.experienceMax) {
        if (Number(filters.experienceMax) <= 1 && !filters.experienceMin) {
          // Up to a year (the "Fresher" bucket): freshers by their stage too
          where.AND = [
            ...(where.AND || []),
            {
              OR: [
                { experienceYears: { lte: filters.experienceMax } },
                { experienceLevel: 'FRESHER' },
              ],
            },
          ];
        } else {
          where.experienceYears = { ...where.experienceYears, lte: filters.experienceMax };
        }
      }
      // Career stage, as the index has it (a profile without one isn't counted)
      if (filters.careerStage === 'FRESHER') {
        where.experienceLevel = 'FRESHER';
      } else if (filters.careerStage === 'EXPERIENCED') {
        where.AND = [
          ...(where.AND || []),
          { experienceLevel: { not: null } },
          { experienceLevel: { not: 'FRESHER' } },
        ];
      }
      if (filters.skills && filters.skills.length > 0) {
        where.skills = { ...where.skills, hasSome: filters.skills };
      }
      if (filters.salaryCurrency) {
        where.salaryCurrency = filters.salaryCurrency;
      }
      if (filters.salaryMax) {
        if (filters.includeSalaryNotDisclosed) {
          // Include candidates with matching salary OR those who didn't disclose
          where.OR = [
            ...(where.OR || []),
            { expectedSalaryMin: { lte: filters.salaryMax } },
            { expectedSalaryMin: null },
          ];
        } else {
          where.expectedSalaryMin = { lte: filters.salaryMax };
        }
      }
      if (filters.workStatus) {
        where.workStatus = filters.workStatus;
      }
      if (filters.noticePeriod) {
        where.noticePeriod = filters.noticePeriod;
      }
      if (filters.gender) {
        where.gender = filters.gender;
      }
      if (filters.willingToRelocate !== undefined) {
        where.willingToRelocate = filters.willingToRelocate;
      }
      if (filters.preferredWorkMode) {
        where.preferredWorkMode = { has: filters.preferredWorkMode };
      }
      if (filters.currentIndustry) {
        where.currentIndustry = { contains: filters.currentIndustry, mode: 'insensitive' };
      }
      if (filters.hasCareerBreak !== undefined) {
        where.hasCareerBreak = filters.hasCareerBreak;
      }
      if (filters.disabilityType) {
        where.disabilityType = filters.disabilityType;
      }
      // --- 13 new Naukri Resdex-level filters (DB fallback) ---
      if (filters.excludeKeywords && filters.excludeKeywords.length > 0) {
        where.NOT = filters.excludeKeywords.map((kw: string) => ({
          OR: [
            { headline: { contains: kw, mode: 'insensitive' } },
            { currentRole: { contains: kw, mode: 'insensitive' } },
            { bio: { contains: kw, mode: 'insensitive' } },
          ],
        }));
      }
      if (filters.currentCompany) {
        where.currentCompany = { contains: filters.currentCompany, mode: 'insensitive' };
      }
      if (filters.excludeCompany && filters.excludeCompany.length > 0) {
        const notClauses = filters.excludeCompany.map((c: string) => ({
          currentCompany: { contains: c, mode: 'insensitive' as const },
        }));
        where.NOT = [...(where.NOT || []), ...notClauses];
      }
      if (filters.designation) {
        where.currentRole = { contains: filters.designation, mode: 'insensitive' };
      }
      if (filters.department) {
        where.currentDepartment = { contains: filters.department, mode: 'insensitive' };
      }
      if (filters.ageMin || filters.ageMax) {
        const dobFilter: any = {};
        if (filters.ageMin) {
          // ageMin years old => born before (now - ageMin years)
          const maxDob = new Date();
          maxDob.setFullYear(maxDob.getFullYear() - filters.ageMin);
          dobFilter.lte = maxDob;
        }
        if (filters.ageMax) {
          // ageMax years old => born after (now - ageMax years)
          const minDob = new Date();
          minDob.setFullYear(minDob.getFullYear() - filters.ageMax);
          dobFilter.gte = minDob;
        }
        where.dob = dobFilter;
      }
      if (filters.preferredJobType) {
        where.preferredJobType = { has: filters.preferredJobType };
      }
      if (filters.servingNoticePeriod !== undefined) {
        where.servingNoticePeriod = filters.servingNoticePeriod;
      }
      if (filters.hasResume !== undefined) {
        where.resume = filters.hasResume ? { not: null } : null;
      }
      if (filters.verifiedMobile !== undefined) {
        where.user = { is: { ...where.user?.is, isMobileVerified: filters.verifiedMobile } };
      }
      if (filters.verifiedEmail !== undefined) {
        where.user = { is: { ...where.user?.is, isEmailVerified: filters.verifiedEmail } };
      }
      if (filters.registeredAfter) {
        where.createdAt = { ...where.createdAt, gte: new Date(filters.registeredAfter) };
      }
      if (filters.modifiedAfter) {
        where.updatedAt = { ...where.updatedAt, gte: new Date(filters.modifiedAfter) };
      }
      if (filters.openToWork) {
        where.openToWork = filters.openToWork;
      }
      if (filters.category) {
        where.category = filters.category;
      }
      if (filters.isVeteran === 'true') {
        where.isVeteran = true;
      }
      if (filters.careerBreakType) {
        where.careerBreakType = filters.careerBreakType;
      }
      if (onlyUserIds) {
        where.userId = { in: onlyUserIds };
      }

      const [candidates, total] = await prisma.$transaction([
        prisma.candidateProfile.findMany({
          where,
          include: {
            user: {
              select: {
                id: true,
                email: true,
                firstName: true,
                lastName: true,
                avatar: true,
                lastActiveAt: true,
                mobileNumber: true,
                whatsappNumber: true,
                isEmailVerified: true,
                isMobileVerified: true,
                isWhatsappVerified: true,
              },
            },
          },
          skip,
          take: cappedLimit,
          orderBy: { updatedAt: 'desc' },
        }),
        prisma.candidateProfile.count({ where }),
      ]);

      // Strip raw R2 URLs — employers must use the signed download endpoint
      const sanitized = candidates.map((c) => ({
        ...c,
        resume: c.resume ? true : null,
        generatedResumeUrl: c.generatedResumeUrl ? true : null,
      }));

      const enriched = await finalizeResultsPage(await enrichWithVerifiedBadge(sanitized));

      const cappedTotal = resultCap !== null ? Math.min(total, resultCap) : total;
      const totalPages = Math.ceil(cappedTotal / cappedLimit) || 1;
      return {
        candidates: enriched,
        pagination: {
          total: cappedTotal,
          page,
          limit: cappedLimit,
          pages: totalPages,
          cap: resultCap,
        },
      };
    }
  }

  /**
   * How complete the profile is: version 2 (27 Nov 2026), the essentials for
   * the candidate's career stage, with the extras apart
   * (services/profile-completeness.ts). Reads only; `refreshProfileCompleteness`
   * stores it.
   */
  async getProfileCompleteness(userId: string) {
    return completenessOf(userId);
  }
  /**
   * Get Candidate Dashboard Statistics
   */
  async getCandidateDashboard(userId: string) {
    const [
      user,
      profile,
      applicationStats,
      savedJobsCount,
      profileViewsWeek,
      profileViewsMonth,
      recentApps,
    ] = await prisma.$transaction([
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          isEmailVerified: true,
          isMobileVerified: true,
          isWhatsappVerified: true,
          whatsappNumber: true,
          lastActiveAt: true,
          lastLoginAt: true,
        },
      }),
      prisma.candidateProfile.findUnique({
        where: { userId },
        select: { profileCompleteness: true, updatedAt: true },
      }),
      prisma.jobApplication.groupBy({
        by: ['status'],
        where: { candidate: { userId } },
        orderBy: { status: 'asc' },
        _count: { _all: true },
      }),
      prisma.savedJob.count({ where: { userId } }),
      prisma.profileView.count({
        where: {
          profileUserId: userId,
          createdAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
        },
      }),
      prisma.profileView.count({
        where: {
          profileUserId: userId,
          createdAt: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) },
        },
      }),
      prisma.jobApplication.findMany({
        where: { candidate: { userId } },
        orderBy: { appliedAt: 'desc' },
        take: 5,
        select: {
          id: true,
          status: true,
          appliedAt: true,
          job: {
            select: {
              title: true,
              isConfidential: true,
              company: { select: { companyName: true } },
            },
          },
        },
      }),
    ]);

    const totalApplications = applicationStats.reduce(
      (sum, s) => sum + ((s._count as { _all: number })?._all ?? 0),
      0
    );

    return {
      verification: {
        emailVerified: user?.isEmailVerified || false,
        mobileVerified: user?.isMobileVerified || false,
        whatsappVerified: user?.isWhatsappVerified || false,
      },
      profileCompleteness: profile?.profileCompleteness || 0,
      lastProfileModified: profile?.updatedAt || null,
      applications: {
        total: totalApplications,
        byStatus: Object.fromEntries(
          applicationStats.map((s) => [s.status, (s._count as { _all: number })?._all ?? 0])
        ),
      },
      savedJobsCount,
      profileViews: { week: profileViewsWeek, month: profileViewsMonth },
      recentApplications: recentApps.map((a) => ({
        id: a.id,
        jobTitle: a.job.title,
        companyName: companyNameForCandidate(a.job, 'Unknown'),
        status: a.status,
        appliedAt: a.appliedAt,
      })),
    };
  }

  /**
   * Get candidate public profile (for employer viewing)
   */
  async getCandidatePublicProfile(
    idOrUserId: string,
    requester?: {
      id: string;
      role: string;
      /**
       * ADMIN callers only: whether they hold
       * `users.candidates.profile.contact`. Undefined for every other role,
       * which keeps the employer paywall path untouched.
       */
      privileged?: boolean;
    }
  ) {
    const profile = await loadProfileForViewer(idOrUserId);

    // An employer opens a candidate only if they may (candidate-visibility.ts):
    // not a deactivated or suspended account, nor one hiding from its
    // company, unless they applied to one of its jobs. Staff open anyone.
    const employerView = requester?.role === 'EMPLOYER';
    if (employerView) {
      await assertCandidateOpenTo(requester.id, profile.userId);
      // The candidate sees who looked, and their applications to this company
      // are now viewed. By the account's id: the pages send the profile's,
      // which no view could be kept under (24 Dec 2026).
      const { noteProfileOpened } = await import('./application-seen');
      void noteProfileOpened(requester.id, profile.userId);
    }

    // Contact paywall — email/phone are what a CV_UNLOCK buys. Visible
    // only to admins, unlimited-unlock plans, prior unlockers, or
    // employers this candidate applied to. Everyone else gets the
    // profile with contacts stripped + the Unlock CTA on the frontend.
    // An ADMIN reveals contacts only with `users.candidates.profile.contact`
    // (resolved by the controller). Keying this on the ROLE meant every admin
    // bypassed the paywall that the whole CV_UNLOCK product is built on.
    let contactUnlocked =
      requester?.role === 'SUPER_ADMIN' ||
      (requester?.role === 'ADMIN' && requester?.privileged === true);
    if (!contactUnlocked && requester) {
      try {
        const { canViewContact } = await import('./cv-unlock.service');
        contactUnlocked = await canViewContact(requester.id, profile.userId);
      } catch {
        contactUnlocked = false; // fail closed — never leak contacts
      }
    }

    const shaped = await shapeProfileForViewer(profile, { employerView, contactUnlocked });
    if (!employerView || !requester) return shaped;

    // The resumes to offer: the ones they sent this company with their
    // applications, and their profile's where it may open that too
    // (sent-resume.ts). A sent one can be opened after they took their
    // resume off the profile.
    const { resumeChoices } = await import('./sent-resume');
    const { choices, sentAny } = await resumeChoices(requester.id, profile);
    const view = { ...shaped, ...choices, resume: shaped.resume ?? (sentAny ? true : null) };
    // An anonymous candidate, to an employer that may not see them: the
    // stand-in, never the name, photo, current company, contact or CV
    // (anonymous-profile.service.ts). Staff see everything.
    const { withIdentityMask } = await import('./anonymous-profile.service');
    const [masked] = await withIdentityMask(requester.id, [
      view as unknown as Record<string, unknown>,
    ]);
    return masked as unknown as typeof view;
  }

  /**
   * The candidate's own profile as an employer sees it (Profile → Preview
   * as employer, 11 Nov 2026): the same shaping the employer's page gets
   * (`getCandidatePublicProfile`), with the contact locked (an employer in
   * the CV database who hasn't unlocked it) or visible (one who unlocked it,
   * or one the candidate applied to). No profile view is counted. `preview`
   * says who can open the profile at all: its visibility setting and
   * whether the CV database search shows it.
   */
  async getEmployerViewPreview(userId: string, opts: { contactUnlocked: boolean }) {
    const profile = await loadProfileForViewer(userId);
    const shaped = await shapeProfileForViewer(profile, {
      employerView: true,
      contactUnlocked: opts.contactUnlocked,
    });
    // Anonymous: what an employer in the CV database sees (the stand-in);
    // "contact visible" is an employer who can see them (they applied, or
    // accepted its request to connect)
    let view: Record<string, unknown> = shaped as unknown as Record<string, unknown>;
    if (profile.anonymousToEmployers && !opts.contactUnlocked) {
      const { maskIdentity, standInLabel } = await import('./anonymous-profile.service');
      view = maskIdentity(view, standInLabel(profile));
    }
    return {
      ...(view as unknown as typeof shaped),
      preview: {
        profileVisibility: profile.profileVisibility,
        resumeSearchable: profile.resumeSearchable,
        anonymousToEmployers: profile.anonymousToEmployers,
      },
    };
  }

  /**
   * Read the candidate's profile-boost status — does the user's plan
   * grant the boost feature? how many BOOST_DAYS remain in the pool?
   * when does the currently-active boost expire (if any)?
   *
   * Returned shape feeds the dashboard ProfileBoostCard which decides
   * between three CTAs:
   *   1. "Activate today's boost" (eligible + remaining > 0 + not active)
   *   2. "Extend by 24h" (eligible + remaining > 0 + currently active)
   *   3. "Upgrade to Candidate Premium" (not eligible)
   */
  async getBoostStatus(userId: string) {
    const profile = await prisma.candidateProfile.findUnique({
      where: { userId },
      select: { profileBoostActiveUntil: true },
    });
    if (!profile) throw new AppError('Candidate profile not found', 404);

    let eligible = false;
    let daysRemaining = 0;
    let daysTotal = 0;
    try {
      const { getActiveEntitlementsForUser } = await import('./entitlement.service');
      const snap = await getActiveEntitlementsForUser(userId);
      eligible = Boolean(snap.features['feature.candidate_profile_boost']);
      const pool = snap.resources.BOOST_DAYS;
      daysRemaining = pool?.totalRemaining ?? 0;
      daysTotal = pool?.totalAllocated ?? 0;
    } catch {
      /* non-critical — defaults stand */
    }

    const now = Date.now();
    const activeUntilMs = profile.profileBoostActiveUntil?.getTime() ?? 0;
    const isActive = activeUntilMs > now;

    return {
      eligible,
      daysRemaining,
      daysTotal,
      isActive,
      activeUntil: isActive ? profile.profileBoostActiveUntil : null,
      // Hours until expiry, rounded up — used by the frontend countdown
      // chip ("3h left", "21h left") without requiring the client to
      // refetch every minute to stay accurate.
      hoursUntilExpiry: isActive
        ? Math.max(0, Math.ceil((activeUntilMs - now) / (60 * 60 * 1000)))
        : 0,
    };
  }

  /**
   * Spend N BOOST_DAYS resources atomically and set/extend
   * `profileBoostActiveUntil` by N × 24 hours. `days` defaults to 1 and
   * is clamped server-side to [1, daysRemaining] — UI hands a value but
   * we re-validate so a tampered client can't overdraw.
   *
   * Concurrency: consumeResource() uses optimistic-locking
   * (`where: { id, consumed }`) inside a Prisma transaction, so two
   * parallel activations can't double-spend; the loser throws
   * QUOTA_RACE for the client to retry. Atomic over partial spends
   * too — if you request 5 days and only 3 remain, the transaction
   * throws PAYMENT_REQUIRED and rolls back the partial decrements.
   *
   * Stacking: if the boost is already active, the new window appends
   * (current expiry + N × 24h) instead of being clobbered. This way
   * a candidate burning 3 days in one click + 2 days the next gets a
   * contiguous 120h window instead of overlap-wasting any.
   */
  async activateProfileBoost(
    userId: string,
    opts: { days?: number } = {},
    ctx: { ipAddress?: string; userAgent?: string } = {}
  ) {
    // Gate 1 — must have the feature flag (i.e. an active Candidate
    // Premium plan). Friendly error rather than the 402 from consume.
    const { getActiveEntitlementsForUser, consumeResource } = await import('./entitlement.service');
    const snap = await getActiveEntitlementsForUser(userId);
    if (!snap.features['feature.candidate_profile_boost']) {
      throw new AppError(
        'Profile boost requires an active Candidate Premium plan',
        402,
        'BOOST_NOT_ELIGIBLE'
      );
    }

    // Resolve & validate `days`. Default 1, floor non-integers, reject
    // <1 or >remaining. We cross-check against the snapshot here so a
    // bad request gets a 400 instead of leaking through to consume.
    const requested = Math.floor(Number(opts.days ?? 1));
    if (!Number.isFinite(requested) || requested < 1) {
      throw new AppError('Days must be a positive integer', 400, 'INVALID_BOOST_DAYS');
    }
    const remaining = snap.resources.BOOST_DAYS?.totalRemaining ?? 0;
    if (remaining <= 0) {
      throw new AppError(
        'All boost days from your current plan have been used',
        402,
        'PAYMENT_REQUIRED'
      );
    }
    if (requested > remaining) {
      throw new AppError(
        `Only ${remaining} boost day${remaining === 1 ? '' : 's'} left in your pool`,
        400,
        'INSUFFICIENT_BOOST_DAYS'
      );
    }

    // Gate 2 — make sure the profile row exists before we consume the
    // resource (the activate-without-profile case would leave the user
    // charged but unboosted).
    const profile = await prisma.candidateProfile.findUnique({
      where: { userId },
      select: { id: true, profileBoostActiveUntil: true },
    });
    if (!profile) throw new AppError('Candidate profile not found', 404);

    // Consume — atomic across all `requested` days in a single Prisma
    // transaction. Throws AppError(402,'PAYMENT_REQUIRED') if a parallel
    // request drained the pool between our snapshot read and consume.
    const consumeResult = await consumeResource({
      userId,
      unit: 'BOOST_DAYS',
      amount: requested,
      refType: 'PROFILE_BOOST',
      refId: profile.id,
      notes: `Candidate profile boost activation (${requested} day${requested === 1 ? '' : 's'})`,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });

    // Stack on existing window when present, else start fresh from now.
    const ONE_DAY_MS = 24 * 60 * 60 * 1000;
    const now = Date.now();
    const existing = profile.profileBoostActiveUntil?.getTime() ?? 0;
    const newExpiryMs = (existing > now ? existing : now) + requested * ONE_DAY_MS;
    const newExpiry = new Date(newExpiryMs);

    await prisma.candidateProfile.update({
      where: { userId },
      data: { profileBoostActiveUntil: newExpiry },
    });

    // Fire-and-forget GA4 ping — the dashboard ProfileBoostCard refresh
    // shouldn't block on analytics health. The structured audit log
    // entry comes from the audit() middleware on the route.
    void trackServerEvent(
      userId,
      {
        name: 'candidate_profile_boost_activated',
        params: {
          days_spent: requested,
          remaining_boost_days: consumeResult.remaining,
        },
      },
      { role: 'CANDIDATE' }
    );

    logger.info('candidate.profile_boost_activated', {
      userId,
      daysSpent: requested,
      activeUntil: newExpiry.toISOString(),
      remaining: consumeResult.remaining,
    });

    return {
      activeUntil: newExpiry,
      hoursUntilExpiry: Math.max(0, Math.ceil((newExpiryMs - now) / (60 * 60 * 1000))),
      daysSpent: requested,
      daysRemaining: consumeResult.remaining,
    };
  }
}

// Helper to handle Multer file -> Buffer/Base64 for Cloudinary
const profileImageBufferOrPath = (file: Express.Multer.File): string | Buffer => {
  return file.buffer;
};

/**
 * Resolves the searcher's plan-level cap on candidate search results.
 *
 *   - Returns `null` (no cap) when the user has `feature.search_unlimited`
 *     from a CV Enterprise offer sold unlimited, or no entitlement at all
 *     (free / unauthenticated callers — handled by the controller's role
 *     gate elsewhere).
 *   - Otherwise picks the highest declared `feature.search_result`
 *     countable across active entitlements. CV Lite = 500, CV Pro = 1500,
 *     a CV Enterprise offer = the number the super-admin set (22 Nov 2026).
 *
 * Failures degrade gracefully — we'd rather return the full result set
 * than block users on a flaky entitlement read.
 */
async function getSearchResultCap(userId: string): Promise<number | null> {
  try {
    const { getActiveEntitlementsForUser } = await import('./entitlement.service');
    const snapshot = await getActiveEntitlementsForUser(userId);
    if (snapshot.features['feature.search_unlimited']) return null;
    const caps = snapshot.entitlements
      .flatMap((e) => e.features)
      .filter((f) => f.key === 'feature.search_result' && f.included && f.countableLimit !== null)
      .map((f) => f.countableLimit ?? 0)
      .filter((n) => n > 0);
    return caps.length === 0 ? null : Math.max(...caps);
  } catch {
    return null;
  }
}

/**
 * Filter keys treated as "advanced" by the CV Pro plan promise.
 * CV Lite (basic filters) gets keyword/location/experience/skills/sortBy.
 * CV Pro / Enterprise unlock the full filter set below. Stripping an
 * advanced filter when the searcher lacks `feature.advanced_filters`
 * silently downgrades the search rather than rejecting it.
 */
const ADVANCED_FILTER_KEYS = new Set<string>([
  'salaryMin',
  'salaryMax',
  'salaryCurrency',
  'includeSalaryNotDisclosed',
  'workStatus',
  'noticePeriod',
  'servingNoticePeriod',
  'gender',
  'willingToRelocate',
  'lastActiveWithin',
  'currentIndustry',
  'currentCompany',
  'excludeCompany',
  'designation',
  'department',
  'ageMin',
  'ageMax',
  'hasCareerBreak',
  'careerBreakType',
  'verifiedMobile',
  'verifiedEmail',
  'registeredAfter',
  'modifiedAfter',
  'certifications',
  'disabilityType',
  'openToWork',
  'category',
  'isVeteran',
  'itSkill',
  'workPermit',
  'highestEducationLevel',
  'drivingLicenseType',
  'preferredJobType',
  'preferredWorkMode',
  'excludeKeywords',
  'keywordOperator',
  'keywordScope',
  'functionalArea',
  'radiusKm',
  // Graduation year and still studying, as education's filters (27 Nov 2026);
  // fresher or experienced stays open to every plan, as experience does
  'studying',
  'graduationYearFrom',
  'graduationYearTo',
]);

async function hasAdvancedFilters(userId: string): Promise<boolean> {
  try {
    const { getActiveEntitlementsForUser } = await import('./entitlement.service');
    const snapshot = await getActiveEntitlementsForUser(userId);
    return Boolean(
      snapshot.features['feature.advanced_filters'] || snapshot.features['feature.search_unlimited'] // Enterprise gets all filters
    );
  } catch {
    // On lookup failure, allow filters through — better UX than blocking.
    return true;
  }
}

function stripAdvancedFilters<T extends Record<string, unknown>>(filters: T): T {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(filters)) {
    if (!ADVANCED_FILTER_KEYS.has(key)) cleaned[key] = value;
  }
  return cleaned as T;
}

/** What a candidate card carries about trust and Premium. */
interface CardMarkers {
  /** Candidate Premium's Verified badge: the plan AND an identity check that stands */
  hasVerifiedBadge: boolean;
  hasProfileBoost: boolean;
  /** An identity check that stands (shown on its own, Premium or not) */
  idVerified: boolean;
  /** The past jobs whose employment was verified */
  verifiedEmployments: VerifiedEmployment[];
}

const NO_MARKERS: CardMarkers = {
  hasVerifiedBadge: false,
  hasProfileBoost: false,
  idVerified: false,
  verifiedEmployments: [],
};

/**
 * Adds each candidate row's markers (CardMarkers) to a list: a few batch
 * queries, safe at any list size. Best-effort: any failure leaves them off
 * rather than failing the search.
 */
async function enrichWithVerifiedBadge<
  T extends { userId?: string | null; user?: { id?: string } | null },
>(rows: T[]): Promise<(T & CardMarkers)[]> {
  const userIds = rows
    .map((r) => r.userId ?? r.user?.id ?? null)
    .filter((v): v is string => typeof v === 'string');
  if (userIds.length === 0) {
    return rows.map((r) => ({ ...r, ...NO_MARKERS, verifiedEmployments: [] }));
  }
  try {
    // Boost badge needs TWO checks (matches search ranking gate in
    // search.service.ts): the candidate's plan must grant the boost
    // feature AND `profileBoostActiveUntil` must be in the future
    // (i.e. they've actually activated a day from the BOOST_DAYS pool).
    const now = new Date();
    const { getUsersWithFeature } = await import('./entitlement.service');
    const trust = await candidateTrustFor(userIds);
    const [verifiedSet, boostFeatureSet, activeBoostRows] = await Promise.all([
      // The Verified badge: Candidate Premium on an identity check that stands
      verifiedBadgeHolders(trust),
      getUsersWithFeature(userIds, 'feature.candidate_profile_boost'),
      prisma.candidateProfile.findMany({
        where: { userId: { in: userIds }, profileBoostActiveUntil: { gt: now } },
        select: { userId: true },
      }),
    ]);
    const activeBoostSet = new Set(activeBoostRows.map((r) => r.userId));
    return rows.map((r) => {
      const uid = r.userId ?? r.user?.id ?? '';
      const t = trust.get(uid);
      return {
        ...r,
        hasVerifiedBadge: verifiedSet.has(uid),
        hasProfileBoost: boostFeatureSet.has(uid) && activeBoostSet.has(uid),
        idVerified: Boolean(t?.idVerified),
        verifiedEmployments: t?.verifiedEmployments ?? [],
      };
    });
  } catch {
    return rows.map((r) => ({ ...r, ...NO_MARKERS, verifiedEmployments: [] }));
  }
}

export const candidateService = new CandidateService();

/** A candidate profile with what any viewer's page shows of the account. */
async function loadProfileForViewer(idOrUserId: string) {
  const profile = await prisma.candidateProfile.findFirst({
    where: { OR: [{ id: idOrUserId }, { userId: idOrUserId }] },
    include: {
      user: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          avatar: true,
          isEmailVerified: true,
          isMobileVerified: true,
          isWhatsappVerified: true,
          mobileNumber: true,
          whatsappNumber: true,
          lastActiveAt: true,
        },
      },
    },
  });
  if (!profile) throw new AppError('Candidate not found', 404);
  return profile;
}

/** Whole years from a date of birth to today; null without one, or for one that can't be right. */
function ageFrom(dob: Date | string | null | undefined, now = new Date()): number | null {
  if (!dob) return null;
  const born = new Date(dob);
  if (Number.isNaN(born.getTime())) return null;
  let age = now.getFullYear() - born.getFullYear();
  const months = now.getMonth() - born.getMonth();
  if (months < 0 || (months === 0 && now.getDate() < born.getDate())) age -= 1;
  return age >= 0 && age < 120 ? age : null;
}

/** Each entry of a JSON list without the given keys (anything that isn't an object stays as it is). */
function withoutEntryKeys(list: unknown, keys: string[]): unknown {
  if (!Array.isArray(list)) return list;
  return list.map((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry;
    const copy = { ...(entry as Record<string, unknown>) };
    for (const key of keys) delete copy[key];
    return copy;
  });
}

/** Work history without what each job paid (an employer sees current and expected pay). */
const withoutPastPay = (experience: unknown) => withoutEntryKeys(experience, ['annualCtc']);

/** Referees by name, role and relationship, without their email and phone. */
const refereesWithoutContact = (references: unknown) =>
  withoutEntryKeys(references, ['email', 'phone']);

/** Extra resumes by name only, never their raw file link. */
const withoutFileLinks = (files: unknown) => withoutEntryKeys(files, ['url']);

/**
 * A candidate profile as a viewer's page shows it: what their verifications
 * prove, the Verified badge and boost, and for an employer what it never
 * gets (passport, address, hidden companies…), the contact only when it is
 * unlocked for them, and never the raw file URLs.
 */
async function shapeProfileForViewer(
  profile: Awaited<ReturnType<typeof loadProfileForViewer>>,
  { employerView, contactUnlocked }: { employerView: boolean; contactUnlocked: boolean }
) {
  // What the candidate's verifications show (candidate-trust.ts): "ID
  // verified", the verified jobs, and Premium's Verified badge, which shows
  // only on an identity check that stands. Best-effort: a failed lookup
  // still returns the profile, without them.
  let idVerified = false;
  let verifiedEmployments: VerifiedEmployment[] = [];
  try {
    const trust = (await candidateTrustFor([profile.userId])).get(profile.userId);
    idVerified = Boolean(trust?.idVerified);
    verifiedEmployments = trust?.verifiedEmployments ?? [];
  } catch {
    /* non-critical */
  }
  let hasVerifiedBadge = false;
  let hasProfileBoost = false;
  try {
    const { getActiveEntitlementsForUser } = await import('./entitlement.service');
    const snapshot = await getActiveEntitlementsForUser(profile.userId);
    hasVerifiedBadge = idVerified && Boolean(snapshot.features[CANDIDATE_BADGE_FEATURE]);
    hasProfileBoost = Boolean(snapshot.features['feature.candidate_profile_boost']);
  } catch {
    /* non-critical */
  }

  // Strip raw R2 URLs — employers must use the signed download endpoint
  return {
    ...profile,
    // What an employer never gets, unlocked or not (9 Nov 2026): the
    // passport, the home address and exact location, the companies the
    // candidate hides from, the raw parsed resume and their notification
    // settings. The employer's profile page shows none of them.
    // 12 Nov 2026, the same for the date of birth (the age below stands in
    // for it), marital status, reservation category and what each past job
    // paid; and extra resumes go by name only, since a raw file link would
    // hand out the CV and the contact on it.
    ...(employerView
      ? {
          passportNumber: null,
          passportExpiryDate: null,
          addressLine1: null,
          addressLine2: null,
          pincode: null,
          latitude: null,
          longitude: null,
          blockedCompanies: [],
          parsedResumeData: null,
          notificationPreferences: null,
          dob: null,
          maritalStatus: null,
          category: null,
          // The benefits that matter to them (28 Nov 2026): they can tell
          // what an employer must not weigh (maternity, fertility support)
          preferredBenefits: [],
          experience: withoutPastPay(profile.experience),
          additionalResumes: withoutFileLinks(profile.additionalResumes),
        }
      : {}),
    ...(contactUnlocked
      ? {}
      : {
          phone: null,
          alternatePhone: null,
          alternateEmail: null,
          // A referee's email and phone unlock with the candidate's own
          // contact (12 Nov 2026); before, any employer who could open the
          // profile saw them
          references: refereesWithoutContact(profile.references),
        }),
    age: ageFrom(profile.dob),
    resume: profile.resume ? true : null,
    generatedResumeUrl: profile.generatedResumeUrl ? true : null,
    user: contactUnlocked
      ? profile.user
      : { ...profile.user, email: null, mobileNumber: null, whatsappNumber: null },
    hasVerifiedBadge,
    hasProfileBoost,
    idVerified,
    verifiedEmployments,
    contactUnlocked,
  };
}
