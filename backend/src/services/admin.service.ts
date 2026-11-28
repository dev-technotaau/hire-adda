import { prisma } from '../config/prisma';
import { checkSeal, sealAuditEntry } from './audit-seal';
import type { NotificationType, Prisma } from '@prisma/client';
import { Role, JobOrigin, JobStatus, VerificationStatus } from '@prisma/client';
import { candidateProfileUpdate } from './candidate-profile-update';
import type { VerifiedEmployment } from './candidate-trust';
import { AppError } from '../middleware/error';
import { ACTION_NAME, ENTITY_NAME } from '../audit/registry';
import { SENSITIVE_ACTIONS } from '../audit/query';
import {} from '../kafka/producer';
import { publishEvent } from '../kafka/producer';
import { KafkaTopics } from '../kafka/topics';
import { sessionService } from './session.service';
import logger from '../config/logger';
import { JobCloseReason, statusChangePatch } from '../utils/job-publish';
import { listOrderBy, type ListSort } from '../utils/list-sort';
import { SHARED_COUNT } from './job-share.service';
import { canonicalizeForSave } from './suggestions/catalog';

/** The longest reason kept for taking a live job down (JobPost.closedNote). */
const TAKEDOWN_REASON_MAX = 1000;

/**
 * Take a job out of Cloud Talent (a no-op when Talent is off), in the
 * background like every other optional service: it never holds up or fails
 * the admin action.
 */
function removeFromTalent(jobId: string): void {
  import('./talent-matching.service')
    .then(({ talentMatchingService }) => talentMatchingService.deleteJobFromTalent(jobId))
    .catch(() => {});
}

/**
 * Short names the super-admin company-edit API accepts for CompanyProfile
 * columns (see updateCompanyProfileSchema). Mapped in updateCompanyProfile.
 */
const COMPANY_FIELD_ALIASES: Record<string, string> = {
  careersPage: 'careersPageUrl',
  blog: 'blogUrl',
  companyVideo: 'companyVideoUrl',
  mission: 'missionStatement',
  vision: 'visionStatement',
  technologies: 'techStack',
  additionalLocations: 'locations',
};

/** Super-admin company-edit aliases for keys inside the `socialLinks` JSON. */
const SOCIAL_LINK_ALIASES: Record<string, string> = {
  linkedinUrl: 'linkedin',
  twitterUrl: 'twitter',
  facebookUrl: 'facebook',
  instagramUrl: 'instagram',
  youtubeUrl: 'youtube',
  glassdoorUrl: 'glassdoor',
};

export class AdminService {
  /**
   * Get High-Level Dashboard Stats
   */
  async getDashboardStats() {
    const [
      totalCandidates,
      totalEmployers,
      totalJobs,
      activeJobs,
      totalApplications,
      pendingVerifications,
      externalJobs,
      externalActiveJobs,
    ] = await prisma.$transaction([
      prisma.user.count({ where: { role: Role.CANDIDATE } }),
      prisma.user.count({ where: { role: Role.EMPLOYER } }),
      // Employers' jobs; the external jobs engine's are counted apart.
      prisma.jobPost.count({ where: { origin: JobOrigin.NATIVE } }),
      prisma.jobPost.count({ where: { origin: JobOrigin.NATIVE, status: JobStatus.OPEN } }),
      prisma.jobApplication.count(),
      prisma.verificationRequest.count({ where: { status: VerificationStatus.PENDING } }),
      prisma.jobPost.count({ where: { origin: JobOrigin.EXTERNAL } }),
      prisma.jobPost.count({ where: { origin: JobOrigin.EXTERNAL, status: JobStatus.OPEN } }),
    ]);

    return {
      users: {
        candidates: totalCandidates,
        employers: totalEmployers,
        total: totalCandidates + totalEmployers, // excludes admins roughly
      },
      jobs: {
        total: totalJobs,
        active: activeJobs,
        closed: totalJobs - activeJobs, // simple approx
        external: { total: externalJobs, active: externalActiveJobs },
      },
      applications: {
        total: totalApplications,
      },
      verifications: {
        pending: pendingVerifications,
      },
    };
  }

  /**
   * Get Recent Activity
   */
  async getRecentActivity() {
    const [recentUsers, recentJobs, recentApplications] = await prisma.$transaction([
      prisma.user.findMany({
        take: 5,
        orderBy: { createdAt: 'desc' },
        select: { id: true, email: true, role: true, createdAt: true, firstName: true },
      }),
      // Employers' postings: the external jobs engine adds hundreds an hour.
      prisma.jobPost.findMany({
        where: { origin: JobOrigin.NATIVE },
        take: 5,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          title: true,
          company: { select: { companyName: true } },
          createdAt: true,
        },
      }),
      prisma.jobApplication.findMany({
        take: 5,
        orderBy: { appliedAt: 'desc' },
        select: {
          id: true,
          status: true,
          job: { select: { title: true } },
          candidate: { select: { user: { select: { email: true } } } },
        },
      }),
    ]);

    return {
      users: recentUsers,
      jobs: recentJobs,
      applications: recentApplications,
    };
  }

  /**
   * Get All Users (Admin)
   */
  async getUsers(
    role?: Role,
    page = 1,
    limit = 10,
    filters?: {
      search?: string;
      status?: 'active' | 'suspended' | 'inactive';
      profileCompleteness?: { min?: number; max?: number };
      lastActive?: 'week' | 'month' | 'quarter' | 'inactive';
      verified?: ('email' | 'mobile' | 'whatsapp')[];
      accountType?: 'COMPANY' | 'INDIVIDUAL';
      hiringType?: 'DIRECT' | 'CONSULTANCY';
    },
    /**
     * The subjects the CALLER is permitted to see, derived from their
     * `users.candidates.account.view` / `users.employers.account.view`
     * grants. This is what makes "grant candidates but not employers"
     * actually mean something in the list — without it, a candidates-only
     * admin sees every employer row.
     *
     * Omitted for super-admins, who see both.
     */
    allowedRoles?: Role[],
    sort?: ListSort
  ) {
    const skip = (page - 1) * limit;

    // Admin and super-admin accounts are never listed here — they are
    // managed exclusively from Manage Admins.
    const visibleRoles: Role[] = (allowedRoles ?? [Role.CANDIDATE, Role.EMPLOYER]).filter(
      (r) => r !== Role.ADMIN && r !== Role.SUPER_ADMIN
    );

    const where: any = { role: { in: visibleRoles } };

    // A `role` query param may only NARROW the permitted set. Previously
    // this assigned `where.role = role` unconditionally, which OVERWROTE
    // the exclusion above — so `?role=ADMIN` enumerated every admin account.
    if (role && visibleRoles.includes(role)) {
      where.role = role;
    }

    // Search by name or email
    if (filters?.search) {
      where.OR = [
        { email: { contains: filters.search, mode: 'insensitive' } },
        { firstName: { contains: filters.search, mode: 'insensitive' } },
        { lastName: { contains: filters.search, mode: 'insensitive' } },
      ];
    }

    // Status filter
    if (filters?.status === 'active') {
      where.isActive = true;
      where.isSuspended = false;
    } else if (filters?.status === 'suspended') {
      where.isSuspended = true;
    } else if (filters?.status === 'inactive') {
      where.isActive = false;
    }

    // Email/Mobile/WhatsApp verification filters
    if (filters?.verified?.includes('email')) where.isEmailVerified = true;
    if (filters?.verified?.includes('mobile')) where.isMobileVerified = true;
    if (filters?.verified?.includes('whatsapp')) where.isWhatsappVerified = true;

    // Last active filter
    if (filters?.lastActive) {
      const now = new Date();
      const cutoffDays =
        filters.lastActive === 'week'
          ? 7
          : filters.lastActive === 'month'
            ? 30
            : filters.lastActive === 'quarter'
              ? 90
              : 0;

      if (cutoffDays > 0) {
        where.lastActiveAt = { gte: new Date(now.getTime() - cutoffDays * 24 * 60 * 60 * 1000) };
      } else if (filters.lastActive === 'inactive') {
        // Avoid overwriting search's OR clause
        const inactiveCondition = [
          { lastActiveAt: null },
          { lastActiveAt: { lt: new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000) } },
        ];
        if (where.OR) {
          where.AND = [{ OR: where.OR }, { OR: inactiveCondition }];
          delete where.OR;
        } else {
          where.OR = inactiveCondition;
        }
      }
    }

    // Profile completeness filter (only for candidates)
    if (filters?.profileCompleteness && (role === Role.CANDIDATE || !role)) {
      const { min, max } = filters.profileCompleteness;
      const completenessWhere: any = {};
      if (min !== undefined) completenessWhere.gte = min;
      if (max !== undefined) completenessWhere.lte = max;
      where.candidateProfile = { profileCompleteness: completenessWhere };
    }

    // Employer account type / hiring type filters: their own company's, or
    // for someone on another company's team (who owns none), that company's
    // (13 Nov 2026: team members never matched)
    if (filters?.accountType || filters?.hiringType) {
      const companyWhere: any = {};
      if (filters.accountType) companyWhere.accountType = filters.accountType;
      if (filters.hiringType) companyWhere.hiringType = filters.hiringType;
      where.AND = [
        ...(where.AND ?? []),
        {
          OR: [
            { companyProfile: companyWhere },
            {
              companyProfile: { is: null },
              employerTeamSeats: { some: { status: 'ACTIVE', company: companyWhere } },
            },
          ],
        },
      ];
    }

    const [users, total] = await prisma.$transaction([
      prisma.user.findMany({
        where,
        select: {
          id: true,
          email: true,
          role: true,
          firstName: true,
          lastName: true,
          // The list showed initials only: the picture was never selected
          avatar: true,
          isActive: true,
          isSuspended: true,
          mfaEnabled: true,
          isEmailVerified: true,
          isMobileVerified: true,
          isWhatsappVerified: true,
          lastLoginAt: true,
          lastActiveAt: true,
          createdAt: true,
          candidateProfile: {
            select: { profileCompleteness: true, profileImage: true },
          },
          companyProfile: {
            // An employer's picture is the company logo
            select: {
              id: true,
              accountType: true,
              hiringType: true,
              companyName: true,
              logo: true,
              isVerified: true,
            },
          },
          // Someone on another company's team owns no company: theirs is the team's
          employerTeamSeats: {
            where: { status: 'ACTIVE' },
            orderBy: { joinedAt: 'desc' },
            take: 1,
            select: {
              company: {
                select: { companyName: true, accountType: true, hiringType: true, userId: true },
              },
            },
          },
        },
        skip,
        take: limit,
        orderBy: listOrderBy<Prisma.UserOrderByWithRelationInput>(
          sort,
          {
            name: (o) => [{ firstName: o }, { lastName: o }],
            email: (o) => ({ email: o }),
            role: (o) => ({ role: o }),
            // Active, then inactive, then suspended (and back)
            status: (o) => [{ isSuspended: o }, { isActive: o === 'asc' ? 'desc' : 'asc' }],
            verified: (o) => ({ isEmailVerified: o }),
            lastLoginAt: (o) => ({ lastLoginAt: { sort: o, nulls: 'last' } }),
            lastActiveAt: (o) => ({ lastActiveAt: { sort: o, nulls: 'last' } }),
            createdAt: (o) => ({ createdAt: o }),
          },
          { createdAt: 'desc' },
          (o) => ({ id: o })
        ),
      }),
      prisma.user.count({ where }),
    ]);

    // The team's company, for an employer who owns none (13 Nov 2026), so the
    // list shows what an invited recruiter's company is
    const items = users.map(({ employerTeamSeats, ...user }) => {
      const seat = employerTeamSeats[0]?.company;
      const teamCompany =
        !user.companyProfile && seat && seat.userId !== user.id
          ? {
              companyName: seat.companyName,
              accountType: seat.accountType,
              hiringType: seat.hiringType,
            }
          : null;
      return { ...user, teamCompany };
    });

    const totalPages = Math.ceil(total / limit) || 1;
    return { items, total, page, limit, totalPages, hasMore: page < totalPages };
  }

  /**
   * Delete User (Admin)
   */
  async deleteUser(userId: string, requestingAdminId: string) {
    if (userId === requestingAdminId) {
      throw new AppError('Cannot delete your own account', 400);
    }
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppError('User not found', 404);
    if (user.role === Role.SUPER_ADMIN) {
      throw new AppError('Cannot delete a super admin', 403);
    }
    // An employer's team seats end first; an owner with a team is refused
    // (move the company to a member: Super Admin → Teams). The company's
    // Assisted Hiring requests they bought stay with the company.
    let afterDelete: (() => Promise<void>) | null = null;
    if (user.role === Role.EMPLOYER) {
      const { releaseSeatsForDeletedAccount } = await import('./team.service');
      await releaseSeatsForDeletedAccount(userId);
      const { prepareAccountDeletion } = await import('./assisted-hiring.service');
      afterDelete = await prepareAccountDeletion(userId);
    }
    // Its verification files (IDs, company papers) go with it: the requests
    // cascade with the account and would take the storage keys along, leaving
    // the files stored for good. After every check that can refuse the
    // deletion; a file that can't be deleted now refuses it, to try again.
    const { deleteVerificationFilesOf } = await import('./verification-maintenance');
    const files = await deleteVerificationFilesOf(userId);
    if (files.failed > 0) {
      throw new AppError(
        "Some of this account's verification files couldn't be deleted from storage, so the account was not deleted. Try again in a minute.",
        503,
        'FILES_NOT_DELETED'
      );
    }
    // Its resume files too (26 Nov 2026): the profile's, its versions' PDFs and
    // the ones its applications were sent with, whose links cascade away with
    // it (resume-file-retention.ts). Same rule: a file left refuses the deletion.
    const { deleteResumeFilesOf } = await import('./resume-file-retention');
    const resumes = await deleteResumeFilesOf(userId);
    if (resumes.failed > 0) {
      throw new AppError(
        "Some of this account's resume files couldn't be deleted from storage, so the account was not deleted. Try again in a minute.",
        503,
        'FILES_NOT_DELETED'
      );
    }
    // Signed out everywhere first, so open tabs are told before the account goes.
    await sessionService.endAllForAccount(userId, 'account_deleted');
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

  /**
   * Moderate Job (Admin)
   */
  async updateJobStatus(
    jobId: string,
    status: JobStatus,
    adminId: string | null = null,
    reason?: string | null
  ) {
    // A job waiting for review (an unverified company's, job-review.service.ts)
    // is decided as a review, so it goes live for the days the employer asked
    // and the employer is told the outcome: Approve puts it live, anything
    // else sends it back with the reason.
    const current = await prisma.jobPost.findUnique({
      where: { id: jobId },
      select: { status: true },
    });
    if (current?.status === JobStatus.PENDING_REVIEW && status !== JobStatus.PENDING_REVIEW) {
      const { approveJobReview, rejectJobReview } = await import('./job-review.service');
      if (status === JobStatus.OPEN) return approveJobReview(jobId, { userId: adminId });
      if (!adminId) throw new AppError('Not authorized', 401);
      const why = reason?.trim();
      if (!why || why.length < 5) {
        throw new AppError(
          'Say why the job is not approved (at least 5 characters): the employer sees it.',
          400,
          'REVIEW_REASON_REQUIRED'
        );
      }
      return rejectJobReview(jobId, adminId, why);
    }

    // Taking a live job down (the admin Jobs pages' "Take down", 11 Nov 2026)
    // needs a reason: the employer is told it and sees it on their job page;
    // an external job keeps it on its warehouse record.
    const takingDown =
      status === JobStatus.CLOSED &&
      (current?.status === JobStatus.OPEN || current?.status === JobStatus.PAUSED);
    const takedownReason = (reason ?? '').trim().slice(0, TAKEDOWN_REASON_MAX);
    if (takingDown && takedownReason.length < 5) {
      throw new AppError(
        'Say why the job is taken down (at least 5 characters): the employer sees it.',
        400,
        'TAKEDOWN_REASON_REQUIRED'
      );
    }

    // An external job is moderated through the ingest engine (no job.closed
    // event, and a later sync never undoes the decision).
    const origin = await prisma.jobPost.findUnique({
      where: { id: jobId },
      select: {
        origin: true,
        status: true,
        title: true,
        companyId: true,
        createdById: true,
        jobCreditAt: true,
        paidUntil: true,
        expiresAt: true,
        company: { select: { companyName: true, integrityStatus: true, userId: true } },
      },
    });
    if (origin?.origin === JobOrigin.EXTERNAL) {
      const { moderateExternalJob } = await import('../ingest/admin/moderation');
      return moderateExternalJob(jobId, status, adminId, takingDown ? takedownReason : null);
    }
    if (origin) {
      // Company integrity: a native job is paused only by a hold or a
      // restriction (clearing it reopens exactly those), and a held or
      // restricted company's job doesn't go live one by one
      if (status === JobStatus.PAUSED) {
        throw new AppError(
          "Native jobs can't be paused from moderation: they pause only while their company is held or restricted (Company Integrity). Close the job instead.",
          400,
          'PAUSE_NOT_ALLOWED'
        );
      }
      if (status === JobStatus.OPEN && origin.status !== JobStatus.OPEN) {
        const { assertAdminCanPublish } = await import('./company-integrity.service');
        assertAdminCanPublish(origin.company);
      }
    }
    // Approving a never-published job makes it live now; closing records when
    // and why, reopening clears it (utils/job-publish.ts).
    const patch = await statusChangePatch(jobId, status, JobCloseReason.BY_ADMIN);
    // Staff putting a job live grant its paid period if none is running
    // (job-credit.ts): no credit, and the employer's edits stay inside it
    const grant =
      origin && status === JobStatus.OPEN && origin.status !== JobStatus.OPEN
        ? (await import('./job-credit')).staffGrantPatch(origin)
        : {};
    const result = await prisma.jobPost.update({
      where: { id: jobId },
      data: { status, ...patch, ...grant, ...(takingDown ? { closedNote: takedownReason } : {}) },
    });
    if (patch.closedReason) {
      const { announceJobClosed } = await import('./job.service');
      announceJobClosed(result, JobCloseReason.BY_ADMIN);
      // The applicants still in the running hear it closed (11 Nov 2026:
      // only the employer's Close told them)
      const { notificationService } = await import('./notification.service');
      notificationService
        .notifyJobClosed(jobId, result.title, origin?.company?.companyName ?? 'the company')
        .catch(() => {});
    }
    // The company's owner and the team member who posted it are told why
    if (takingDown && origin) {
      const [{ employerRecipients }, { notificationService }] = await Promise.all([
        import('./job-review.service'),
        import('./notification.service'),
      ]);
      for (const userId of await employerRecipients(origin).catch(() => [])) {
        notificationService
          .notifyJobTakenDown(userId, origin.title, jobId, takedownReason)
          .catch(() => {});
      }
    }
    // job.posted, job.paused or job.reopened for the company's webhooks
    if (origin) {
      const { announceStatusWebhooks } = await import('./job.service');
      announceStatusWebhooks(jobId, origin.status, result.status, Boolean(patch.publishedAt));
    }

    // Publish Kafka event for admin-moderated jobs (closed/draft)
    if (status === JobStatus.CLOSED || status === JobStatus.DRAFT) {
      publishEvent(KafkaTopics.ADMIN_JOB_REJECTED, jobId, {
        jobId,
        status,
      }).catch(() => {});
    }

    return result;
  }

  /**
   * Suspend User
   */
  async suspendUser(userId: string, adminId: string, reason?: string) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppError('User not found', 404);
    if (user.role === Role.SUPER_ADMIN) throw new AppError('Cannot suspend a super admin', 403);
    if (user.id === adminId) throw new AppError('Cannot suspend yourself', 400);

    await prisma.$transaction([
      prisma.user.update({
        where: { id: userId },
        data: { isSuspended: true, suspendedAt: new Date(), suspendedBy: adminId },
      }),
      prisma.auditLog.create({
        data: sealAuditEntry({
          action: 'SUSPEND_USER',
          entity: 'User',
          entityId: userId,
          performedBy: adminId,
          details: reason ? { reason } : undefined,
        }),
      }),
    ]);

    // Signed out everywhere at once, not on each device's next request.
    await sessionService.endAllForAccount(userId, 'account_suspended');

    // Notify the suspended user (the reason was being dropped here)
    void import('./notification.service')
      .then(({ notificationService }) => {
        return notificationService.notifyUserSuspended(userId, reason);
      })
      .catch(() => {});

    // Publish Kafka event
    publishEvent(KafkaTopics.ADMIN_USER_SUSPENDED, userId, {
      userId,
      suspendedBy: adminId,
      reason,
    }).catch(() => {});
  }

  /**
   * Activate User
   */
  async activateUser(userId: string, adminId: string) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppError('User not found', 404);
    // Matches the guard its `deleteUser` and `suspendUser` siblings already
    // carry. Without it, un-suspending a super-admin was reachable here
    // even though suspending one is refused.
    if (user.role === Role.SUPER_ADMIN) throw new AppError('Cannot modify a super admin', 403);

    await prisma.$transaction([
      prisma.user.update({
        where: { id: userId },
        data: { isSuspended: false, isActive: true, suspendedAt: null, suspendedBy: null },
      }),
      prisma.auditLog.create({
        data: sealAuditEntry({
          action: 'ACTIVATE_USER',
          entity: 'User',
          entityId: userId,
          performedBy: adminId,
        }),
      }),
    ]);

    // Notify the reactivated user
    void import('./notification.service')
      .then(({ notificationService }) => {
        return notificationService.notifyUserActivated(userId);
      })
      .catch(() => {});
  }

  /**
   * Update User Role
   */
  async updateUserRole(userId: string, newRole: Role, adminId: string) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppError('User not found', 404);
    if (user.role === Role.SUPER_ADMIN) throw new AppError('Cannot change super admin role', 403);

    const admin = await prisma.user.findUnique({ where: { id: adminId } });
    if (admin?.role !== Role.SUPER_ADMIN && newRole === Role.ADMIN) {
      throw new AppError('Only super admin can promote to admin', 403);
    }

    await prisma.$transaction([
      prisma.user.update({ where: { id: userId }, data: { role: newRole } }),
      prisma.auditLog.create({
        data: sealAuditEntry({
          action: 'UPDATE_USER_ROLE',
          entity: 'User',
          entityId: userId,
          performedBy: adminId,
          details: { oldRole: user.role, newRole },
        }),
      }),
    ]);

    // Their signed-in tabs still carry the old role; sign them out everywhere.
    await sessionService.endAllForAccount(userId, 'role_changed');

    // Publish Kafka event
    publishEvent(KafkaTopics.ADMIN_ROLE_CHANGED, userId, {
      userId,
      oldRole: user.role,
      newRole,
      changedBy: adminId,
    }).catch(() => {});
  }

  /**
   * Get User Details
   *
   * `scope` narrows the attached profile to what the caller may actually
   * see. `/users/:id` is gated on `account.view` — "the account record" —
   * but returned the full candidate profile (CV, salary history, notice
   * period) and the full company record (private contact email and phone)
   * alongside it. Those are separate registry keys precisely because a
   * help-desk admin resolving a sign-in problem has no business reading
   * either; passing `scope` is what finally makes them mean something.
   *
   * Omitted `scope` (the super-admin path) keeps the full payload.
   */
  async getUserDetails(
    userId: string,
    scope?: { candidateProfile: boolean; companyProfile: boolean; companyContact: boolean }
  ) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        role: true,
        firstName: true,
        lastName: true,
        avatar: true,
        isEmailVerified: true,
        isMobileVerified: true,
        isWhatsappVerified: true,
        isActive: true,
        isSuspended: true,
        suspendedAt: true,
        mobileNumber: true,
        mfaEnabled: true,
        createdAt: true,
        updatedAt: true,
        lastLoginAt: true,
        lastLoginIp: true,
        lastActiveAt: true,
        loginAttempts: true,
        lockUntil: true,
        candidateProfile: true,
        companyProfile: true,
        _count: { select: { savedJobs: true, verificationRequests: true, sessions: true } },
      },
    });
    if (!user) throw new AppError('User not found', 404);

    // Employer teams: the seats this account holds or held (the company it
    // works in when it owns none), newest first
    const teamSeats =
      user.role === Role.EMPLOYER
        ? (
            await prisma.employerTeamMember.findMany({
              where: { userId, status: { in: ['ACTIVE', 'SUSPENDED', 'REVOKED'] } },
              orderBy: [{ status: 'asc' }, { joinedAt: 'desc' }],
              take: 10,
              select: {
                id: true,
                role: true,
                status: true,
                title: true,
                joinedAt: true,
                revokedAt: true,
                company: {
                  select: {
                    id: true,
                    companyName: true,
                    slug: true,
                    userId: true,
                    accountType: true,
                    hiringType: true,
                  },
                },
              },
            })
          )
            // The owner's own historical seat (after a handover) isn't a membership
            .filter((seat) => seat.company.userId !== userId)
            .map(({ company, ...seat }) => ({
              ...seat,
              // The company's type: what an invited recruiter's company is (13 Nov 2026)
              company: {
                id: company.id,
                companyName: company.companyName,
                slug: company.slug,
                accountType: company.accountType,
                hiringType: company.hiringType,
              },
            }))
        : [];
    if (!scope) return { ...user, teamSeats };

    // Drop rather than blank the whole profile so the client can tell
    // "no profile on this account" (null) from "you may not read it"
    // (absent + the redaction flags below).
    const { candidateProfile, companyProfile, ...rest } = user;
    return {
      ...rest,
      teamSeats,
      candidateProfile: scope.candidateProfile ? candidateProfile : undefined,
      candidateProfileRedacted: !scope.candidateProfile && candidateProfile != null,
      companyProfile: scope.companyProfile
        ? scope.companyContact
          ? companyProfile
          : companyProfile && {
              ...companyProfile,
              contactEmail: null,
              contactPhone: null,
              contactPersonName: null,
              contactPersonDesignation: null,
              contactRedacted: true,
            }
        : undefined,
      companyProfileRedacted: !scope.companyProfile && companyProfile != null,
    };
  }

  /**
   * Get Detailed Analytics
   */
  async getDetailedAnalytics(period: 'week' | 'month' | 'quarter') {
    const now = new Date();
    let startDate: Date;
    switch (period) {
      case 'week':
        startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        break;
      case 'month':
        startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        break;
      case 'quarter':
        startDate = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
        break;
    }

    const [
      newRegistrations,
      activeUsers,
      newJobs,
      totalApplications,
      applicationsByStatus,
      candidateProfiles,
    ] = await prisma.$transaction([
      prisma.user.count({ where: { createdAt: { gte: startDate } } }),
      prisma.user.count({ where: { lastLoginAt: { gte: startDate } } }),
      prisma.jobPost.count({ where: { origin: JobOrigin.NATIVE, createdAt: { gte: startDate } } }),
      prisma.jobApplication.count({ where: { appliedAt: { gte: startDate } } }),
      prisma.jobApplication.groupBy({ by: ['status'], orderBy: { status: 'asc' }, _count: true }),
      prisma.candidateProfile.findMany({
        select: { skills: true, currentLocation: true },
        take: 1000,
      }),
    ]);

    // Aggregate top skills
    const skillCounts: Record<string, number> = {};
    const locationCounts: Record<string, number> = {};
    candidateProfiles.forEach((p) => {
      p.skills.forEach((s) => {
        skillCounts[s] = (skillCounts[s] || 0) + 1;
      });
      if (p.currentLocation) {
        locationCounts[p.currentLocation] = (locationCounts[p.currentLocation] || 0) + 1;
      }
    });

    const topSkills = Object.entries(skillCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20)
      .map(([skill, count]) => ({ skill, count }));
    const topLocations = Object.entries(locationCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20)
      .map(([location, count]) => ({ location, count }));

    return {
      period,
      startDate: startDate.toISOString(),
      endDate: now.toISOString(),
      newRegistrations,
      activeUsers,
      newJobs,
      totalApplications,
      applicationsByStatus: Object.fromEntries(
        applicationsByStatus.map((s) => [s.status, s._count])
      ),
      topSkills,
      topLocations,
    };
  }

  /**
   * Get Audit Logs
   */
  async getAuditLogs(filters: {
    action?: string;
    entity?: string;
    performedBy?: string;
    page?: number;
    limit?: number;
    startDate?: string;
    endDate?: string;
    requesterRole?: Role;
    /** May see the data-access entries (platform.audit_logs.view_sensitive) */
    sensitive?: boolean;
    sort?: ListSort;
  }) {
    const page = filters.page || 1;
    const cappedLimit = Math.min(filters.limit || 20, 100);
    const skip = (page - 1) * cappedLimit;
    const where: any = {};

    // WhatsApp audit rows describe customer-communication actions and are only
    // for SUPER_ADMIN (the sole role that can access the WhatsApp data itself).
    // Hide WA_* actions and Wa* entities from lower-privileged ADMIN auditors so
    // the audit viewer can't be used as a side-channel into WhatsApp activity.
    if (filters.requesterRole !== Role.SUPER_ADMIN) {
      where.NOT = [{ action: { startsWith: 'WA_' } }, { entity: { startsWith: 'Wa' } }];
    }
    // Who looked at whose data (and at this trail) needs its own key (audit/query.ts)
    if (!filters.sensitive) {
      where.AND = [...(where.AND ?? []), { action: { notIn: SENSITIVE_ACTIONS } }];
    }

    if (filters.action) {
      // Any action name (6 Nov 2026): the old allow-list knew 141 of 486
      if (!ACTION_NAME.test(filters.action)) {
        throw new AppError('Invalid audit action filter', 400, 'INVALID_AUDIT_ACTION');
      }
      where.action = filters.action;
    }
    if (filters.entity) {
      if (!ENTITY_NAME.test(filters.entity)) {
        throw new AppError('Invalid audit entity filter', 400, 'INVALID_AUDIT_ENTITY');
      }
      where.entity = filters.entity;
    }
    if (filters.performedBy) where.performedBy = filters.performedBy;
    if (filters.startDate || filters.endDate) {
      where.createdAt = {};
      if (filters.startDate) where.createdAt.gte = new Date(filters.startDate);
      if (filters.endDate) where.createdAt.lte = new Date(filters.endDate);
    }

    const [logs, total] = await prisma.$transaction([
      prisma.auditLog.findMany({
        where,
        include: { user: { select: { email: true, firstName: true, lastName: true } } },
        orderBy: listOrderBy<Prisma.AuditLogOrderByWithRelationInput>(
          filters.sort,
          {
            createdAt: (o) => ({ createdAt: o }),
            action: (o) => ({ action: o }),
            entity: (o) => ({ entity: o }),
            entityId: (o) => ({ entityId: { sort: o, nulls: 'last' } }),
            user: (o) => ({ user: { email: o } }),
            ipAddress: (o) => ({ ipAddress: { sort: o, nulls: 'last' } }),
          },
          { createdAt: 'desc' },
          (o) => ({ id: o })
        ),
        skip,
        take: cappedLimit,
      }),
      prisma.auditLog.count({ where }),
    ]);

    const totalPages = Math.ceil(total / cappedLimit) || 1;
    // How each entry stands against its seal, for the audit page (services/audit-seal.ts)
    const items = logs.map((log) => ({ ...log, integrity: checkSeal(log) }));
    return { items, total, page, limit: cappedLimit, totalPages, hasMore: page < totalPages };
  }

  /**
   * Get Comprehensive Platform Statistics
   */
  async getComprehensiveStats() {
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const monthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const [
      totalUsers,
      totalCandidates,
      totalEmployers,
      totalAdmins,
      newUsersWeek,
      newUsersMonth,
      totalJobs,
      activeJobs,
      expiredJobs,
      newJobsWeek,
      newJobsMonth,
      totalApplications,
      appsWeek,
      verificationsPending,
      verificationsApproved,
      verificationsRejected,
      activeUsersWeek,
      candidateProfiles,
      externalJobs,
      externalActiveJobs,
      externalNewWeek,
    ] = await prisma.$transaction([
      prisma.user.count(),
      prisma.user.count({ where: { role: 'CANDIDATE' } }),
      prisma.user.count({ where: { role: 'EMPLOYER' } }),
      prisma.user.count({ where: { role: { in: ['ADMIN', 'SUPER_ADMIN'] } } }),
      prisma.user.count({ where: { createdAt: { gte: weekAgo } } }),
      prisma.user.count({ where: { createdAt: { gte: monthAgo } } }),
      // Employers' jobs; the external jobs engine's are counted apart below.
      prisma.jobPost.count({ where: { origin: 'NATIVE' } }),
      prisma.jobPost.count({ where: { origin: 'NATIVE', status: 'OPEN' } }),
      prisma.jobPost.count({ where: { origin: 'NATIVE', status: 'EXPIRED' } }),
      prisma.jobPost.count({ where: { origin: 'NATIVE', createdAt: { gte: weekAgo } } }),
      prisma.jobPost.count({ where: { origin: 'NATIVE', createdAt: { gte: monthAgo } } }),
      prisma.jobApplication.count(),
      prisma.jobApplication.count({ where: { appliedAt: { gte: weekAgo } } }),
      prisma.verificationRequest.count({ where: { status: 'PENDING' } }),
      prisma.verificationRequest.count({ where: { status: 'APPROVED' } }),
      prisma.verificationRequest.count({ where: { status: 'REJECTED' } }),
      prisma.user.count({ where: { lastActiveAt: { gte: weekAgo } } }),
      prisma.candidateProfile.findMany({
        select: { skills: true, currentLocation: true },
        take: 1000,
      }),
      prisma.jobPost.count({ where: { origin: 'EXTERNAL' } }),
      prisma.jobPost.count({ where: { origin: 'EXTERNAL', status: 'OPEN' } }),
      prisma.jobPost.count({ where: { origin: 'EXTERNAL', createdAt: { gte: weekAgo } } }),
    ]);

    // Aggregate top skills and top locations
    const skillCounts: Record<string, number> = {};
    const locationCounts: Record<string, number> = {};
    candidateProfiles.forEach((p) => {
      p.skills.forEach((s) => {
        skillCounts[s] = (skillCounts[s] || 0) + 1;
      });
      if (p.currentLocation) {
        locationCounts[p.currentLocation] = (locationCounts[p.currentLocation] || 0) + 1;
      }
    });
    const topSkills = Object.entries(skillCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20)
      .map(([skill, count]) => ({ skill, count }));
    const topLocations = Object.entries(locationCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20)
      .map(([location, count]) => ({ location, count }));

    // Registration trends (daily for last 30 days)
    const registrationTrends: { date: string; count: number }[] = [];
    for (let i = 29; i >= 0; i--) {
      const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      registrationTrends.push({ date: dayStart.toISOString().split('T')[0], count: 0 });
    }
    const recentUsers = await prisma.user.findMany({
      where: { createdAt: { gte: monthAgo } },
      select: { createdAt: true },
    });
    recentUsers.forEach((u) => {
      const dateKey = u.createdAt.toISOString().split('T')[0];
      const entry = registrationTrends.find((t) => t.date === dateKey);
      if (entry) entry.count++;
    });

    return {
      users: {
        total: totalUsers,
        candidates: totalCandidates,
        employers: totalEmployers,
        admins: totalAdmins,
        newThisWeek: newUsersWeek,
        newThisMonth: newUsersMonth,
        activeThisWeek: activeUsersWeek,
      },
      jobs: {
        total: totalJobs,
        active: activeJobs,
        expired: expiredJobs,
        newThisWeek: newJobsWeek,
        newThisMonth: newJobsMonth,
        // The external jobs engine's, apart from employers' jobs above.
        external: { total: externalJobs, active: externalActiveJobs, newThisWeek: externalNewWeek },
      },
      applications: {
        total: totalApplications,
        thisWeek: appsWeek,
        conversionRate: totalJobs > 0 ? +(totalApplications / totalJobs).toFixed(2) : 0,
      },
      verifications: {
        pending: verificationsPending,
        approved: verificationsApproved,
        rejected: verificationsRejected,
      },
      topSkills,
      topLocations,
      registrationTrends,
    };
  }

  /**
   * Get Daily Active Users Breakdown
   */
  async getDailyActiveUsers(days: number = 30) {
    const now = new Date();
    const startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days + 1);
    const endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);

    const activeUsers = await prisma.user.findMany({
      where: { lastActiveAt: { gte: startDate, lt: endDate } },
      select: { lastActiveAt: true, role: true },
    });

    const results: { date: string; total: number; candidates: number; employers: number }[] = [];
    for (let i = days - 1; i >= 0; i--) {
      const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
      const dateStr = dayStart.toISOString().split('T')[0];

      let total = 0,
        candidates = 0,
        employers = 0;
      for (const u of activeUsers) {
        if (u.lastActiveAt && u.lastActiveAt >= dayStart && u.lastActiveAt < dayEnd) {
          total++;
          if (u.role === 'CANDIDATE') candidates++;
          else if (u.role === 'EMPLOYER') employers++;
        }
      }
      results.push({ date: dateStr, total, candidates, employers });
    }

    return results;
  }

  /**
   * Get All Jobs (Admin) - Server-side filtering
   */
  async getAllJobs(filters: {
    keyword?: string;
    status?: string;
    companyId?: string;
    dateFrom?: string;
    dateTo?: string;
    /** NATIVE (posted here) or EXTERNAL (from a source) */
    origin?: string;
    /** One external jobs source */
    sourceId?: string;
    urgencyLevel?: string;
    isFeatured?: string;
    isConfidential?: string;
    page?: number;
    limit?: number;
  }) {
    const page = filters.page || 1;
    const limit = filters.limit || 10;
    const skip = (page - 1) * limit;
    const where: any = {};

    if (filters.keyword) {
      where.OR = [
        { title: { contains: filters.keyword, mode: 'insensitive' } },
        { company: { companyName: { contains: filters.keyword, mode: 'insensitive' } } },
      ];
    }
    if (filters.status) where.status = filters.status;
    if (filters.companyId) where.companyId = filters.companyId;
    if (filters.origin === JobOrigin.NATIVE || filters.origin === JobOrigin.EXTERNAL) {
      where.origin = filters.origin;
    }
    if (filters.sourceId) where.sourceId = filters.sourceId;
    if (filters.urgencyLevel) where.urgencyLevel = filters.urgencyLevel;
    if (filters.isFeatured === 'true' || filters.isFeatured === 'false') {
      where.isFeatured = filters.isFeatured === 'true';
    }
    if (filters.isConfidential === 'true' || filters.isConfidential === 'false') {
      where.isConfidential = filters.isConfidential === 'true';
    }
    if (filters.dateFrom || filters.dateTo) {
      where.createdAt = {};
      if (filters.dateFrom) where.createdAt.gte = new Date(filters.dateFrom);
      if (filters.dateTo) where.createdAt.lte = new Date(filters.dateTo);
    }

    const [jobs, total] = await prisma.$transaction([
      prisma.jobPost.findMany({
        where,
        include: {
          company: { select: { id: true, companyName: true, logo: true, isVerified: true } },
          // An external job's source, and the posting at its source.
          source: { select: { id: true, key: true, displayName: true } },
          externalLink: { select: { id: true, sourceUrl: true, state: true } },
          // Links people shared (job-share.service), shown beside its views
          _count: { select: { applications: true, shares: SHARED_COUNT } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.jobPost.count({ where }),
    ]);

    return {
      items: jobs.map((j) => ({
        ...j,
        _applicationCount: j._count.applications,
        shareCount: j._count.shares,
        _count: undefined,
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
      hasMore: page < (Math.ceil(total / limit) || 1),
    };
  }

  /**
   * Delete Job (Admin)
   */
  async deleteJob(jobId: string, adminId: string) {
    const job = await prisma.jobPost.findUnique({ where: { id: jobId } });
    if (!job) throw new AppError('Job not found', 404);
    if (job.origin === JobOrigin.EXTERNAL) {
      // Purged in the warehouse first, so the source can't bring it back.
      const { deleteExternalJob } = await import('../ingest/admin/moderation');
      await deleteExternalJob(jobId, adminId);
      await prisma.auditLog.create({
        data: sealAuditEntry({
          action: 'DELETE_JOB',
          entity: 'JobPost',
          entityId: jobId,
          performedBy: adminId,
          details: { title: job.title, origin: 'EXTERNAL' },
        }),
      });
      return;
    }

    await prisma.$transaction([
      prisma.jobPost.delete({ where: { id: jobId } }),
      prisma.auditLog.create({
        data: sealAuditEntry({
          action: 'DELETE_JOB',
          entity: 'JobPost',
          entityId: jobId,
          performedBy: adminId,
          details: { title: job.title },
        }),
      }),
    ]);
    // Search follows the database by itself; Cloud Talent has to be told (master 0.5).
    removeFromTalent(jobId);
    // So does Google, if it was told the job's page is there (ingest/seo/google-native.ts).
    void import('../ingest/seo/google-native')
      .then(({ nativeJobDeleted }) => nativeJobDeleted(job.slug))
      .catch(() => {});
  }

  /**
   * Flag Job
   */
  async flagJob(jobId: string, reason: string, adminId: string) {
    const job = await prisma.jobPost.findUnique({ where: { id: jobId } });
    if (!job) throw new AppError('Job not found', 404);
    // Not live yet: approve it, or send it back with the reason
    if (job.status === JobStatus.PENDING_REVIEW) {
      throw new AppError(
        "This job is waiting for review, so it isn't live: approve it, or send it back with a reason.",
        409,
        'JOB_IN_REVIEW'
      );
    }
    if (job.origin === JobOrigin.EXTERNAL) {
      const { flagExternalJob } = await import('../ingest/admin/moderation');
      await flagExternalJob(jobId, reason, adminId);
      await prisma.auditLog.create({
        data: sealAuditEntry({
          action: 'FLAG_JOB',
          entity: 'JobPost',
          entityId: jobId,
          performedBy: adminId,
          details: { reason, origin: 'EXTERNAL' },
        }),
      });
      return;
    }

    await prisma.$transaction([
      prisma.jobPost.update({ where: { id: jobId }, data: { status: JobStatus.DRAFT } }),
      prisma.auditLog.create({
        data: sealAuditEntry({
          action: 'FLAG_JOB',
          entity: 'JobPost',
          entityId: jobId,
          performedBy: adminId,
          details: { reason },
        }),
      }),
    ]);
    // Hidden while flagged: out of Cloud Talent too (search follows the database).
    removeFromTalent(jobId);
  }

  /**
   * Get All Applications (Admin) - Server-side filtering
   */
  async getApplications(filters: {
    keyword?: string;
    status?: string;
    jobId?: string;
    dateFrom?: string;
    dateTo?: string;
    page?: number;
    limit?: number;
    sort?: ListSort;
  }) {
    const page = filters.page || 1;
    const limit = filters.limit || 10;
    const skip = (page - 1) * limit;
    const where: any = {};

    if (filters.status) where.status = filters.status;
    if (filters.jobId) where.jobId = filters.jobId;
    if (filters.dateFrom || filters.dateTo) {
      where.appliedAt = {};
      if (filters.dateFrom) where.appliedAt.gte = new Date(filters.dateFrom);
      if (filters.dateTo) where.appliedAt.lte = new Date(filters.dateTo);
    }
    if (filters.keyword) {
      where.OR = [
        { job: { title: { contains: filters.keyword, mode: 'insensitive' } } },
        { candidate: { user: { email: { contains: filters.keyword, mode: 'insensitive' } } } },
        { candidate: { user: { firstName: { contains: filters.keyword, mode: 'insensitive' } } } },
      ];
    }

    const [applications, total] = await prisma.$transaction([
      prisma.jobApplication.findMany({
        where,
        include: {
          job: { select: { id: true, title: true, company: { select: { companyName: true } } } },
          candidate: {
            select: {
              headline: true,
              user: { select: { id: true, email: true, firstName: true, lastName: true } },
            },
          },
        },
        orderBy: listOrderBy<Prisma.JobApplicationOrderByWithRelationInput>(
          filters.sort,
          {
            candidate: (o) => [
              { candidate: { user: { firstName: o } } },
              { candidate: { user: { lastName: o } } },
            ],
            jobTitle: (o) => ({ job: { title: o } }),
            company: (o) => ({ job: { company: { companyName: o } } }),
            status: (o) => ({ status: o }),
            appliedAt: (o) => ({ appliedAt: o }),
            matchScore: (o) => ({ matchScore: { sort: o, nulls: 'last' } }),
          },
          { appliedAt: 'desc' },
          (o) => ({ id: o })
        ),
        skip,
        take: limit,
      }),
      prisma.jobApplication.count({ where }),
    ]);

    return {
      items: applications.map((a) => ({
        id: a.id,
        status: a.status,
        appliedAt: a.appliedAt,
        jobTitle: a.job.title,
        companyName: a.job.company?.companyName || 'Unknown',
        candidateName:
          [a.candidate.user.firstName, a.candidate.user.lastName].filter(Boolean).join(' ') ||
          'Unknown',
        candidateEmail: a.candidate.user.email,
        // The job page's Applications tab shows these beside the name
        candidateHeadline: a.candidate.headline,
        candidateUserId: a.candidate.user.id,
        matchScore: a.matchScore,
        // The resume sent with this application (it can differ from today's
        // profile resume): staff open it through /admin/applications/:id/resume
        hasResume: Boolean(a.resumeSnapshot),
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
      hasMore: page < (Math.ceil(total / limit) || 1),
    };
  }

  /**
   * Get Application Stats (Admin)
   */
  async getApplicationStats() {
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const [total, byStatus, dailyTrend] = await prisma.$transaction([
      prisma.jobApplication.count(),
      prisma.jobApplication.groupBy({ by: ['status'], orderBy: { status: 'asc' }, _count: true }),
      prisma.jobApplication.findMany({
        where: { appliedAt: { gte: thirtyDaysAgo } },
        select: { appliedAt: true },
      }),
    ]);

    // Build daily trend
    const dailyCounts: Record<string, number> = {};
    for (let i = 29; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      dailyCounts[d.toISOString().split('T')[0]] = 0;
    }
    dailyTrend.forEach((a) => {
      const key = a.appliedAt.toISOString().split('T')[0];
      if (dailyCounts[key] !== undefined) dailyCounts[key]++;
    });

    return {
      total,
      byStatus: Object.fromEntries(byStatus.map((s) => [s.status, s._count])),
      dailyTrend: Object.entries(dailyCounts).map(([date, count]) => ({ date, count })),
    };
  }

  /**
   * Get candidate's job applications with pagination
   */
  async getUserApplications(userId: string, page = 1, limit = 20, sort?: ListSort) {
    const skip = (page - 1) * limit;

    // Verify user exists and is a candidate
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, candidateProfile: { select: { id: true } } },
    });
    if (!user) throw new AppError('User not found', 404);
    if (user.role !== Role.CANDIDATE || !user.candidateProfile) {
      return { items: [], total: 0, page, limit, totalPages: 0, hasMore: false };
    }

    const [applications, total] = await prisma.$transaction([
      prisma.jobApplication.findMany({
        where: { candidate: { userId } },
        include: {
          job: {
            select: {
              id: true,
              title: true,
              location: true,
              type: true,
              status: true,
              company: {
                select: { id: true, companyName: true, logo: true, industry: true },
              },
            },
          },
          candidate: {
            select: {
              userId: true,
              user: { select: { email: true, firstName: true, lastName: true } },
            },
          },
        },
        orderBy: listOrderBy<Prisma.JobApplicationOrderByWithRelationInput>(
          sort,
          {
            appliedAt: (o) => ({ appliedAt: o }),
            jobTitle: (o) => ({ job: { title: o } }),
            company: (o) => ({ job: { company: { companyName: o } } }),
            status: (o) => ({ status: o }),
            matchScore: (o) => ({ matchScore: { sort: o, nulls: 'last' } }),
          },
          { appliedAt: 'desc' },
          (o) => ({ id: o })
        ),
        skip,
        take: limit,
      }),
      prisma.jobApplication.count({ where: { candidate: { userId } } }),
    ]);

    const totalPages = Math.ceil(total / limit) || 1;
    return {
      items: applications,
      total,
      page,
      limit,
      totalPages,
      hasMore: page < totalPages,
    };
  }

  /**
   * Get employer's job posts with pagination
   */
  async getUserJobs(userId: string, page = 1, limit = 20, sort?: ListSort) {
    const skip = (page - 1) * limit;

    // Verify user exists and is an employer
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, companyProfile: { select: { id: true } } },
    });
    if (!user) throw new AppError('User not found', 404);
    if (user.role !== Role.EMPLOYER || !user.companyProfile) {
      return { items: [], total: 0, page, limit, totalPages: 0, hasMore: false };
    }

    const [jobs, total] = await prisma.$transaction([
      prisma.jobPost.findMany({
        where: { company: { userId } },
        include: {
          company: {
            select: {
              id: true,
              companyName: true,
              logo: true,
              industry: true,
              companySize: true,
            },
          },
          _count: {
            select: {
              applications: true,
              savedBy: true,
            },
          },
        },
        orderBy: listOrderBy<Prisma.JobPostOrderByWithRelationInput>(
          sort,
          {
            createdAt: (o) => ({ createdAt: o }),
            title: (o) => ({ title: o }),
            status: (o) => ({ status: o }),
            applications: (o) => ({ applications: { _count: o } }),
            saved: (o) => ({ savedBy: { _count: o } }),
          },
          { createdAt: 'desc' },
          (o) => ({ id: o })
        ),
        skip,
        take: limit,
      }),
      prisma.jobPost.count({ where: { company: { userId } } }),
    ]);

    const totalPages = Math.ceil(total / limit) || 1;
    return {
      items: jobs.map((j) => ({
        ...j,
        _applicationCount: j._count.applications,
        _savedCount: j._count.savedBy,
        _count: undefined,
      })),
      total,
      page,
      limit,
      totalPages,
      hasMore: page < totalPages,
    };
  }

  /**
   * Get user's verification requests
   *
   * Without the evidence: this tab is gated on the account's activity grant,
   * not on `verifications.documents.view`, and it handed out each request's
   * document URL. Documents open from the verification queue instead.
   */
  async getUserVerifications(userId: string, page = 1, limit = 20) {
    const skip = (page - 1) * limit;

    const [verifications, total] = await prisma.$transaction([
      prisma.verificationRequest.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          reviewer: { select: { id: true, firstName: true, lastName: true, email: true } },
        },
      }),
      prisma.verificationRequest.count({ where: { userId } }),
    ]);

    // The employer contact's link token (or its hash) never leaves the
    // server, as in the verification queue
    const { reviewerData } = await import('./verification.service');
    const items = verifications.map(
      ({ documentUrl, documentKey, documentSha256: _sha, data, ...rest }) => ({
        ...rest,
        data: reviewerData(data),
        documentUrl: null,
        hasDocument: Boolean(documentKey || documentUrl),
      })
    );

    // A candidate's: what employers see from their verifications
    // (candidate-trust.ts), whatever page of requests this is
    let candidate: {
      idVerified: boolean;
      verifiedEmployments: VerifiedEmployment[];
      premium: boolean;
      hasVerifiedBadge: boolean;
    } | null = null;
    const owner = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
    if (owner?.role === Role.CANDIDATE) {
      const { candidateTrustFor, hasBadgeFeature } = await import('./candidate-trust');
      const trust = (await candidateTrustFor([userId])).get(userId);
      const premium = await hasBadgeFeature(userId).catch(() => false);
      candidate = {
        idVerified: Boolean(trust?.idVerified),
        verifiedEmployments: trust?.verifiedEmployments ?? [],
        premium,
        hasVerifiedBadge: Boolean(trust?.idVerified) && premium,
      };
    }

    const totalPages = Math.ceil(total / limit) || 1;
    return { items, total, page, limit, totalPages, hasMore: page < totalPages, candidate };
  }

  /**
   * Approve/reject verification request
   *
   * The user-detail page's Verification tab. It used to write the status
   * itself: an approval there never granted the company badge, and it could
   * overwrite a request someone had already decided. It now decides through
   * the verification service, exactly like the verification queue.
   */
  async updateVerificationStatus(
    verificationId: string,
    status: 'APPROVED' | 'REJECTED' | 'REQUESTED_CHANGES',
    adminId: string,
    reason?: string
  ) {
    const { verificationService } = await import('./verification.service');
    return verificationService.reviewVerification(
      verificationId,
      adminId,
      status as VerificationStatus,
      reason
    );
  }

  /**
   * Update candidate profile (admin edit)
   */
  async updateCandidateProfile(userId: string, data: any, adminId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, candidateProfile: { select: { id: true } } },
    });

    if (!user) throw new AppError('User not found', 404);
    if (user.role !== Role.CANDIDATE || !user.candidateProfile) {
      throw new AppError('Candidate profile not found', 404);
    }

    // The API's names and values onto the real columns (9 Nov 2026). Passed
    // through as they were, Prisma refused names that aren't columns
    // (expectedSalary, noticePeriod in days...) and the edit failed.
    data = candidateProfileUpdate((data ?? {}) as Record<string, unknown>);
    // Typed values in their lists' spelling, as the candidate's own save does
    data = await canonicalizeForSave('CANDIDATE', data);

    await prisma.$transaction([
      prisma.candidateProfile.update({
        where: { userId },
        data,
      }),
      prisma.auditLog.create({
        data: sealAuditEntry({
          action: 'UPDATE_CANDIDATE_PROFILE',
          entity: 'CandidateProfile',
          entityId: userId,
          performedBy: adminId,
          details: { fields: Object.keys(data), updates: data },
        }),
      }),
    ]);
    // The stored score follows a staff edit too (27 Nov 2026)
    const { refreshProfileCompletenessLater } = await import('./profile-completeness');
    refreshProfileCompletenessLater(userId);

    return { success: true };
  }

  /**
   * Update company profile (admin edit)
   */
  async updateCompanyProfile(userId: string, data: any, adminId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, companyProfile: { select: { id: true, socialLinks: true } } },
    });

    if (!user) throw new AppError('User not found', 404);
    if (user.role !== Role.EMPLOYER || !user.companyProfile) {
      throw new AppError('Company profile not found', 404);
    }

    // Map the API's short names onto the real columns. Passed through as-is,
    // Prisma rejected them and the whole edit failed (the user-detail page's
    // Mission and Vision fields). A column name wins over its alias.
    const update: Record<string, unknown> = {};
    const socialLinks: Record<string, unknown> = {};
    for (const [key, value] of Object.entries((data ?? {}) as Record<string, unknown>)) {
      if (value === undefined) continue;
      const socialKey = SOCIAL_LINK_ALIASES[key];
      if (socialKey) {
        socialLinks[socialKey] = value;
        continue;
      }
      const column = COMPANY_FIELD_ALIASES[key];
      if (column) {
        if (data[column] === undefined) update[column] = value;
        continue;
      }
      update[key] = value;
    }
    // Typed values in their lists' spelling, as the company's own save does
    Object.assign(update, await canonicalizeForSave('COMPANY', update));
    if (Object.keys(socialLinks).length > 0) {
      const current = user.companyProfile.socialLinks;
      update.socialLinks = {
        ...(current && typeof current === 'object' && !Array.isArray(current) ? current : {}),
        ...socialLinks,
      };
    }

    await prisma.$transaction([
      prisma.companyProfile.update({
        where: { userId },
        data: update as Prisma.CompanyProfileUpdateInput,
      }),
      prisma.auditLog.create({
        data: sealAuditEntry({
          action: 'UPDATE_COMPANY_PROFILE',
          entity: 'CompanyProfile',
          entityId: userId,
          performedBy: adminId,
          details: { fields: Object.keys(update), updates: update } as Prisma.InputJsonValue,
        }),
      }),
    ]);

    return { success: true };
  }

  /**
   * Bulk export users (queues data export job)
   */
  /**
   * Target restriction shared by every bulk operation.
   *
   * `denyAdminTargets` guards the per-record routes by inspecting `:id`, but
   * bulk endpoints carry their targets in the BODY, so that middleware never
   * fires. Without this, an admin holding `users.bulk.suspend` could post a
   * peer admin's id and lock them out of the console — the same privilege
   * attack, just through a different door. `bulkExportUsers` was worse: it
   * would export the admin roster itself.
   *
   * Super-admins are unrestricted; everyone else sees candidates and
   * employers only.
   */
  private bulkTargetScope(actorRole?: Role) {
    if (actorRole === Role.SUPER_ADMIN) return { role: { not: Role.SUPER_ADMIN } };
    return { role: { in: [Role.CANDIDATE, Role.EMPLOYER] } };
  }

  /**
   * The selected accounts as a CSV or Excel file, downloaded straight away
   * (services/user-export.service.ts). Only accounts this staff member may
   * act on are in it (`bulkTargetScope`), and the audit entry names exactly
   * those. Until 11 Nov 2026 this wrote the audit entry and built nothing.
   */
  async bulkExportUsers(
    userIds: string[],
    adminId: string,
    format: 'csv' | 'xlsx' = 'csv',
    actorRole?: Role
  ) {
    const { USER_EXPORT_SELECT, buildUsersExport } = await import('./user-export.service');
    const users = await prisma.user.findMany({
      where: { id: { in: userIds }, ...this.bulkTargetScope(actorRole) },
      select: USER_EXPORT_SELECT,
      orderBy: { createdAt: 'desc' },
    });

    if (users.length === 0) throw new AppError('No valid users found', 404);

    const file = await buildUsersExport(users, format);

    await prisma.auditLog.create({
      data: sealAuditEntry({
        action: 'BULK_EXPORT_USERS',
        entity: 'User',
        performedBy: adminId,
        details: {
          userIds: users.map((u) => u.id),
          count: users.length,
          format,
          delivery: 'download',
        },
      }),
    });

    return { count: users.length, file };
  }

  /**
   * Bulk send notifications
   */
  async bulkNotifyUsers(
    userIds: string[],
    adminId: string,
    notification: { title: string; message: string; type?: string },
    actorRole?: Role
  ) {
    const users = await prisma.user.findMany({
      where: { id: { in: userIds }, ...this.bulkTargetScope(actorRole) },
      select: { id: true, email: true, firstName: true, isEmailVerified: true },
    });

    if (users.length === 0) throw new AppError('No valid users found', 404);

    // Create audit log
    await prisma.auditLog.create({
      data: sealAuditEntry({
        action: 'BULK_NOTIFY_USERS',
        entity: 'User',
        performedBy: adminId,
        details: { userIds, count: users.length, notification },
      }),
    });

    // Fire-and-forget: in-app, and by email to verified addresses. It listed
    // email and sent none until 11 Nov 2026 (templates/email/notice.ts).
    void (async () => {
      const [{ notificationService }, { platformNoticeEmail }] = await Promise.all([
        import('./notification.service'),
        import('../templates/email/notice'),
      ]);
      await Promise.allSettled(
        users.map((user) => {
          const tmpl = user.isEmailVerified
            ? platformNoticeEmail({
                name: user.firstName || 'there',
                title: notification.title,
                message: notification.message,
                type: notification.type,
              })
            : null;
          return notificationService.send({
            userId: user.id,
            title: notification.title,
            message: notification.message,
            type: (notification.type || 'INFO') as NotificationType,
            category: 'admin',
            channels: tmpl ? ['in_app', 'email'] : ['in_app'],
            ...(tmpl
              ? {
                  emailOptions: {
                    to: user.email,
                    subject: tmpl.subject,
                    html: tmpl.html,
                    text: tmpl.text,
                  },
                }
              : {}),
          });
        })
      );
    })().catch(() => {});

    return { success: true, count: users.length };
  }

  /**
   * Bulk suspend users
   */
  async bulkSuspendUsers(userIds: string[], adminId: string, reason?: string, actorRole?: Role) {
    // Cannot suspend yourself, a super-admin, or — unless you ARE a
    // super-admin — a peer admin.
    const users = await prisma.user.findMany({
      where: {
        id: { in: userIds },
        ...this.bulkTargetScope(actorRole),
        NOT: { id: adminId },
      },
      select: { id: true, email: true },
    });

    if (users.length === 0) throw new AppError('No valid users to suspend', 404);

    // Bulk update
    await prisma.$transaction([
      prisma.user.updateMany({
        where: { id: { in: users.map((u) => u.id) } },
        data: { isSuspended: true, suspendedAt: new Date(), suspendedBy: adminId },
      }),
      prisma.auditLog.create({
        data: sealAuditEntry({
          action: 'BULK_SUSPEND_USERS',
          entity: 'User',
          performedBy: adminId,
          details: { userIds: users.map((u) => u.id), count: users.length, reason },
        }),
      }),
    ]);

    // Signed out everywhere at once, not on each device's next request.
    for (const user of users) {
      await sessionService.endAllForAccount(user.id, 'account_suspended');
    }

    // Fire-and-forget: notify users
    void import('./notification.service')
      .then(({ notificationService }) => {
        return Promise.all(
          users.map((user) => notificationService.notifyUserSuspended(user.id).catch(() => {}))
        );
      })
      .catch(() => {});

    return { success: true, count: users.length };
  }

  /**
   * Bulk activate users: what activating one does (activateUser), for each:
   * off suspension AND active again, and told. Until 11 Nov 2026 it only
   * lifted suspensions, so a deactivated account stayed deactivated.
   */
  async bulkActivateUsers(userIds: string[], adminId: string, actorRole?: Role) {
    const users = await prisma.user.findMany({
      where: {
        id: { in: userIds },
        OR: [{ isSuspended: true }, { isActive: false }],
        ...this.bulkTargetScope(actorRole),
      },
      select: { id: true, email: true },
    });

    if (users.length === 0) {
      throw new AppError('None of the selected accounts is suspended or deactivated', 404);
    }

    // Bulk update
    await prisma.$transaction([
      prisma.user.updateMany({
        where: { id: { in: users.map((u) => u.id) } },
        data: { isSuspended: false, isActive: true, suspendedAt: null, suspendedBy: null },
      }),
      prisma.auditLog.create({
        data: sealAuditEntry({
          action: 'BULK_ACTIVATE_USERS',
          entity: 'User',
          performedBy: adminId,
          details: { userIds: users.map((u) => u.id), count: users.length },
        }),
      }),
    ]);

    // Told, as one activation is (one failing doesn't stop the others)
    void (async () => {
      const { notificationService } = await import('./notification.service');
      await Promise.allSettled(
        users.map((user) => notificationService.notifyUserActivated(user.id))
      );
    })().catch(() => {});

    return { success: true, count: users.length };
  }

  /**
   * Bulk deactivate users: what deactivating one does (super-admin.service
   * deactivateUser), for each: inactive, signed out everywhere, told. Never
   * yourself.
   */
  async bulkDeactivateUsers(userIds: string[], adminId: string, actorRole?: Role) {
    const users = await prisma.user.findMany({
      where: {
        id: { in: userIds },
        isActive: true,
        ...this.bulkTargetScope(actorRole),
        NOT: { id: adminId },
      },
      select: { id: true },
    });

    if (users.length === 0) {
      throw new AppError('None of the selected accounts can be deactivated', 404);
    }

    await prisma.$transaction([
      prisma.user.updateMany({
        where: { id: { in: users.map((u) => u.id) } },
        data: { isActive: false },
      }),
      prisma.auditLog.create({
        data: sealAuditEntry({
          action: 'BULK_DEACTIVATE_USERS',
          entity: 'User',
          performedBy: adminId,
          details: { userIds: users.map((u) => u.id), count: users.length },
        }),
      }),
    ]);

    // Signed out everywhere at once, not on each device's next request
    for (const user of users) {
      await sessionService.endAllForAccount(user.id, 'account_deactivated');
    }

    // Told, as one deactivation is (one failing doesn't stop the others)
    void (async () => {
      const { notificationService } = await import('./notification.service');
      await Promise.allSettled(
        users.map((user) => notificationService.notifyUserDeactivated(user.id))
      );
    })().catch(() => {});

    return { success: true, count: users.length };
  }

  /**
   * Bulk sign-out: every session and token of each account ends, as "Sign
   * out everywhere" does for one (super-admin.service revokeUserSessions).
   * Never your own, mid-action.
   */
  async bulkSignOutUsers(userIds: string[], adminId: string, actorRole?: Role) {
    const users = await prisma.user.findMany({
      where: { id: { in: userIds }, ...this.bulkTargetScope(actorRole), NOT: { id: adminId } },
      select: { id: true },
    });

    if (users.length === 0) {
      throw new AppError('None of the selected accounts can be signed out', 404);
    }

    const { revokeAllUserTokens } = await import('./token.service');
    for (const user of users) {
      await revokeAllUserTokens(user.id);
      await sessionService.revokeAllSessions(user.id);
      void sessionService.announceEnded({ userId: user.id }, 'revoked');
    }

    await prisma.auditLog.create({
      data: sealAuditEntry({
        action: 'BULK_REVOKE_USER_SESSIONS',
        entity: 'User',
        performedBy: adminId,
        details: { userIds: users.map((u) => u.id), count: users.length },
      }),
    });

    return { success: true, count: users.length };
  }

  /**
   * Bulk password reset links: the one-hour link each candidate or employer
   * gets from "Email a reset link" (super-admin.service sendPasswordResetLink,
   * which checks each account). Admin accounts change passwords another way,
   * and a suspended or deactivated account is skipped.
   */
  async bulkSendPasswordResetLinks(userIds: string[], adminId: string) {
    const users = await prisma.user.findMany({
      where: {
        id: { in: userIds },
        role: { in: [Role.CANDIDATE, Role.EMPLOYER] },
        isActive: true,
        isSuspended: false,
      },
      select: { id: true },
    });

    if (users.length === 0) {
      throw new AppError(
        'None of the selected accounts can get a reset link: only active candidates and employers can',
        404
      );
    }

    const { superAdminService } = await import('./super-admin.service');
    const sent: string[] = [];
    for (const user of users) {
      try {
        await superAdminService.sendPasswordResetLink(user.id, adminId);
        sent.push(user.id);
      } catch (err) {
        logger.warn('Bulk password reset link not sent', {
          userId: user.id,
          err: err instanceof Error ? err.message : err,
        });
      }
    }

    await prisma.auditLog.create({
      data: sealAuditEntry({
        action: 'BULK_SEND_PASSWORD_RESET_LINKS',
        entity: 'User',
        performedBy: adminId,
        details: { userIds: sent, count: sent.length },
      }),
    });

    return { success: true, count: sent.length, skipped: userIds.length - sent.length };
  }

  /**
   * Bulk delete: deleteUser for each account, one at a time, so every one
   * gets the same checks and clean-up (team seats, Assisted Hiring,
   * verification files, sessions, audit pseudonymisation). An account it
   * refuses (an employer who still owns a team, files storage didn't delete)
   * is listed with the reason; the rest are deleted.
   */
  async bulkDeleteUsers(userIds: string[], adminId: string, actorRole?: Role) {
    const users = await prisma.user.findMany({
      where: { id: { in: userIds }, ...this.bulkTargetScope(actorRole), NOT: { id: adminId } },
      select: { id: true, email: true },
    });

    if (users.length === 0) throw new AppError('None of the selected accounts can be deleted', 404);

    const deleted: string[] = [];
    const refused: Array<{ id: string; email: string; reason: string }> = [];
    for (const user of users) {
      try {
        await this.deleteUser(user.id, adminId);
        deleted.push(user.id);
      } catch (err) {
        refused.push({
          id: user.id,
          email: user.email,
          reason: err instanceof AppError ? err.message : "It couldn't be deleted",
        });
      }
    }

    // Ids only: a deleted account's personal data leaves the audit trail
    await prisma.auditLog.create({
      data: sealAuditEntry({
        action: 'BULK_DELETE_USERS',
        entity: 'User',
        performedBy: adminId,
        details: {
          userIds: deleted,
          count: deleted.length,
          refused: refused.map((r) => ({ id: r.id, reason: r.reason })),
        },
      }),
    });

    return { success: true, count: deleted.length, refused };
  }
}

export const adminService = new AdminService();
