import { CompanyOrigin, JobOrigin, JobStatus, Role, TeamMemberStatus } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../exceptions';
import { withLock } from '../utils/distributed-lock';
import { reauthMethods, type ReauthMethod, type ReauthProof } from '../services/reauth.service';
import { chargeableSubscriptions, stopAutopay } from './billing';
import { closeHiring } from './hiring';
import { deletesOn, deletionLock, dueBefore } from './terms';

/**
 * Asking for an account to be deleted, and keeping it after all (23 Dec
 * 2026). Settings said "not available yet"; a request sent another way was
 * noted and never carried out, and "log in to cancel" cancelled nothing.
 */

/** The accounts that can delete themselves. Staff ask a super admin. */
const OWN_ACCOUNTS: Role[] = [Role.CANDIDATE, Role.EMPLOYER];

const busy = () =>
  new AppError(
    'This account’s deletion is being worked on right now. Please try again in a minute.',
    409,
    'ACCOUNT_DELETION_BUSY'
  );

/** What the Settings dialog says before they confirm, and after. */
export interface DeletionOverview {
  /** When they asked, or null */
  requestedAt: Date | null;
  /** When it is deleted: the date set, or the one asking now would set */
  deletesAt: Date;
  /** How they can confirm it's them */
  methods: ReauthMethod[];
  /** Why they can't ask yet, in words, or null */
  blocked: string | null;
  /** An employer: jobs that close, and teams whose seats end */
  openJobs: number;
  teams: string[];
  /**
   * A company page our jobs engine made, which they had claimed: it isn't
   * deleted, but goes back to unclaimed (purge.ts releaseEngineCompany)
   */
  companyPageStays: boolean;
  /** A plan renews by itself: that stops */
  autopay: boolean;
}

/** An owner with a team hands the company over first (team.service releaseSeatsForDeletedAccount). */
async function teamInTheWay(userId: string): Promise<string | null> {
  const owned = await prisma.companyProfile.findUnique({
    where: { userId },
    select: { id: true, companyName: true },
  });
  if (!owned) return null;
  const members = await prisma.employerTeamMember.count({
    where: {
      companyId: owned.id,
      status: { in: [TeamMemberStatus.ACTIVE, TeamMemberStatus.SUSPENDED] },
      userId: { not: userId },
    },
  });
  return members > 0
    ? `${owned.companyName} has team members. Hand the company over to one of them first (Team → Members), or remove them.`
    : null;
}

export async function deletionOverview(userId: string): Promise<DeletionOverview> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, deletionRequestedAt: true },
  });
  if (!user) throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  const employer = user.role === Role.EMPLOYER;
  const [methods, inTheWay, claimedPage, openJobs, seats, subscriptions] = await Promise.all([
    reauthMethods(userId),
    employer ? teamInTheWay(userId) : null,
    employer
      ? prisma.companyProfile.count({ where: { userId, origin: CompanyOrigin.EXTERNAL } })
      : 0,
    employer
      ? prisma.jobPost.count({
          where: {
            company: { userId },
            origin: JobOrigin.NATIVE,
            status: { in: [JobStatus.OPEN, JobStatus.PAUSED, JobStatus.PENDING_REVIEW] },
          },
        })
      : 0,
    employer
      ? prisma.employerTeamMember.findMany({
          where: {
            userId,
            status: { in: [TeamMemberStatus.ACTIVE, TeamMemberStatus.SUSPENDED] },
            company: { userId: { not: userId } },
          },
          select: { company: { select: { companyName: true } } },
        })
      : [],
    chargeableSubscriptions(userId),
  ]);
  return {
    requestedAt: user.deletionRequestedAt,
    deletesAt: deletesOn(user.deletionRequestedAt ?? new Date()),
    methods,
    blocked: OWN_ACCOUNTS.includes(user.role)
      ? inTheWay
      : 'This is a staff account. A super admin can remove it.',
    openJobs,
    teams: seats.map((s) => s.company.companyName),
    companyPageStays: claimedPage > 0,
    autopay: subscriptions.length > 0,
  };
}

/**
 * Ask for the account to be deleted. It takes the same proof as ending other
 * sessions (the password, a two-factor code, or a code by email): someone at
 * a computer left open can't do it.
 */
export async function requestAccountDeletion(
  userId: string,
  proof: ReauthProof,
  currentSessionId?: string
): Promise<{ deletesAt: Date }> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, deletionRequestedAt: true },
  });
  if (!user) throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  if (!OWN_ACCOUNTS.includes(user.role)) {
    throw new AppError(
      'This is a staff account. A super admin can remove it.',
      403,
      'STAFF_ACCOUNT'
    );
  }
  const { verifyReauth } = await import('../services/reauth.service');
  await verifyReauth(userId, proof, 'delete-account');

  const requestedAt = await withLock(deletionLock(userId), 60, async () => {
    // Asked already (another tab): the date stays as it was
    if (user.deletionRequestedAt) return user.deletionRequestedAt;
    if (user.role === Role.EMPLOYER) {
      // Their seats in other companies end; an owner with a team is refused
      const { releaseSeatsForDeletedAccount } = await import('../services/team.service');
      await releaseSeatsForDeletedAccount(userId);
    }
    const now = new Date();
    // The search sync's trigger takes a candidate out of the CV search now
    await prisma.user.update({ where: { id: userId }, data: { deletionRequestedAt: now } });
    return now;
  });
  if (!requestedAt) throw busy();

  // What fails here is tried again every hour (purge.ts settlePending)
  await settle(userId);

  const { sessionService } = await import('../services/session.service');
  const { revokeAllUserTokens } = await import('../services/token.service');
  await revokeAllUserTokens(userId);
  const ended = await sessionService.revokeAllSessions(userId);
  // This browser is signing out already; tell the others now
  void sessionService.announceEnded(
    { sessionIds: ended.filter((id) => id !== currentSessionId) },
    'revoked'
  );

  const deletesAt = deletesOn(requestedAt);
  void import('../services/notification.service')
    .then(({ notificationService }) =>
      notificationService.notifyAccountDeletionRequested(userId, deletesAt)
    )
    .catch(() => {});
  logger.info('Account deletion requested', { userId, deletesAt });
  return { deletesAt };
}

/** What stops the day they ask: charges, and an employer's hiring. Safe to run again. */
export async function settle(userId: string): Promise<{ failed: number }> {
  const [autopay, hiring] = await Promise.all([
    stopAutopay(userId).catch((err: unknown) => {
      logger.error('Autopay of an account being deleted could not be read', {
        userId,
        err: err instanceof Error ? err.message : err,
      });
      return { stopped: 0, failed: 1 };
    }),
    closeHiring(userId).catch((err: unknown) => {
      logger.error('The jobs of an account being deleted could not be read', {
        userId,
        err: err instanceof Error ? err.message : err,
      });
      return { closed: 0, failed: 1 };
    }),
  ]);
  return { failed: autopay.failed + hiring.failed };
}

/**
 * "Keep my account": the request is taken back. A candidate is in the CV
 * search again as their settings say. Jobs that closed, seats that ended and
 * autopay that stopped stay so: each has its own way back. Not once the day
 * has come: the purge may have deleted part of it already, and an account
 * without its files is not the one they want to keep.
 */
export async function keepAccount(userId: string): Promise<{ kept: boolean }> {
  const kept = await withLock(deletionLock(userId), 60, async () => {
    const res = await prisma.user.updateMany({
      where: { id: userId, deletionRequestedAt: { gt: dueBefore(new Date()) } },
      data: { deletionRequestedAt: null },
    });
    if (res.count > 0) return { kept: true };
    const late = await prisma.user.count({
      where: { id: userId, deletionRequestedAt: { not: null } },
    });
    if (late) {
      throw new AppError(
        'The time to keep this account has passed: it is being deleted now. You can sign up again with the same email address.',
        409,
        'ACCOUNT_DELETION_STARTED'
      );
    }
    return { kept: false };
  });
  if (!kept) throw busy();
  if (kept.kept) {
    logger.info('Account kept: its deletion request was taken back', { userId });
    void import('../services/notification.service')
      .then(({ notificationService }) => notificationService.notifyAccountKept(userId))
      .catch(() => {});
  }
  return kept;
}
