/**
 * CV unlock — employer reveals contact details for a single candidate.
 *
 * One unlock = 1 CV_UNLOCK quota consumed (atomic via entitlement service).
 * Idempotent per COMPANY: once anyone working in the company (its owner or a
 * team member) unlocked a candidate, everyone there sees the contacts and
 * no further unit is spent. The ledger row keeps who unlocked it.
 *
 * Backed by `ResourceLedger.refType='CV_UNLOCK', refId=candidateId` so we
 * can detect prior unlocks and short-circuit.
 */
import { prisma } from '../config/prisma';
import { ResourceLedgerReason, type Prisma } from '@prisma/client';
import {
  consumeResource,
  getActiveEntitlementsForUser,
  resolveBillingUserId,
} from './entitlement.service';
import {
  companyAccessWhere,
  getEmployerContext,
  hasTeamPermission,
} from './employer-context.service';
import { AppError, NotFoundError, BadRequestError } from '../exceptions';
import logger from '../config/logger';
import { openOwnApplicationWhere } from './application-origin';

export interface UnlockContactArgs {
  employerUserId: string;
  candidateId: string; // CandidateProfile.userId (the candidate's User.id)
  /** The caller's role: staff (ADMIN, SUPER_ADMIN) may unlock anyone */
  requesterRole?: string;
  ipAddress?: string;
  userAgent?: string;
}

/**
 * CV unlocks the company already paid for: spent by this person, or by
 * anyone from the company's credit pool (the owner's entitlements: team
 * members draw on them, and they move with the company on a handover).
 */
async function companyUnlockWhere(
  employerUserId: string
): Promise<Prisma.ResourceLedgerWhereInput> {
  const billingUserId = await resolveBillingUserId(employerUserId);
  return {
    refType: 'CV_UNLOCK',
    reason: ResourceLedgerReason.CONSUME,
    OR: [
      { userId: employerUserId },
      { entitlementResource: { entitlement: { userId: billingUserId } } },
    ],
  };
}

export interface UnlockResult {
  email: string;
  phone: string | null;
  alternateEmail: string | null;
  alternatePhone: string | null;
  /** True if this unlock was free (already unlocked previously). */
  cached: boolean;
}

export async function unlockContact(args: UnlockContactArgs): Promise<UnlockResult> {
  // Callers reach candidate pages by EITHER CandidateProfile.id or User.id
  // (the profile endpoint accepts both), so resolve both here too — and
  // normalise to the USER id for every ledger read/write below, or unlocks
  // recorded under one id form would never match visibility checks done
  // with the other.
  let candidate = await prisma.user.findFirst({
    where: { id: args.candidateId, role: 'CANDIDATE' },
    include: { candidateProfile: true },
  });
  if (!candidate) {
    const prof = await prisma.candidateProfile.findUnique({
      where: { id: args.candidateId },
      select: { userId: true },
    });
    if (prof) {
      candidate = await prisma.user.findFirst({
        where: { id: prof.userId, role: 'CANDIDATE' },
        include: { candidateProfile: true },
      });
    }
  }
  if (!candidate) throw new NotFoundError('Candidate not found');
  const candidateUserId = candidate.id;
  if (candidateUserId === args.employerUserId) {
    throw new BadRequestError('Cannot unlock your own contact');
  }

  // Never a candidate kept away from this employer (deactivated, suspended
  // or hiding from its company), unless they applied to one of its jobs
  // (candidate-visibility.ts; imported here, as it imports this file)
  if (args.requesterRole !== 'ADMIN' && args.requesterRole !== 'SUPER_ADMIN') {
    const { assertCandidateOpenTo } = await import('./candidate-visibility');
    await assertCandidateOpenTo(args.employerUserId, candidateUserId);
    // An anonymous candidate: the employer asks to connect instead, and the
    // unlock happens once they accept (anonymous-profile.service.ts). Staff
    // are never held back by it.
    const { assertIdentityOpen } = await import('./anonymous-profile.service');
    await assertIdentityOpen(args.employerUserId, candidateUserId);
  }

  // Idempotency: has this company already unlocked this candidate?
  const prior = await prisma.resourceLedger.findFirst({
    where: { ...(await companyUnlockWhere(args.employerUserId)), refId: candidateUserId },
  });
  if (prior) {
    logger.info('CV unlock cache hit — no quota consumed', {
      employerUserId: args.employerUserId,
      candidateId: candidateUserId,
    });
    return {
      email: candidate.email,
      phone: candidate.candidateProfile?.phone ?? candidate.mobileNumber ?? null,
      alternateEmail: candidate.candidateProfile?.alternateEmail ?? null,
      alternatePhone: candidate.candidateProfile?.alternatePhone ?? null,
      cached: true,
    };
  }

  // A candidate who applied themselves to one of this employer's jobs that is
  // still open handed over their contact by applying: no unlock is charged.
  // Since 22 Nov 2026 only while that job is open: once it closes, expires or
  // is paused, seeing the contact takes an unlock (which then stays). An
  // application the employer made from the CV database never counts.
  const appliedToOpenJob = await prisma.jobApplication.findFirst({
    where: {
      candidate: { userId: candidateUserId },
      ...openOwnApplicationWhere(companyAccessWhere(args.employerUserId)),
    },
    select: { id: true },
  });
  if (appliedToOpenJob) {
    logger.info('CV unlock skipped — candidate applied to an open job here (no quota consumed)', {
      employerUserId: args.employerUserId,
      candidateId: candidateUserId,
    });
    return {
      email: candidate.email,
      phone: candidate.candidateProfile?.phone ?? candidate.mobileNumber ?? null,
      alternateEmail: candidate.candidateProfile?.alternateEmail ?? null,
      alternatePhone: candidate.candidateProfile?.alternatePhone ?? null,
      cached: true,
    };
  }

  // CV Enterprise plan — `feature.cv_unlock_unlimited` bypasses the quota
  // ledger entirely (Enterprise has empty resources, so consumeResource
  // would throw 402). We still surface the contact details and rely on the
  // route-level audit log for the access trail.
  const snapshot = await getActiveEntitlementsForUser(args.employerUserId);
  const isUnlimited = Boolean(snapshot.features['feature.cv_unlock_unlimited']);

  if (!isUnlimited) {
    // Consume CV_UNLOCK quota — throws 402 PAYMENT_REQUIRED if no entitlement
    await consumeResource({
      userId: args.employerUserId,
      unit: 'CV_UNLOCK',
      amount: 1,
      refType: 'CV_UNLOCK',
      refId: candidateUserId,
      notes: `CV unlock for candidate ${candidateUserId}`,
      ipAddress: args.ipAddress,
      userAgent: args.userAgent,
    });

    logger.info('CV unlock — quota consumed', {
      employerUserId: args.employerUserId,
      candidateId: candidateUserId,
    });
  } else {
    logger.info('CV unlock — Enterprise unlimited (no quota consumed)', {
      employerUserId: args.employerUserId,
      candidateId: candidateUserId,
    });
  }

  // The company's webhooks: cv.unlocked, once per candidate (services/webhooks)
  if (args.requesterRole !== 'ADMIN' && args.requesterRole !== 'SUPER_ADMIN') {
    void import('./webhooks/emit')
      .then(({ emitCvUnlocked }) =>
        emitCvUnlocked({ employerUserId: args.employerUserId, candidateUserId })
      )
      .catch(() => {});
  }

  return {
    email: candidate.email,
    phone: candidate.candidateProfile?.phone ?? candidate.mobileNumber ?? null,
    alternateEmail: candidate.candidateProfile?.alternateEmail ?? null,
    alternatePhone: candidate.candidateProfile?.alternatePhone ?? null,
    cached: false,
  };
}

/** What adding a candidate to a job took: an unlock spent, and the contact it revealed. */
export interface PipelineUnlock {
  /** A CV unlock was spent */
  used: boolean;
  /** The contact, when this revealed it (null when the company already had it) */
  contact: UnlockResult | null;
}

/**
 * Adding a candidate from the CV database to a job (shortlist or select,
 * job.service) gives the company their contact, as the Unlock button does,
 * so it costs what an unlock costs (9 Nov 2026). Before, the application it
 * creates counted as the candidate applying, and the contact came free.
 *
 * Free when the company can already see the contact (unlocked, they applied
 * themselves to one of its jobs that is still open, Assisted Hiring delivered
 * them, or unlimited unlocks).
 * Otherwise one CV unlock is spent through unlockContact: the seat needs
 * "Unlock contacts" (403), and a plan without unlocks left gets 402
 * CV_UNLOCK_REQUIRED, before anything is created.
 */
export async function unlockForPipeline(args: {
  employerUserId: string;
  candidateUserId: string;
  ipAddress?: string;
  userAgent?: string;
}): Promise<PipelineUnlock> {
  // An anonymous candidate joins a job's pipeline only once they can be
  // seen: adding them would show who they are (anonymous-profile.service.ts)
  const { assertIdentityOpen } = await import('./anonymous-profile.service');
  await assertIdentityOpen(args.employerUserId, args.candidateUserId);
  if (await canViewContact(args.employerUserId, args.candidateUserId)) {
    return { used: false, contact: null };
  }

  // Spending the company's unlocks takes the permission the Unlock button needs
  const ctx = await getEmployerContext(args.employerUserId);
  if (ctx && !hasTeamPermission(ctx, 'candidates.unlock')) {
    throw new AppError(
      `Adding someone from the CV database to a job uses a CV unlock, and your role at ${ctx.companyName} doesn't include "Unlock contacts". Ask the company's owner or an admin.`,
      403,
      'TEAM_PERMISSION_DENIED'
    );
  }

  try {
    const contact = await unlockContact({
      employerUserId: args.employerUserId,
      candidateId: args.candidateUserId,
      requesterRole: 'EMPLOYER',
      ipAddress: args.ipAddress,
      userAgent: args.userAgent,
    });
    return { used: !contact.cached, contact };
  } catch (err) {
    if ((err as { statusCode?: number }).statusCode === 402) {
      throw new AppError(
        'Adding someone from the CV database to a job uses 1 CV unlock, and none are available on your plan. Buy CV unlocks to continue.',
        402,
        'CV_UNLOCK_REQUIRED'
      );
    }
    throw err;
  }
}

/**
 * Of these candidates, the ones the employer's company has from the CV
 * database: it spent a CV unlock on them, or Hire Adda's Assisted Hiring team
 * delivered them to it (the Assisted Hiring order paid for the shortlist).
 */
async function haveFromCvDatabase(
  employerUserId: string,
  candidateUserIds: string[]
): Promise<Set<string>> {
  const unlockWhere = await companyUnlockWhere(employerUserId);
  const [unlocked, delivered] = await Promise.all([
    prisma.resourceLedger.findMany({
      where: { ...unlockWhere, refId: { in: candidateUserIds } },
      select: { refId: true },
    }),
    prisma.assistedHiringMatchedProfile.findMany({
      where: {
        candidateUserId: { in: candidateUserIds },
        deliveredAt: { not: null },
        request: {
          OR: [
            { company: companyAccessWhere(employerUserId) },
            { companyId: null, employerId: employerUserId },
          ],
        },
      },
      select: { candidateUserId: true },
      distinct: ['candidateUserId'],
    }),
  ]);
  const have = new Set<string>();
  for (const r of unlocked) if (r.refId) have.add(r.refId);
  for (const d of delivered) if (d.candidateUserId) have.add(d.candidateUserId);
  return have;
}

/**
 * Whether the employer may open this candidate's resume as it is today, not
 * only the one they sent with an application (sent-resume.ts): its plan
 * unlocks every candidate, or it has them from the CV database. An
 * application alone shares the resume sent. Fails closed.
 */
export async function mayOpenCurrentCv(
  employerUserId: string,
  candidateUserId: string
): Promise<boolean> {
  try {
    const snapshot = await getActiveEntitlementsForUser(employerUserId);
    if (snapshot.features['feature.cv_unlock_unlimited']) return true;
  } catch {
    /* fall through to the per-candidate check */
  }
  try {
    return (await haveFromCvDatabase(employerUserId, [candidateUserId])).has(candidateUserId);
  } catch (err) {
    logger.warn('Current resume check failed — defaulting to the one sent', {
      employerUserId,
      err: err instanceof Error ? err.message : err,
    });
    return false;
  }
}

/**
 * Resolve which of `candidateUserIds` this employer may see contact
 * details (email/phone) for. Contact visibility is the product CV-unlock
 * paywall — a candidate's contacts are visible iff one of:
 *   1. the employer holds `feature.cv_unlock_unlimited` (CV Enterprise),
 *   2. the employer already spent a CV_UNLOCK on them (ledger row),
 *   3. the candidate applied themselves to one of the employer's jobs that
 *      is still open (applicants hand over their contacts by applying; since
 *      22 Nov 2026 only while that job is open, and never through an
 *      application the employer made from the CV database), or
 *   4. Hire Adda's Assisted Hiring team delivered them to the employer's
 *      company (the Assisted Hiring order paid for the shortlist).
 *
 * Returns `{ all: true }` for case 1 so bulk callers can skip per-id
 * checks. Failures degrade CLOSED (nothing visible) — leaking contacts
 * is a revenue bug, hiding them briefly is not.
 */
export async function getContactVisibilitySet(
  employerUserId: string,
  candidateUserIds: string[]
): Promise<{ all: boolean; visible: Set<string> }> {
  try {
    const snapshot = await getActiveEntitlementsForUser(employerUserId);
    if (snapshot.features['feature.cv_unlock_unlimited']) {
      return { all: true, visible: new Set(candidateUserIds) };
    }
  } catch {
    /* fall through to per-id checks */
  }

  const visible = new Set<string>();
  if (candidateUserIds.length === 0) return { all: false, visible };

  try {
    const [have, applicants] = await Promise.all([
      // 2 and 4. An unlock, or an Assisted Hiring delivery
      haveFromCvDatabase(employerUserId, candidateUserIds),
      // 3. Their own application to one of its jobs, while that job is open
      prisma.jobApplication.findMany({
        where: {
          candidate: { userId: { in: candidateUserIds } },
          ...openOwnApplicationWhere(companyAccessWhere(employerUserId)),
        },
        select: { candidate: { select: { userId: true } } },
        distinct: ['candidateId'],
      }),
    ]);
    for (const id of have) visible.add(id);
    for (const a of applicants) visible.add(a.candidate.userId);
  } catch (err) {
    logger.warn('Contact visibility lookup failed — defaulting to locked', {
      employerUserId,
      err: err instanceof Error ? err.message : err,
    });
  }
  return { all: false, visible };
}

/** Single-candidate convenience wrapper around getContactVisibilitySet. */
export async function canViewContact(
  employerUserId: string,
  candidateUserId: string
): Promise<boolean> {
  const { visible } = await getContactVisibilitySet(employerUserId, [candidateUserId]);
  return visible.has(candidateUserId);
}

/**
 * List candidates the employer's company has unlocked (anyone on its team).
 * Used for the "Unlocked candidates" view.
 */
export async function listUnlockedCandidatesForEmployer(
  employerUserId: string,
  args: { page?: number; limit?: number } = {}
): Promise<{ items: { candidateId: string; unlockedAt: Date }[]; total: number }> {
  const page = Math.max(1, args.page ?? 1);
  const limit = Math.min(100, Math.max(1, args.limit ?? 50));
  const unlockWhere = await companyUnlockWhere(employerUserId);
  const [rows, total] = await prisma.$transaction([
    prisma.resourceLedger.findMany({
      where: unlockWhere,
      orderBy: { createdAt: 'desc' },
      take: limit,
      skip: (page - 1) * limit,
      select: { refId: true, createdAt: true },
    }),
    prisma.resourceLedger.count({ where: unlockWhere }),
  ]);
  return {
    items: rows.map((r) => ({ candidateId: r.refId ?? '', unlockedAt: r.createdAt })),
    total,
  };
}
