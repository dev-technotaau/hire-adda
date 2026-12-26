import { prisma } from '../config/prisma';
import { sealAuditEntry } from './audit-seal';
import redis from '../config/redis';
import { Role } from '@prisma/client';
import { AppError } from '../middleware/error';
import { hashPassword, verifyPassword } from '../utils/password';
import logger from '../config/logger';
import {
  env,
  getOtpExpiryMinutes,
  getOtpMaxResendAttempts,
  getOtpResendCooldown,
} from '../config/env';
import { uploadImage, uploadOptions, deleteImage, extractPublicId } from '../config/cloudinary';
import { revokeAllUserTokens } from './token.service';
import { sessionService } from './session.service';
import { checkPasswordBreach, validatePasswordStrength } from '../utils/breach-detection';
import { hashToken, generateSecureToken } from '../utils/crypto';
import { issueCode, requireCode, subjectOf } from '../utils/one-time-code';
import { sendPhoneCode, smsCodeText } from './phone-code.service';
import { signInRoleParam } from './sign-in-account';
import { NUMBERS_UNCONFIRMED, forgetDevices } from './unconfirmed-account';
import { recentResends } from '../utils/otp-rate-limit';
import { emailQueue } from '../jobs/email.queue';
import {
  verifyEmail as verifyEmailTemplate,
  changeEmailOtp as changeEmailOtpTemplate,
  passwordResetOtp as passwordResetOtpTemplate,
  passwordReset as passwordResetLinkTemplate,
} from '../templates/email/auth';
import {
  checkNewCompany,
  createNewEmployerCompany,
  grantStarterPlan,
} from './new-employer-company';
import type { IdentityVerdict } from './company-identity.service';

class SuperAdminService {
  async createAdmin(data: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    mobileNumber?: string;
  }) {
    const existing = await prisma.user.findUnique({ where: { email: data.email } });
    if (existing) throw new AppError('Email already registered', 400);

    if (data.mobileNumber) {
      const dupMobile = await prisma.user.findUnique({
        where: { mobileNumber: data.mobileNumber },
      });
      if (dupMobile) throw new AppError('Mobile number already registered', 400);
    }

    /* Same password policy and duplicate checks self-registration runs. Before
       this, an account created from the super-admin panel only had to clear the
       schema's 8-character minimum — so a password rejected at /auth/register
       could be set here. `validatePasswordStrength` reads the same env-driven
       rules (PASSWORD_MIN_LENGTH, REQUIRE_UPPERCASE, …) both paths share. */
    const strengthCheck = validatePasswordStrength(data.password);
    if (!strengthCheck.isValid) {
      throw new AppError(strengthCheck.errors.join('. '), 400);
    }

    // Advisory only, exactly as in registration: a breached password is
    // surfaced to the operator, not blocked.
    const breachCheck = await checkPasswordBreach(data.password);

    const hashedPassword = await hashPassword(data.password);

    // A code for this email address
    const verification = await issueCode('verify-email', data.email);
    const verificationExpires = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

    const admin = await prisma.user.create({
      data: {
        email: data.email,
        password: hashedPassword,
        firstName: data.firstName,
        lastName: data.lastName,
        mobileNumber: data.mobileNumber ?? null,
        role: Role.ADMIN,
        isEmailVerified: false,
        emailVerificationToken: verification.hash,
        emailVerificationExpires: verificationExpires,
      },
      select: {
        id: true,
        email: true,
        role: true,
        firstName: true,
        lastName: true,
        createdAt: true,
      },
    });

    // Send verification email with OTP
    try {
      const emailContent = verifyEmailTemplate(
        verification.code,
        admin.id,
        signInRoleParam(admin.role)
      );
      await emailQueue.add('send-email', {
        to: data.email,
        subject: emailContent.subject,
        html: emailContent.html,
        text: emailContent.text,
      });
    } catch (error) {
      logger.error(`Failed to queue verification email for admin ${data.email}`, error);
    }

    logger.info(`Admin account created: ${data.email} (verification email sent)`);
    /* `breachWarning` mirrors what /auth/register returns: the account is created
       either way, but the operator is told the password appears in a known
       breach corpus so they can rotate it before handing it over. */
    return { ...admin, breachWarning: breachCheck.warning };
  }

  async listAdmins(page = 1, limit = 10) {
    const skip = (page - 1) * limit;
    const [admins, total] = await prisma.$transaction([
      prisma.user.findMany({
        where: { role: { in: [Role.ADMIN, Role.SUPER_ADMIN] } },
        select: {
          id: true,
          email: true,
          role: true,
          firstName: true,
          lastName: true,
          isActive: true,
          isSuspended: true,
          isEmailVerified: true,
          /* `mfaEnabled` was missing here, so every row arrived `undefined` and
             the Admin MFA tab rendered "MFA Disabled" + a "Setup MFA" button for
             admins who already had it on — including in the expanded row detail.
             The flag itself was always written correctly by enableMfa(); it just
             never left the server on this endpoint. */
          mfaEnabled: true,
          createdAt: true,
          lastLoginAt: true,
        },
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.user.count({ where: { role: { in: [Role.ADMIN, Role.SUPER_ADMIN] } } }),
    ]);
    const totalPages = Math.ceil(total / limit) || 1;
    return { items: admins, total, page, limit, totalPages, hasMore: page < totalPages };
  }

  async removeAdmin(adminId: string, superAdminId: string) {
    const admin = await prisma.user.findUnique({ where: { id: adminId } });
    if (!admin) throw new AppError('Admin not found', 404);
    if (admin.role === Role.SUPER_ADMIN) throw new AppError('Cannot remove a super admin', 403);
    if (admin.role !== Role.ADMIN) throw new AppError('User is not an admin', 400);

    // Strip PBAC access before demoting.
    //
    // Grants and role assignments survive a demotion — they key on the user
    // id, not the role — so a demoted admin's full permission set sat
    // dormant and unreachable. Promote that account back to ADMIN later (a
    // returning employee, a re-engaged contractor) and every old permission
    // silently reactivated, including anything since revoked from their
    // peers. Revoking here makes re-promotion start from zero, which is the
    // only defensible default.
    const { permissionService } = await import('./permission.service');
    const [grantCount, roleCount] = await Promise.all([
      prisma.adminPermissionGrant.count({ where: { adminId } }),
      prisma.adminRoleAssignment.count({ where: { adminId } }),
    ]);
    await permissionService.revokeAllGrants(adminId);

    await prisma.user.update({ where: { id: adminId }, data: { role: Role.CANDIDATE } });
    // Their signed-in tabs still carry the admin role; sign them out everywhere.
    await sessionService.endAllForAccount(adminId, 'role_changed');

    await prisma.auditLog.create({
      data: sealAuditEntry({
        action: 'REMOVE_ADMIN',
        entity: 'User',
        entityId: adminId,
        performedBy: superAdminId,
        details: { revokedGrants: grantCount, revokedRoles: roleCount },
      }),
    });

    logger.info(`Admin ${adminId} removed by super admin ${superAdminId}`);
  }

  async getSystemConfig() {
    const configs = await prisma.systemConfig.findMany({ orderBy: { key: 'asc' } });
    return Object.fromEntries(configs.map((c) => [c.key, c.value]));
  }

  async updateSystemConfig(key: string, value: any, adminId: string) {
    await prisma.systemConfig.upsert({
      where: { key },
      create: { key, value, updatedBy: adminId },
      update: { value, updatedBy: adminId },
    });

    await prisma.auditLog.create({
      data: sealAuditEntry({
        action: 'UPDATE_SYSTEM_CONFIG',
        entity: 'SystemConfig',
        entityId: key,
        performedBy: adminId,
        details: { value },
      }),
    });
  }

  // ── User Management ──

  async createUser(
    data: {
      email: string;
      password: string;
      firstName: string;
      lastName: string;
      role: Role;
      mobileNumber?: string;
      /** EMPLOYER: their company's name; the company is made with the account */
      companyName?: string;
      /** EMPLOYER: staff saw the companies it resembles and are making a separate one */
      companyIntent?: 'NEW';
      /** EMPLOYER: the keys of a "confirm it's a different business" answer */
      identityAcknowledged?: string[];
    },
    superAdminId: string,
    /**
     * The CALLER's role. Required to decide whether an ADMIN target is
     * permitted — see the guard below. Optional only so existing internal
     * callers keep compiling; omitting it is treated as the restrictive
     * case (non-super-admin), so the default fails closed.
     */
    actorRole?: Role
  ) {
    if (data.role === Role.SUPER_ADMIN) {
      throw new AppError('Cannot create super admin accounts', 403);
    }

    // A delegated ADMIN holding `users.create` must not be able to mint a
    // peer. This endpoint is otherwise a complete bypass of the
    // `superAdminOnly` lock on POST /admins and of the role-promotion lock
    // on PATCH /users/:id/role — both of which already close the same door
    // from a different side. Mirrors admin.service.ts#updateUserRole.
    if (data.role === Role.ADMIN && actorRole !== Role.SUPER_ADMIN) {
      throw new AppError(
        'Only a super-admin can create admin accounts.',
        403,
        'SUPER_ADMIN_REQUIRED'
      );
    }

    const existing = await prisma.user.findUnique({ where: { email: data.email } });
    if (existing) throw new AppError('Email already registered', 400);

    if (data.mobileNumber) {
      const dupMobile = await prisma.user.findUnique({
        where: { mobileNumber: data.mobileNumber },
      });
      if (dupMobile) throw new AppError('Mobile number already registered', 400);
    }

    /* An employer is made with their company, checked as at sign-up (16 Nov
       2026; services/new-employer-company.ts): a verified company's name or
       email domain is refused, and one that resembles others answers a 409
       until staff confirm it is a separate business. Before, only the login
       was made, with no company or free plan until the employer's onboarding. */
    const companyName = data.companyName?.trim() || null;
    let identity: IdentityVerdict | null = null;
    if (data.role === Role.EMPLOYER) {
      if (!companyName) {
        throw new AppError(
          'Enter the company name: an employer account is made with its company',
          400,
          'COMPANY_NAME_REQUIRED'
        );
      }
      identity = await checkNewCompany({
        companyName,
        email: data.email,
        companyIntent: data.companyIntent ?? null,
        identityAcknowledged: data.identityAcknowledged ?? null,
      });
    }

    /* Same password policy and duplicate checks self-registration runs. Before
       this, an account created from the super-admin panel only had to clear the
       schema's 8-character minimum — so a password rejected at /auth/register
       could be set here. `validatePasswordStrength` reads the same env-driven
       rules (PASSWORD_MIN_LENGTH, REQUIRE_UPPERCASE, …) both paths share. */
    const strengthCheck = validatePasswordStrength(data.password);
    if (!strengthCheck.isValid) {
      throw new AppError(strengthCheck.errors.join('. '), 400);
    }

    // Advisory only, exactly as in registration: a breached password is
    // surfaced to the operator, not blocked.
    const breachCheck = await checkPasswordBreach(data.password);

    const hashedPassword = await hashPassword(data.password);

    // A code for this email address
    const verification = await issueCode('verify-email', data.email);
    const verificationExpires = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

    const user = await prisma.user.create({
      data: {
        email: data.email,
        password: hashedPassword,
        firstName: data.firstName,
        lastName: data.lastName,
        mobileNumber: data.mobileNumber ?? null,
        role: data.role,
        isEmailVerified: false,
        emailVerificationToken: verification.hash,
        emailVerificationExpires: verificationExpires,
      },
      select: {
        id: true,
        email: true,
        role: true,
        firstName: true,
        lastName: true,
        createdAt: true,
      },
    });

    // Send verification email with OTP
    try {
      const emailContent = verifyEmailTemplate(
        verification.code,
        user.id,
        signInRoleParam(user.role)
      );
      await emailQueue.add('send-email', {
        to: data.email,
        subject: emailContent.subject,
        html: emailContent.html,
        text: emailContent.text,
      });
    } catch (error) {
      logger.error(`Failed to queue verification email for ${data.email}`, error);
    }

    // An employer's company and free plan, as at sign-up. They finish the
    // company (account type, PAN, details) in onboarding at first sign-in.
    let company: { id: string; companyName: string } | null = null;
    if (data.role === Role.EMPLOYER && companyName) {
      company = await createNewEmployerCompany({
        userId: user.id,
        companyName,
        identity,
      });
      grantStarterPlan(user.id, 'Auto-granted when staff created the employer account');
    }

    await prisma.auditLog.create({
      data: sealAuditEntry({
        action: 'CREATE_USER',
        entity: 'User',
        entityId: user.id,
        performedBy: superAdminId,
        details: {
          role: data.role,
          ...(company ? { companyId: company.id, companyName: company.companyName } : {}),
        },
      }),
    });

    logger.info(
      `User created by super admin: ${data.email} (${data.role}) (verification email sent)`
    );
    /* `breachWarning` mirrors what /auth/register returns: the account is created
       either way, but the operator is told the password appears in a known
       breach corpus so they can rotate it before handing it over. `company` is
       null for an employer only if it couldn't be made: they make it in
       onboarding then. */
    return { ...user, company, breachWarning: breachCheck.warning };
  }

  async updateUserProfile(
    userId: string,
    data: {
      firstName?: string;
      lastName?: string;
      email?: string;
      mobileNumber?: string | null;
      whatsappNumber?: string | null;
      isMobileVerified?: boolean;
      isWhatsappVerified?: boolean;
    },
    superAdminId: string,
    /**
     * The CALLER's role and id, used to enforce the `credentials.*` split
     * below. Optional so existing internal callers keep compiling; omitting
     * `actorRole` is treated as the restrictive case, so the default fails
     * closed.
     */
    actorRole?: Role,
    actorId?: string
  ) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppError('User not found', 404);
    if (user.role === Role.SUPER_ADMIN && userId !== superAdminId) {
      throw new AppError('Cannot modify another super admin', 403);
    }

    // ADMIN accounts must use OTP-verified routes for contact info changes
    if (user.role === Role.ADMIN) {
      const blocked = [
        'email',
        'mobileNumber',
        'whatsappNumber',
        'isMobileVerified',
        'isWhatsappVerified',
      ] as const;
      for (const field of blocked) {
        if (data[field] !== undefined) {
          throw new AppError(
            `Cannot directly modify ${field} for admin accounts. Use the verified management endpoints.`,
            400
          );
        }
      }
    }

    // ── Credential fields need the credential permission, not `profile.edit` ──
    //
    // This route is gated on `users.candidates.profile.edit` /
    // `users.employers.company.edit` — ordinary help-desk grants. But the
    // payload also carries email, mobile, WhatsApp and their verified flags,
    // which the registry deliberately splits into a SEPARATE `credentials.*`
    // group precisely so a help-desk role cannot rotate someone's login out
    // from under them (see config/permissions.ts, credentialsGroup).
    //
    // Without this, an admin with only `profile.edit` could set a candidate's
    // email to an address they control — `isEmailVerified` is never reset, so
    // the new address inherits verified status — then run a password reset and
    // take the account over. The mobile path is the same via SMS OTP.
    //
    // Super-admins short-circuit inside `hasCallerPermission`.
    if (actorRole !== Role.SUPER_ADMIN && actorId) {
      const subject = user.role === Role.EMPLOYER ? 'users.employers' : 'users.candidates';
      const needs: [boolean, string][] = [
        [data.email !== undefined, `${subject}.credentials.email`],
        [
          data.mobileNumber !== undefined || data.isMobileVerified !== undefined,
          `${subject}.credentials.mobile`,
        ],
        [
          data.whatsappNumber !== undefined || data.isWhatsappVerified !== undefined,
          `${subject}.credentials.whatsapp`,
        ],
      ];
      for (const [touched, key] of needs) {
        if (!touched) continue;
        const { can } = await import('./permission.service');
        if (!(await can(actorId, actorRole ?? 'ADMIN', key))) {
          throw new AppError(
            `Changing this contact field requires the "${key}" permission.`,
            403,
            'PERMISSION_DENIED'
          );
        }
      }
    }

    if (data.email && data.email !== user.email) {
      const existing = await prisma.user.findUnique({ where: { email: data.email } });
      if (existing) throw new AppError('Email already in use', 400);
    }

    // Mobile uniqueness check
    if (
      data.mobileNumber !== undefined &&
      data.mobileNumber !== null &&
      data.mobileNumber !== user.mobileNumber
    ) {
      const existing = await prisma.user.findFirst({
        where: { mobileNumber: data.mobileNumber, NOT: { id: userId } },
      });
      if (existing) throw new AppError('Mobile number already in use', 409);
    }

    const updateData: Record<string, unknown> = {};
    if (data.firstName) updateData.firstName = data.firstName;
    if (data.lastName) updateData.lastName = data.lastName;
    if (data.email) {
      updateData.email = data.email;
      // A rotated address must be re-proven. Without this the new email
      // inherited the old one's verified status, so an operator-set address
      // was immediately usable for sign-in and password reset.
      if (data.email !== user.email) updateData.isEmailVerified = false;
    }

    // Mobile number handling
    if (data.mobileNumber !== undefined) {
      updateData.mobileNumber = data.mobileNumber; // null removes it
      if (data.mobileNumber === null) {
        // Removing number → clear verified
        updateData.isMobileVerified = false;
      } else if (data.mobileNumber !== user.mobileNumber) {
        // Number changed → reset verified unless explicitly set true
        updateData.isMobileVerified = data.isMobileVerified === true ? true : false;
      }
    }
    if (data.isMobileVerified !== undefined && updateData.isMobileVerified === undefined) {
      const effectiveMobile =
        data.mobileNumber !== undefined ? data.mobileNumber : user.mobileNumber;
      if (data.isMobileVerified && !effectiveMobile) {
        throw new AppError('Cannot verify mobile without a number', 400);
      }
      updateData.isMobileVerified = data.isMobileVerified;
    }

    // WhatsApp number handling
    if (data.whatsappNumber !== undefined) {
      updateData.whatsappNumber = data.whatsappNumber;
      if (data.whatsappNumber === null) {
        updateData.isWhatsappVerified = false;
      } else if (data.whatsappNumber !== user.whatsappNumber) {
        updateData.isWhatsappVerified = data.isWhatsappVerified === true ? true : false;
      }
    }
    if (data.isWhatsappVerified !== undefined && updateData.isWhatsappVerified === undefined) {
      const effectiveWhatsapp =
        data.whatsappNumber !== undefined ? data.whatsappNumber : user.whatsappNumber;
      if (data.isWhatsappVerified && !effectiveWhatsapp) {
        throw new AppError('Cannot verify WhatsApp without a number', 400);
      }
      updateData.isWhatsappVerified = data.isWhatsappVerified;
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: updateData,
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        mobileNumber: true,
        isMobileVerified: true,
        whatsappNumber: true,
        isWhatsappVerified: true,
      },
    });

    await prisma.auditLog.create({
      data: sealAuditEntry({
        action: 'UPDATE_USER_PROFILE',
        entity: 'User',
        entityId: userId,
        performedBy: superAdminId,
        details: JSON.parse(JSON.stringify(data)),
      }),
    });

    return updated;
  }

  async sendAdminPasswordResetOtp(userId: string, superAdminId: string) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppError('User not found', 404);
    if (user.role === Role.ADMIN) {
      throw new AppError(
        'Admin accounts require verified password change. Use the /password/initiate endpoint.',
        400
      );
    }
    if (user.role === Role.SUPER_ADMIN && userId !== superAdminId) {
      throw new AppError('Cannot reset another super admin password', 403);
    }

    // Kept in the email code's column, but it's its own purpose: it can't
    // confirm an email, so it can't sign anyone in
    const { code: otp, hash } = await issueCode('staff-reset-password', userId);
    const minutes = 10;
    const expires = new Date(Date.now() + minutes * 60 * 1000);

    await prisma.user.update({
      where: { id: userId },
      data: { emailVerificationToken: hash, emailVerificationExpires: expires },
    });

    try {
      const emailContent = passwordResetOtpTemplate(otp, minutes);
      await emailQueue.add('send-email', {
        to: user.email,
        subject: emailContent.subject,
        html: emailContent.html,
        text: emailContent.text,
      });
    } catch (error) {
      logger.error(`Failed to queue password reset OTP email for ${user.email}`, error);
    }

    logger.info(`Password reset OTP sent to ${user.email} by super admin ${superAdminId}`);
  }

  async adminResetPassword(userId: string, newPassword: string, otp: string, superAdminId: string) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppError('User not found', 404);
    if (user.role === Role.ADMIN) {
      throw new AppError(
        'Admin accounts require verified password change. Use the /password/confirm endpoint.',
        400
      );
    }
    if (user.role === Role.SUPER_ADMIN && userId !== superAdminId) {
      throw new AppError('Cannot change another super admin password', 403);
    }

    // First, so a password that won't do doesn't use up one of the code's tries
    const strengthCheck = validatePasswordStrength(newPassword);
    if (!strengthCheck.isValid) throw new AppError(strengthCheck.errors.join('. '), 400);

    if (!user.emailVerificationToken || !user.emailVerificationExpires) {
      throw new AppError('No verification code found. Please request a new one.', 400);
    }
    await requireCode({
      purpose: 'staff-reset-password',
      subject: userId,
      code: otp,
      stored: user.emailVerificationToken,
      expiresAt: user.emailVerificationExpires,
    });

    const hashedPassword = await hashPassword(newPassword);
    await prisma.user.update({
      where: { id: userId },
      data: {
        password: hashedPassword,
        emailVerificationToken: null,
        emailVerificationExpires: null,
        // The code went to the address of an account nobody had confirmed: as
        // for a reset of their own (unconfirmed-account.ts)
        ...(user.isEmailVerified ? {} : NUMBERS_UNCONFIRMED),
      },
    });

    await revokeAllUserTokens(userId);
    await sessionService.revokeAllSessions(userId);
    void sessionService.announceEnded({ userId }, 'revoked');
    if (!user.isEmailVerified) await forgetDevices(prisma, userId);

    await prisma.auditLog.create({
      data: sealAuditEntry({
        action: 'ADMIN_RESET_PASSWORD',
        entity: 'User',
        entityId: userId,
        performedBy: superAdminId,
      }),
    });

    logger.info(`Password reset by super admin for user ${userId}`);
  }

  async uploadUserAvatar(userId: string, file: Express.Multer.File, superAdminId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { candidateProfile: true },
    });
    if (!user) throw new AppError('User not found', 404);

    const uploadResult = await uploadImage(file.buffer, uploadOptions.profileImage);
    const avatarUrl = uploadResult.secure_url;

    // Delete old avatar from Cloudinary
    if (user.avatar) {
      const oldPublicId = extractPublicId(user.avatar);
      if (oldPublicId) deleteImage(oldPublicId).catch(() => {});
    }

    if (user.candidateProfile) {
      await prisma.$transaction([
        prisma.user.update({ where: { id: userId }, data: { avatar: avatarUrl } }),
        prisma.candidateProfile.update({ where: { userId }, data: { profileImage: avatarUrl } }),
      ]);
      // A photo is one of the profile's extras
      const { refreshProfileCompletenessLater } = await import('./profile-completeness');
      refreshProfileCompletenessLater(userId);
    } else {
      await prisma.user.update({ where: { id: userId }, data: { avatar: avatarUrl } });
    }

    await prisma.auditLog.create({
      data: sealAuditEntry({
        action: 'UPLOAD_USER_AVATAR',
        entity: 'User',
        entityId: userId,
        performedBy: superAdminId,
      }),
    });

    return { avatar: avatarUrl };
  }

  async removeUserAvatar(userId: string, superAdminId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { candidateProfile: true },
    });
    if (!user) throw new AppError('User not found', 404);

    if (user.candidateProfile) {
      await prisma.$transaction([
        prisma.user.update({ where: { id: userId }, data: { avatar: null } }),
        prisma.candidateProfile.update({ where: { userId }, data: { profileImage: null } }),
      ]);
      const { refreshProfileCompletenessLater } = await import('./profile-completeness');
      refreshProfileCompletenessLater(userId);
    } else {
      await prisma.user.update({ where: { id: userId }, data: { avatar: null } });
    }

    // Delete from Cloudinary
    if (user.avatar) {
      const publicId = extractPublicId(user.avatar);
      if (publicId) deleteImage(publicId).catch(() => {});
    }

    await prisma.auditLog.create({
      data: sealAuditEntry({
        action: 'REMOVE_USER_AVATAR',
        entity: 'User',
        entityId: userId,
        performedBy: superAdminId,
      }),
    });
  }

  async getUserSessions(userId: string) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppError('User not found', 404);
    return sessionService.listActiveSessions(userId);
  }

  async revokeUserSessions(userId: string, superAdminId: string) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppError('User not found', 404);
    if (user.role === Role.SUPER_ADMIN && userId !== superAdminId) {
      throw new AppError('Cannot revoke another super admin sessions', 403);
    }

    await revokeAllUserTokens(userId);
    await sessionService.revokeAllSessions(userId);
    void sessionService.announceEnded({ userId }, 'revoked');

    await prisma.auditLog.create({
      data: sealAuditEntry({
        action: 'REVOKE_USER_SESSIONS',
        entity: 'User',
        entityId: userId,
        performedBy: superAdminId,
      }),
    });

    logger.info(`All sessions revoked for user ${userId} by super admin ${superAdminId}`);
  }

  async revokeUserSession(userId: string, sessionId: string, superAdminId: string) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppError('User not found', 404);
    if (user.role === Role.SUPER_ADMIN && userId !== superAdminId) {
      throw new AppError('Cannot revoke another super admin session', 403);
    }

    await sessionService.revokeSession(userId, sessionId);
    void sessionService.announceEnded({ sessionIds: [sessionId] }, 'revoked');

    await prisma.auditLog.create({
      data: sealAuditEntry({
        action: 'REVOKE_USER_SESSION',
        entity: 'User',
        entityId: userId,
        performedBy: superAdminId,
        details: { sessionId },
      }),
    });

    logger.info(`Session ${sessionId} revoked for user ${userId} by super admin ${superAdminId}`);
  }

  async deactivateUser(userId: string, superAdminId: string) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppError('User not found', 404);
    if (user.role === Role.SUPER_ADMIN) throw new AppError('Cannot deactivate a super admin', 403);
    if (userId === superAdminId) throw new AppError('Cannot deactivate yourself', 400);

    await prisma.user.update({ where: { id: userId }, data: { isActive: false } });
    // Signed out everywhere at once, not on each device's next request.
    await sessionService.endAllForAccount(userId, 'account_deactivated');

    await prisma.auditLog.create({
      data: sealAuditEntry({
        action: 'DEACTIVATE_USER',
        entity: 'User',
        entityId: userId,
        performedBy: superAdminId,
      }),
    });

    // Tell them (email + WhatsApp; they can't sign in to see anything else)
    void import('./notification.service')
      .then(({ notificationService }) => notificationService.notifyUserDeactivated(userId))
      .catch(() => {});

    logger.info(`User ${userId} deactivated by super admin ${superAdminId}`);
  }

  /**
   * Email the account a one-hour link to set a new password itself
   * (templates/email/auth#passwordReset), so staff never choose or see it. The
   * link opens /auth/reset-password, which the account's own reset uses too;
   * a newer code or link replaces this one.
   */
  async sendPasswordResetLink(userId: string, superAdminId: string) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppError('User not found', 404);
    if (user.role === Role.ADMIN) {
      throw new AppError(
        'Admin accounts require verified password change. Use the /password/initiate endpoint.',
        400
      );
    }
    if (user.role === Role.SUPER_ADMIN && userId !== superAdminId) {
      throw new AppError('Cannot reset another super admin password', 403);
    }
    if (!user.isActive || user.isSuspended) {
      throw new AppError('Reactivate this account before sending a reset link', 400);
    }

    const token = generateSecureToken(32);
    await prisma.user.update({
      where: { id: userId },
      data: {
        passwordResetToken: hashToken(token),
        passwordResetExpires: new Date(Date.now() + 60 * 60 * 1000), // 1 hour, as the email says
      },
    });

    const frontend = (process.env.FRONTEND_URL || 'https://hireadda.in').replace(/\/+$/, '');
    const emailContent = passwordResetLinkTemplate(
      // Names whose sign-in it is, so the page's "Go to Login" opens that one
      `${frontend}/auth/reset-password?token=${token}&role=${signInRoleParam(user.role)}`
    );
    await emailQueue.add('send-email', {
      to: user.email,
      subject: emailContent.subject,
      html: emailContent.html,
      text: emailContent.text,
    });

    logger.info(`Password reset link sent to user ${userId} by super admin ${superAdminId}`);
    return { email: user.email };
  }

  // ── Admin Email / Mobile / WhatsApp Managed Verification ──

  private enforceResendLimits(lastSentAt: Date | null, resendCount: number): void {
    const cooldown = getOtpResendCooldown();
    const maxAttempts = getOtpMaxResendAttempts();
    if (recentResends(lastSentAt, resendCount) >= maxAttempts) {
      throw new AppError(
        'Maximum resend attempts reached. Please try again later.',
        429,
        'OTP_MAX_RESEND'
      );
    }
    if (lastSentAt) {
      const elapsed = (Date.now() - lastSentAt.getTime()) / 1000;
      if (elapsed < cooldown) {
        const remaining = Math.ceil(cooldown - elapsed);
        throw new AppError(
          `Please wait ${remaining} seconds before requesting another code`,
          429,
          'OTP_COOLDOWN'
        );
      }
    }
  }

  private async verifySuperAdminPassword(superAdminId: string, password: string): Promise<void> {
    const admin = await prisma.user.findUnique({
      where: { id: superAdminId },
      select: { password: true },
    });
    if (!admin?.password) throw new AppError('Super admin password not found', 500);
    const valid = await verifyPassword(password, admin.password);
    if (!valid) throw new AppError('Invalid password', 401);
  }

  private async verifyTargetIsAdmin(userId: string) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppError('User not found', 404);
    if (user.role !== Role.ADMIN) {
      throw new AppError('This operation is only available for admin accounts', 400);
    }
    return user;
  }

  // ── Email ──

  async initiateAdminEmailChange(
    targetUserId: string,
    data: { newEmail: string; password: string },
    superAdminId: string
  ) {
    const user = await this.verifyTargetIsAdmin(targetUserId);
    await this.verifySuperAdminPassword(superAdminId, data.password);

    const newEmail = data.newEmail.toLowerCase();
    if (newEmail === user.email) {
      throw new AppError('New email must be different from current email', 400);
    }

    const existing = await prisma.user.findUnique({ where: { email: newEmail } });
    if (existing) throw new AppError('Email already in use', 400);

    // A code for this account and this new address. To the NEW address, the
    // code alone: until 30 Nov 2026 the email's button signed whoever opened it
    // in as this admin, even at a mistyped address
    const { code, hash } = await issueCode('change-email', subjectOf(targetUserId, newEmail));

    await prisma.user.update({
      where: { id: targetUserId },
      data: {
        pendingEmail: newEmail,
        emailVerificationToken: hash,
        emailVerificationExpires: new Date(Date.now() + getOtpExpiryMinutes() * 60 * 1000),
        emailOtpResendCount: 0,
        emailOtpLastSentAt: new Date(),
      },
    });

    try {
      const emailContent = changeEmailOtpTemplate(code);
      await emailQueue.add('send-email', {
        to: newEmail,
        subject: emailContent.subject,
        html: emailContent.html,
        text: emailContent.text,
      });
    } catch (error) {
      logger.error(`Failed to send admin email change OTP to ${newEmail}`, error);
    }

    await prisma.auditLog.create({
      data: sealAuditEntry({
        action: 'ADMIN_EMAIL_CHANGE_INITIATED',
        entity: 'User',
        entityId: targetUserId,
        performedBy: superAdminId,
        details: { newEmail },
      }),
    });

    logger.info(
      `Admin email change initiated for ${targetUserId} to ${newEmail} by super admin ${superAdminId}`
    );
  }

  async confirmAdminEmailChange(targetUserId: string, otp: string, superAdminId: string) {
    const user = await this.verifyTargetIsAdmin(targetUserId);
    if (!user.pendingEmail) throw new AppError('No pending email change', 400);

    await requireCode({
      purpose: 'change-email',
      subject: subjectOf(targetUserId, user.pendingEmail),
      code: otp,
      stored: user.emailVerificationToken,
      expiresAt: user.emailVerificationExpires,
    });

    const oldEmail = user.email;

    await prisma.$transaction(async (tx) => {
      const existingUser = await tx.user.findUnique({ where: { email: user.pendingEmail! } });
      if (existingUser) throw new AppError('Email already in use', 400);

      await tx.user.update({
        where: { id: targetUserId },
        data: {
          email: user.pendingEmail!,
          isEmailVerified: true,
          pendingEmail: null,
          emailVerificationToken: null,
          emailVerificationExpires: null,
          emailOtpResendCount: 0,
          emailOtpLastSentAt: null,
        },
      });
    });

    // Notify old email
    try {
      const { emailChanged } = await import('../templates/email/security');
      const tmpl = emailChanged(user.firstName || 'there', user.pendingEmail!);
      await emailQueue.add('send-email', {
        to: oldEmail,
        subject: tmpl.subject,
        html: tmpl.html,
        text: tmpl.text,
      });
    } catch (error) {
      logger.error('Failed to send admin email change notification', error);
    }
    // And in the bell, pushed to their devices (since 11 Nov 2026)
    void import('./notification.service').then(({ notificationService }) =>
      notificationService.notifySecurityChange(targetUserId, {
        title: 'Email address changed',
        message:
          "A super admin changed the email address on your account. If you didn't expect this, ask them about it.",
      })
    );

    await prisma.auditLog.create({
      data: sealAuditEntry({
        action: 'ADMIN_EMAIL_CHANGED',
        entity: 'User',
        entityId: targetUserId,
        performedBy: superAdminId,
        details: { oldEmail, newEmail: user.pendingEmail },
      }),
    });

    logger.info(
      `Admin email changed for ${targetUserId} from ${oldEmail} to ${user.pendingEmail} by ${superAdminId}`
    );
  }

  async resendAdminEmailOtp(targetUserId: string, superAdminId: string) {
    const user = await this.verifyTargetIsAdmin(targetUserId);
    if (!user.pendingEmail) throw new AppError('No pending email change', 400);

    this.enforceResendLimits(user.emailOtpLastSentAt, user.emailOtpResendCount);

    const { code, hash } = await issueCode(
      'change-email',
      subjectOf(targetUserId, user.pendingEmail)
    );

    await prisma.user.update({
      where: { id: targetUserId },
      data: {
        emailVerificationToken: hash,
        emailVerificationExpires: new Date(Date.now() + getOtpExpiryMinutes() * 60 * 1000),
        emailOtpResendCount: recentResends(user.emailOtpLastSentAt, user.emailOtpResendCount) + 1,
        emailOtpLastSentAt: new Date(),
      },
    });

    try {
      const emailContent = changeEmailOtpTemplate(code);
      await emailQueue.add('send-email', {
        to: user.pendingEmail,
        subject: emailContent.subject,
        html: emailContent.html,
        text: emailContent.text,
      });
    } catch (error) {
      logger.error('Failed to resend admin email OTP', error);
    }

    logger.info(`Resent admin email OTP for ${targetUserId} by ${superAdminId}`);
  }

  // ── Mobile ──

  async initiateAdminMobileChange(
    targetUserId: string,
    data: { mobileNumber: string; password?: string },
    superAdminId: string
  ) {
    const user = await this.verifyTargetIsAdmin(targetUserId);

    // If admin already has a mobile, require super admin password (this is a "change")
    if (user.mobileNumber) {
      if (!data.password) {
        throw new AppError('Password is required when changing an existing mobile number', 400);
      }
      await this.verifySuperAdminPassword(superAdminId, data.password);
    }

    if (data.mobileNumber === user.mobileNumber) {
      throw new AppError('New mobile number must be different from current number', 400);
    }

    const existing = await prisma.user.findFirst({
      where: { mobileNumber: data.mobileNumber, NOT: { id: targetUserId } },
    });
    if (existing) throw new AppError('Mobile number already in use', 409);

    // A code for this account and this new number, sent to the new number
    await sendPhoneCode({
      purpose: 'change-mobile',
      subject: subjectOf(targetUserId, data.mobileNumber),
      to: data.mobileNumber,
      minutes: getOtpExpiryMinutes(),
      text: smsCodeText.verify,
      smsPurpose: 'otp.admin_mobile_change',
      userId: targetUserId,
      save: (stored, expiresAt) =>
        prisma.user.update({
          where: { id: targetUserId },
          data: {
            pendingMobileNumber: data.mobileNumber,
            mobileVerificationToken: stored,
            mobileVerificationExpires: expiresAt,
            mobileOtpResendCount: 0,
            mobileOtpLastSentAt: new Date(),
          },
        }),
    });

    await prisma.auditLog.create({
      data: sealAuditEntry({
        action: user.mobileNumber ? 'ADMIN_MOBILE_CHANGE_INITIATED' : 'ADMIN_MOBILE_ADD_INITIATED',
        entity: 'User',
        entityId: targetUserId,
        performedBy: superAdminId,
        details: { mobileNumber: data.mobileNumber },
      }),
    });

    logger.info(`Admin mobile change initiated for ${targetUserId} by ${superAdminId}`);
  }

  async confirmAdminMobileChange(targetUserId: string, otp: string, superAdminId: string) {
    const user = await this.verifyTargetIsAdmin(targetUserId);
    if (!user.pendingMobileNumber) throw new AppError('No pending mobile number change', 400);

    await requireCode({
      purpose: 'change-mobile',
      subject: subjectOf(targetUserId, user.pendingMobileNumber),
      code: otp,
      stored: user.mobileVerificationToken,
      expiresAt: user.mobileVerificationExpires,
      sentTo: user.pendingMobileNumber,
    });

    const hasSeparateWhatsapp = !!user.whatsappNumber;

    await prisma.$transaction(async (tx) => {
      const existing = await tx.user.findFirst({
        where: { mobileNumber: user.pendingMobileNumber! },
      });
      if (existing) throw new AppError('Mobile number already in use', 409);

      await tx.user.update({
        where: { id: targetUserId },
        data: {
          mobileNumber: user.pendingMobileNumber,
          isMobileVerified: true,
          // Reset WhatsApp if using mobile for WhatsApp (no separate whatsapp number)
          ...(hasSeparateWhatsapp
            ? {}
            : {
                isWhatsappVerified: false,
                whatsappVerificationToken: null,
                whatsappVerificationExpires: null,
                whatsappOtpResendCount: 0,
                whatsappOtpLastSentAt: null,
              }),
          pendingMobileNumber: null,
          mobileVerificationToken: null,
          mobileVerificationExpires: null,
          mobileOtpResendCount: 0,
          mobileOtpLastSentAt: null,
        },
      });
    });

    await prisma.auditLog.create({
      data: sealAuditEntry({
        action: 'ADMIN_MOBILE_CHANGED',
        entity: 'User',
        entityId: targetUserId,
        performedBy: superAdminId,
        details: { mobileNumber: user.pendingMobileNumber, whatsappReset: !hasSeparateWhatsapp },
      }),
    });

    logger.info(
      `Admin mobile changed for ${targetUserId} to ${user.pendingMobileNumber} by ${superAdminId}`
    );
  }

  async resendAdminMobileOtp(targetUserId: string, superAdminId: string) {
    const user = await this.verifyTargetIsAdmin(targetUserId);
    if (!user.pendingMobileNumber) throw new AppError('No pending mobile number change', 400);

    this.enforceResendLimits(user.mobileOtpLastSentAt, user.mobileOtpResendCount);

    await sendPhoneCode({
      purpose: 'change-mobile',
      subject: subjectOf(targetUserId, user.pendingMobileNumber),
      to: user.pendingMobileNumber,
      minutes: getOtpExpiryMinutes(),
      text: smsCodeText.verify,
      smsPurpose: 'otp.admin_mobile_change_resend',
      userId: targetUserId,
      save: (stored, expiresAt) =>
        prisma.user.update({
          where: { id: targetUserId },
          data: {
            mobileVerificationToken: stored,
            mobileVerificationExpires: expiresAt,
            mobileOtpResendCount:
              recentResends(user.mobileOtpLastSentAt, user.mobileOtpResendCount) + 1,
            mobileOtpLastSentAt: new Date(),
          },
        }),
    });

    logger.info(`Resent admin mobile OTP for ${targetUserId} by ${superAdminId}`);
  }

  async removeAdminMobile(targetUserId: string, superAdminId: string) {
    const user = await this.verifyTargetIsAdmin(targetUserId);
    if (!user.mobileNumber) throw new AppError('Admin has no mobile number to remove', 400);

    const hasSeparateWhatsapp = !!user.whatsappNumber;

    await prisma.user.update({
      where: { id: targetUserId },
      data: {
        mobileNumber: null,
        isMobileVerified: false,
        pendingMobileNumber: null,
        mobileVerificationToken: null,
        mobileVerificationExpires: null,
        mobileOtpResendCount: 0,
        mobileOtpLastSentAt: null,
        // Reset WhatsApp if using mobile for WhatsApp
        ...(hasSeparateWhatsapp
          ? {}
          : {
              isWhatsappVerified: false,
              whatsappVerificationToken: null,
              whatsappVerificationExpires: null,
              whatsappOtpResendCount: 0,
              whatsappOtpLastSentAt: null,
            }),
      },
    });

    await prisma.auditLog.create({
      data: sealAuditEntry({
        action: 'ADMIN_MOBILE_REMOVED',
        entity: 'User',
        entityId: targetUserId,
        performedBy: superAdminId,
      }),
    });

    logger.info(`Admin mobile removed for ${targetUserId} by ${superAdminId}`);
  }

  // ── WhatsApp ──

  async initiateAdminWhatsappVerify(
    targetUserId: string,
    data: { mobileNumber: string; whatsappNumber?: string },
    superAdminId: string
  ) {
    const user = await this.verifyTargetIsAdmin(targetUserId);
    if (!user.mobileNumber && !data.mobileNumber) {
      throw new AppError('No mobile number provided', 400);
    }

    const effectiveMobile = data.mobileNumber || user.mobileNumber!;
    const targetNumber = data.whatsappNumber || effectiveMobile;

    // Block if already verified with same number
    if (user.isWhatsappVerified) {
      const currentWhatsapp = user.whatsappNumber || user.mobileNumber;
      if (targetNumber === currentWhatsapp) {
        throw new AppError('WhatsApp already verified with this number', 400);
      }
    }

    const separateWhatsapp =
      data.whatsappNumber && data.whatsappNumber !== effectiveMobile ? data.whatsappNumber : null;

    if (separateWhatsapp) {
      const existing = await prisma.user.findFirst({
        where: { whatsappNumber: separateWhatsapp, id: { not: targetUserId } },
      });
      if (existing) {
        throw new AppError('This WhatsApp number is already in use by another account', 400);
      }
    }

    this.enforceResendLimits(user.whatsappOtpLastSentAt, user.whatsappOtpResendCount);

    const { code: otp, hash } = await issueCode(
      'verify-whatsapp',
      subjectOf(targetUserId, targetNumber)
    );
    const expiryMinutes = getOtpExpiryMinutes();

    await redis.set(
      `whatsapp:pending:${targetUserId}`,
      JSON.stringify({ number: separateWhatsapp, targetNumber }),
      'EX',
      expiryMinutes * 60
    );

    await prisma.user.update({
      where: { id: targetUserId },
      data: {
        whatsappVerificationToken: hash,
        whatsappVerificationExpires: new Date(Date.now() + expiryMinutes * 60 * 1000),
        whatsappOtpResendCount:
          recentResends(user.whatsappOtpLastSentAt, user.whatsappOtpResendCount) + 1,
        whatsappOtpLastSentAt: new Date(),
      },
    });

    try {
      const { otpWhatsapp } = await import('../templates/whatsapp');
      const { whatsappQueue } = await import('../jobs/whatsapp.queue');
      const tmpl = otpWhatsapp(otp);
      await whatsappQueue.add('send-whatsapp', {
        to: targetNumber,
        templateName: tmpl.templateName,
        components: tmpl.components,
        userId: targetUserId,
      });
    } catch (error) {
      logger.error('Failed to send admin WhatsApp OTP', error);
    }

    await prisma.auditLog.create({
      data: sealAuditEntry({
        action: 'ADMIN_WHATSAPP_VERIFY_INITIATED',
        entity: 'User',
        entityId: targetUserId,
        performedBy: superAdminId,
        details: { targetNumber },
      }),
    });

    logger.info(
      `Admin WhatsApp OTP sent to ${targetNumber} for ${targetUserId} by ${superAdminId}`
    );
  }

  async initiateAdminWhatsappChange(
    targetUserId: string,
    data: { newWhatsappNumber: string; password: string },
    superAdminId: string
  ) {
    const user = await this.verifyTargetIsAdmin(targetUserId);
    await this.verifySuperAdminPassword(superAdminId, data.password);

    const currentWhatsapp = user.whatsappNumber || user.mobileNumber;
    if (data.newWhatsappNumber === currentWhatsapp) {
      throw new AppError('New WhatsApp number must be different from current', 400);
    }

    const storeNumber =
      data.newWhatsappNumber === user.mobileNumber ? null : data.newWhatsappNumber;
    const targetNumber = data.newWhatsappNumber;

    if (storeNumber) {
      const existing = await prisma.user.findFirst({
        where: { whatsappNumber: storeNumber, id: { not: targetUserId } },
      });
      if (existing) {
        throw new AppError('This WhatsApp number is already in use by another account', 400);
      }
    }

    const { code: otp, hash } = await issueCode(
      'verify-whatsapp',
      subjectOf(targetUserId, targetNumber)
    );
    const expiryMinutes = getOtpExpiryMinutes();

    await redis.set(
      `whatsapp:pending:${targetUserId}`,
      JSON.stringify({ number: storeNumber, targetNumber }),
      'EX',
      expiryMinutes * 60
    );

    await prisma.user.update({
      where: { id: targetUserId },
      data: {
        whatsappVerificationToken: hash,
        whatsappVerificationExpires: new Date(Date.now() + expiryMinutes * 60 * 1000),
        whatsappOtpResendCount:
          recentResends(user.whatsappOtpLastSentAt, user.whatsappOtpResendCount) + 1,
        whatsappOtpLastSentAt: new Date(),
      },
    });

    if (env.NODE_ENV !== 'production') {
      logger.info(`DEV: Admin WhatsApp change OTP for ${targetNumber}: ${otp}`);
    }

    try {
      const { otpWhatsapp } = await import('../templates/whatsapp');
      const { whatsappQueue } = await import('../jobs/whatsapp.queue');
      const tmpl = otpWhatsapp(otp);
      await whatsappQueue.add('send-whatsapp', {
        to: targetNumber,
        templateName: tmpl.templateName,
        components: tmpl.components,
        userId: targetUserId,
      });
    } catch (error) {
      logger.error('Failed to send admin WhatsApp change OTP', error);
    }

    await prisma.auditLog.create({
      data: sealAuditEntry({
        action: 'ADMIN_WHATSAPP_CHANGE_INITIATED',
        entity: 'User',
        entityId: targetUserId,
        performedBy: superAdminId,
        details: { targetNumber },
      }),
    });

    logger.info(
      `Admin WhatsApp change initiated for ${targetUserId} to ${targetNumber} by ${superAdminId}`
    );
  }

  async confirmAdminWhatsappOtp(targetUserId: string, otp: string, superAdminId: string) {
    const user = await this.verifyTargetIsAdmin(targetUserId);

    // The number the code went to (kept as it was sent). Without it, nothing
    // says which number the code proves, so it proves none
    const pendingKey = `whatsapp:pending:${targetUserId}`;
    const pendingData = await redis.get(pendingKey);
    if (!pendingData) {
      throw new AppError('This code has expired. Send a new one.', 400, 'CODE_EXPIRED');
    }
    const pending = JSON.parse(pendingData) as { number: string | null; targetNumber: string };
    await requireCode({
      purpose: 'verify-whatsapp',
      subject: subjectOf(targetUserId, pending.targetNumber),
      code: otp,
      stored: user.whatsappVerificationToken,
      expiresAt: user.whatsappVerificationExpires,
    });
    const whatsappNumber = pending.number ?? (user.mobileNumber ? null : pending.targetNumber);
    await redis.del(pendingKey);

    await prisma.user.update({
      where: { id: targetUserId },
      data: {
        whatsappNumber,
        isWhatsappVerified: true,
        whatsappVerificationToken: null,
        whatsappVerificationExpires: null,
        whatsappOtpResendCount: 0,
        whatsappOtpLastSentAt: null,
      },
    });

    await prisma.auditLog.create({
      data: sealAuditEntry({
        action: 'ADMIN_WHATSAPP_VERIFIED',
        entity: 'User',
        entityId: targetUserId,
        performedBy: superAdminId,
        details: { whatsappNumber: whatsappNumber || user.mobileNumber },
      }),
    });

    logger.info(`Admin WhatsApp verified for ${targetUserId} by ${superAdminId}`);
  }

  async removeAdminWhatsappNumber(targetUserId: string, superAdminId: string) {
    await this.verifyTargetIsAdmin(targetUserId);

    await prisma.user.update({
      where: { id: targetUserId },
      data: {
        whatsappNumber: null,
        isWhatsappVerified: false,
        whatsappVerificationToken: null,
        whatsappVerificationExpires: null,
        whatsappOtpResendCount: 0,
        whatsappOtpLastSentAt: null,
      },
    });

    await prisma.auditLog.create({
      data: sealAuditEntry({
        action: 'ADMIN_WHATSAPP_REMOVED',
        entity: 'User',
        entityId: targetUserId,
        performedBy: superAdminId,
      }),
    });

    logger.info(`Admin WhatsApp removed for ${targetUserId} by ${superAdminId}`);
  }

  // ── Admin Password (verified change) ──

  async initiateAdminPasswordChange(
    targetUserId: string,
    data: { password: string; newPassword: string },
    superAdminId: string
  ) {
    const user = await this.verifyTargetIsAdmin(targetUserId);
    await this.verifySuperAdminPassword(superAdminId, data.password);

    const strengthCheck = validatePasswordStrength(data.newPassword);
    if (!strengthCheck.isValid) throw new AppError(strengthCheck.errors.join('. '), 400);

    // Hash new password and store temporarily in Redis
    const hashedPassword = await hashPassword(data.newPassword);
    const expiryMinutes = getOtpExpiryMinutes();
    await redis.set(`admin:pw:pending:${targetUserId}`, hashedPassword, 'EX', expiryMinutes * 60);

    // Kept in the email code's column, but it's its own purpose: it can't
    // confirm an email, so it can't sign anyone in as this admin
    const { code: otp, hash } = await issueCode('admin-password', targetUserId);

    await prisma.user.update({
      where: { id: targetUserId },
      data: {
        emailVerificationToken: hash,
        emailVerificationExpires: new Date(Date.now() + expiryMinutes * 60 * 1000),
        emailOtpResendCount: 0,
        emailOtpLastSentAt: new Date(),
      },
    });

    try {
      const emailContent = passwordResetOtpTemplate(otp, expiryMinutes);
      await emailQueue.add('send-email', {
        to: user.email,
        subject: emailContent.subject,
        html: emailContent.html,
        text: emailContent.text,
      });
    } catch (error) {
      logger.error(`Failed to send admin password change OTP to ${user.email}`, error);
    }

    await prisma.auditLog.create({
      data: sealAuditEntry({
        action: 'ADMIN_PASSWORD_CHANGE_INITIATED',
        entity: 'User',
        entityId: targetUserId,
        performedBy: superAdminId,
      }),
    });

    logger.info(
      `Admin password change initiated for ${targetUserId} by super admin ${superAdminId}`
    );
  }

  async confirmAdminPasswordChange(targetUserId: string, otp: string, superAdminId: string) {
    const user = await this.verifyTargetIsAdmin(targetUserId);

    if (!user.emailVerificationToken || !user.emailVerificationExpires) {
      throw new AppError('No verification code found. Please request a new one.', 400);
    }
    await requireCode({
      purpose: 'admin-password',
      subject: targetUserId,
      code: otp,
      stored: user.emailVerificationToken,
      expiresAt: user.emailVerificationExpires,
    });

    // Retrieve pending password from Redis
    const pendingKey = `admin:pw:pending:${targetUserId}`;
    const hashedPassword = await redis.get(pendingKey);
    if (!hashedPassword) {
      throw new AppError('No pending password change found. Please start again.', 400);
    }

    await prisma.user.update({
      where: { id: targetUserId },
      data: {
        password: hashedPassword,
        emailVerificationToken: null,
        emailVerificationExpires: null,
        emailOtpResendCount: 0,
        emailOtpLastSentAt: null,
      },
    });

    await redis.del(pendingKey);
    await revokeAllUserTokens(targetUserId);
    await sessionService.revokeAllSessions(targetUserId);
    void sessionService.announceEnded({ userId: targetUserId }, 'revoked');

    await prisma.auditLog.create({
      data: sealAuditEntry({
        action: 'ADMIN_PASSWORD_CHANGED',
        entity: 'User',
        entityId: targetUserId,
        performedBy: superAdminId,
      }),
    });

    logger.info(`Admin password changed for ${targetUserId} by super admin ${superAdminId}`);
  }

  async resendAdminPasswordOtp(targetUserId: string, superAdminId: string) {
    const user = await this.verifyTargetIsAdmin(targetUserId);

    // Ensure a pending password change exists
    const pendingKey = `admin:pw:pending:${targetUserId}`;
    const pending = await redis.get(pendingKey);
    if (!pending) {
      throw new AppError('No pending password change. Please initiate a new one.', 400);
    }

    this.enforceResendLimits(user.emailOtpLastSentAt, user.emailOtpResendCount);

    const { code: otp, hash } = await issueCode('admin-password', targetUserId);
    const expiryMinutes = getOtpExpiryMinutes();
    // The new password lasts as long as the new code
    await redis.expire(pendingKey, expiryMinutes * 60);

    await prisma.user.update({
      where: { id: targetUserId },
      data: {
        emailVerificationToken: hash,
        emailVerificationExpires: new Date(Date.now() + expiryMinutes * 60 * 1000),
        emailOtpResendCount: recentResends(user.emailOtpLastSentAt, user.emailOtpResendCount) + 1,
        emailOtpLastSentAt: new Date(),
      },
    });

    try {
      const emailContent = passwordResetOtpTemplate(otp, expiryMinutes);
      await emailQueue.add('send-email', {
        to: user.email,
        subject: emailContent.subject,
        html: emailContent.html,
        text: emailContent.text,
      });
    } catch (error) {
      logger.error('Failed to resend admin password change OTP', error);
    }

    logger.info(`Resent admin password OTP for ${targetUserId} by ${superAdminId}`);
  }
}

export const superAdminService = new SuperAdminService();
