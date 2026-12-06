/**
 * Signing in with a mobile number (services/sign-in-account; 5 Dec 2026):
 * a verified number on a candidate's or an employer's account names it, for
 * signing in and for a forgotten password. Any other number gets the same
 * answer as no account, and never counts a try against anyone's account.
 */
type Row = Record<string, any>;

const users = new Map<string, Row>();
const matches = (row: Row, where: Row): boolean =>
  Object.entries(where).every(([key, value]) => {
    if (value && typeof value === 'object' && 'gt' in value) return row[key] > value.gt;
    return row[key] === value;
  });
const find = async ({ where }: { where: Row }) => {
  for (const row of users.values()) if (matches(row, where)) return { ...row };
  return null;
};
const prisma = {
  user: {
    findUnique: jest.fn(find),
    findFirst: jest.fn(find),
    update: jest.fn(async ({ where, data }: { where: { id: string }; data: Row }) => {
      const row = users.get(where.id);
      if (!row) throw new Error(`no user ${where.id}`);
      return { ...Object.assign(row, data) };
    }),
  },
  $transaction: jest.fn(async (work: (tx: unknown) => unknown): Promise<unknown> => work(prisma)),
};

const kept = new Map<string, string>();
const redis = {
  get: jest.fn(async (key: string) => kept.get(key) ?? null),
  set: jest.fn(async (key: string, value: string) => {
    kept.set(key, value);
    return 'OK';
  }),
  del: jest.fn(async (...keys: string[]) => keys.filter((k) => kept.delete(k)).length),
  incr: jest.fn(async (key: string) => {
    const next = Number(kept.get(key) ?? 0) + 1;
    kept.set(key, String(next));
    return next;
  }),
  expire: jest.fn(async () => 1),
};

/** Texts that went out, newest last */
const texts: Array<{ to: string; body: string }> = [];
const mockVerifyMfaToken = jest.fn();
const mockTrack = jest.fn();

jest.mock('../../config/prisma', () => ({ __esModule: true, default: prisma, prisma }));
jest.mock('../../config/redis', () => ({ __esModule: true, default: redis, redis }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../config/env', () => ({
  env: {
    NODE_ENV: 'production',
    JWT_SECRET: 'a-test-secret-that-is-long-enough-to-use',
    OTP_LENGTH: '6',
    MAX_LOGIN_ATTEMPTS: '5',
    ACCOUNT_LOCK_DURATION_MINUTES: '15',
    FRONTEND_URL: 'https://hireadda.in',
  },
  getOtpLength: () => 6,
  getOtpExpiryMinutes: () => 10,
  getOtpMaxResendAttempts: () => 5,
  getOtpResendCooldown: () => 60,
  getPasswordResetExpiryHours: () => 1,
}));
jest.mock('bcryptjs', () => ({
  __esModule: true,
  default: {
    hash: async (password: string) => `hashed:${password}`,
    compare: async (password: string, hash: string) => hash === `hashed:${password}`,
  },
}));
jest.mock('../../utils/jwt', () => ({ signAccessToken: () => 'access-token' }));
jest.mock('../../utils/breach-detection', () => ({
  checkPasswordBreach: async () => ({ isBreached: false }),
  validatePasswordStrength: () => ({ isValid: true, errors: [] }),
}));
jest.mock('../../utils/impossible-travel', () => ({ checkImpossibleTravel: jest.fn() }));
jest.mock('../token.service', () => ({
  createRefreshToken: async () => 'refresh-token',
  revokeToken: jest.fn(),
  revokeAllUserTokens: jest.fn(),
  claimRefreshToken: jest.fn(),
}));
jest.mock('../session.service', () => ({
  sessionService: {
    createSession: async () => ({ id: 'session-1' }),
    revokeAllSessions: async () => [],
    announceEnded: jest.fn(),
  },
  sessionLapse: jest.fn(),
}));
jest.mock('../audit.service', () => ({ AuditService: { log: async () => undefined } }));
jest.mock('../mfa.service', () => ({
  verifyMfaToken: (...args: unknown[]) => mockVerifyMfaToken(...args),
  verifyTrustedDevice: jest.fn(),
  createTrustedDevice: jest.fn(),
}));
jest.mock('../welcome.service', () => ({
  sendWelcomeEmail: async () => undefined,
  sendWelcomeWhatsapp: async () => undefined,
}));
jest.mock('../notification.service', () => ({
  notificationService: {
    notifyPasswordChanged: async () => undefined,
    notifySecurityChange: async () => undefined,
    notifyAccountLocked: async () => undefined,
  },
}));
jest.mock('../../kafka/producer', () => ({ publishEvent: jest.fn() }));
jest.mock('../../kafka/topics', () => ({ KafkaTopics: {} }));
jest.mock('../../tracking/ingest', () => ({
  trackServerEvent: (...args: unknown[]) => mockTrack(...args),
}));
jest.mock('../../jobs/email.queue', () => ({ emailQueue: { add: async () => undefined } }));
jest.mock('../../jobs/sms.queue', () => ({
  addSMSJob: async (job: (typeof texts)[number]) => {
    texts.push(job);
  },
}));
jest.mock('../../jobs/whatsapp.queue', () => ({ whatsappQueue: { add: async () => undefined } }));
jest.mock('../../templates/whatsapp', () => ({
  otpWhatsapp: () => ({ templateName: 'otp', components: '' }),
  passwordResetWhatsapp: () => ({ templateName: 'reset', components: '' }),
  emailChangedWhatsapp: () => ({ templateName: 'email_changed', components: '' }),
}));

import {
  forgotPasswordSchema,
  loginSchema,
  mfaRecoveryRequestSchema,
  mfaRecoveryVerifySchema,
  resetPasswordSchema,
} from '../../schemas/auth.schema';
import * as auth from '../auth.service';
import { EMAIL_SIGN_IN_REFUSED, MOBILE_SIGN_IN_REFUSED, signInRoleParam } from '../sign-in-account';

const ID = '11111111-1111-4111-8111-111111111111';
const NUMBER = '+919800000001';

/** A candidate who has signed in before: email confirmed, number verified */
const account = (over: Row = {}): Row => ({
  id: ID,
  email: 'asha@example.com',
  password: 'hashed:old-password',
  role: 'CANDIDATE',
  firstName: 'Asha',
  lastName: 'Rao',
  avatar: null,
  mobileNumber: NUMBER,
  isMobileVerified: true,
  isWhatsappVerified: false,
  whatsappNumber: null,
  isActive: true,
  isSuspended: false,
  isEmailVerified: true,
  mfaEnabled: false,
  loginAttempts: 0,
  lockUntil: null,
  lastLoginAt: new Date('2026-11-01T00:00:00Z'),
  lastLoginIp: null,
  createdAt: new Date('2026-10-01T00:00:00Z'),
  updatedAt: new Date('2026-10-01T00:00:00Z'),
  companyProfile: null,
  passwordResetToken: null,
  passwordResetExpires: null,
  ...over,
});
const put = (...rows: Row[]) => rows.forEach((row) => users.set(row.id, row));
const row = () => users.get(ID) as Row;
const codeIn = (text: string) => /\b\d{6}\b/.exec(text)?.[0] ?? '';

const signIn = (body: Row) =>
  auth.login({ password: 'old-password', ...body } as Parameters<typeof auth.login>[0]);

beforeEach(() => {
  users.clear();
  kept.clear();
  texts.length = 0;
  jest.clearAllMocks();
  mockVerifyMfaToken.mockResolvedValue(false);
});

describe('signing in with a mobile number', () => {
  beforeEach(() => put(account()));

  it('signs a candidate in with a verified number and the password', async () => {
    await expect(signIn({ mobileNumber: NUMBER })).resolves.toMatchObject({
      accessToken: 'access-token',
      user: { id: ID },
    });
    expect(mockTrack).toHaveBeenCalledWith(
      ID,
      { name: 'login', params: { method: 'mobile' } },
      { role: 'CANDIDATE' }
    );
    expect(row()).toMatchObject({ loginAttempts: 0, lockUntil: null });
  });

  it('signs an employer in the same way', async () => {
    row().role = 'EMPLOYER';
    await expect(signIn({ mobileNumber: NUMBER })).resolves.toMatchObject({
      accessToken: 'access-token',
    });
  });

  it('gives one answer for no account, a number not verified, a staff member’s and a wrong password', async () => {
    const refused = { statusCode: 401, message: MOBILE_SIGN_IN_REFUSED };
    await expect(signIn({ mobileNumber: '+919800000099' })).rejects.toMatchObject(refused);

    row().isMobileVerified = false;
    await expect(signIn({ mobileNumber: NUMBER })).rejects.toMatchObject(refused);
    // Even with the right password: the number doesn't name the account yet
    expect(row().loginAttempts).toBe(0);

    for (const role of ['ADMIN', 'SUPER_ADMIN']) {
      Object.assign(row(), { isMobileVerified: true, role });
      await expect(signIn({ mobileNumber: NUMBER })).rejects.toMatchObject(refused);
    }
    // None of those counted a try against the account
    expect(row().loginAttempts).toBe(0);

    row().role = 'CANDIDATE';
    await expect(signIn({ mobileNumber: NUMBER, password: 'wrong' })).rejects.toMatchObject(
      refused
    );
    expect(row().loginAttempts).toBe(1);
  });

  it('locks the account after as many wrong passwords as by email', async () => {
    for (let i = 1; i < 5; i++) {
      await expect(signIn({ mobileNumber: NUMBER, password: 'wrong' })).rejects.toMatchObject({
        statusCode: 401,
      });
    }
    await expect(signIn({ mobileNumber: NUMBER, password: 'wrong' })).rejects.toMatchObject({
      statusCode: 423,
    });
    // Locked, by number or by email
    await expect(signIn({ email: 'asha@example.com' })).rejects.toMatchObject({
      statusCode: 423,
    });
  });

  it('still needs the email confirmed, and then says which email it is', async () => {
    row().isEmailVerified = false;
    await expect(signIn({ mobileNumber: NUMBER })).rejects.toMatchObject({
      statusCode: 403,
      code: 'EMAIL_NOT_VERIFIED',
      details: { email: 'asha@example.com' },
    });
    // Not before the password is right
    await expect(signIn({ mobileNumber: NUMBER, password: 'wrong' })).rejects.toMatchObject({
      statusCode: 401,
      message: MOBILE_SIGN_IN_REFUSED,
    });
  });

  it('asks for the two-factor code, then signs in with the number, the password and the code', async () => {
    row().mfaEnabled = true;
    await expect(signIn({ mobileNumber: NUMBER })).resolves.toMatchObject({ requireMfa: true });
    await expect(signIn({ mobileNumber: NUMBER, mfaCode: '123456' })).rejects.toMatchObject({
      statusCode: 401,
    });
    mockVerifyMfaToken.mockResolvedValueOnce(true);
    await expect(signIn({ mobileNumber: NUMBER, mfaCode: '123456' })).resolves.toMatchObject({
      accessToken: 'access-token',
    });
  });
});

describe('signing in with an email, as before', () => {
  beforeEach(() => put(account({ isMobileVerified: false, role: 'ADMIN' })));

  it('works for any account, staff too, however the email is typed', async () => {
    await expect(signIn({ email: 'Asha@Example.com' })).resolves.toMatchObject({
      accessToken: 'access-token',
    });
    expect(mockTrack).toHaveBeenCalledWith(
      ID,
      { name: 'login', params: { method: 'email' } },
      { role: 'ADMIN' }
    );
  });

  it('answers as before when refused, and an unconfirmed email adds nothing (it was typed)', async () => {
    await expect(signIn({ email: 'nobody@example.com' })).rejects.toMatchObject({
      statusCode: 401,
      message: EMAIL_SIGN_IN_REFUSED,
    });
    row().isEmailVerified = false;
    const refusal = await signIn({ email: 'asha@example.com' }).catch((err: unknown) => err);
    expect(refusal).toMatchObject({ code: 'EMAIL_NOT_VERIFIED' });
    expect((refusal as { details?: unknown }).details).toBeUndefined();
  });
});

describe('a forgotten password, by mobile number', () => {
  const reset = (token: string) =>
    auth.resetPassword({
      token,
      mobileNumber: NUMBER,
      password: 'new-password',
      confirmPassword: 'new-password',
    } as Parameters<typeof auth.resetPassword>[0]);

  it('is reset with the code texted to a verified number', async () => {
    put(account());
    await auth.forgotPassword({ mobileNumber: NUMBER });
    expect(texts).toHaveLength(1);
    expect(texts[0]).toMatchObject({ to: NUMBER });
    await reset(codeIn(texts[0].body));
    expect(row().password).toBe('hashed:new-password');
  });

  it('sends nothing, and says nothing, for a number not verified or a staff member’s', async () => {
    put(account({ isMobileVerified: false }));
    await expect(auth.forgotPassword({ mobileNumber: NUMBER })).resolves.toBeUndefined();
    Object.assign(row(), { isMobileVerified: true, role: 'SUPER_ADMIN' });
    await expect(auth.forgotPassword({ mobileNumber: NUMBER })).resolves.toBeUndefined();
    expect(texts).toHaveLength(0);
    expect(row().passwordResetToken).toBeNull();
    await expect(reset('123456')).rejects.toMatchObject({ code: 'CODE_REFUSED' });
  });
});

describe('the password step alone (two-factor recovery)', () => {
  it('takes the number as sign-in does', async () => {
    put(account());
    await expect(
      auth.assertPassword({ mobileNumber: NUMBER }, 'old-password')
    ).resolves.toBeUndefined();
    row().isMobileVerified = false;
    await expect(
      auth.assertPassword({ mobileNumber: NUMBER }, 'old-password')
    ).rejects.toMatchObject({ statusCode: 401, message: MOBILE_SIGN_IN_REFUSED });
    // An email, as a string, as before
    await expect(auth.assertPassword('asha@example.com', 'old-password')).resolves.toBeUndefined();
  });
});

describe('what the requests may send', () => {
  const both = { email: 'asha@example.com', mobileNumber: NUMBER };

  it('names the account by email or by mobile number, never both, never neither', () => {
    const login = (body: Row) => loginSchema.safeParse({ body: { password: 'x', ...body } });
    expect(login({ email: 'asha@example.com' }).success).toBe(true);
    expect(login({ mobileNumber: '+91 98000 00001' })).toMatchObject({
      success: true,
      data: { body: { mobileNumber: NUMBER } },
    });
    expect(login(both).success).toBe(false);
    expect(login({}).success).toBe(false);
    expect(login({ mobileNumber: '12' }).success).toBe(false);

    const forgot = (body: Row) => forgotPasswordSchema.safeParse({ body });
    expect(forgot({ mobileNumber: NUMBER }).success).toBe(true);
    expect(forgot(both).success).toBe(false);
    expect(forgot({}).success).toBe(false);

    const recover = (body: Row) =>
      mfaRecoveryRequestSchema.safeParse({ body: { password: 'x', ...body } });
    expect(recover({ mobileNumber: NUMBER }).success).toBe(true);
    expect(recover(both).success).toBe(false);
    const verify = (body: Row) =>
      mfaRecoveryVerifySchema.safeParse({ body: { otp: '123456', ...body } });
    expect(verify({ mobileNumber: NUMBER }).success).toBe(true);
    expect(verify(both).success).toBe(false);
    expect(verify({}).success).toBe(false);
  });

  it('lets a reset name the code’s account one way, or not at all for a link', () => {
    const reset = (body: Row) =>
      resetPasswordSchema.safeParse({
        body: { token: 'abc', password: 'new-password', confirmPassword: 'new-password', ...body },
      });
    expect(reset({ mobileNumber: NUMBER }).success).toBe(true);
    expect(reset({}).success).toBe(true);
    expect(reset(both).success).toBe(false);
  });
});

describe('the sign-in an email’s link names (5 Dec 2026)', () => {
  it('is a candidate’s, an employer’s, or the staff portal', () => {
    expect(signInRoleParam('CANDIDATE')).toBe('candidate');
    expect(signInRoleParam('EMPLOYER')).toBe('employer');
    expect(signInRoleParam('ADMIN')).toBe('staff');
    expect(signInRoleParam('SUPER_ADMIN')).toBe('staff');
  });
});
