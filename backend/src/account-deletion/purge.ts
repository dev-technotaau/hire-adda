import { CompanyClaimStatus, CompanyOrigin, JobOrigin, Role } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../exceptions';
import { withLock } from '../utils/distributed-lock';
import { keepInvoiceBuyers, stopAutopay } from './billing';
import { deleteAccountFiles } from './files';
import { forgetCopies } from './forget';
import { handOverToCompanies } from './handover';
import { deleteOldRecords, keepRegistrationRecord } from './records';
import { settle } from './request';
import { deletesOn, deletionLock, dueBefore } from './terms';

/**
 * Deleting an account for good (23 Dec 2026): what the hourly purge does when
 * a request's time is up, and what staff do from the Admin Portal
 * (admin.service deleteUser). One order for both, so nothing is left behind
 * by either:
 *
 *  1. an employer's seats and an owner's team (an owner with members is
 *     refused: the company is handed over first);
 *  2. autopay at Razorpay, or it would charge someone with no account;
 *  3. every stored file;
 *  4. the sealed registration record the law asks for (records.ts);
 *  5. the copies of their details elsewhere (forget.ts), and what they made
 *     for a company someone else owns goes to its owner (handover.ts);
 *  6. the account, and with it everything linked to it. Orders, payments,
 *     invoices and the ledger stay, with no account named (an invoice first
 *     notes who it was made out to: billing.ts keepInvoiceBuyers);
 *  7. the audit trail's entries, pseudonymised (audit/retention.ts).
 *
 * Any step that fails stops it before the account goes, and the next run
 * starts again: each is safe to repeat.
 */

/** The company page our jobs engine made, which its owner had claimed: back to unclaimed. */
async function releaseEngineCompany(userId: string): Promise<void> {
  const company = await prisma.companyProfile.findUnique({
    where: { userId },
    select: { id: true, origin: true },
  });
  if (company?.origin !== CompanyOrigin.EXTERNAL) return;
  // Its jobs from other sites and what people wrote about it aren't the
  // owner's: they stay. The owner's own jobs, papers and details go.
  await prisma.$transaction([
    prisma.jobPost.deleteMany({ where: { companyId: company.id, origin: JobOrigin.NATIVE } }),
    prisma.companyClaim.deleteMany({ where: { companyId: company.id, userId } }),
    prisma.employerTeamMember.deleteMany({ where: { companyId: company.id } }),
    prisma.companyJoinRequest.deleteMany({ where: { companyId: company.id } }),
    prisma.apiKey.deleteMany({ where: { companyId: company.id } }),
    prisma.webhookEndpoint.deleteMany({ where: { companyId: company.id } }),
    prisma.companyProfile.update({
      where: { id: company.id },
      data: {
        userId: null,
        claimStatus: CompanyClaimStatus.UNCLAIMED,
        isVerified: false,
        verifiedAt: null,
        reverifyRemindedAt: null,
        gstNumber: null,
        cinNumber: null,
        panNumber: null,
        llpinNumber: null,
        tanNumber: null,
        contactEmail: null,
        contactPhone: null,
        contactPersonName: null,
        contactPersonDesignation: null,
        addressLine1: null,
        addressLine2: null,
        pincode: null,
        latitude: null,
        longitude: null,
        defaultBillingAddressId: null,
        onboardingCompletedAt: null,
        onboardingSkippedAt: null,
      },
    }),
  ]);
  logger.info('A claimed company page is unclaimed again: its owner’s account was deleted', {
    companyId: company.id,
  });
}

/**
 * Delete one account and everything it should take with it. The caller holds
 * the right to: the purge for a request that is due, or staff.
 */
export async function deleteAccount(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      isEmailVerified: true,
      role: true,
      mobileNumber: true,
      isMobileVerified: true,
      whatsappNumber: true,
      isWhatsappVerified: true,
    },
  });
  if (!user) throw new AppError('User not found', 404);

  // An employer's team seats end first; an owner with a team is refused
  // (move the company to a member: Super Admin → Teams). The company's
  // Assisted Hiring requests they bought stay with the company.
  let afterDelete: (() => Promise<void>) | null = null;
  if (user.role === Role.EMPLOYER) {
    const { releaseSeatsForDeletedAccount } = await import('../services/team.service');
    await releaseSeatsForDeletedAccount(userId);
    const { prepareAccountDeletion } = await import('../services/assisted-hiring.service');
    afterDelete = await prepareAccountDeletion(userId);
  }

  const autopay = await stopAutopay(userId, { now: true });
  if (autopay.failed > 0) {
    throw new AppError(
      "This account's autopay couldn't be stopped at Razorpay, so the account was not deleted. Try again in a few minutes.",
      503,
      'AUTOPAY_NOT_STOPPED'
    );
  }

  // Its files next: the rows that name them go with the account, and would
  // leave them stored for good
  await deleteAccountFiles(user);
  await keepRegistrationRecord(userId, new Date());
  await keepInvoiceBuyers(userId);
  await forgetCopies(user);

  // Signed out everywhere first, so open tabs are told before the account goes
  const { sessionService } = await import('../services/session.service');
  await sessionService.endAllForAccount(userId, 'account_deleted');
  await releaseEngineCompany(userId);
  // A seat names who sent its invitation, and refuses that account's deletion:
  // the seats of a company that goes with its owner go first
  await prisma.employerTeamMember.deleteMany({ where: { company: { userId } } });
  await handOverToCompanies(userId);
  // Their jobs, then their company, then the account: a statement each. In
  // one, Postgres refuses a row that names the account twice (a job's review
  // sent and decided by the same person) once the job it names is gone
  await prisma.jobPost.deleteMany({ where: { company: { userId } } });
  await prisma.companyProfile.deleteMany({ where: { userId } });
  await prisma.user.delete({ where: { id: userId } });

  // DPDP: the account's audit entries stay, its personal data in them is
  // pseudonymised (audit/retention.ts); the daily sweep catches a miss
  void import('../audit/retention')
    .then(({ pseudonymiseAccount }) =>
      pseudonymiseAccount(userId, {
        email: user.email,
        phone: user.mobileNumber ?? user.whatsappNumber,
      })
    )
    .catch((err: unknown) =>
      logger.warn('Audit pseudonymisation after account deletion failed', {
        userId,
        err: err instanceof Error ? err.message : err,
      })
    );
  if (afterDelete) {
    await afterDelete().catch((err: unknown) =>
      logger.warn('Assisted hiring CV cleanup after account deletion failed', {
        userId,
        err: err instanceof Error ? err.message : err,
      })
    );
  }
}

/** The person hears it is done, at the address the account had. */
async function sayGoodbye(to: string, firstName: string | null): Promise<void> {
  const [{ emailQueue }, { accountDeleted }] = await Promise.all([
    import('../jobs/email.queue'),
    import('../templates/email/auth'),
  ]);
  const email = accountDeleted(firstName);
  await emailQueue.add('send-email', {
    to,
    subject: email.subject,
    html: email.html,
    text: email.text,
  });
}

/** An account past its date by this much means the purge keeps failing: super admins are told. */
const OVERDUE_MS = 12 * 60 * 60 * 1000;

async function tellStuck(count: number): Promise<void> {
  const { notificationService } = await import('../services/notification.service');
  const admins = await prisma.user.findMany({
    where: { role: Role.SUPER_ADMIN, isActive: true, isSuspended: false },
    select: { id: true },
  });
  for (const admin of admins) {
    await notificationService
      .send({
        userId: admin.id,
        title: 'Account deletions are stuck',
        message: `${count} account${count === 1 ? '' : 's'} should have been deleted by now and couldn’t be. The site promises it within 30 days. The server log says why (“Account not deleted”).`,
        type: 'ERROR',
        category: 'admin',
        link: '/super-admin/users',
        channels: ['in_app', 'email', 'fcm', 'web_push'],
        isEssential: true,
      })
      .catch(() => {});
  }
}

/**
 * Accounts deleted in one run at most: far more than ever ask in an hour, and
 * a brake if a fault ever marks accounts by the hundred. What is left over is
 * late half a day later, and super admins hear of it.
 */
export const MOST_PER_RUN = 20;

/** Every hour: finish what a request started, delete the accounts whose time is up. */
export async function purgeDeletedAccounts(
  now: Date = new Date()
): Promise<{ deleted: number; failed: number; waiting: number; recordsDeleted: number }> {
  const asked = await prisma.user.findMany({
    where: {
      deletionRequestedAt: { not: null },
      // Never a staff account, whoever asked
      role: { in: [Role.CANDIDATE, Role.EMPLOYER] },
    },
    select: {
      id: true,
      email: true,
      isEmailVerified: true,
      firstName: true,
      deletionRequestedAt: true,
    },
    orderBy: { deletionRequestedAt: 'asc' },
    take: 500,
  });
  const cutoff = dueBefore(now);
  const due = asked.filter((u) => u.deletionRequestedAt! <= cutoff);
  // Charges or jobs that couldn't be stopped when they asked. Not of someone
  // who has kept the account since this list was read
  for (const user of asked) {
    if (user.deletionRequestedAt! <= cutoff) continue;
    await withLock(deletionLock(user.id), 120, async () => {
      const still = await prisma.user.count({
        where: { id: user.id, deletionRequestedAt: { not: null } },
      });
      if (still) await settle(user.id);
    }).catch(() => {});
  }

  const late = (asked: Date) => now.getTime() - deletesOn(asked).getTime() > OVERDUE_MS;
  let deleted = 0;
  let failed = 0;
  let overdue = due.slice(MOST_PER_RUN).filter((u) => late(u.deletionRequestedAt!)).length;
  for (const user of due.slice(0, MOST_PER_RUN)) {
    try {
      const done = await withLock(deletionLock(user.id), 600, async () => {
        // Kept a moment ago?
        const still = await prisma.user.count({
          where: { id: user.id, deletionRequestedAt: { lte: cutoff } },
        });
        if (!still) return false;
        await deleteAccount(user.id);
        return true;
      });
      if (!done) continue;
      deleted++;
      const { recordSystemChanges } = await import('../audit/system-changes');
      await recordSystemChanges(
        'ACCOUNT_DELETED_ON_REQUEST',
        'User',
        [{ entityId: user.id, subjectId: user.id, changes: null }],
        'Its owner asked, and the time to keep it ran out'
      );
      // Never to an address nobody confirmed: it could be a stranger's
      if (user.isEmailVerified) await sayGoodbye(user.email, user.firstName).catch(() => {});
    } catch (err) {
      failed++;
      if (late(user.deletionRequestedAt!)) overdue++;
      logger.error('Account not deleted; tried again within the hour', {
        userId: user.id,
        err: err instanceof Error ? err.message : err,
      });
    }
  }
  // Twice a day while any is stuck, not every hour
  if (overdue > 0 && now.getUTCHours() % 12 === 4) await tellStuck(overdue);

  const recordsDeleted = await deleteOldRecords(now);
  if (deleted || failed || recordsDeleted) {
    logger.info('Account deletions', { deleted, failed, waiting: asked.length, recordsDeleted });
  }
  return { deleted, failed, waiting: asked.length - due.length, recordsDeleted };
}
