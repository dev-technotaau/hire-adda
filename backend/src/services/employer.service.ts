import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import {
  CompanyIntegrityStatus,
  JobStatus,
  type CompanyProfile,
  type Prisma,
} from '@prisma/client';
import {
  normalizeGstin,
  normalizeLegalCode,
  normalizeLlpin,
  panTypeProblem,
} from '../utils/legal-identity';
import { companyDomainOf } from '../ingest/companies/resolve';
import type { IdentityInput } from './company-identity.service';
import { canWorkIn, companyAccessWhere, findAccessibleCompany } from './employer-context.service';
import { SHARED_COUNT } from './job-share.service';
import { canonicalizeForSave } from './suggestions/catalog';
import { companyBenefitItems } from './benefits-catalog';
import { assertBenefitItemsClean } from './job-moderation';
import { uploadImage, uploadOptions, deleteImage, extractPublicId } from '../config/cloudinary';
import {} from '../kafka/producer';
import { publishEvent } from '../kafka/producer';
import { KafkaTopics } from '../kafka/topics';

const normalizedId = (value: unknown): string | null =>
  (typeof value === 'string' ? value.replace(/[\s-]/g, '').toUpperCase() : '') || null;

/**
 * The verified identifier a profile save changes: GSTIN, PAN, or null for
 * neither. A blank value isn't a change: it is dropped from `data`, so the
 * verified number stays (a form opened before the approval wrote the GSTIN
 * would otherwise send "" and take the badge off). Only a different number
 * counts.
 */
function verifiedIdentityChange(
  existing: { gstNumber: string | null; panNumber: string | null },
  data: Record<string, unknown>
): 'GSTIN' | 'PAN' | null {
  for (const field of ['gstNumber', 'panNumber'] as const) {
    if (data[field] !== undefined && !normalizedId(data[field]) && existing[field]) {
      delete data[field];
    }
  }
  if (
    data.gstNumber !== undefined &&
    normalizedId(data.gstNumber) !== normalizedId(existing.gstNumber)
  ) {
    return 'GSTIN';
  }
  if (
    data.panNumber !== undefined &&
    normalizedId(data.panNumber) !== normalizedId(existing.panNumber)
  ) {
    // Correcting the PAN to the one inside the verified GSTIN keeps the badge
    const gstin = normalizedId(existing.gstNumber);
    if (!gstin || gstin.slice(2, 12) !== normalizedId(data.panNumber)) return 'PAN';
  }
  return null;
}

/** A 400 the profile forms show next to the field. */
function fieldProblem(field: string, message: string): AppError {
  const err = new AppError(message, 400, 'VALIDATION_ERROR') as AppError & { details?: unknown };
  err.details = [{ field, message, code: 'custom' }];
  return err;
}

/** GSTIN, PAN, CIN, LLPIN and TAN as typed → their one canonical form; blank → null. */
function normaliseLegalNumbers(data: Record<string, unknown>): void {
  if (typeof data.gstNumber === 'string') data.gstNumber = normalizeGstin(data.gstNumber);
  if (typeof data.panNumber === 'string') data.panNumber = normalizeLegalCode(data.panNumber);
  if (typeof data.cinNumber === 'string') data.cinNumber = normalizeLegalCode(data.cinNumber);
  if (typeof data.llpinNumber === 'string') data.llpinNumber = normalizeLlpin(data.llpinNumber);
  if (typeof data.tanNumber === 'string') {
    data.tanNumber = data.tanNumber.replace(/\s/g, '').toUpperCase() || null;
  }
}

type ExistingIdentity = {
  id: string;
  companyName: string;
  website: string | null;
  gstNumber: string | null;
  panNumber: string | null;
  cinNumber: string | null;
  llpinNumber: string | null;
  integrityStatus: CompanyIntegrityStatus;
  publicSearchable: boolean;
  integrityPrevPublic: boolean | null;
};

/**
 * The company integrity check for a profile save (company-identity.service):
 * refuses or asks for confirmation before the save, and returns what to do
 * after it: whether the save holds the company (its open jobs then pause:
 * `applyHoldEffects`), and the cases and notice that follow.
 */
async function checkCompanyIdentity(args: {
  userId: string;
  existing: ExistingIdentity | null;
  data: Record<string, any>;
  acknowledgedKeys: unknown;
}): Promise<{
  held: boolean;
  afterSave: (companyId: string, companyName: string) => Promise<void>;
} | null> {
  const { existing, data } = args;
  const creating = !existing;
  const input: IdentityInput = {};
  const name = typeof data.companyName === 'string' ? data.companyName.trim() : null;
  if (name && (creating || name.toLowerCase() !== existing.companyName.trim().toLowerCase())) {
    input.companyName = name;
  }
  if (
    'website' in data &&
    companyDomainOf(data.website) &&
    companyDomainOf(data.website) !== companyDomainOf(existing?.website)
  ) {
    input.website = data.website;
  }
  for (const field of ['gstNumber', 'panNumber', 'cinNumber', 'llpinNumber'] as const) {
    if (data[field] && normalizedId(data[field]) !== normalizedId(existing?.[field])) {
      input[field] = data[field];
    }
  }
  if (creating) {
    const owner = await prisma.user.findUnique({
      where: { id: args.userId },
      select: { email: true },
    });
    input.email = owner?.email ?? null;
  }
  if (!Object.values(input).some(Boolean)) return null;

  const { evaluateIdentity, acknowledged, identityConflictError } =
    await import('./company-identity.service');
  const verdict = await evaluateIdentity(input, {
    excludeCompanyId: existing?.id ?? null,
    checkEmailDomain: creating,
  });
  const integrity = await import('./company-integrity.service');
  if (verdict.decision === 'BLOCK') {
    if (existing) {
      void integrity.recordRefusedAttempt({
        subjectCompanyId: existing.id,
        subjectName: existing.companyName,
        verdict,
        source: 'PROFILE_UPDATE',
      });
    }
    throw identityConflictError(verdict);
  }
  const sent = Array.isArray(args.acknowledgedKeys)
    ? args.acknowledgedKeys.filter((k): k is string => typeof k === 'string')
    : [];
  if (verdict.decision === 'CONFIRM' && !acknowledged(verdict, sent)) {
    throw identityConflictError(verdict);
  }
  let held = false;
  if (
    verdict.holdOnProceed &&
    (!existing || existing.integrityStatus === CompanyIntegrityStatus.CLEAR)
  ) {
    data.integrityStatus = CompanyIntegrityStatus.UNDER_REVIEW;
    data.integrityReason = integrity.holdReasonFor(verdict);
    data.integrityUpdatedAt = new Date();
    data.integrityUpdatedBy = null;
    // Out of search and the directory with the save itself, so the new name
    // never shows while it is checked; the visibility comes back with the hold
    data.publicSearchable = false;
    data.integrityPrevPublic = existing
      ? (existing.integrityPrevPublic ?? existing.publicSearchable)
      : true;
    held = true;
  }
  if (verdict.decision === 'ALLOW') return null;
  return {
    held,
    afterSave: async (companyId, companyName) => {
      await integrity.openCasesFromVerdict({
        subjectCompanyId: companyId,
        subjectName: companyName,
        verdict,
        source: existing ? 'PROFILE_UPDATE' : 'REGISTRATION',
        confirmed: verdict.decision === 'CONFIRM',
        alertNow: true,
      });
      if (held) await integrity.tellHeldForReview(companyId);
    },
  };
}

export class EmployerService {
  /**
   * Get company profile by User ID (Employer)
   */
  async getProfile(userId: string) {
    const profile = await prisma.companyProfile.findFirst({
      where: companyAccessWhere(userId),
      include: {
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            role: true,
            avatar: true,
          },
        },
      },
    });

    // Unlike candidate, if company profile doesn't exist, we might just return null
    // But for consistency let's throw 404 or handle in controller
    if (!profile) {
      throw new AppError('Company profile not found', 404);
    }

    return profile;
  }

  /**
   * Get public company profile by CompanyProfile ID.
   * Excludes sensitive fields (GST, CIN, PAN, contact details, granular address).
   * A hidden company (its owner turned off "Show company profile", a review
   * hold, a merge) is not found, as on its /companies/{slug} page.
   */
  async getPublicProfile(companyId: string) {
    const profile = await prisma.companyProfile.findFirst({
      where: { id: companyId, publicSearchable: true },
      select: {
        id: true,
        userId: true,
        slug: true,
        accountType: true,
        hiringType: true,
        companyName: true,
        companyType: true,
        tagline: true,
        logo: true,
        coverImage: true,
        companyVideoUrl: true,
        industry: true,
        subIndustry: true,
        specialties: true,
        companySize: true,
        employeeCount: true,
        numberOfOffices: true,
        description: true,
        whyWorkForUs: true,
        website: true,
        careersPageUrl: true,
        blogUrl: true,
        foundedYear: true,
        parentCompany: true,
        stockTicker: true,
        isVerified: true,
        annualRevenueRange: true,
        fundingStage: true,
        totalFundingRaised: true,
        investors: true,
        productsServices: true,
        techStack: true,
        companyCulture: true,
        missionStatement: true,
        visionStatement: true,
        coreValues: true,
        diversityStatement: true,
        employeeResourceGroups: true,
        csrInitiatives: true,
        benefits: true,
        structuredPerks: true,
        benefitItems: true,
        workplacePolicies: true,
        interviewProcess: true,
        awardsRecognitions: true,
        leadershipTeam: true,
        employeeTestimonials: true,
        officePhotos: true,
        socialLinks: true,
        headquarters: true,
        locations: true,
        city: true,
        state: true,
        country: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!profile) {
      throw new AppError('Company profile not found', 404);
    }

    return profile;
  }

  /**
   * Create or Update Company Profile
   */
  /**
   * `requireAccountType`: the employer's own save (PUT /employers/me). The
   * company must come out of it with an account type, and a company with a
   * hiring type, as onboarding requires (13 Nov 2026). Staff edits (the super
   * admin profile editor) don't pass it, so they can still fix a company that
   * never set one.
   */
  async updateProfile(
    userId: string,
    data: Partial<CompanyProfile>,
    opts: { requireAccountType?: boolean } = {}
  ) {
    // Strip non-updatable fields and JSON fields that need null-safe handling
    const {
      id: _id,
      userId: _uid,
      createdAt: _ca,
      updatedAt: _ua,
      socialLinks,
      structuredPerks,
      benefitItems,
      workplacePolicies,
      awardsRecognitions,
      leadershipTeam,
      employeeTestimonials,
      officePhotos,
      notificationPreferences,
      logoVariants: _lv,
      coverVariants: _cv,
      imageVariants: _iv,
      identityAcknowledged,
      // Settings → Privacy: written as `publicSearchable` below
      showCompanyProfile,
      // The onboarding wizard's Finish or "Skip for now": a timestamp below
      onboarding,
      ...rest
    } = data as any;
    // The company's own benefit names and notes show on its job pages: screened
    // as a job's words are (job-moderation.ts)
    if (benefitItems !== undefined) assertBenefitItemsClean(benefitItems);
    const safeData = {
      // Typed values in their lists' spelling (tech stack "reactjs" → "React",
      // a merged spelling → its entry); never the company's own name
      ...(await canonicalizeForSave('COMPANY', rest)),
      ...(socialLinks !== undefined ? { socialLinks: socialLinks ?? undefined } : {}),
      ...(structuredPerks !== undefined ? { structuredPerks: structuredPerks ?? undefined } : {}),
      // What the company offers (benefits.schema.ts has cleaned it): an
      // empty list is kept, so a company that cleared it shows none
      ...(benefitItems !== undefined ? { benefitItems: benefitItems ?? [] } : {}),
      ...(workplacePolicies !== undefined
        ? { workplacePolicies: workplacePolicies ?? undefined }
        : {}),
      ...(awardsRecognitions !== undefined
        ? { awardsRecognitions: awardsRecognitions ?? undefined }
        : {}),
      ...(leadershipTeam !== undefined ? { leadershipTeam: leadershipTeam ?? undefined } : {}),
      ...(employeeTestimonials !== undefined
        ? { employeeTestimonials: employeeTestimonials ?? undefined }
        : {}),
      ...(officePhotos !== undefined ? { officePhotos: officePhotos ?? undefined } : {}),
      ...(notificationPreferences !== undefined
        ? { notificationPreferences: notificationPreferences ?? undefined }
        : {}),
    };

    // SEO slug — generated from companyName with collision suffixing.
    // Stable once assigned; we only assign if the row doesn't already
    // have a slug, so editing the company name later doesn't invalidate
    // any indexed URL. (Slug regeneration on rename is a deliberate
    // follow-up — out of scope for this delivery.)
    // The company the user works in: theirs, or their team's (team members
    // with company.edit, checked by the route)
    const existing = await findAccessibleCompany(userId, {
      id: true,
      userId: true,
      slug: true,
      accountType: true,
      hiringType: true,
      isVerified: true,
      companyName: true,
      website: true,
      gstNumber: true,
      panNumber: true,
      cinNumber: true,
      llpinNumber: true,
      integrityStatus: true,
      publicSearchable: true,
      integrityPrevPublic: true,
      officePhotos: true,
    });

    // Required, as in onboarding: the value being written wins, else the stored one
    if (opts.requireAccountType) {
      const accountTypeAfter = safeData.accountType ?? existing?.accountType ?? null;
      const hiringTypeAfter = safeData.hiringType ?? existing?.hiringType ?? null;
      if (!accountTypeAfter) {
        throw new AppError(
          'Choose your account type first: a company or business, or an individual or proprietor (Settings → Account type).',
          400,
          'ACCOUNT_TYPE_REQUIRED'
        );
      }
      if (accountTypeAfter === 'COMPANY' && !hiringTypeAfter) {
        throw new AppError(
          'Choose who your company hires for first: itself, or clients as a consultancy or staffing agency (Settings → Account type).',
          400,
          'HIRING_TYPE_REQUIRED'
        );
      }
    }

    // Office photos (12 Nov 2026): a save keeps to the photos the company
    // already has, so it can reorder, re-caption or drop them but never bring
    // in a bare URL (photos come in through the upload, which checks them).
    // No list leaves them as they are.
    let droppedPhotoUrls: string[] = [];
    if (Array.isArray(officePhotos)) {
      const { officePhotoList, officePhotosFromProfileSave } =
        await import('./company-office-photos.service');
      const kept = officePhotosFromProfileSave(existing?.officePhotos, officePhotos);
      const keptUrls = new Set(kept.map((p) => p.url));
      droppedPhotoUrls = officePhotoList(existing?.officePhotos)
        .filter((p) => !keptUrls.has(p.url))
        .map((p) => p.url);
      (safeData as Record<string, unknown>).officePhotos = kept;
    } else {
      delete (safeData as Record<string, unknown>).officePhotos;
    }

    // Legal numbers in one form: upper-case, no spaces; a blank one is none
    // (as '' the unique GSTIN and CIN indexes let only one company hold it).
    normaliseLegalNumbers(safeData);
    // A team member's notification settings are their own (saved on their
    // seat), never the company's
    if (existing?.userId && existing.userId !== userId) {
      delete (safeData as Record<string, unknown>).notificationPreferences;
    }
    // A PAN, once given, can be corrected but not removed: every employer
    // gives one (the onboarding and profile forms require it, and identity
    // verification checks it). A blank one is no change.
    if ('panNumber' in safeData && !safeData.panNumber && existing?.panNumber) {
      delete (safeData as Record<string, unknown>).panNumber;
    }
    // Checked when they change (the forms send every field back, and a
    // profile from before these checks must stay editable)
    const gstChanged =
      'gstNumber' in safeData &&
      normalizedId(safeData.gstNumber) !== normalizedId(existing?.gstNumber);
    const panChanged =
      'panNumber' in safeData &&
      normalizedId(safeData.panNumber) !== normalizedId(existing?.panNumber);
    const { gstinProblem } = await import('../utils/gstin');
    if (gstChanged && typeof safeData.gstNumber === 'string') {
      const problem = gstinProblem(safeData.gstNumber);
      if (problem) throw fieldProblem('gstNumber', problem);
    }
    if (gstChanged || panChanged) {
      const gstin = 'gstNumber' in safeData ? safeData.gstNumber : existing?.gstNumber;
      const pan = 'panNumber' in safeData ? safeData.panNumber : existing?.panNumber;
      if (gstin && pan && normalizedId(gstin)!.slice(2, 12) !== normalizedId(pan)) {
        throw fieldProblem(
          'panNumber',
          "The PAN doesn't match the one inside the GSTIN (characters 3–12)."
        );
      }
    }
    // Who holds the PAN fits the account (panTypeProblem): an individual's is
    // personal, a company with a CIN has a company PAN, an LLP a firm's.
    // Checked when one of the four changes, like the rest.
    const idChanged = (field: 'cinNumber' | 'llpinNumber') =>
      field in safeData && normalizedId(safeData[field]) !== normalizedId(existing?.[field]);
    const accountTypeChanged =
      'accountType' in safeData && safeData.accountType !== (existing?.accountType ?? null);
    if (panChanged || accountTypeChanged || idChanged('cinNumber') || idChanged('llpinNumber')) {
      const current = (field: 'panNumber' | 'cinNumber' | 'llpinNumber') =>
        field in safeData ? safeData[field] : existing?.[field];
      const problem = panTypeProblem({
        pan: current('panNumber'),
        accountType: 'accountType' in safeData ? safeData.accountType : existing?.accountType,
        cin: current('cinNumber'),
        llpin: current('llpinNumber'),
      });
      if (problem) {
        throw fieldProblem(
          'panNumber',
          // Switching the account type (Settings) with the PAN as it is
          accountTypeChanged && !panChanged
            ? `${problem.message} Correct your company profile (Legal & Financial) first.`
            : `${problem.message} ${problem.fix}`
        );
      }
    }

    if (!existing) {
      // A team member works in their company's workspace; a suspended one
      // leaves that team before setting up a company of their own
      const seat = await prisma.employerTeamMember.findFirst({
        where: {
          userId,
          status: { in: ['ACTIVE', 'SUSPENDED'] },
          company: { userId: { not: null } },
        },
        select: { status: true, company: { select: { companyName: true } } },
      });
      if (seat) {
        throw new AppError(
          seat.status === 'SUSPENDED'
            ? `Your access to ${seat.company.companyName} is suspended. Leave that team (Team page) before setting up a company of your own.`
            : `You're on ${seat.company.companyName}'s team, so your account can't create a company of its own. To hire for another business, use a separate account.`,
          409,
          'TEAM_MEMBER_COMPANY'
        );
      }
    }

    // The verified badge vouches for the GSTIN and PAN that were checked. A
    // new GSTIN, or a PAN other than the one inside the verified GSTIN, takes
    // it off until the new details are verified; otherwise a company could be
    // verified and then swap in someone else's registration.
    const changedIdentity = existing?.isVerified
      ? verifiedIdentityChange(existing, safeData)
      : null;
    // An individual or proprietor account becoming a company keeps the badge
    // only if it already proves the company (GST, identity with the company's
    // papers, or a company claim). An individual's identity verification
    // proved the person: kept, it would put a badge on a company nobody
    // checked. (A company becoming an individual keeps it: the switch needs a
    // personal PAN, and a verified PAN can't change without losing the badge.)
    const unprovenCompany =
      !changedIdentity &&
      Boolean(existing?.isVerified) &&
      existing?.accountType === 'INDIVIDUAL' &&
      safeData.accountType === 'COMPANY' &&
      !(await (
        await import('./verification.service')
      ).verificationService.badgeProvesCompany(existing.userId ?? userId));
    // Why the badge comes off with this save (one revocation, one notice)
    const badgeRemoval = changedIdentity
      ? `The ${changedIdentity} on the company profile changed. Verify the new details to get the badge back.`
      : unprovenCompany
        ? 'The account changed from Individual / Proprietor to Company / Business, and its verification proved the person, not the company. Verify the company (with GST, or with its PAN card and registration certificate) to get the badge back.'
        : null;
    if (badgeRemoval) safeData.isVerified = false;

    // ── Company integrity: does the new identity collide with another company? ──
    // Only what this save changes is checked, so a profile from before the
    // checks can still be edited. Refused: a GSTIN, CIN or LLPIN another
    // company holds, a verified company's PAN or domain. Confirmed: a
    // verified company's name, which holds this company for review.
    const integrity = await checkCompanyIdentity({
      userId,
      existing,
      data: safeData,
      acknowledgedKeys: identityAcknowledged,
    });

    // "Show company profile" (Settings → Privacy, 11 Nov 2026): the company's
    // page, its place in the directory and in company search; its jobs stay
    // listed. While a review hold or a restriction hides the company, the
    // choice is kept for when it lifts (releaseHoldEffects restores
    // integrityPrevPublic) and the company stays hidden until then.
    const visibilityBefore = existing?.publicSearchable ?? true;
    if (typeof showCompanyProfile === 'boolean') {
      const held =
        safeData.integrityStatus === CompanyIntegrityStatus.UNDER_REVIEW ||
        (existing?.integrityStatus ?? CompanyIntegrityStatus.CLEAR) !==
          CompanyIntegrityStatus.CLEAR;
      if (held) {
        safeData.integrityPrevPublic = showCompanyProfile;
        safeData.publicSearchable = false;
      } else {
        safeData.publicSearchable = showCompanyProfile;
        if (existing?.integrityPrevPublic != null) safeData.integrityPrevPublic = null;
      }
    }

    // Invariant: INDIVIDUAL accounts always hire DIRECT. The hiring-type
    // question is only shown to COMPANY accounts in the UI (onboarding +
    // settings), so enforce the pair server-side too — covers stale
    // clients and legacy INDIVIDUAL rows that still carry CONSULTANCY.
    // Resolution order: the value being written wins; else the stored one.
    const effectiveAccountType = safeData.accountType ?? existing?.accountType ?? null;
    if (effectiveAccountType === 'INDIVIDUAL') {
      safeData.hiringType = 'DIRECT';

      // Auto-fill the contact person for individuals: a proprietor IS
      // the contact person, and the UI hides these org-chart fields for
      // them (onboarding + profile), so nothing client-side ever writes
      // the values. Fill from the account so the data exists in the DB
      // for any future consumer (displays, emails, exports) — per the
      // June 2026 decision to collect-and-store contact fields now and
      // decide on surfacing later. Re-synced on every profile save so a
      // renamed account propagates; individuals can't hand-edit these
      // anyway since the fields aren't rendered for them.
      const owner = await prisma.user.findUnique({
        where: { id: userId },
        select: { firstName: true, lastName: true },
      });
      const ownerName = [owner?.firstName, owner?.lastName].filter(Boolean).join(' ').trim();
      if (ownerName) safeData.contactPersonName = ownerName;
      safeData.contactPersonDesignation = 'Proprietor';
    }
    let companySlug = existing?.slug ?? null;
    if (!companySlug && (safeData.companyName || 'My Company')) {
      const { buildCompanySlug } = await import('../lib/slugs');
      companySlug = await buildCompanySlug(safeData.companyName || 'My Company', {
        isTaken: async (candidate) => {
          // Taken by any other company, including an unclaimed one with no
          // owner: in SQL, NOT ("userId" = $1) is NULL for those, so a bare
          // NOT would offer their slug and the save would hit the unique index.
          const taken = await prisma.companyProfile.findFirst({
            where: { slug: candidate, OR: [{ userId: null }, { NOT: { userId } }] },
            select: { id: true },
          });
          return Boolean(taken);
        },
      });
    }

    // Onboarding done, kept on the company (22 Nov 2026): the dashboard reads
    // it on every browser and device. Before, only a flag in the browser that
    // ran the wizard remembered, so any other one sent the employer back in.
    const onboardingStamp =
      onboarding === 'completed'
        ? { onboardingCompletedAt: new Date() }
        : onboarding === 'skipped'
          ? { onboardingSkippedAt: new Date() }
          : {};

    const profile = existing
      ? await prisma.companyProfile.update({
          where: { id: existing.id },
          data: {
            ...safeData,
            ...onboardingStamp,
            ...(companySlug && !existing.slug ? { slug: companySlug } : {}),
          },
        })
      : await prisma.companyProfile.create({
          data: {
            userId,
            companyName: safeData.companyName || 'My Company',
            ...safeData,
            ...onboardingStamp,
            ...(companySlug ? { slug: companySlug } : {}),
          },
        });
    // The files of photos the save dropped
    if (droppedPhotoUrls.length > 0) {
      import('./company-office-photos.service')
        .then(({ discardOfficePhotoFiles }) => discardOfficePhotoFiles(droppedPhotoUrls))
        .catch(() => {});
    }
    // The company's account (its owner): verification and registration
    // matches belong to it, whoever on the team made the change
    const companyOwnerId = existing?.userId ?? userId;

    // Shown or hidden by the switch: search engines recrawl the page (gone, or
    // back), as for a hidden unclaimed profile. The directory, company search
    // and the page's caches follow through the live search sync.
    if (typeof showCompanyProfile === 'boolean' && profile.publicSearchable !== visibilityBefore) {
      Promise.all([import('../ingest/seo/ramp'), import('./indexnow.service')])
        .then(([{ queueIndexNow }, { companyUrl }]) => queueIndexNow([companyUrl(profile.slug)]))
        .catch(() => {});
    }

    // Company integrity, after the save: a hold pauses the company's open jobs
    // before this returns (they mustn't stay live under a look-alike name),
    // then the cases it opened and the hold notice; and a pending request to
    // join another company is moot now.
    if (integrity?.held) {
      const { applyHoldEffects } = await import('./company-integrity.service');
      await applyHoldEffects(profile.id).catch((err) =>
        logger.error('Held company jobs not paused (the nightly sweep retries)', {
          companyId: profile.id,
          err: err instanceof Error ? err.message : err,
        })
      );
    }
    if (integrity) {
      void integrity.afterSave(profile.id, profile.companyName).catch(() => {});
    }
    if (!existing) {
      import('./company-join-request.service')
        .then(({ cancelPendingForRequester }) => cancelPendingForRequester(userId))
        .catch(() => {});
    }

    if (badgeRemoval) {
      try {
        const { verificationService } = await import('./verification.service');
        await verificationService.revokeCompanyVerification(companyOwnerId, null, badgeRemoval, {
          badgeAlreadyRemoved: true,
        });
      } catch (err) {
        logger.warn('Verified company identity changed; approvals not revoked', {
          userId,
          err: err instanceof Error ? err.message : err,
        });
      }
    }

    // Publish the Kafka event for analytics/webhooks. Only the company event:
    // PROFILE_UPDATED is the candidate one — publishing it here sent employer
    // edits to webhook subscribers as `candidate.profile_updated`.
    publishEvent(KafkaTopics.COMPANY_PROFILE_UPDATED, userId, {
      userId,
      profileId: profile.id,
    }).catch(() => {});

    // An unclaimed company the external jobs engine created with the same
    // domain or name is flagged to the super-admin (never claimed here).
    if (data.companyName !== undefined || data.website !== undefined) {
      import('../ingest/companies/registration-match')
        .then(({ flagRegistrationMatch }) =>
          flagRegistrationMatch({
            userId: companyOwnerId,
            companyId: profile.id,
            companyName: profile.companyName,
            website: profile.website,
          })
        )
        .catch(() => {});
    }

    // Trigger geocoding if address fields changed
    const geoAddress = [data.city, data.state, data.country, data.headquarters]
      .filter(Boolean)
      .join(', ');
    if (geoAddress) {
      import('../jobs/geocoding.queue')
        .then(({ addGeocodingJob }) =>
          addGeocodingJob({ entityType: 'company', entityId: profile.id, address: geoAddress })
        )
        .catch(() => {});
    }

    // Notify followers when high-signal fields change. Throttled to
    // once per 24h per company in the service layer so fast-iterating
    // employers don't spam followers. Only triggers on fields that
    // followers care about — text-tweaks like description don't fire.
    const HIGH_SIGNAL_FIELDS = [
      'awardsRecognitions',
      'leadershipTeam',
      'employeeTestimonials',
      'officePhotos',
      'companyVideoUrl',
      'fundingStage',
      'investors',
      'productsServices',
      'isVerified',
    ] as const;
    const changedFields = HIGH_SIGNAL_FIELDS.filter((k) => k in (data as Record<string, unknown>));
    if (changedFields.length > 0) {
      const summary = (() => {
        if (changedFields.includes('isVerified') && (data as { isVerified?: boolean }).isVerified) {
          return `${profile.companyName} just got GST-verified.`;
        }
        if (changedFields.includes('awardsRecognitions')) {
          return `${profile.companyName} just added new awards & recognition.`;
        }
        if (changedFields.includes('leadershipTeam')) {
          return `${profile.companyName} updated their leadership team.`;
        }
        if (changedFields.includes('officePhotos') || changedFields.includes('companyVideoUrl')) {
          return `${profile.companyName} added new photos / video to their profile.`;
        }
        if (changedFields.includes('fundingStage') || changedFields.includes('investors')) {
          return `${profile.companyName} updated their funding details.`;
        }
        return `${profile.companyName} updated their profile.`;
      })();
      import('./company-follow.service')
        .then(({ notifyFollowersOfCompanyUpdate }) =>
          notifyFollowersOfCompanyUpdate(profile.id, summary)
        )
        .catch((err) => logger.warn('notifyFollowersOfCompanyUpdate failed', err));
    }

    return profile;
  }

  /**
   * Get dashboard analytics for employer
   */
  async getDashboardAnalytics(userId: string) {
    const companyProfile = await findAccessibleCompany(userId, { id: true, userId: true });
    if (!companyProfile) throw new AppError('Company profile not found', 404);

    const [
      totalJobs,
      activeJobs,
      totalApplications,
      recentApplications,
      statusCounts,
      savedCandidatesCount,
      savedSearchesCount,
      profileViewsCount,
      company,
    ] = await prisma.$transaction([
      prisma.jobPost.count({ where: { companyId: companyProfile.id } }),
      prisma.jobPost.count({ where: { companyId: companyProfile.id, status: 'OPEN' } }),
      prisma.jobApplication.count({ where: { job: { companyId: companyProfile.id } } }),
      prisma.jobApplication.findMany({
        where: { job: { companyId: companyProfile.id } },
        include: {
          candidate: {
            include: { user: { select: { firstName: true, lastName: true, email: true } } },
          },
          job: { select: { title: true } },
        },
        take: 10,
        orderBy: { appliedAt: 'desc' },
      }),
      prisma.jobApplication.groupBy({
        by: ['status'],
        where: { job: { companyId: companyProfile.id } },
        orderBy: { status: 'asc' },
        _count: true,
      }),
      prisma.savedCandidate.count({ where: { employerId: userId } }),
      prisma.savedSearch.count({ where: { userId } }),
      // The company's page views are recorded under its owner's account
      prisma.profileView.count({
        where: { profileUserId: companyProfile.userId ?? userId },
      }),
      prisma.companyProfile.findUnique({
        where: { id: companyProfile.id },
        select: { isVerified: true, gstNumber: true },
      }),
    ]);

    // Calculate views from all jobs this week
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const [viewsThisWeek, jobPerformance] = await Promise.all([
      prisma.jobPost.aggregate({
        where: { companyId: companyProfile.id, updatedAt: { gte: weekAgo } },
        _sum: { views: true },
      }),
      this.dashboardJobPerformance(userId, companyProfile.id),
    ]);

    // The latest applicants' contacts only while the company may contact them:
    // their own application to a job still open, or an unlock (22 Nov 2026)
    const { withApplicantContactPaywall } = await import('./candidate-visibility');

    return {
      totalJobs,
      activeJobs,
      totalApplications,
      applicationsByStatus: Object.fromEntries(statusCounts.map((s) => [s.status, s._count])),
      recentApplications: await withApplicantContactPaywall(userId, recentApplications),
      viewsThisWeek: viewsThisWeek._sum.views || 0,
      savedCandidatesCount,
      savedSearchesCount,
      profileViewsCount,
      verification: {
        isVerified: company?.isVerified || false,
        gstNumber: company?.gstNumber || null,
      },
      jobPerformance,
    };
  }

  /**
   * The dashboard's Job Performance list and chart: the company's five jobs
   * with the most applications, its live ones first, then the best of those
   * that have been live (closed, expired, paused), each with its views,
   * shares and applications. None for a team member who may not see the
   * company's jobs (team permission `jobs.view`).
   */
  private async dashboardJobPerformance(userId: string, companyId: string) {
    if (!(await canWorkIn(userId, companyId, 'jobs.view'))) return [];
    const SHOWN = 5;
    const select = {
      id: true,
      title: true,
      views: true,
      _count: { select: { applications: true, shares: SHARED_COUNT } },
    } satisfies Prisma.JobPostSelect;
    const orderBy: Prisma.JobPostOrderByWithRelationInput[] = [
      { applications: { _count: 'desc' } },
      { views: 'desc' },
      { publishedAt: 'desc' },
      { id: 'asc' },
    ];
    const live = await prisma.jobPost.findMany({
      where: { companyId, status: JobStatus.OPEN },
      orderBy,
      take: SHOWN,
      select,
    });
    const rest =
      live.length < SHOWN
        ? await prisma.jobPost.findMany({
            // Been live once: a draft never put live has nothing to show
            where: { companyId, status: { not: JobStatus.OPEN }, publishedAt: { not: null } },
            orderBy,
            take: SHOWN - live.length,
            select,
          })
        : [];
    return [...live, ...rest].map((j) => ({
      jobId: j.id,
      jobTitle: j.title,
      views: j.views,
      shares: j._count.shares,
      applications: j._count.applications,
    }));
  }

  /**
   * Get Engagement Metrics (Time-to-Hire, Funnel, Conversion Rates)
   */
  async getEngagementMetrics(userId: string) {
    const companyProfile = await findAccessibleCompany(userId, { id: true });
    if (!companyProfile) throw new AppError('Company profile not found', 404);

    // Time-to-hire: avg days from appliedAt to hiredAt for HIRED applications
    const hiredApplications = await prisma.jobApplication.findMany({
      where: {
        job: { companyId: companyProfile.id },
        status: 'HIRED',
        hiredAt: { not: null },
      },
      select: { appliedAt: true, hiredAt: true },
    });

    const avgTimeToHireDays =
      hiredApplications.length > 0
        ? Math.round(
            hiredApplications.reduce((sum, app) => {
              return (
                sum + (app.hiredAt!.getTime() - app.appliedAt.getTime()) / (1000 * 60 * 60 * 24)
              );
            }, 0) / hiredApplications.length
          )
        : null;

    // Funnel counts by status
    const statusCounts = await prisma.jobApplication.groupBy({
      by: ['status'],
      where: { job: { companyId: companyProfile.id } },
      _count: true,
    });
    const statusMap: Record<string, number> = {};
    statusCounts.forEach((s) => {
      statusMap[s.status] = s._count;
    });
    const totalApps = Object.values(statusMap).reduce((a, b) => a + b, 0);

    const funnel = {
      applied: totalApps,
      viewed: statusMap['VIEWED'] || 0,
      shortlisted: statusMap['SHORTLISTED'] || 0,
      interviewScheduled: statusMap['INTERVIEW_SCHEDULED'] || 0,
      offered: statusMap['OFFERED'] || 0,
      hired: statusMap['HIRED'] || 0,
      rejected: statusMap['REJECTED'] || 0,
      withdrawn: statusMap['WITHDRAWN'] || 0,
    };

    // Conversion rates
    const pct = (num: number, den: number) =>
      den > 0 ? parseFloat(((num / den) * 100).toFixed(1)) : 0;
    const conversions = {
      appliedToViewed: pct(funnel.viewed, totalApps),
      viewedToShortlisted: pct(funnel.shortlisted, funnel.viewed || totalApps),
      shortlistedToInterview: pct(funnel.interviewScheduled, funnel.shortlisted),
      interviewToOffered: pct(funnel.offered, funnel.interviewScheduled || funnel.shortlisted),
      offeredToHired: pct(funnel.hired, funnel.offered),
      overallHireRate: pct(funnel.hired, totalApps),
    };

    // Hiring velocity: hires in last 6 months
    const sixMonthsAgo = new Date(Date.now() - 180 * 24 * 60 * 60 * 1000);
    const recentHires = await prisma.jobApplication.count({
      where: {
        job: { companyId: companyProfile.id },
        status: 'HIRED',
        hiredAt: { gte: sixMonthsAgo },
      },
    });
    const hiringVelocity = Math.round((recentHires / 6) * 10) / 10;

    return {
      avgTimeToHireDays,
      funnel,
      conversions,
      hiringVelocity,
      totalHires: hiredApplications.length,
    };
  }

  /**
   * Upload Company Logo
   */
  async uploadLogo(userId: string, file: Express.Multer.File) {
    // Fetch old logo URL for cleanup
    const existing = await findAccessibleCompany(userId, {
      id: true,
      userId: true,
      logo: true,
      slug: true,
    });
    if (!existing) {
      // Uploading would start a company: not for a team member (a suspended
      // one leaves the team first)
      const seat = await prisma.employerTeamMember.findFirst({
        where: {
          userId,
          status: { in: ['ACTIVE', 'SUSPENDED'] },
          company: { userId: { not: null } },
        },
        select: { id: true },
      });
      if (seat) {
        throw new AppError(
          "You're on a company's team, so your account can't create a company of its own.",
          409,
          'TEAM_MEMBER_COMPANY'
        );
      }
    }

    const uploadResult = await uploadImage(
      profileImageBufferOrPath(file),
      uploadOptions.companyLogo
    );

    // Delete old logo from Cloudinary
    if (existing?.logo) {
      const oldPublicId = extractPublicId(existing.logo);
      if (oldPublicId) deleteImage(oldPublicId).catch(() => {});
    }

    // Slug — only assigned on first-time create. The logo-upload upsert
    // creates the company row with the placeholder name "My Company" if
    // the user hasn't completed their profile yet; we still seed a slug
    // so any subsequent public-search index emit has a stable URL. The
    // slug is stable thereafter (rename in completeProfile won't replace it).
    let logoUploadSlug = existing?.slug ?? null;
    if (!logoUploadSlug) {
      const { buildCompanySlug } = await import('../lib/slugs');
      logoUploadSlug = await buildCompanySlug('My Company', {
        isTaken: async (candidate) => {
          // Taken by any other company, including an unclaimed one with no
          // owner: in SQL, NOT ("userId" = $1) is NULL for those, so a bare
          // NOT would offer their slug and the save would hit the unique index.
          const taken = await prisma.companyProfile.findFirst({
            where: { slug: candidate, OR: [{ userId: null }, { NOT: { userId } }] },
            select: { id: true },
          });
          return Boolean(taken);
        },
      });
    }

    const profile = existing
      ? await prisma.companyProfile.update({
          where: { id: existing.id },
          data: { logo: uploadResult.secure_url },
        })
      : await prisma.companyProfile.create({
          data: {
            userId,
            companyName: 'My Company',
            logo: uploadResult.secure_url,
            ...(logoUploadSlug ? { slug: logoUploadSlug } : {}),
          },
        });

    // Queue image variant generation (fire-and-forget)
    import('../jobs/image-processing.queue')
      .then(({ addImageJob }) =>
        addImageJob({
          entityType: 'company',
          entityId: profile.id,
          userId: profile.userId ?? userId,
          imageUrl: uploadResult.secure_url,
          field: 'logo',
        })
      )
      .catch(() => {});

    return profile;
  }

  /**
   * Remove Company Logo
   */
  async removeLogo(userId: string) {
    // Fetch current logo URL for cleanup
    const existing = await findAccessibleCompany(userId, { id: true, logo: true });
    if (!existing) throw new AppError('Company profile not found', 404);

    await prisma.companyProfile.update({
      where: { id: existing.id },
      data: { logo: null },
    });

    // Delete from Cloudinary
    if (existing?.logo) {
      const publicId = extractPublicId(existing.logo);
      if (publicId) deleteImage(publicId).catch(() => {});
    }
  }

  /**
   * Upload Cover Image
   */
  async uploadCoverImage(userId: string, file: Express.Multer.File) {
    const company = await findAccessibleCompany(userId, { id: true, coverImage: true });
    if (!company) throw new AppError('Company profile not found', 404);

    // Delete old cover image from Cloudinary if exists
    if (company.coverImage) {
      const oldPublicId = extractPublicId(company.coverImage);
      if (oldPublicId) deleteImage(oldPublicId).catch(() => {});
    }

    // Upload new cover image
    const uploadResult = await uploadImage(
      profileImageBufferOrPath(file),
      uploadOptions.companyCover
    );

    // Update database
    await prisma.companyProfile.update({
      where: { id: company.id },
      data: { coverImage: uploadResult.secure_url },
    });

    return uploadResult.secure_url;
  }

  /**
   * Remove Cover Image
   */
  async removeCoverImage(userId: string) {
    const company = await findAccessibleCompany(userId, { id: true, coverImage: true });
    if (!company) throw new AppError('Company profile not found', 404);

    if (company.coverImage) {
      const publicId = extractPublicId(company.coverImage);
      if (publicId) deleteImage(publicId).catch(() => {});
    }

    await prisma.companyProfile.update({
      where: { id: company.id },
      data: { coverImage: null },
    });
  }

  /**
   * Get company profile completeness percentage
   */
  async getProfileCompleteness(userId: string) {
    const profile = await prisma.companyProfile.findFirst({
      where: companyAccessWhere(userId),
      select: {
        accountType: true,
        companyName: true,
        companyType: true,
        tagline: true,
        logo: true,
        coverImage: true,
        industry: true,
        companySize: true,
        description: true,
        whyWorkForUs: true,
        website: true,
        foundedYear: true,
        gstNumber: true,
        cinNumber: true,
        llpinNumber: true,
        benefits: true,
        structuredPerks: true,
        benefitItems: true,
        techStack: true,
        productsServices: true,
        specialties: true,
        companyCulture: true,
        missionStatement: true,
        coreValues: true,
        socialLinks: true,
        contactEmail: true,
        contactPhone: true,
        contactPersonName: true,
        headquarters: true,
        locations: true,
        addressLine1: true,
        city: true,
        state: true,
        pincode: true,
        leadershipTeam: true,
        employeeTestimonials: true,
        officePhotos: true,
        interviewProcess: true,
        awardsRecognitions: true,
        companyVideoUrl: true,
        careersPageUrl: true,
        diversityStatement: true,
      },
    });
    if (!profile) return { percentage: 0, completed: [], missing: ['Create your company profile'] };

    const isIndividual = profile.accountType === 'INDIVIDUAL';

    const checks: Array<{ field: string; weight: number; check: boolean }> = [
      {
        field: 'Company Basics',
        weight: 15,
        check: isIndividual
          ? !!(profile.companyName && profile.industry)
          : !!(
              profile.companyName &&
              profile.industry &&
              profile.companyType &&
              profile.companySize
            ),
      },
      {
        field: 'Company Description',
        weight: 12,
        check: !!(profile.description && profile.description.length >= 50),
      },
      { field: 'Logo & Branding', weight: 8, check: !!profile.logo },
      { field: 'Website & Links', weight: 8, check: !!profile.website },
      {
        field: 'Contact Info',
        weight: 10,
        check: isIndividual
          ? !!(profile.contactEmail && profile.contactPhone)
          : !!(profile.contactEmail && profile.contactPhone && profile.contactPersonName),
      },
      {
        field: 'Office Location',
        weight: 8,
        check: !!(profile.headquarters || (profile.addressLine1 && profile.city && profile.state)),
      },
      {
        field: 'Why Work For Us',
        weight: isIndividual ? 0 : 8,
        check: !!(profile.whyWorkForUs && profile.whyWorkForUs.length >= 30),
      },
      {
        field: 'Benefits & Perks',
        weight: isIndividual ? 0 : 7,
        // The catalogue list once it has one, else the old chips and perks
        check: companyBenefitItems(profile).length > 0,
      },
      {
        field: 'Culture & Values',
        weight: isIndividual ? 0 : 6,
        check: !!(
          profile.companyCulture ||
          profile.missionStatement ||
          profile.coreValues.length > 0
        ),
      },
      {
        field: 'Social Profiles',
        weight: 5,
        check: !!(
          profile.socialLinks &&
          Object.values(profile.socialLinks as Record<string, string>).some((v) => !!v)
        ),
      },
      {
        field: 'Tech Stack / Products',
        weight: 4,
        check: !!(profile.techStack.length > 0 || profile.productsServices.length > 0),
      },
      {
        // LLPIN counts too — LLPs carry an LLPIN INSTEAD of a CIN, so
        // without it an LLP could never earn this completeness credit.
        // TAN is deliberately excluded: it's a tax-deduction id, not a
        // registration number.
        field: 'Registration (GST/CIN/LLPIN)',
        weight: isIndividual ? 0 : 3,
        check: !!(profile.gstNumber || profile.cinNumber || profile.llpinNumber),
      },
      {
        field: 'Team & Testimonials',
        weight: isIndividual ? 0 : 3,
        check: !!(
          (profile.leadershipTeam as any[])?.length > 0 ||
          (profile.employeeTestimonials as any[])?.length > 0
        ),
      },
      {
        field: 'Media & Photos',
        weight: 3,
        check: !!(
          profile.coverImage ||
          (profile.officePhotos as any[])?.length > 0 ||
          profile.companyVideoUrl
        ),
      },
    ];

    // Filter out zero-weight checks (not applicable for this account type)
    const applicableChecks = checks.filter((c) => c.weight > 0);
    // Normalize weights to sum to exactly 100 (floor + distribute remainder)
    const totalWeight = applicableChecks.reduce((acc, c) => acc + c.weight, 0);
    const normalizedChecks = applicableChecks.map((c) => ({
      ...c,
      weight: Math.floor((c.weight / totalWeight) * 100),
    }));
    // Distribute remainder to avoid sum < 100
    let remainder = 100 - normalizedChecks.reduce((acc, c) => acc + c.weight, 0);
    for (let i = 0; remainder > 0 && i < normalizedChecks.length; i++) {
      normalizedChecks[i].weight++;
      remainder--;
    }

    const completed = normalizedChecks.filter((c) => c.check).map((c) => c.field);
    const missing = normalizedChecks.filter((c) => !c.check).map((c) => c.field);
    const percentage = normalizedChecks.reduce((acc, c) => acc + (c.check ? c.weight : 0), 0);

    return { percentage, completed, missing };
  }
}

// Helper (Shared with Candidate Service, ideally moved to utils)
const profileImageBufferOrPath = (file: Express.Multer.File): string | Buffer => {
  return file.buffer;
};

export const employerService = new EmployerService();
