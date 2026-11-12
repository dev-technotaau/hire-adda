import { Role, VerificationStatus, VerificationType } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { emailDomainOf, isDisposableDomain, isFreeMailDomain } from '../utils/email-domain';

/**
 * What a candidate's verifications show employers (10 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Verifying is free for every candidate. What an approval that stands (not
 * revoked since) shows employers, on its own:
 *  - an identity check: "ID verified", and the CV search's "ID-verified
 *    only" filter;
 *  - each employment check: the job, "Employment verified at …".
 *
 * The Verified badge is Candidate Premium's (CANDIDATE_BADGE_FEATURE). It
 * shows only with both the plan's feature AND an identity check that
 * stands: a candidate whose ID is verified gets it the moment they buy the
 * plan; one whose ID isn't gets it once the check is approved, and is told
 * so when they buy (promptIdCheckForBadge).
 */

/** The plan feature the Verified badge comes with (Candidate Premium). */
export const CANDIDATE_BADGE_FEATURE = 'feature.candidate_verified_badge';

/** A past job whose employment was verified, as employers see it. */
export interface VerifiedEmployment {
  companyName: string | null;
  designation: string | null;
  /** As the candidate gave them ("Jan 2022") */
  from: string | null;
  to: string | null;
  /**
   * The company's HR confirmed it through our link, from a company address
   * (not a personal or throwaway mailbox); else our team checked the
   * documents. A reviewer approved it either way.
   */
  confirmedByEmployer: boolean;
  verifiedAt: Date | null;
}

export interface CandidateTrust {
  idVerified: boolean;
  verifiedEmployments: VerifiedEmployment[];
}

/** Where a candidate's own identity check stands. */
export type IdCheckState = 'verified' | 'in_review' | 'changes_requested' | 'none';

const { APPROVED, PENDING, REQUESTED_CHANGES } = VerificationStatus;
const { IDENTITY, EMPLOYMENT } = VerificationType;

/** An approval that stands: approved, and not revoked since. */
const STANDING = { status: APPROVED, revokedAt: null };

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, 200) : null;

/** A request's `data` as an object (before Oct 2026 it could be a JSON string). */
function dataOf(raw: unknown): Record<string, unknown> {
  let value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return {};
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * The job an approved employment check proves. The company and role are the
 * candidate's own, else what our team wrote when they contacted its HR.
 * Never the HR contact, the notes or the documents.
 */
function employmentOf(raw: unknown, verifiedAt: Date | null): VerifiedEmployment {
  const data = dataOf(raw);
  const contact =
    data.employmentContact && typeof data.employmentContact === 'object'
      ? (data.employmentContact as Record<string, unknown>)
      : {};
  const replyDomain = emailDomainOf(text(contact.contactEmail));
  return {
    companyName: text(data.companyName) ?? text(contact.companyName),
    designation: text(data.designation) ?? text(contact.role),
    from: text(data.startDate),
    to: text(data.endDate),
    confirmedByEmployer:
      contact.responded === true &&
      contact.responseAction === 'confirm' &&
      Boolean(replyDomain) &&
      !isFreeMailDomain(replyDomain) &&
      !isDisposableDomain(replyDomain),
    verifiedAt,
  };
}

/** What each candidate's standing approvals show employers (absent: nothing). */
export async function candidateTrustFor(userIds: string[]): Promise<Map<string, CandidateTrust>> {
  const ids = [...new Set(userIds.filter(Boolean))];
  const out = new Map<string, CandidateTrust>();
  if (ids.length === 0) return out;
  const rows = await prisma.verificationRequest.findMany({
    where: {
      userId: { in: ids },
      ...STANDING,
      // An employment approval counts only when a reviewer gave it: before
      // 10 Nov 2026 a click on the former employer's link approved one on its
      // own, from an address the candidate supplied. A reviewer's shows as
      // `reviewedBy` (cleared if their account is deleted) or as the APPROVED
      // event every decision writes; the link's approvals have neither.
      OR: [
        { type: IDENTITY },
        {
          type: EMPLOYMENT,
          OR: [{ reviewedBy: { not: null } }, { events: { some: { type: 'APPROVED' } } }],
        },
      ],
      user: { role: Role.CANDIDATE },
    },
    select: { userId: true, type: true, data: true, reviewedAt: true },
    orderBy: { reviewedAt: 'desc' },
  });
  for (const row of rows) {
    const trust = out.get(row.userId) ?? { idVerified: false, verifiedEmployments: [] };
    if (row.type === IDENTITY) trust.idVerified = true;
    else trust.verifiedEmployments.push(employmentOf(row.data, row.reviewedAt));
    out.set(row.userId, trust);
  }
  return out;
}

/**
 * Every candidate whose identity check stands: the CV search's "ID-verified
 * only" filter, read from the requests at search time so no index field can
 * fall out of step with an approval or a revocation. (A terms filter holds
 * tens of thousands of ids; at that scale this becomes an index field.)
 */
export async function idVerifiedCandidateIds(): Promise<string[]> {
  const rows = await prisma.verificationRequest.findMany({
    where: { type: IDENTITY, ...STANDING, user: { role: Role.CANDIDATE } },
    select: { userId: true },
    distinct: ['userId'],
  });
  return rows.map((r) => r.userId);
}

/**
 * Who of these shows the Verified badge: Candidate Premium's feature AND an
 * identity check that stands (`trust` from candidateTrustFor).
 */
export async function verifiedBadgeHolders(
  trust: Map<string, CandidateTrust>
): Promise<Set<string>> {
  const idVerified = [...trust.entries()].filter(([, t]) => t.idVerified).map(([id]) => id);
  if (idVerified.length === 0) return new Set();
  const { getUsersWithFeature } = await import('./entitlement.service');
  return getUsersWithFeature(idVerified, CANDIDATE_BADGE_FEATURE);
}

/** Whether the candidate's plan comes with the Verified badge right now. */
export async function hasBadgeFeature(userId: string): Promise<boolean> {
  const { getActiveEntitlementsForUser } = await import('./entitlement.service');
  const snapshot = await getActiveEntitlementsForUser(userId);
  return Boolean(snapshot.features[CANDIDATE_BADGE_FEATURE]);
}

/** Where the candidate's own identity check stands. */
export async function idCheckStateOf(userId: string): Promise<IdCheckState> {
  const rows = await prisma.verificationRequest.findMany({
    where: {
      userId,
      type: IDENTITY,
      OR: [STANDING, { status: { in: [PENDING, REQUESTED_CHANGES] } }],
    },
    select: { status: true },
  });
  if (rows.some((r) => r.status === APPROVED)) return 'verified';
  if (rows.some((r) => r.status === PENDING)) return 'in_review';
  if (rows.some((r) => r.status === REQUESTED_CHANGES)) return 'changes_requested';
  return 'none';
}

/**
 * After a purchase: a plan with the Verified badge, bought by a candidate
 * whose ID isn't verified, shows no badge yet. Tell them what's missing (the
 * order page says so too). Best effort: never fails the purchase.
 */
export async function promptIdCheckForBadge(userId: string, planId: string): Promise<void> {
  try {
    const grantsBadge = await prisma.planFeature.count({
      where: { planId, key: CANDIDATE_BADGE_FEATURE, included: true },
    });
    if (grantsBadge === 0) return;
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
    if (user?.role !== Role.CANDIDATE) return;
    const state = await idCheckStateOf(userId);
    if (state === 'verified') return; // the badge showed at once
    const { notificationService } = await import('./notification.service');
    await notificationService.notifyBadgeNeedsIdCheck(userId, state);
  } catch (err) {
    logger.warn('Verified badge ID-check prompt not sent', {
      userId,
      err: err instanceof Error ? err.message : err,
    });
  }
}
