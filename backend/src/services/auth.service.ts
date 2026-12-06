import bcrypt from 'bcryptjs';
import type { ReauthProof } from './reauth.service';
import prisma from '../config/prisma';
import redis from '../config/redis';
import {
  env,
  getOtpExpiryMinutes,
  getOtpMaxResendAttempts,
  getOtpResendCooldown,
  getPasswordResetExpiryHours,
} from '../config/env';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { hashToken } from '../utils/crypto';
import {
  checkCode,
  isLinkToken,
  issueCode,
  requireCode,
  subjectOf,
  type CodeResult,
} from '../utils/one-time-code';
import type { TokenPayload } from '../utils/jwt';
import { signAccessToken } from '../utils/jwt';
import { checkPasswordBreach, validatePasswordStrength } from '../utils/breach-detection';
import {
  createRefreshToken,
  revokeToken,
  revokeAllUserTokens,
  claimRefreshToken,
} from './token.service';
import { AuditService } from './audit.service';
import { decryptField, encryptField } from '../utils/encryption';
import { verifyMfaToken, verifyTrustedDevice, createTrustedDevice } from './mfa.service';
import type {
  RegisterInput,
  LoginInput,
  ResetPasswordInput,
  InitiateChangePasswordInput,
  ConfirmChangePasswordInput,
  ForgotPasswordInput,
  VerifyEmailInput,
} from '../schemas/auth.schema';
import type { Role, Prisma, User } from '@prisma/client';
import type { IdentityVerdict } from './company-identity.service';
import { emailQueue } from '../jobs/email.queue';
import {
  verifyEmail as verifyEmailTemplate,
  changeEmailOtp as changeEmailOtpTemplate,
  passwordResetOtp as passwordResetOtpTemplate,
  changePasswordOtp as changePasswordOtpTemplate,
} from '../templates/email/auth';
import { sessionService, sessionLapse } from './session.service';
import { checkImpossibleTravel } from '../utils/impossible-travel';
import {} from '../kafka/producer';
import { publishEvent } from '../kafka/producer';
import { sendWelcomeEmail, sendWelcomeWhatsapp } from './welcome.service';
import { KafkaTopics } from '../kafka/topics';
import { trackServerEvent } from '../tracking/ingest';
import {
  checkOtpAttempts,
  OTP_WINDOW_SECONDS,
  recentResends,
  resendsResumeIn,
  resetOtpAttempts,
} from '../utils/otp-rate-limit';
import { sendPhoneCode, smsCodeText } from './phone-code.service';
import {
  EMAIL_SIGN_IN_REFUSED,
  mayNameAccount,
  mayVerifyAtSignIn,
  namesByMobile,
  signInLookup,
  signInRefused,
  signInRoleParam,
  type SignInIdentifier,
} from './sign-in-account';
import { signInStepAccount, signInStepExpired, signInStepToken } from './sign-in-step.service';

const SALT_ROUNDS = 12;

/**
 * A hash nobody's password matches, for a sign-in that names no account: it's
 * compared as a real one would be, so how long the answer takes doesn't say
 * whether the email or number has an account (5 Dec 2026). Made once.
 */
let noAccountHash: Promise<string> | null = null;
const comparedForNoAccount = (password: string): Promise<boolean> => {
  noAccountHash ??= bcrypt.hash(`no-account:${Date.now()}:${Math.random()}`, SALT_ROUNDS);
  return noAccountHash.then((hash) => bcrypt.compare(password, hash));
};

/**
 * The account a sign-in names, by its email or by a verified mobile number
 * (services/sign-in-account.ts): null when it names none that may be used.
 */
async function accountNamedBy<T extends { isMobileVerified: boolean; role: Role }>(
  id: SignInIdentifier,
  find: (where: Prisma.UserWhereUniqueInput) => Promise<T | null>
): Promise<T | null> {
  const where = signInLookup(id);
  const user = where ? await find(where) : null;
  return user && mayNameAccount(id, user) ? user : null;
}

/**
 * The same answer for any code refused before sign-in (wrong, expired, used
 * up, or no such account), so nobody learns which accounts exist.
 */
const codeRefused = () =>
  new AppError(
    'That code isn’t right or has expired. Check it, or send a new one.',
    400,
    'CODE_REFUSED'
  );

/**
 * Tell the account it was locked after too many failed sign-ins, at most once
 * a day: once a lock has passed, every further miss locks it again, and an
 * attacker shouldn't be able to keep the inbox filling.
 */
function notifyLockedOnce(userId: string, previousLock: Date | null, lockUntil: Date): void {
  if (previousLock && previousLock.getTime() > Date.now() - 24 * 60 * 60 * 1000) return;
  void import('./notification.service')
    .then(({ notificationService }) => notificationService.notifyAccountLocked(userId, lockUntil))
    .catch(() => {});
}

/** A wrong MFA code counts towards the account's lock, as a wrong password does. */
export async function countFailedMfaCode(user: {
  id: string;
  loginAttempts: number;
  lockUntil: Date | null;
}): Promise<void> {
  const newAttempts = user.loginAttempts + 1;
  const lockData: Record<string, unknown> = { loginAttempts: newAttempts };
  let lockUntil: Date | null = null;
  if (newAttempts >= parseInt(env.MAX_LOGIN_ATTEMPTS, 10)) {
    lockUntil = new Date(Date.now() + parseInt(env.ACCOUNT_LOCK_DURATION_MINUTES, 10) * 60 * 1000);
    lockData.lockUntil = lockUntil;
  }
  await prisma.user.update({ where: { id: user.id }, data: lockData });
  if (lockUntil) notifyLockedOnce(user.id, user.lockUntil, lockUntil);
}

/**
 * The password step of a sign-in: whether the account can sign in at all, and the
 * password itself. A wrong one counts towards the lock.
 */
async function checkPassword(
  user: {
    id: string;
    email: string;
    isActive: boolean;
    isSuspended: boolean;
    lockUntil: Date | null;
    password: string | null;
    loginAttempts: number;
  },
  password: string,
  /** What a wrong password says: the same as for no account, by email or by number */
  refused: string = EMAIL_SIGN_IN_REFUSED
): Promise<void> {
  // Check if account is active
  if (!user.isActive) {
    throw new AppError('Your account has been deactivated. Please contact support.', 403);
  }

  // Check if account is suspended
  if (user.isSuspended) {
    throw new AppError('Your account has been suspended. Please contact support.', 403);
  }

  // Check if account is locked
  if (user.lockUntil && user.lockUntil > new Date()) {
    const minutesLeft = Math.ceil((user.lockUntil.getTime() - Date.now()) / 60000);
    throw new AppError(`Account is locked. Try again in ${minutesLeft} minutes.`, 423);
  }

  // Verify password
  if (!user.password) {
    // No password (signed up with Google): as long as a wrong one takes
    await comparedForNoAccount(password);
    throw new AppError(refused, 401);
  }
  const isPasswordValid = await bcrypt.compare(password, user.password);
  if (!isPasswordValid) {
    // Increment login attempts
    const maxAttempts = parseInt(env.MAX_LOGIN_ATTEMPTS, 10);
    const newAttempts = user.loginAttempts + 1;

    if (newAttempts >= maxAttempts) {
      // Lock account
      const lockDuration = parseInt(env.ACCOUNT_LOCK_DURATION_MINUTES, 10);
      const lockUntil = new Date(Date.now() + lockDuration * 60 * 1000);
      await prisma.user.update({
        where: { id: user.id },
        data: {
          loginAttempts: newAttempts,
          lockUntil,
        },
      });
      logger.warn(`Account locked due to failed attempts: ${user.email}`);
      notifyLockedOnce(user.id, user.lockUntil, lockUntil);
      throw new AppError(
        `Too many failed attempts. Account locked for ${lockDuration} minutes.`,
        423
      );
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { loginAttempts: newAttempts },
    });

    throw new AppError(refused, 401);
  }
}

/**
 * The password step alone, for a request that needs it before anything happens
 * (two-factor recovery). The account is named by its email, or by a verified
 * mobile number (services/sign-in-account.ts).
 */
export async function assertPassword(
  who: SignInIdentifier | string,
  password: string
): Promise<void> {
  const id = typeof who === 'string' ? { email: who } : who;
  const refused = signInRefused(id);
  const user = await accountNamedBy(id, (where) => prisma.user.findUnique({ where }));
  if (!user) {
    await comparedForNoAccount(password);
    throw new AppError(refused, 401);
  }
  await checkPassword(user, password, refused);
}

/**
 * Why another code can't be sent yet, and for how many seconds: too many sent
 * lately, or the last one too recently. Null when one may go now.
 */
function resendHold(
  lastSentAt: Date | null,
  resendCount: number
): { reason: 'max' | 'cooldown'; seconds: number } | null {
  if (recentResends(lastSentAt, resendCount) >= getOtpMaxResendAttempts()) {
    return { reason: 'max', seconds: resendsResumeIn(lastSentAt) };
  }
  if (lastSentAt) {
    const elapsed = (Date.now() - lastSentAt.getTime()) / 1000;
    const cooldown = getOtpResendCooldown();
    if (elapsed < cooldown) return { reason: 'cooldown', seconds: Math.ceil(cooldown - elapsed) };
  }
  return null;
}

function enforceResendLimits(lastSentAt: Date | null, resendCount: number): void {
  const hold = resendHold(lastSentAt, resendCount);
  if (hold?.reason === 'max') {
    throw new AppError(
      'Maximum resend attempts reached. Please try again later.',
      429,
      'OTP_MAX_RESEND'
    );
  }
  if (hold) {
    throw new AppError(
      `Please wait ${hold.seconds} seconds before requesting another code`,
      429,
      'OTP_COOLDOWN'
    );
  }
}

// ── A sign-in that waits for a code (6 Dec 2026) ──────────────────────
//
// The password was right, but the account's email isn't confirmed yet, or the
// mobile number it signs in with isn't verified yet (sign-in-account.ts,
// mayVerifyAtSignIn). The sign-in sends a code there and answers 403 with what
// the form needs: this sign-in's own token in place of a new CAPTCHA
// (sign-in-step.service.ts), whether a code went, and when another may. The
// next request brings the code with the password again, and the sign-in goes
// on. The number comes first, then the email.

/** What the form is told about the code it now asks for */
interface CodeWait {
  /** False when one went too recently, or too many have: the last one still stands */
  codeSent: boolean;
  /** Seconds until another may be sent */
  resendIn: number;
}

/**
 * A code for a sign-in waiting on one, within the same limits as any resend.
 * Past them it sends nothing and says when it may: never an error of its own,
 * because the sign-in itself went right.
 */
async function sendSignInCode(
  user: { id: string },
  last: { sentAt: Date | null; resendCount: number },
  send: () => Promise<unknown>
): Promise<CodeWait> {
  const hold = resendHold(last.sentAt, last.resendCount);
  if (hold) return { codeSent: false, resendIn: hold.seconds };
  try {
    await checkOtpAttempts(user.id);
  } catch (err) {
    if (err instanceof AppError && err.code === 'OTP_RATE_LIMITED') {
      return { codeSent: false, resendIn: OTP_WINDOW_SECONDS };
    }
    throw err;
  }
  await send();
  return { codeSent: true, resendIn: getOtpResendCooldown() };
}

/** The answer that asks for a code, carrying this sign-in's token */
function waitingForCode(
  user: { id: string },
  code: 'MOBILE_NOT_VERIFIED' | 'EMAIL_NOT_VERIFIED',
  message: string,
  details: CodeWait & { email?: string }
): AppError {
  return Object.assign(new AppError(message, 403, code), {
    details: { ...details, signInStep: signInStepToken(user.id) },
  });
}

type WaitingAccount = Pick<
  User,
  | 'id'
  | 'email'
  | 'role'
  | 'mobileNumber'
  | 'mobileVerificationToken'
  | 'mobileVerificationExpires'
  | 'mobileOtpLastSentAt'
  | 'mobileOtpResendCount'
  | 'emailVerificationToken'
  | 'emailVerificationExpires'
  | 'emailOtpLastSentAt'
  | 'emailOtpResendCount'
>;

/** Who did it, for the audit entry of a number or an email verified at sign-in */
interface SignInClient {
  ipAddress?: string;
  userAgent?: string;
}

/** The sign-in waits for the code texted to the number it named */
async function waitForNumberCode(user: WaitingAccount): Promise<AppError> {
  // Found by this number (sign-in-account.ts), so it's on the account
  const number = user.mobileNumber as string;
  const wait = await sendSignInCode(
    user,
    { sentAt: user.mobileOtpLastSentAt, resendCount: user.mobileOtpResendCount },
    // Not quiet: the password was right, so they may know why a number can't get one
    () =>
      sendPhoneCode({
        purpose: 'verify-mobile',
        subject: subjectOf(user.id, number),
        to: number,
        minutes: getOtpExpiryMinutes(),
        text: smsCodeText.verify,
        smsPurpose: 'otp.mobile_verify_sign_in',
        userId: user.id,
        save: (stored, expiresAt) =>
          prisma.user.update({
            where: { id: user.id },
            data: {
              mobileVerificationToken: stored,
              mobileVerificationExpires: expiresAt,
              mobileOtpResendCount:
                recentResends(user.mobileOtpLastSentAt, user.mobileOtpResendCount) + 1,
              mobileOtpLastSentAt: new Date(),
            },
          }),
      })
  );
  return waitingForCode(
    user,
    'MOBILE_NOT_VERIFIED',
    wait.codeSent
      ? 'We’ve sent a code to your mobile number. Enter it to verify the number and sign in.'
      : 'Enter the code we sent to your mobile number to verify it and sign in.',
    wait
  );
}

/** The sign-in waits for the code emailed to confirm the account's email */
async function waitForEmailCode(user: WaitingAccount, byMobile: boolean): Promise<AppError> {
  const wait = await sendSignInCode(
    user,
    { sentAt: user.emailOtpLastSentAt, resendCount: user.emailOtpResendCount },
    () => sendEmailConfirmationCode(user)
  );
  return waitingForCode(
    user,
    'EMAIL_NOT_VERIFIED',
    wait.codeSent
      ? 'We’ve sent a code to your email. Enter it to confirm your email and sign in.'
      : 'Enter the code we sent to your email to confirm it and sign in.',
    // Signed in by number, which email it is. The password was right, so it's
    // theirs to see; by email it was typed
    { ...wait, ...(byMobile ? { email: user.email } : {}) }
  );
}

/** The number a sign-in named, verified with the code sent to it */
async function confirmNumberAtSignIn(
  user: WaitingAccount,
  code: string,
  client: SignInClient
): Promise<void> {
  const number = user.mobileNumber as string;
  // The password was right, so the answer may say what's wrong with the code
  await requireCode({
    purpose: 'verify-mobile',
    subject: subjectOf(user.id, number),
    code,
    stored: user.mobileVerificationToken,
    expiresAt: user.mobileVerificationExpires,
    sentTo: number,
  });
  await mobileVerified(user, number);
  AuditService.log({
    action: 'AUTH_MOBILE_VERIFY',
    entity: 'User',
    entityId: user.id,
    performedBy: user.id,
    ipAddress: client.ipAddress,
    userAgent: client.userAgent,
    details: { via: 'sign-in' },
  }).catch(() => {});
}

/** The account's email, confirmed at sign-in with the code sent to it */
async function confirmEmailAtSignIn(
  user: WaitingAccount,
  code: string,
  client: SignInClient
): Promise<void> {
  await requireCode({
    purpose: 'verify-email',
    subject: user.email,
    code,
    stored: user.emailVerificationToken,
    expiresAt: user.emailVerificationExpires,
  });
  await prisma.user.update({ where: { id: user.id }, data: EMAIL_CONFIRMED });
  await emailConfirmed(user);
  // Conversion: the sign-up's email confirmed, once (as the verify-email route records it)
  void trackServerEvent(
    user.id,
    { name: 'email_verified' },
    { role: user.role, dedupeKey: `email_verified:${user.id}` }
  );
  AuditService.log({
    action: 'AUTH_EMAIL_VERIFY',
    entity: 'User',
    entityId: user.id,
    performedBy: user.id,
    ipAddress: client.ipAddress,
    userAgent: client.userAgent,
    details: { via: 'sign-in' },
  }).catch(() => {});
}

// ===============================
// Registration
// ===============================
export const register = async (
  data: RegisterInput
): Promise<{
  user: { id: string; email: string; role: Role };
  breachWarning?: string;
}> => {
  const { password, firstName, lastName, role } = data;
  const email = data.email?.toLowerCase();

  // Check if user already exists (Email or Mobile)
  const existingUser = await prisma.user.findFirst({
    where: {
      OR: [{ email: email || undefined }, { mobileNumber: data.mobileNumber || undefined }],
    },
  });

  if (existingUser) {
    if (existingUser.email === email) throw new AppError('Email already registered', 400);
    if (existingUser.mobileNumber === data.mobileNumber) {
      throw new AppError('Mobile number already registered', 400);
    }
  }

  // ── Company integrity (employers) ──
  // Checked before anything is created, so a refused registration leaves
  // nothing behind. A company already on Hire Adda under this name, domain
  // or email domain is answered with a 409 the form turns into choices:
  // join its team, claim its page, or (unless refused) register a different
  // business — acknowledged, and held for review when it resembles a
  // verified company.
  // ── Joining a team by invitation (employers) ──
  // The invitation must be open and sent to this email. The account gets no
  // company of its own and takes the seat once its email is confirmed.
  let invitationSeatId: string | null = null;
  if (role === 'EMPLOYER' && data.inviteToken && email) {
    const { signupInvitation } = await import('./team.service');
    invitationSeatId = await signupInvitation(data.inviteToken, email);
  }

  const joinCompanyId =
    role === 'EMPLOYER' && !invitationSeatId && data.companyIntent === 'JOIN'
      ? (data.joinCompanyId ?? null)
      : null;
  let identity: IdentityVerdict | null = null;
  if (role === 'EMPLOYER' && !invitationSeatId) {
    if (joinCompanyId) {
      const { assertJoinTarget } = await import('./company-join-request.service');
      // Refused now, while they can still choose another way, if they'd be refused later
      await assertJoinTarget(joinCompanyId, email);
    } else if (data.companyName) {
      // The same check staff get when they create an employer (new-employer-company.ts)
      const { checkNewCompany } = await import('./new-employer-company');
      identity = await checkNewCompany({
        companyName: data.companyName,
        email,
        companyIntent: data.companyIntent,
        identityAcknowledged: data.identityAcknowledged,
      });
    }
  }

  // Validate password strength
  const strengthCheck = validatePasswordStrength(password);
  if (!strengthCheck.isValid) {
    throw new AppError(strengthCheck.errors.join('. '), 400);
  }

  // Check for password breach
  const breachCheck = await checkPasswordBreach(password);

  // Hash password
  const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);

  // A code for this email address
  const verification = await issueCode('verify-email', email);
  const verificationExpires = new Date(Date.now() + getOtpExpiryMinutes() * 60 * 1000);

  // Create user — NO tokens issued until email is verified
  const user = await prisma.user.create({
    data: {
      email,
      password: hashedPassword,
      firstName,
      lastName,
      role: role as Role,
      mobileNumber: data.mobileNumber,
      emailVerificationToken: verification.hash,
      emailVerificationExpires: verificationExpires,
      emailOtpLastSentAt: new Date(),
    },
  });

  logger.info(`New user registered: ${email} (${role})`);

  if (role === 'EMPLOYER' && invitationSeatId) {
    // Joining by invitation: the seat is taken when the email is confirmed
    const { rememberSignupInvitation } = await import('./team.service');
    await rememberSignupInvitation(user.id, invitationSeatId);
  } else if (role === 'EMPLOYER' && joinCompanyId) {
    // No company of their own: a request to join one, which reaches the
    // company once this email is confirmed (company-integrity.service).
    try {
      const { createJoinRequest } = await import('./company-join-request.service');
      await createJoinRequest({
        userId: user.id,
        companyId: joinCompanyId,
        message: data.joinMessage ?? null,
        title: data.joinTitle ?? null,
      });
    } catch (err) {
      logger.error('Join request not created during registration', err);
    }
  } else if (role === 'EMPLOYER' && data.companyName) {
    // Their company, made as staff-created employers' is (new-employer-company.ts)
    const { createNewEmployerCompany } = await import('./new-employer-company');
    await createNewEmployerCompany({
      userId: user.id,
      companyName: data.companyName,
      identity,
      linkUnclaimedIds: data.linkUnclaimedIds,
      source: 'REGISTRATION',
    });
  }

  // The free employer plan, so they see the dashboard with a working quota on
  // day one instead of a paywall. Best effort: never blocks registration.
  if (role === 'EMPLOYER') {
    const { grantStarterPlan } = await import('./new-employer-company');
    grantStarterPlan(user.id, 'Auto-granted on employer registration');
  }

  // Send verification email with OTP
  try {
    const emailContent = verifyEmailTemplate(
      verification.code,
      user.id,
      signInRoleParam(user.role)
    );
    await emailQueue.add('send-email', {
      to: email,
      subject: emailContent.subject,
      html: emailContent.html,
      text: emailContent.text,
    });
  } catch (error) {
    logger.error(`Failed to queue verification email for ${email}`, error);
  }

  // Mobile verification happens later from profile/settings — NOT during registration

  // Publish Kafka event
  publishEvent(KafkaTopics.USER_REGISTERED, user.id, {
    userId: user.id,
    email: user.email,
    role: user.role,
  });

  // Conversion: sign_up (first-party, GA4, Meta; src/tracking)
  void trackServerEvent(
    user.id,
    { name: 'sign_up', params: { method: 'email', role: user.role } },
    { role: user.role, dedupeKey: `sign_up:${user.id}` }
  );

  return {
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
    },
    breachWarning: breachCheck.warning,
  };
};

/**
 * Generate Access and Refresh tokens for a user
 */
export const generateTokens = async (
  user: { id: string; email: string; role: string | Role },
  userAgent: string | undefined,
  ipAddress: string | undefined,
  sessionId?: string
) => {
  // Create session if not provided
  let sid = sessionId;
  if (!sid) {
    const session = await sessionService.createSession(user.id, userAgent, ipAddress);
    sid = session.id;
  }

  const tokenPayload: TokenPayload = {
    userId: user.id,
    email: user.email,
    role: user.role,
    sessionId: sid,
  };

  const accessToken = signAccessToken(tokenPayload);
  const refreshToken = await createRefreshToken(user.id, userAgent, ipAddress, sid);

  return { accessToken, refreshToken, sessionId: sid };
};

// ===============================
// Login
// ===============================
export const login = async (
  data: LoginInput,
  userAgent?: string,
  ipAddress?: string
): Promise<{
  user: {
    id: string;
    email: string;
    role: Role;
    firstName: string | null;
    lastName: string | null;
    avatar: string | null;
    isEmailVerified: boolean;
    mfaEnabled: boolean;
    createdAt: Date;
    lastLoginAt: Date | null;
    companyProfile?: { logo: string | null; coverImage: string | null; companyName: string } | null;
  };
  accessToken: string;
  refreshToken: string;
  sessionId?: string;
  requireMfa?: boolean;
  trustedDeviceToken?: string;
}> => {
  const { password, mfaCode } = data;
  // By email, or by a verified mobile number (candidates and employers; 5 Dec 2026)
  const byMobile = namesByMobile(data);
  // One answer for every refusal: no account, a number that can't be used, a wrong password
  const refused = signInRefused(data);
  // A step that brings a code brings its sign-in's token in place of a CAPTCHA
  // (sign-in-step.service.ts). One that isn't good goes no further: nothing is
  // looked up and no password compared, so it can never stand in for Turnstile
  const stepAccount =
    data.signInStep === undefined ? undefined : signInStepAccount(data.signInStep);
  if (stepAccount === null) throw signInStepExpired();

  // Find user (include company profile basics for immediate header display)
  const where = signInLookup(data);
  const found = where
    ? await prisma.user.findUnique({
        where,
        include: {
          companyProfile: { select: { logo: true, coverImage: true, companyName: true } },
        },
      })
    : null;
  // A candidate's or an employer's number not verified yet names the account
  // here only, to be verified with a code (sign-in-account.ts, 6 Dec 2026)
  const verifiesNumber = Boolean(found && mayVerifyAtSignIn(data, found));
  const user = found && (verifiesNumber || mayNameAccount(data, found)) ? found : null;
  // Another account's sign-in, or none: before the password, as above
  if (stepAccount !== undefined && stepAccount !== user?.id) throw signInStepExpired();
  if (!user) {
    await comparedForNoAccount(password);
    throw new AppError(refused, 401);
  }

  await checkPassword(user, password, refused);

  // Only now, with the password right, the codes (6 Dec 2026): the number the
  // sign-in names, if it isn't verified yet, then the email, if it isn't
  // confirmed yet. Each is sent when the sign-in reaches it, and the sign-in
  // goes on once the next request brings it
  const client: SignInClient = { ipAddress, userAgent };
  if (verifiesNumber) {
    if (!data.mobileCode) throw await waitForNumberCode(user);
    await confirmNumberAtSignIn(user, data.mobileCode, client);
    user.isMobileVerified = true;
  }
  if (!user.isEmailVerified) {
    if (!data.emailCode) throw await waitForEmailCode(user, byMobile);
    await confirmEmailAtSignIn(user, data.emailCode, client);
    user.isEmailVerified = true;
  }

  // Check MFA
  let trustedDeviceToken: string | undefined;
  if (user.mfaEnabled) {
    // Check if device is trusted (skip MFA)
    const isTrusted = data.trustDeviceToken
      ? await verifyTrustedDevice(user.id, data.trustDeviceToken)
      : false;

    if (!isTrusted) {
      if (!mfaCode) {
        return {
          user: {
            id: user.id,
            email: user.email,
            role: user.role,
            firstName: user.firstName,
            lastName: user.lastName,
            avatar: user.avatar,
            isEmailVerified: user.isEmailVerified,
            mfaEnabled: user.mfaEnabled,
            createdAt: user.createdAt,
            lastLoginAt: user.lastLoginAt,
            companyProfile: user.companyProfile,
          },
          accessToken: '',
          refreshToken: '',
          requireMfa: true,
        };
      }

      const isMfaValid = await verifyMfaToken(user.id, mfaCode);
      if (!isMfaValid) {
        // Increment login attempts on MFA failure (prevents brute-force)
        await countFailedMfaCode(user);
        throw new AppError('Invalid MFA code', 401);
      }

      // Create trusted device token if user opted in
      if (data.trustDevice) {
        trustedDeviceToken = await createTrustedDevice(user.id, userAgent, ipAddress);
      }
    }
  }

  // Reset login attempts and update last login
  await prisma.user.update({
    where: { id: user.id },
    data: {
      loginAttempts: 0,
      lockUntil: null,
      lastLoginAt: new Date(),
      lastLoginIp: ipAddress,
    },
  });

  logger.info(`User logged in: ${user.email}${byMobile ? ' (by mobile number)' : ''}`);

  // Impossible travel detection (non-blocking)
  if (ipAddress && user.lastLoginIp) {
    checkImpossibleTravel(ipAddress, user.lastLoginIp, user.lastLoginAt)
      .then(async (travel) => {
        if (!travel) return undefined;
        // Email (as before), WhatsApp and the app: a security alert always goes.
        // The email states what was seen: how far, between where, how soon.
        const { notificationService } = await import('./notification.service');
        return notificationService.notifySuspiciousSignIn(user.id, {
          ipAddress,
          userAgent,
          travel,
        });
      })
      .catch(() => {});
  }

  // Create session and generate tokens with sessionId
  const session = await sessionService.createSession(user.id, userAgent, ipAddress);
  const tokenPayload: TokenPayload = {
    userId: user.id,
    email: user.email,
    role: user.role,
    sessionId: session.id,
  };

  const accessToken = signAccessToken(tokenPayload);
  const refreshToken = await createRefreshToken(user.id, userAgent, ipAddress, session.id);

  // Publish Kafka events
  publishEvent(KafkaTopics.USER_LOGIN, user.id, { userId: user.id, email: user.email });
  publishEvent(KafkaTopics.SESSION_CREATED, user.id, { userId: user.id, sessionId: session.id });

  // Conversion: login (first-party and GA4; src/tracking)
  void trackServerEvent(
    user.id,
    { name: 'login', params: { method: byMobile ? 'mobile' : 'email' } },
    { role: user.role }
  );

  // Presence is owned entirely by the live client connection (Firebase
  // RTDB onDisconnect) — the server no longer writes online on login.
  // A one-time server write had no disconnect cleanup, so it could leave
  // a permanent "online" ghost if the browser tracker never started.

  // Device and location checks run in the controller (runSignInChecks), which
  // has the request's device ID.

  return {
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      firstName: user.firstName,
      lastName: user.lastName,
      avatar: user.avatar,
      isEmailVerified: user.isEmailVerified,
      mfaEnabled: user.mfaEnabled,
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt,
      companyProfile: user.companyProfile,
    },
    accessToken,
    refreshToken,
    sessionId: session.id,
    trustedDeviceToken,
  };
};

// ===============================
// Logout
// ===============================
/** Ends the token's session; returns whose it was (for the audit entry), or null. */
export const logout = async (refreshToken: string): Promise<string | null> => {
  // The token records its session, so the session ends with it. Ending only
  // the token (this route has no `protect`, and the BFF sends no access
  // token) left the session listed as active and any copy of its access
  // token working until it expired.
  const record = await prisma.refreshToken.findUnique({
    where: { token: hashToken(refreshToken) },
    select: { sessionId: true, userId: true },
  });
  await revokeToken(refreshToken);
  if (record?.sessionId) {
    await sessionService.endSessions([record.sessionId]);
    void sessionService.disconnectSessions([record.sessionId]);
  }

  // No server-side presence write on logout: the logging-out tab's
  // tracker removes its own connection child on unmount, and other live
  // devices stay correctly online. Forcing the whole user offline here
  // would wrongly hide their other sessions.
  logger.debug('User logged out');
  return record?.userId ?? null;
};

// ===============================
// Logout Everywhere
// ===============================
export const logoutEverywhere = async (
  userId: string,
  currentSessionId?: string
): Promise<void> => {
  // In the bell and pushed to every device first: ending the sessions
  // removes their push subscriptions (session.service endSessions).
  const { notificationService } = await import('./notification.service');
  await notificationService.notifySecurityChange(userId, {
    title: 'Signed out everywhere',
    message:
      "Your account was signed out on every device. If this wasn't you, change your password.",
  });
  await revokeAllUserTokens(userId);
  const ended = await sessionService.revokeAllSessions(userId);
  // This browser is signing out already; tell the others now.
  void sessionService.announceEnded(
    { sessionIds: ended.filter((id) => id !== currentSessionId) },
    'revoked'
  );

  // Notify user via email
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      email: true,
      firstName: true,
      isEmailVerified: true,
      isWhatsappVerified: true,
      whatsappNumber: true,
      mobileNumber: true,
    },
  });
  if (user?.isEmailVerified) {
    void import('../templates/email/security')
      .then(({ sessionRevokedAll }) => {
        const tmpl = sessionRevokedAll(user.firstName || 'there');
        return emailQueue.add('send-email', {
          to: user.email,
          subject: tmpl.subject,
          html: tmpl.html,
          text: tmpl.text,
        });
      })
      .catch(() => {});
  }

  // Also notify via WhatsApp (fire-and-forget)
  try {
    const target =
      user && user.isWhatsappVerified ? user.whatsappNumber || user.mobileNumber : null;
    if (target) {
      const { sessionsRevokedWhatsapp } = await import('../templates/whatsapp');
      const { whatsappQueue } = await import('../jobs/whatsapp.queue');
      const tmpl = sessionsRevokedWhatsapp();
      await whatsappQueue.add('send-whatsapp', {
        to: target,
        templateName: tmpl.templateName,
        components: tmpl.components,
        userId,
      });
    }
  } catch (waErr) {
    logger.error('Failed to enqueue WhatsApp sessions revoked', waErr);
  }

  logger.info(`User logged out from all devices: ${userId}`);
};

// ===============================
// Refresh Tokens
// ===============================
type RefreshedTokens = { accessToken: string; refreshToken: string; sessionId?: string };

/**
 * How long a used refresh token is still answered (with what it was traded
 * for): the same browser's other requests can carry it for a moment after a
 * refresh. The BFF keeps its own copy for as long (see its `_lib/refresh`).
 */
const REFRESH_REUSE_GRACE_SECONDS = 60;
const replacedTokenKey = (hashedToken: string) => `token:replaced:${hashedToken}`;

export const refreshTokens = async (
  oldRefreshToken: string,
  userAgent?: string,
  ipAddress?: string
): Promise<RefreshedTokens> => {
  // Use the token up. One that was already used is either the same browser a
  // moment later or a copy of the session: see refreshWithUsedToken.
  const tokenRecord = await claimRefreshToken(oldRefreshToken);
  if (!tokenRecord) {
    return refreshWithUsedToken(oldRefreshToken, userAgent, ipAddress);
  }
  const { user } = tokenRecord;

  // Preserve sessionId from old token
  const sessionId = tokenRecord.sessionId || undefined;

  // No new tokens for a suspended or deactivated account or a revoked session:
  // refreshing would keep the browser looking signed in while every request
  // is refused.
  if (!user.isActive || user.isSuspended) {
    throw new AppError(
      'Your account is no longer active. Please contact support.',
      401,
      user.isSuspended ? 'ACCOUNT_SUSPENDED' : 'ACCOUNT_DEACTIVATED'
    );
  }
  if (sessionId) {
    const session = await prisma.session.findUnique({
      where: { id: sessionId },
      select: { isActive: true, createdAt: true, lastSeenAt: true },
    });
    if (!session?.isActive) {
      throw new AppError('Session has been revoked. Please log in again.', 401, 'SESSION_REVOKED');
    }
    // Past its total limit or unused too long (by role): the session ends.
    if (sessionLapse(session, user.role)) {
      await sessionService.endSessions([sessionId]);
      throw new AppError('Your session has ended. Please sign in again.', 401, 'SESSION_EXPIRED');
    }
  }

  // Awaited: the BFF retries /auth/me straight after a refresh, and presence
  // and "last active" read this.
  await prisma.user.update({
    where: { id: user.id },
    data: { lastActiveAt: new Date() },
  });

  // Awaited too: the unused-session limit is measured from it.
  if (sessionId) {
    await sessionService.updateLastSeen(sessionId);
  }

  // Generate new tokens with same sessionId
  const tokenPayload: TokenPayload = {
    userId: user.id,
    email: user.email,
    role: user.role,
    sessionId: sessionId || '',
  };

  const accessToken = signAccessToken(tokenPayload);
  const refreshToken = await createRefreshToken(user.id, userAgent, ipAddress, sessionId);
  const refreshed: RefreshedTokens = { accessToken, refreshToken, sessionId };

  // What the old token was traded for, kept briefly for the same browser's
  // requests that still carry it. Encrypted: these are live tokens.
  await redis
    .set(
      replacedTokenKey(hashToken(oldRefreshToken)),
      encryptField(JSON.stringify(refreshed)),
      'EX',
      REFRESH_REUSE_GRACE_SECONDS
    )
    .catch(() => {});

  return refreshed;
};

/** The tokens a used refresh token was just traded for, if still kept. */
async function tokensTradedFor(hashedToken: string): Promise<RefreshedTokens | null> {
  try {
    const stored = await redis.get(replacedTokenKey(hashedToken));
    return stored ? (JSON.parse(decryptField(stored)) as RefreshedTokens) : null;
  } catch {
    return null;
  }
}

/**
 * A refresh with a token that was already used (RFC 9700 §4.14.2).
 *
 * - Replaced within REFRESH_REUSE_GRACE_SECONDS: the same browser racing
 *   itself (tabs or requests refreshing at once, or a request that left
 *   before the new cookie arrived). It gets the tokens the old one was
 *   traded for, waiting a moment if that refresh is still finishing.
 * - Replaced longer ago: two parties hold this session (the browser and a
 *   copy of it), so the session ends for both and they sign in again.
 *
 * When it can't tell (no replacement on record, or the kept tokens are
 * missing), it refuses without ending anything, as before; the browser
 * retries once with whatever cookie it holds by then.
 */
async function refreshWithUsedToken(
  oldRefreshToken: string,
  userAgent?: string,
  ipAddress?: string
): Promise<RefreshedTokens> {
  const invalid = () => new AppError('Invalid or expired refresh token', 401);
  const hashedToken = hashToken(oldRefreshToken);

  const record = await prisma.refreshToken.findUnique({
    where: { token: hashedToken },
    select: { userId: true, sessionId: true, isRevoked: true, expiresAt: true, createdAt: true },
  });
  if (!record?.isRevoked || !record.sessionId || record.expiresAt < new Date()) {
    throw invalid();
  }
  const session = await prisma.session.findUnique({
    where: { id: record.sessionId },
    select: { isActive: true },
  });
  if (!session?.isActive) {
    throw new AppError('Session has been revoked. Please log in again.', 401, 'SESSION_REVOKED');
  }

  const tradedFor = await tokensTradedFor(hashedToken);
  if (tradedFor) return tradedFor;

  const replacement = await prisma.refreshToken.findFirst({
    where: { sessionId: record.sessionId, createdAt: { gt: record.createdAt } },
    orderBy: { createdAt: 'asc' },
    select: { createdAt: true },
  });
  const replacedLongAgo =
    !!replacement &&
    Date.now() - replacement.createdAt.getTime() >= REFRESH_REUSE_GRACE_SECONDS * 1000;
  if (!replacedLongAgo) {
    // Being replaced right now (or moments ago) by the refresh that used it:
    // wait briefly for its result.
    for (let attempt = 0; attempt < 10; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      const result = await tokensTradedFor(hashedToken);
      if (result) return result;
    }
    throw invalid();
  }

  await sessionService.endSessions([record.sessionId]);
  void sessionService.announceEnded({ sessionIds: [record.sessionId] }, 'revoked');
  logger.warn('Used refresh token presented again: ended the session', {
    userId: record.userId,
    sessionId: record.sessionId,
    ipAddress,
    userAgent,
  });
  AuditService.log({
    action: 'SESSION_TOKEN_REUSED',
    entity: 'Session',
    entityId: record.sessionId,
    performedBy: record.userId,
    ipAddress,
    userAgent,
  }).catch(() => {});
  throw new AppError('Session has been revoked. Please log in again.', 401, 'SESSION_REVOKED');
}

// ===============================
// Verify Email
// ===============================

/** What a confirmed email changes on the account, wherever it was confirmed */
const EMAIL_CONFIRMED = {
  isEmailVerified: true,
  emailVerificationToken: null,
  emailVerificationExpires: null,
  emailOtpResendCount: 0,
  emailOtpLastSentAt: null,
} satisfies Prisma.UserUpdateInput;

/**
 * What follows a confirmed email, wherever it was confirmed: the verify-email
 * page or its link, or the sign-in that waited for it (6 Dec 2026)
 */
async function emailConfirmed(user: { id: string; email: string; role: Role }): Promise<void> {
  // Reset OTP attempt counter after successful verification
  resetOtpAttempts(user.id).catch(() => {});

  logger.info(`Email verified: ${user.email}`);

  // Fire the welcome EMAIL now that email is verified — the registration-time
  // welcome skipped it because email wasn't verified yet. Fire-and-forget.
  sendWelcomeEmail(user.id).catch(() => {});

  // Company integrity: what waited for a confirmed email — the request to
  // join a company reaches it, verified owners hear of a look-alike company.
  // An account made from a team invitation takes its seat first (awaited:
  // the next page already shows the company; it never throws).
  if (user.role === 'EMPLOYER') {
    const { acceptSignupInvitation } = await import('./team.service');
    await acceptSignupInvitation(user.id);
    void import('./company-integrity.service')
      .then(({ afterEmployerEmailVerified }) => afterEmployerEmailVerified(user.id))
      .catch(() => {});
    // Enterprise quotes they sent as a guest with this email become theirs,
    // offers included (23 Nov 2026; after the seat above, so a team member's
    // go to the company)
    void import('./quote.service')
      .then(({ linkGuestQuotesToUser }) => linkGuestQuotesToUser(user.id, user.email))
      .catch(() => {});
  }
}

export interface EmailVerified {
  account: { id: string; role: Role };
  /** The new account, signed in. Null when it has to sign in itself */
  session: {
    user: {
      id: string;
      email: string;
      role: Role;
      firstName: string | null;
      lastName: string | null;
      avatar: string | null;
      mobileNumber: string | null;
      isMobileVerified: boolean;
      isWhatsappVerified: boolean;
      whatsappNumber: string | null;
      isActive: boolean;
      isSuspended: boolean;
      isEmailVerified: boolean;
      mfaEnabled: boolean;
      lastLoginAt: Date | null;
      createdAt: Date;
      updatedAt: Date;
    };
    accessToken: string;
    refreshToken: string;
    sessionId: string;
  } | null;
}

/**
 * Confirm an account's email. The request says whose code it is: their email,
 * or the account (the email's button carries it). A code for anything else,
 * such as changing an account's email, is never accepted here.
 *
 * Only a new account is signed in as well. One that has signed in before
 * (staff gave it a new address, say) signs in as usual, so this is never a way
 * round its password or its two-factor code.
 */
export const verifyEmail = async (
  { token, email, account }: VerifyEmailInput,
  userAgent?: string,
  ipAddress?: string
): Promise<EmailVerified> => {
  if (!email && !account) {
    throw new AppError(
      'Enter your email address with the code we sent to it.',
      400,
      'EMAIL_REQUIRED'
    );
  }
  const user = await prisma.user.findUnique({
    where: account ? { id: account } : { email: email?.toLowerCase() ?? '' },
  });
  // Nothing to confirm once its email is confirmed
  const result: CodeResult =
    user && !user.isEmailVerified
      ? await checkCode({
          purpose: 'verify-email',
          subject: user.email,
          code: token,
          stored: user.emailVerificationToken,
          expiresAt: user.emailVerificationExpires,
        })
      : 'wrong';
  if (!user || result !== 'ok') throw codeRefused();

  const now = new Date();
  const signsIn = !user.lastLoginAt && !user.mfaEnabled && user.isActive && !user.isSuspended;

  await prisma.user.update({
    where: { id: user.id },
    data: {
      ...EMAIL_CONFIRMED,
      ...(signsIn ? { lastLoginAt: now, lastLoginIp: ipAddress } : {}),
    },
  });

  await emailConfirmed(user);

  if (!signsIn) return { account: { id: user.id, role: user.role }, session: null };

  // Generate tokens so user is auto-logged-in after verification (session created inside)
  const { accessToken, refreshToken, sessionId } = await generateTokens(user, userAgent, ipAddress);

  return {
    account: { id: user.id, role: user.role },
    session: {
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        firstName: user.firstName,
        lastName: user.lastName,
        avatar: user.avatar,
        mobileNumber: user.mobileNumber,
        isMobileVerified: user.isMobileVerified,
        isWhatsappVerified: user.isWhatsappVerified,
        whatsappNumber: user.whatsappNumber,
        isActive: user.isActive,
        isSuspended: user.isSuspended,
        isEmailVerified: true,
        mfaEnabled: user.mfaEnabled,
        lastLoginAt: now,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
      accessToken,
      refreshToken,
      sessionId,
    },
  };
};

// ===============================
// Forgot Password
// ===============================
/**
 * The account with this email, or this mobile number: only a verified number
 * on a candidate's or an employer's account names one, as for signing in
 * (services/sign-in-account.ts, 5 Dec 2026). Asking for a reset code and using
 * it both find the account here, so they always agree.
 */
async function accountFor(email?: string, mobileNumber?: string): Promise<User | null> {
  return accountNamedBy({ email, mobileNumber }, (where) => prisma.user.findUnique({ where }));
}

export const forgotPassword = async (data: ForgotPasswordInput): Promise<void> => {
  const email = data.email?.toLowerCase();
  const { mobileNumber } = data;

  const user = await accountFor(email, mobileNumber);

  if (!user) {
    // Return success to prevent enumeration
    return;
  }

  // Rate-limit OTP sends per user
  await checkOtpAttempts(user.id);

  const minutes = getPasswordResetExpiryHours() * 60;
  const saveReset = (stored: string, expiresAt: Date) =>
    prisma.user.update({
      where: { id: user.id },
      data: { passwordResetToken: stored, passwordResetExpires: expiresAt },
    });

  // Only to a confirmed number: an unconfirmed one may be someone else's, and
  // this code is all it takes to set a new password
  if (mobileNumber && user.mobileNumber === mobileNumber && user.isMobileVerified) {
    const sent = await sendPhoneCode({
      purpose: 'reset-password',
      subject: user.id,
      to: mobileNumber,
      minutes,
      text: smsCodeText.passwordReset,
      smsPurpose: 'otp.password_reset',
      userId: user.id,
      save: saveReset,
      // Anyone can ask: a number Verify refuses gets the same silence as no account
      quietRefusal: true,
    });
    // Twilio Verify holds the code it sent, so no WhatsApp message can carry
    // it: the text is the one way. A refused number gets nothing.
    if (sent.via === 'sms') await sendResetCodeByWhatsapp(user, sent.code);
    return;
  }

  const { code: otp, hash } = await issueCode('reset-password', user.id);
  await saveReset(hash, new Date(Date.now() + minutes * 60 * 1000));

  if (email && user.email === email) {
    // Send Email OTP
    try {
      const emailContent = passwordResetOtpTemplate(otp, minutes);
      await emailQueue.add('send-email', {
        to: email,
        subject: emailContent.subject,
        html: emailContent.html,
        text: emailContent.text,
      });
    } catch (error) {
      logger.error(`Failed to queue password reset email for ${email}`, error);
    }
  }

  // Also notify via WhatsApp (fire-and-forget)
  await sendResetCodeByWhatsapp(user, otp);
};

/** The reset code on WhatsApp too, when the account's WhatsApp number is confirmed (fire-and-forget) */
async function sendResetCodeByWhatsapp(user: User, otp: string): Promise<void> {
  try {
    const target = user.isWhatsappVerified ? user.whatsappNumber || user.mobileNumber : null;
    if (target) {
      const { passwordResetWhatsapp } = await import('../templates/whatsapp');
      const { whatsappQueue } = await import('../jobs/whatsapp.queue');
      const tmpl = passwordResetWhatsapp(otp);
      await whatsappQueue.add('send-whatsapp', {
        to: target,
        templateName: tmpl.templateName,
        components: tmpl.components,
        userId: user.id,
      });
    }
  } catch (waErr) {
    logger.error('Failed to enqueue WhatsApp password reset', waErr);
  }
}

/**
 * The account a reset is for. A link's token (staff send those) is long and
 * random, so it names the account itself. A short code never does: the
 * request says whose it is, and then the code is checked.
 */
async function accountToReset(proof: string, email?: string, mobileNumber?: string): Promise<User> {
  if (isLinkToken(proof)) {
    const user = await prisma.user.findFirst({
      where: {
        passwordResetToken: hashToken(proof),
        passwordResetExpires: { gt: new Date() },
      },
    });
    if (!user) {
      throw new AppError(
        'This link has expired or was already used. Ask for a new one.',
        400,
        'LINK_EXPIRED'
      );
    }
    return user;
  }
  if (!email && !mobileNumber) {
    throw new AppError(
      'Enter your email address with the code we sent to it.',
      400,
      'EMAIL_REQUIRED'
    );
  }
  const user = await accountFor(email?.toLowerCase(), mobileNumber);
  const result: CodeResult = user
    ? await checkCode({
        purpose: 'reset-password',
        subject: user.id,
        code: proof,
        stored: user.passwordResetToken,
        expiresAt: user.passwordResetExpires,
        // A code Twilio Verify texted went to the account's confirmed number
        sentTo: user.mobileNumber,
      })
    : 'wrong';
  if (!user || result !== 'ok') throw codeRefused();
  return user;
}

// ===============================
// Reset Password (with OTP/Token)
// ===============================
export const resetPassword = async (data: ResetPasswordInput): Promise<void> => {
  const { token, otp, password, email, mobileNumber } = data;

  // Validate password strength. First, so a password that won't do doesn't
  // use up one of the code's tries
  const strengthCheck = validatePasswordStrength(password);
  if (!strengthCheck.isValid) {
    throw new AppError(strengthCheck.errors.join('. '), 400);
  }

  // `token` is a link's token, or the code (older callers send it as `otp`)
  const user = await accountToReset(otp || token, email, mobileNumber);

  // Check for breach
  const breachCheck = await checkPasswordBreach(password);
  if (breachCheck.isBreached) {
    logger.warn(`User attempting to use breached password during reset: ${user.email}`);
  }

  // Hash new password
  const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);

  // Update password and clear reset token
  await prisma.user.update({
    where: { id: user.id },
    data: {
      password: hashedPassword,
      passwordResetToken: null,
      passwordResetExpires: null,
      // MFA recovery waits after this, and a code asked for before it stops working.
      passwordResetAt: new Date(),
      mfaRecoveryToken: null,
      mfaRecoveryExpires: null,
    },
  });

  // Revoke all refresh tokens and sessions: a reset signs every device out.
  await revokeAllUserTokens(user.id);
  const ended = await sessionService.revokeAllSessions(user.id);
  void sessionService.announceEnded({ sessionIds: ended }, 'revoked');

  // Reset OTP attempt counter after successful reset
  resetOtpAttempts(user.id).catch(() => {});

  // Tracking: password_reset (first-party and GA4; src/tracking)
  void trackServerEvent(user.id, { name: 'password_reset' }, { role: user.role });

  // Tell the owner (fire-and-forget): if it wasn't them, the recovery hold gives them time.
  void import('./notification.service')
    .then(({ notificationService }) => notificationService.notifyPasswordChanged(user.id))
    .catch(() => {});

  logger.info(`Password reset completed: ${user.email}`);
};

// ===============================
// Change Password - Initiate
// ===============================
export const initiateChangePassword = async (
  userId: string,
  data: InitiateChangePasswordInput
): Promise<void> => {
  const { currentPassword } = data;

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new AppError('User not found', 404);

  if (user.password) {
    const isPasswordValid = await bcrypt.compare(currentPassword, user.password);
    if (!isPasswordValid) throw new AppError('Current password is incorrect', 401);
  } else {
    throw new AppError('Account uses social login. Use reset password flow.', 400);
  }

  const { code: otp, hash } = await issueCode('change-password', userId);

  // Kept in the reset code's column, but it's its own purpose: it can't reset
  // a password, and a reset code can't change one
  await prisma.user.update({
    where: { id: userId },
    data: {
      passwordResetToken: hash,
      passwordResetExpires: new Date(Date.now() + getOtpExpiryMinutes() * 60 * 1000),
    },
  });

  // Send OTP via Email
  try {
    const emailContent = changePasswordOtpTemplate(otp);
    await emailQueue.add('send-email', {
      to: user.email,
      subject: emailContent.subject,
      html: emailContent.html,
      text: emailContent.text,
    });
  } catch (error) {
    logger.error(`Failed to email Change Password OTP to ${user.email}`, error);
  }

  logger.info(`Change Password initiated for ${user.email}`);
};

// ===============================
// Change Password - Confirm
// ===============================
export const confirmChangePassword = async (
  userId: string,
  data: ConfirmChangePasswordInput,
  currentSessionId?: string
): Promise<void> => {
  const { otp, newPassword } = data;

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new AppError('User not found', 404);

  // Validate strength & breach. First, so a password that won't do doesn't
  // use up one of the code's tries
  const strengthCheck = validatePasswordStrength(newPassword);
  if (!strengthCheck.isValid) throw new AppError(strengthCheck.errors.join('. '), 400);

  await requireCode({
    purpose: 'change-password',
    subject: userId,
    code: otp,
    stored: user.passwordResetToken,
    expiresAt: user.passwordResetExpires,
  });

  const breachCheck = await checkPasswordBreach(newPassword);
  if (breachCheck.isBreached) logger.warn(`User uses breached pass: ${user.email}`);

  const hashedPassword = await bcrypt.hash(newPassword, SALT_ROUNDS);

  await prisma.user.update({
    where: { id: userId },
    data: {
      password: hashedPassword,
      passwordResetToken: null,
      passwordResetExpires: null,
    },
  });

  // Sign out every other device now; this one stays signed in.
  await revokeAllUserTokens(userId, currentSessionId);
  const ended = await sessionService.revokeAllSessions(userId, currentSessionId);
  void sessionService.announceEnded({ sessionIds: ended }, 'revoked');

  // Notify user about password change (fire-and-forget)
  void import('./notification.service')
    .then(({ notificationService }) => {
      return notificationService.notifyPasswordChanged(userId);
    })
    .catch(() => {});

  logger.info(`Password changed for user ${userId}`);
};

// ===============================
// UI preferences (sidebar pins / section expansion / collapsed rail)
// ===============================
/**
 * Client-managed UI preferences. Stored as an opaque JSON blob on the user; the
 * shape is owned by the frontend. Returns {} when unset.
 */
export const getUiPreferences = async (userId: string): Promise<Record<string, unknown>> => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { uiPreferences: true },
  });
  return (user?.uiPreferences as Record<string, unknown> | null) ?? {};
};

/** Shallow-merge a preferences patch (e.g. `{ sidebar: {...} }`) onto the stored blob. */
export const updateUiPreferences = async (
  userId: string,
  patch: Record<string, unknown>
): Promise<Record<string, unknown>> => {
  const existing = await getUiPreferences(userId);
  const next = { ...existing, ...patch };
  await prisma.user.update({
    where: { id: userId },
    data: { uiPreferences: next as Prisma.InputJsonValue },
  });
  return next;
};

// ===============================
// Get Current User
// ===============================
export const getCurrentUser = async (userId: string) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      role: true,
      firstName: true,
      lastName: true,
      avatar: true,
      mobileNumber: true,
      isMobileVerified: true,
      isWhatsappVerified: true,
      whatsappNumber: true,
      isActive: true,
      isSuspended: true,
      isEmailVerified: true,
      mfaEnabled: true,
      lastLoginAt: true,
      createdAt: true,
      updatedAt: true,
      // Include company profile basics so the header can display logo immediately
      companyProfile: {
        select: {
          logo: true,
          coverImage: true,
          companyName: true,
        },
      },
    },
  });

  if (!user) {
    throw new AppError('User not found', 404);
  }

  return user;
};

// ===============================
// Resend Email Verification
// ===============================
export const resendEmailVerification = async (rawEmail: string): Promise<void> => {
  const email = rawEmail.toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });
  // Silent return to prevent email enumeration
  if (!user || user.isEmailVerified) return;

  // Rate-limit OTP sends per user
  await checkOtpAttempts(user.id);

  enforceResendLimits(user.emailOtpLastSentAt, user.emailOtpResendCount);

  await sendEmailConfirmationCode(user);
  logger.info(`Resent email verification for ${user.email}`);
};

/**
 * A new code to confirm the account's email, counted as a resend: from the
 * verify-email page, or from a sign-in that waits for it (6 Dec 2026). The
 * caller checks the limits first.
 */
async function sendEmailConfirmationCode(
  user: Pick<User, 'id' | 'email' | 'role' | 'emailOtpLastSentAt' | 'emailOtpResendCount'>
): Promise<void> {
  const verification = await issueCode('verify-email', user.email);
  const verificationExpires = new Date(Date.now() + getOtpExpiryMinutes() * 60 * 1000);

  await prisma.user.update({
    where: { id: user.id },
    data: {
      emailVerificationToken: verification.hash,
      emailVerificationExpires: verificationExpires,
      emailOtpResendCount: recentResends(user.emailOtpLastSentAt, user.emailOtpResendCount) + 1,
      emailOtpLastSentAt: new Date(),
    },
  });

  try {
    const emailContent = verifyEmailTemplate(
      verification.code,
      user.id,
      signInRoleParam(user.role)
    );
    await emailQueue.add('send-email', {
      to: user.email,
      subject: emailContent.subject,
      html: emailContent.html,
      text: emailContent.text,
    });
  } catch (error) {
    logger.error('Failed to queue verification email', error);
  }
}

// ===============================
// Verify Mobile
// ===============================
export const verifyMobile = async (mobileNumber: string, otp: string): Promise<void> => {
  const user = await prisma.user.findUnique({ where: { mobileNumber } });
  const result: CodeResult = user
    ? await checkCode({
        purpose: 'verify-mobile',
        subject: subjectOf(user.id, mobileNumber),
        code: otp,
        stored: user.mobileVerificationToken,
        expiresAt: user.mobileVerificationExpires,
        sentTo: user.mobileNumber,
      })
    : 'wrong';
  if (!user || result !== 'ok') throw codeRefused();

  await mobileVerified(user, mobileNumber);
};

/**
 * A number confirmed with its code, and what follows, wherever it was
 * confirmed: Settings, or the sign-in that named it (6 Dec 2026)
 */
async function mobileVerified(
  user: { id: string; role: Role },
  mobileNumber: string
): Promise<void> {
  await prisma.user.update({
    where: { id: user.id },
    data: {
      isMobileVerified: true,
      mobileVerificationToken: null,
      mobileVerificationExpires: null,
      mobileOtpResendCount: 0,
      mobileOtpLastSentAt: null,
    },
  });

  // Reset OTP attempt counter after successful verification
  resetOtpAttempts(user.id).catch(() => {});

  logger.info(`Mobile verified: ${mobileNumber}`);

  // Quotes an employer sent as a guest with this number become theirs
  // (27 Nov 2026; never throws)
  if (user.role === 'EMPLOYER') {
    void import('./quote.service')
      .then(({ linkGuestQuotesByPhone }) => linkGuestQuotesByPhone(user.id, mobileNumber))
      .catch(() => {});
  }

  // Fire the welcome SMS on first mobile verification (respects the SMS flag).
}

// ===============================
// Resend Mobile OTP
// ===============================
export const resendMobileOtp = async (mobileNumber: string): Promise<void> => {
  const user = await prisma.user.findUnique({ where: { mobileNumber } });
  // The same silence for a number with no account and for one already verified
  // (6 Dec 2026): anyone can ask, and "already verified" said the number had an
  // account (sign-in-account.ts). Settings only asks for a number not verified yet
  if (!user || user.isMobileVerified) return;

  // Rate-limit OTP sends per user
  await checkOtpAttempts(user.id);

  enforceResendLimits(user.mobileOtpLastSentAt, user.mobileOtpResendCount);

  await sendPhoneCode({
    purpose: 'verify-mobile',
    subject: subjectOf(user.id, mobileNumber),
    to: mobileNumber,
    minutes: getOtpExpiryMinutes(),
    text: smsCodeText.verify,
    smsPurpose: 'otp.mobile_verify_resend',
    userId: user.id,
    save: (stored, expiresAt) =>
      prisma.user.update({
        where: { id: user.id },
        data: {
          mobileVerificationToken: stored,
          mobileVerificationExpires: expiresAt,
          mobileOtpResendCount:
            recentResends(user.mobileOtpLastSentAt, user.mobileOtpResendCount) + 1,
          mobileOtpLastSentAt: new Date(),
        },
      }),
    // Anyone can ask: a number Verify refuses gets the same silence as no account
    quietRefusal: true,
  });
};

// ===============================
// Get effective WhatsApp number
// ===============================
export const getWhatsappNumber = (user: {
  whatsappNumber: string | null;
  mobileNumber: string | null;
}): string | null => {
  return user.whatsappNumber || user.mobileNumber;
};

// ===============================
// Verify WhatsApp (Send OTP)
// ===============================
export const verifyWhatsapp = async (
  userId: string,
  mobileNumber: string,
  whatsappNumber?: string
): Promise<void> => {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new AppError('User not found', 404);
  if (!user.mobileNumber && !mobileNumber) throw new AppError('No mobile number provided', 400);
  // Allow re-verification when switching from mobile to separate number (or vice versa)
  const effectiveMobile = mobileNumber || user.mobileNumber!;
  const targetNumber = whatsappNumber || effectiveMobile;

  // Block only if already verified with the SAME target number
  if (user.isWhatsappVerified) {
    const currentWhatsapp = user.whatsappNumber || user.mobileNumber;
    if (targetNumber === currentWhatsapp) {
      throw new AppError('WhatsApp already verified with this number', 400);
    }
  }
  const separateWhatsapp =
    whatsappNumber && whatsappNumber !== effectiveMobile ? whatsappNumber : null;

  // Check if WhatsApp number is already used by another user
  if (separateWhatsapp) {
    const existingUser = await prisma.user.findFirst({
      where: { whatsappNumber: separateWhatsapp, id: { not: userId } },
    });
    if (existingUser) {
      throw new AppError('This WhatsApp number is already in use by another account', 400);
    }
  }

  enforceResendLimits(user.whatsappOtpLastSentAt, user.whatsappOtpResendCount);

  const { code: otp, hash } = await issueCode('verify-whatsapp', subjectOf(userId, targetNumber));
  const expiryMinutes = getOtpExpiryMinutes();

  // Store pending WhatsApp number in Redis — only persisted to DB after OTP confirmation
  await redis.set(
    `whatsapp:pending:${userId}`,
    JSON.stringify({ number: separateWhatsapp, targetNumber }),
    'EX',
    expiryMinutes * 60
  );

  await prisma.user.update({
    where: { id: userId },
    data: {
      whatsappVerificationToken: hash,
      whatsappVerificationExpires: new Date(Date.now() + expiryMinutes * 60 * 1000),
      whatsappOtpResendCount:
        recentResends(user.whatsappOtpLastSentAt, user.whatsappOtpResendCount) + 1,
      whatsappOtpLastSentAt: new Date(),
    },
  });

  // Send OTP via WhatsApp
  try {
    const { otpWhatsapp } = await import('../templates/whatsapp');
    const { whatsappQueue } = await import('../jobs/whatsapp.queue');
    const tmpl = otpWhatsapp(otp);
    await whatsappQueue.add('send-whatsapp', {
      to: targetNumber,
      templateName: tmpl.templateName,
      components: tmpl.components,
      userId,
    });
  } catch (error) {
    logger.error('Failed to send WhatsApp OTP', error);
  }

  logger.info(`WhatsApp OTP sent to ${targetNumber}`);
};

// ===============================
// Confirm WhatsApp OTP
// ===============================
export const confirmWhatsappOtp = async (
  userId: string,
  _mobileNumber: string,
  otp: string
): Promise<void> => {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new AppError('User not found', 404);

  // The number the code went to (kept as it was sent). Without it, nothing
  // says which number the code proves, so it proves none
  const pendingKey = `whatsapp:pending:${userId}`;
  const pendingData = await redis.get(pendingKey);
  if (!pendingData) {
    throw new AppError('This code has expired. Send a new one.', 400, 'CODE_EXPIRED');
  }
  const pending = JSON.parse(pendingData) as { number: string | null; targetNumber: string };
  await requireCode({
    purpose: 'verify-whatsapp',
    subject: subjectOf(userId, pending.targetNumber),
    code: otp,
    stored: user.whatsappVerificationToken,
    expiresAt: user.whatsappVerificationExpires,
  });
  // pending.number is null when WhatsApp uses the same number as mobile.
  // If mobile is also null, store the actual targetNumber so notifications can reach the user.
  const whatsappNumber = pending.number ?? (user.mobileNumber ? null : pending.targetNumber);
  await redis.del(pendingKey);

  await prisma.user.update({
    where: { id: userId },
    data: {
      whatsappNumber,
      isWhatsappVerified: true,
      whatsappVerificationToken: null,
      whatsappVerificationExpires: null,
      whatsappOtpResendCount: 0,
      whatsappOtpLastSentAt: null,
    },
  });
  const verifiedNumber = whatsappNumber || user.mobileNumber;
  logger.info(`WhatsApp verified for ${verifiedNumber}`);

  // Quotes an employer sent as a guest with this number become theirs
  // (27 Nov 2026; never throws)
  if (user.role === 'EMPLOYER' && verifiedNumber) {
    void import('./quote.service')
      .then(({ linkGuestQuotesByPhone }) => linkGuestQuotesByPhone(userId, verifiedNumber))
      .catch(() => {});
  }

  // Fire the WhatsApp welcome on FIRST verification only (not on number change).
  if (!user.isWhatsappVerified) sendWelcomeWhatsapp(userId).catch(() => {});
};

// ===============================
// Change WhatsApp Number
// ===============================
export const changeWhatsappNumber = async (
  userId: string,
  data: { newWhatsappNumber: string; password: string }
): Promise<void> => {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new AppError('User not found', 404);

  // Verify password
  if (!user.password) {
    throw new AppError('Cannot change WhatsApp number for social login accounts', 400);
  }
  const isPasswordValid = await bcrypt.compare(data.password, user.password);
  if (!isPasswordValid) throw new AppError('Invalid password', 401);

  const currentWhatsapp = user.whatsappNumber || user.mobileNumber;
  if (data.newWhatsappNumber === currentWhatsapp) {
    throw new AppError('New WhatsApp number must be different from current', 400);
  }

  // If new number equals mobile number, store null (meaning "same as mobile")
  const storeNumber = data.newWhatsappNumber === user.mobileNumber ? null : data.newWhatsappNumber;
  const targetNumber = data.newWhatsappNumber;

  // Check if WhatsApp number is already used by another user
  if (storeNumber) {
    const existingUser = await prisma.user.findFirst({
      where: { whatsappNumber: storeNumber, id: { not: userId } },
    });
    if (existingUser) {
      throw new AppError('This WhatsApp number is already in use by another account', 400);
    }
  }

  // Generate OTP and store pending number in Redis (not DB) until verified
  const { code: otp, hash } = await issueCode('verify-whatsapp', subjectOf(userId, targetNumber));
  const expiryMinutes = getOtpExpiryMinutes();

  // Store pending WhatsApp number in Redis — only persisted to DB after OTP confirmation
  await redis.set(
    `whatsapp:pending:${userId}`,
    JSON.stringify({ number: storeNumber, targetNumber }),
    'EX',
    expiryMinutes * 60
  );

  // Keep old WhatsApp verification active until confirmWhatsappOtp switches to the new number.
  // This way notifications keep flowing to the old number during the OTP window.
  await prisma.user.update({
    where: { id: userId },
    data: {
      whatsappVerificationToken: hash,
      whatsappVerificationExpires: new Date(Date.now() + expiryMinutes * 60 * 1000),
      whatsappOtpResendCount:
        recentResends(user.whatsappOtpLastSentAt, user.whatsappOtpResendCount) + 1,
      whatsappOtpLastSentAt: new Date(),
    },
  });

  if (env.NODE_ENV !== 'production') {
    logger.info(`DEV: WhatsApp change OTP for ${targetNumber}: ${otp}`);
  }

  // Send OTP to new WhatsApp number
  try {
    const { otpWhatsapp } = await import('../templates/whatsapp');
    const { whatsappQueue } = await import('../jobs/whatsapp.queue');
    const tmpl = otpWhatsapp(otp);
    await whatsappQueue.add('send-whatsapp', {
      to: targetNumber,
      templateName: tmpl.templateName,
      components: tmpl.components,
      userId,
    });
  } catch (error) {
    logger.error('Failed to send WhatsApp OTP for number change', error);
  }

  logger.info(`WhatsApp number change initiated for user ${userId} to ${targetNumber}`);
};

// ===============================
// Remove Separate WhatsApp Number
// ===============================
export const removeWhatsappNumber = async (userId: string): Promise<void> => {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new AppError('User not found', 404);

  await prisma.user.update({
    where: { id: userId },
    data: {
      whatsappNumber: null,
      isWhatsappVerified: false,
      whatsappVerificationToken: null,
      whatsappVerificationExpires: null,
      whatsappOtpResendCount: 0,
      whatsappOtpLastSentAt: null,
    },
  });

  logger.info(`Separate WhatsApp number removed for user ${userId}, reverted to mobile number`);
};

// ===============================
// Change Email (2-step: initiate → confirm)
// ===============================
export const initiateChangeEmail = async (
  userId: string,
  data: { newEmail: string; password: string }
): Promise<void> => {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new AppError('User not found', 404);

  // Verify password
  if (!user.password) throw new AppError('Cannot change email for social login accounts', 400);
  const isPasswordValid = await bcrypt.compare(data.password, user.password);
  if (!isPasswordValid) throw new AppError('Invalid password', 401);

  // Normalize new email
  const newEmail = data.newEmail.toLowerCase();

  // Check new email is different
  if (newEmail === user.email) {
    throw new AppError('New email must be different from current email', 400);
  }

  // Check if new email is already taken
  const existingUser = await prisma.user.findUnique({ where: { email: newEmail } });
  if (existingUser) throw new AppError('Email already in use', 400);

  // A code for this account and this new address (do NOT change user.email yet)
  const { code, hash } = await issueCode('change-email', subjectOf(userId, newEmail));

  await prisma.user.update({
    where: { id: userId },
    data: {
      pendingEmail: newEmail,
      emailVerificationToken: hash,
      emailVerificationExpires: new Date(Date.now() + getOtpExpiryMinutes() * 60 * 1000),
      emailOtpResendCount: 0,
      emailOtpLastSentAt: new Date(),
    },
  });

  // To the NEW address: the code alone, to enter where the change was started.
  // Until 30 Nov 2026 this was a new account's email, and its button signed
  // whoever opened it in to this account, even at a mistyped address
  try {
    const emailContent = changeEmailOtpTemplate(code);
    await emailQueue.add('send-email', {
      to: data.newEmail,
      subject: emailContent.subject,
      html: emailContent.html,
      text: emailContent.text,
    });
  } catch (error) {
    logger.error('Failed to send email verification', error);
  }

  logger.info(`Email change initiated for user ${userId} to ${data.newEmail}`);
};

export const confirmChangeEmail = async (userId: string, otp: string): Promise<void> => {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new AppError('User not found', 404);
  if (!user.pendingEmail) throw new AppError('No pending email change', 400);

  await requireCode({
    purpose: 'change-email',
    subject: subjectOf(userId, user.pendingEmail),
    code: otp,
    stored: user.emailVerificationToken,
    expiresAt: user.emailVerificationExpires,
  });

  const oldEmail = user.email;

  // Atomic check-and-update to prevent race conditions
  await prisma.$transaction(async (tx) => {
    const existingUser = await tx.user.findUnique({ where: { email: user.pendingEmail! } });
    if (existingUser) throw new AppError('Email already in use', 400);

    await tx.user.update({
      where: { id: userId },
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

  const newEmail = user.pendingEmail!;

  // Notify old email address using template
  try {
    const { emailChanged } = await import('../templates/email/security');
    const tmpl = emailChanged(user.firstName || 'there', newEmail);
    await emailQueue.add('send-email', {
      to: oldEmail,
      subject: tmpl.subject,
      html: tmpl.html,
      text: tmpl.text,
    });
  } catch (error) {
    logger.error('Failed to send email change notification', error);
  }

  // Also notify via WhatsApp (fire-and-forget)
  try {
    const target = user.isWhatsappVerified ? user.whatsappNumber || user.mobileNumber : null;
    if (target) {
      const { emailChangedWhatsapp } = await import('../templates/whatsapp');
      const { whatsappQueue } = await import('../jobs/whatsapp.queue');
      const tmpl = emailChangedWhatsapp(newEmail);
      await whatsappQueue.add('send-whatsapp', {
        to: target,
        templateName: tmpl.templateName,
        components: tmpl.components,
        userId,
      });
    }
  } catch (waErr) {
    logger.error('Failed to enqueue WhatsApp email changed', waErr);
  }

  // And in the bell, pushed to the account's devices (since 11 Nov 2026)
  void import('./notification.service').then(({ notificationService }) =>
    notificationService.notifySecurityChange(userId, {
      title: 'Email address changed',
      message:
        "The email address on your account was changed. If this wasn't you, contact support right away.",
    })
  );

  logger.info(`Email changed for user ${userId} from ${oldEmail} to ${newEmail}`);
};

export const resendChangeEmailOtp = async (userId: string): Promise<void> => {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new AppError('User not found', 404);
  if (!user.pendingEmail) throw new AppError('No pending email change', 400);

  enforceResendLimits(user.emailOtpLastSentAt, user.emailOtpResendCount);

  const { code, hash } = await issueCode('change-email', subjectOf(userId, user.pendingEmail));

  await prisma.user.update({
    where: { id: userId },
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
    logger.error('Failed to resend email verification', error);
  }

  logger.info(`Resent email change OTP for user ${userId}`);
};

// ===============================
// Change Mobile (2-step: initiate → confirm)
// ===============================
/**
 * Add a mobile number to the account, or change it. Also the way to add a
 * first one: the code goes to the new number, and confirmChangeMobile saves it
 * as verified.
 *
 * A verified number can reset the password by text, so it takes the same proof
 * as ending other sessions (reauth.service.ts): the password, a two-factor
 * code, or, for an account with neither (signed up with Google), a code
 * emailed to the account's address. Before 2 Dec 2026 only a password was
 * taken: an account without one could never add or change its number, and
 * settings' "Add & Verify" sent its code to an account looked up by the number
 * just typed, which had none, so nothing arrived.
 */
export const initiateChangeMobile = async (
  userId: string,
  data: { newMobileNumber: string } & ReauthProof
): Promise<void> => {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new AppError('User not found', 404);

  // It's the owner: five wrong tries in 15 minutes lock it
  const { verifyReauth } = await import('./reauth.service');
  await verifyReauth(
    userId,
    { password: data.password, mfaCode: data.mfaCode, emailCode: data.emailCode },
    'mobile-number'
  );

  // Check new number is different
  if (data.newMobileNumber === user.mobileNumber) {
    throw new AppError('New mobile number must be different from current number', 400);
  }

  // Check if number is already taken
  const existingUser = await prisma.user.findFirst({
    where: { mobileNumber: data.newMobileNumber },
  });
  if (existingUser) throw new AppError('Mobile number already in use', 400);

  // A code for this account and this new number, sent to the new number
  await sendPhoneCode({
    purpose: 'change-mobile',
    subject: subjectOf(userId, data.newMobileNumber),
    to: data.newMobileNumber,
    minutes: getOtpExpiryMinutes(),
    text: smsCodeText.verify,
    smsPurpose: 'otp.mobile_change',
    userId,
    save: (stored, expiresAt) =>
      prisma.user.update({
        where: { id: userId },
        data: {
          pendingMobileNumber: data.newMobileNumber,
          mobileVerificationToken: stored,
          mobileVerificationExpires: expiresAt,
          mobileOtpResendCount: 0,
          mobileOtpLastSentAt: new Date(),
        },
      }),
  });

  logger.info(`Mobile change initiated for user ${userId} to ${data.newMobileNumber}`);
};

export const confirmChangeMobile = async (userId: string, otp: string): Promise<void> => {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new AppError('User not found', 404);
  if (!user.pendingMobileNumber) throw new AppError('No pending mobile number change', 400);

  await requireCode({
    purpose: 'change-mobile',
    subject: subjectOf(userId, user.pendingMobileNumber),
    code: otp,
    stored: user.mobileVerificationToken,
    expiresAt: user.mobileVerificationExpires,
    sentTo: user.pendingMobileNumber,
  });

  // Atomic check-and-update to prevent race conditions
  // Only reset WhatsApp verification if user uses mobile number for WhatsApp (whatsappNumber is null)
  const hasSeparateWhatsapp = !!user.whatsappNumber;

  await prisma.$transaction(async (tx) => {
    const existingUser = await tx.user.findFirst({
      where: { mobileNumber: user.pendingMobileNumber! },
    });
    if (existingUser) throw new AppError('Mobile number already in use', 400);

    await tx.user.update({
      where: { id: userId },
      data: {
        mobileNumber: user.pendingMobileNumber,
        isMobileVerified: true,
        // Only reset WhatsApp if user was using mobile for WhatsApp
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

  logger.info(`Mobile changed for user ${userId} to ${user.pendingMobileNumber}`);

  // Quotes an employer sent as a guest with the new number become theirs
  // (27 Nov 2026; never throws)
  if (user.role === 'EMPLOYER') {
    const verified = user.pendingMobileNumber;
    void import('./quote.service')
      .then(({ linkGuestQuotesByPhone }) => linkGuestQuotesByPhone(userId, verified))
      .catch(() => {});
  }
};

export const resendChangeMobileOtp = async (userId: string): Promise<void> => {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new AppError('User not found', 404);
  if (!user.pendingMobileNumber) throw new AppError('No pending mobile number change', 400);

  enforceResendLimits(user.mobileOtpLastSentAt, user.mobileOtpResendCount);

  await sendPhoneCode({
    purpose: 'change-mobile',
    subject: subjectOf(userId, user.pendingMobileNumber),
    to: user.pendingMobileNumber,
    minutes: getOtpExpiryMinutes(),
    text: smsCodeText.verify,
    smsPurpose: 'otp.mobile_change_resend',
    userId: user.id,
    save: (stored, expiresAt) =>
      prisma.user.update({
        where: { id: userId },
        data: {
          mobileVerificationToken: stored,
          mobileVerificationExpires: expiresAt,
          mobileOtpResendCount:
            recentResends(user.mobileOtpLastSentAt, user.mobileOtpResendCount) + 1,
          mobileOtpLastSentAt: new Date(),
        },
      }),
  });

  logger.info(`Resent mobile change OTP for user ${userId}`);
};

// ===============================
// Account Deletion
// ===============================
export const requestAccountDeletion = async (
  userId: string,
  currentSessionId?: string
): Promise<void> => {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new AppError('User not found', 404, 'USER_NOT_FOUND');

  // An employer's team seats end now; an owner with a team hands the
  // company over first (refused with OWNER_HAS_TEAM)
  if (user.role === 'EMPLOYER') {
    const { releaseSeatsForDeletedAccount } = await import('./team.service');
    await releaseSeatsForDeletedAccount(userId);
  }

  await prisma.user.update({
    where: { id: userId },
    data: { deletionRequestedAt: new Date() },
  });

  // Revoke all tokens and sessions
  await revokeAllUserTokens(userId);
  const ended = await sessionService.revokeAllSessions(userId);
  // This browser is signing out already; tell the others now.
  void sessionService.announceEnded(
    { sessionIds: ended.filter((id) => id !== currentSessionId) },
    'revoked'
  );

  // Notify user (email + in-app)
  void import('./notification.service')
    .then(({ notificationService }) => {
      return notificationService.notifyAccountDeletionRequested(userId);
    })
    .catch(() => {});

  logger.info(`Account deletion requested for user ${userId}`);
};
