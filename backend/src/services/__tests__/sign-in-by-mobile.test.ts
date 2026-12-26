/**
 * Signing in with a mobile number (services/sign-in-account; 5 Dec 2026):
 * a verified number on a candidate's or an employer's account names it, for
 * signing in and for a forgotten password. Any other number gets the same
 * answer as no account, and never counts a try against anyone's account.
 *
 * Since 6 Dec 2026 a candidate's or an employer's number that isn't verified
 * yet names the account at sign-in too: with the right password a code goes
 * to it, and the sign-in goes on with the code. So does an email that isn't
 * confirmed yet. Those requests bring the sign-in's own token, in place of a
 * new CAPTCHA (services/sign-in-step.service).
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
/** Emails that went out, newest last */
const emails: Array<{ to: string; text: string }> = [];
const mockVerifyMfaToken = jest.fn();
const mockTrack = jest.fn();
const mockAudit = jest.fn(async (..._args: unknown[]) => undefined);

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
jest.mock('../../utils/password', () => ({
  PASSWORD_COST: 12,
  hashPassword: async (password: string) => `hashed:${password}`,
  verifyPassword: async (password: string, hash: string) => hash === `hashed:${password}`,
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
jest.mock('../audit.service', () => ({
  AuditService: { log: (...args: unknown[]) => mockAudit(...args) },
}));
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
jest.mock('../../jobs/email.queue', () => ({
  emailQueue: {
    add: async (_name: string, job: (typeof emails)[number]) => {
      emails.push(job);
    },
  },
}));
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
import { SIGN_IN_STEP_TTL_MS, signInStepAccount, signInStepToken } from '../sign-in-step.service';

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
  mobileVerificationToken: null,
  mobileVerificationExpires: null,
  mobileOtpLastSentAt: null,
  mobileOtpResendCount: 0,
  emailVerificationToken: null,
  emailVerificationExpires: null,
  emailOtpLastSentAt: null,
  emailOtpResendCount: 0,
  ...over,
});
const put = (...rows: Row[]) => rows.forEach((row) => users.set(row.id, row));
const row = () => users.get(ID) as Row;
const codeIn = (text: string) => /\b\d{6}\b/.exec(text)?.[0] ?? '';

const signIn = (body: Row) =>
  auth.login({ password: 'old-password', ...body } as Parameters<typeof auth.login>[0]);

/** A sign-in that waits for a code, as the 403 says it */
interface Waiting {
  statusCode: number;
  code: string;
  details: { signInStep: string; codeSent: boolean; resendIn: number; email?: string };
}
const waits = async (body: Row): Promise<Waiting> => {
  const answer = await signIn(body).then(
    () => null,
    (err: unknown) => err
  );
  if (!answer) throw new Error('the sign-in went through');
  return answer as Waiting;
};

beforeEach(() => {
  users.clear();
  kept.clear();
  texts.length = 0;
  emails.length = 0;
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

  it('gives one answer for no account, a staff member’s number and a wrong password', async () => {
    const refused = { statusCode: 401, message: MOBILE_SIGN_IN_REFUSED };
    await expect(signIn({ mobileNumber: '+919800000099' })).rejects.toMatchObject(refused);

    // A staff member's number, verified or not: staff sign in at the portal, by email
    for (const [role, isMobileVerified] of [
      ['ADMIN', true],
      ['SUPER_ADMIN', true],
      ['ADMIN', false],
    ] as const) {
      Object.assign(row(), { isMobileVerified, role });
      await expect(signIn({ mobileNumber: NUMBER })).rejects.toMatchObject(refused);
    }
    // None of those counted a try against the account, or sent a code
    expect(row().loginAttempts).toBe(0);
    expect(texts).toHaveLength(0);

    Object.assign(row(), { role: 'CANDIDATE', isMobileVerified: true });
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

  it('still needs the email confirmed: sends it a code, and says which email it is', async () => {
    row().isEmailVerified = false;
    await expect(signIn({ mobileNumber: NUMBER })).rejects.toMatchObject({
      statusCode: 403,
      code: 'EMAIL_NOT_VERIFIED',
      details: { email: 'asha@example.com', codeSent: true },
    });
    expect(emails).toEqual([expect.objectContaining({ to: 'asha@example.com' })]);
    // Not before the password is right
    await expect(signIn({ mobileNumber: NUMBER, password: 'wrong' })).rejects.toMatchObject({
      statusCode: 401,
      message: MOBILE_SIGN_IN_REFUSED,
    });
    expect(emails).toHaveLength(1);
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
    const refusal = await waits({ email: 'asha@example.com' });
    expect(refusal).toMatchObject({ code: 'EMAIL_NOT_VERIFIED', details: { codeSent: true } });
    expect(refusal.details).not.toHaveProperty('email');
  });
});

describe('a number not verified yet, verified at sign-in (6 Dec 2026)', () => {
  beforeEach(() => put(account({ isMobileVerified: false })));

  it('with a wrong password: the same refusal as no account, counted, and no code', async () => {
    await expect(signIn({ mobileNumber: NUMBER, password: 'wrong' })).rejects.toMatchObject({
      statusCode: 401,
      message: MOBILE_SIGN_IN_REFUSED,
    });
    expect(row().loginAttempts).toBe(1);
    expect(texts).toHaveLength(0);
  });

  it('with the right password: texts a code to the number and waits for it', async () => {
    const waiting = await waits({ mobileNumber: NUMBER });
    expect(waiting).toMatchObject({
      statusCode: 403,
      code: 'MOBILE_NOT_VERIFIED',
      details: { codeSent: true, resendIn: 60 },
    });
    expect(signInStepAccount(waiting.details.signInStep)).toBe(ID);
    expect(texts).toEqual([expect.objectContaining({ to: NUMBER })]);
    // Not signed in, and nothing verified yet
    expect(row()).toMatchObject({
      isMobileVerified: false,
      lastLoginAt: new Date('2026-11-01T00:00:00Z'),
    });
  });

  it('goes on with the code: the number verified, then signed in', async () => {
    const { details } = await waits({ mobileNumber: NUMBER });
    await expect(
      signIn({
        mobileNumber: NUMBER,
        signInStep: details.signInStep,
        mobileCode: codeIn(texts[0].body),
      })
    ).resolves.toMatchObject({ accessToken: 'access-token', user: { id: ID } });
    expect(row()).toMatchObject({
      isMobileVerified: true,
      mobileVerificationToken: null,
      mobileOtpResendCount: 0,
    });
    expect(mockAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'AUTH_MOBILE_VERIFY',
        entityId: ID,
        details: { via: 'sign-in' },
      })
    );
    // Verified now: the next sign-in by number asks for no code
    texts.length = 0;
    await expect(signIn({ mobileNumber: NUMBER })).resolves.toMatchObject({
      accessToken: 'access-token',
    });
    expect(texts).toHaveLength(0);
  });

  it('says what’s wrong with a wrong code, and the right one still works', async () => {
    const { details } = await waits({ mobileNumber: NUMBER });
    const right = codeIn(texts[0].body);
    const wrong = right === '000000' ? '111111' : '000000';
    const step = { mobileNumber: NUMBER, signInStep: details.signInStep };
    await expect(signIn({ ...step, mobileCode: wrong })).rejects.toMatchObject({
      statusCode: 400,
      code: 'CODE_WRONG',
    });
    expect(row().isMobileVerified).toBe(false);
    await expect(signIn({ ...step, mobileCode: right })).resolves.toMatchObject({
      accessToken: 'access-token',
    });
  });

  it('still checks the password with the code', async () => {
    const { details } = await waits({ mobileNumber: NUMBER });
    await expect(
      signIn({
        mobileNumber: NUMBER,
        password: 'wrong',
        signInStep: details.signInStep,
        mobileCode: codeIn(texts[0].body),
      })
    ).rejects.toMatchObject({ statusCode: 401, message: MOBILE_SIGN_IN_REFUSED });
    expect(row()).toMatchObject({ isMobileVerified: false, loginAttempts: 1 });
  });

  it('sends no second code within the cooldown, and says when one may go', async () => {
    await waits({ mobileNumber: NUMBER });
    const again = await waits({ mobileNumber: NUMBER });
    expect(again).toMatchObject({ code: 'MOBILE_NOT_VERIFIED', details: { codeSent: false } });
    expect(again.details.resendIn).toBeGreaterThan(50);
    expect(texts).toHaveLength(1);
  });

  it('then confirms the email, if it isn’t yet: one code after the other', async () => {
    row().isEmailVerified = false;
    const first = await waits({ mobileNumber: NUMBER });
    expect(first.code).toBe('MOBILE_NOT_VERIFIED');
    expect(emails).toHaveLength(0);

    const second = await waits({
      mobileNumber: NUMBER,
      signInStep: first.details.signInStep,
      mobileCode: codeIn(texts[0].body),
    });
    expect(second).toMatchObject({
      statusCode: 403,
      code: 'EMAIL_NOT_VERIFIED',
      details: { email: 'asha@example.com', codeSent: true },
    });
    expect(row().isMobileVerified).toBe(true);
    expect(emails).toEqual([expect.objectContaining({ to: 'asha@example.com' })]);

    await expect(
      signIn({
        mobileNumber: NUMBER,
        signInStep: second.details.signInStep,
        emailCode: codeIn(emails[0].text),
      })
    ).resolves.toMatchObject({ accessToken: 'access-token', user: { isEmailVerified: true } });
    expect(row().isEmailVerified).toBe(true);
  });

  it('then asks for the two-factor code, if it’s on', async () => {
    row().mfaEnabled = true;
    const { details } = await waits({ mobileNumber: NUMBER });
    await expect(
      signIn({
        mobileNumber: NUMBER,
        signInStep: details.signInStep,
        mobileCode: codeIn(texts[0].body),
      })
    ).resolves.toMatchObject({ requireMfa: true, accessToken: '' });
    expect(row().isMobileVerified).toBe(true);
  });

  it('is an employer’s too, never a staff member’s', async () => {
    row().role = 'EMPLOYER';
    await expect(waits({ mobileNumber: NUMBER })).resolves.toMatchObject({
      code: 'MOBILE_NOT_VERIFIED',
    });
    row().role = 'ADMIN';
    await expect(signIn({ mobileNumber: NUMBER })).rejects.toMatchObject({
      statusCode: 401,
      message: MOBILE_SIGN_IN_REFUSED,
    });
  });
});

describe('an email not confirmed yet, confirmed at sign-in (6 Dec 2026)', () => {
  beforeEach(() => put(account({ isMobileVerified: false, isEmailVerified: false })));

  it('sends a fresh code, and goes on with it', async () => {
    const waiting = await waits({ email: 'asha@example.com' });
    expect(waiting).toMatchObject({
      statusCode: 403,
      code: 'EMAIL_NOT_VERIFIED',
      details: { codeSent: true, resendIn: 60 },
    });
    expect(emails).toEqual([expect.objectContaining({ to: 'asha@example.com' })]);

    await expect(
      signIn({
        email: 'asha@example.com',
        signInStep: waiting.details.signInStep,
        emailCode: codeIn(emails[0].text),
      })
    ).resolves.toMatchObject({ accessToken: 'access-token' });
    expect(row()).toMatchObject({ isEmailVerified: true, emailVerificationToken: null });
    // Recorded as the verify-email route records it
    expect(mockTrack).toHaveBeenCalledWith(
      ID,
      { name: 'email_verified' },
      { role: 'CANDIDATE', dedupeKey: `email_verified:${ID}` }
    );
    expect(mockAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'AUTH_EMAIL_VERIFY', details: { via: 'sign-in' } })
    );
  });

  it('sends none within the cooldown of the last one, and says when one may go', async () => {
    row().emailOtpLastSentAt = new Date(Date.now() - 10_000);
    const waiting = await waits({ email: 'asha@example.com' });
    expect(waiting.details.codeSent).toBe(false);
    expect(waiting.details.resendIn).toBeGreaterThan(40);
    expect(emails).toHaveLength(0);
  });

  it('sends none past the resend limit, and says when one may go', async () => {
    Object.assign(row(), {
      emailOtpLastSentAt: new Date(Date.now() - 10 * 60_000),
      emailOtpResendCount: 5,
    });
    const waiting = await waits({ email: 'asha@example.com' });
    expect(waiting.details.codeSent).toBe(false);
    expect(waiting.details.resendIn).toBeGreaterThan(40 * 60);
    expect(emails).toHaveLength(0);
  });

  it('sends nothing before the password is right', async () => {
    await expect(signIn({ email: 'asha@example.com', password: 'wrong' })).rejects.toMatchObject({
      statusCode: 401,
      message: EMAIL_SIGN_IN_REFUSED,
    });
    expect(emails).toHaveLength(0);
  });
});

describe('the sign-in’s own token, in place of a CAPTCHA (6 Dec 2026)', () => {
  it('names its account while it lasts, and nothing else passes for it', () => {
    const token = signInStepToken(ID);
    expect(signInStepAccount(token)).toBe(ID);
    expect(signInStepAccount(token, Date.now() + SIGN_IN_STEP_TTL_MS + 1000)).toBeNull();

    const [body, signature] = token.split('.');
    const someoneElse = Buffer.from(
      JSON.stringify({ u: 'someone-else', e: Date.now() + 60_000 })
    ).toString('base64url');
    expect(signInStepAccount(`${someoneElse}.${signature}`)).toBeNull();
    expect(signInStepAccount(`${body}.${signature}x`)).toBeNull();
    expect(signInStepAccount(body)).toBeNull();
    expect(signInStepAccount(`${token}.more`)).toBeNull();
    expect(signInStepAccount(undefined)).toBeNull();
  });

  it('is refused before the password when it isn’t good, or is another account’s', async () => {
    put(account({ isMobileVerified: false }));
    const expired = { statusCode: 401, code: 'SIGN_IN_STEP_EXPIRED' };
    await expect(
      signIn({ mobileNumber: NUMBER, password: 'wrong', signInStep: 'not-a-token' })
    ).rejects.toMatchObject(expired);
    await expect(
      signIn({
        mobileNumber: NUMBER,
        password: 'wrong',
        signInStep: signInStepToken('22222222-2222-4222-8222-222222222222'),
      })
    ).rejects.toMatchObject(expired);
    await expect(
      signIn({
        mobileNumber: NUMBER,
        signInStep: signInStepToken(ID, Date.now() - SIGN_IN_STEP_TTL_MS - 1000),
      })
    ).rejects.toMatchObject(expired);
    // For no account it says the same
    await expect(
      signIn({ mobileNumber: '+919800000099', signInStep: signInStepToken(ID) })
    ).rejects.toMatchObject(expired);
    // Nothing counted against the account, and no code sent
    expect(row().loginAttempts).toBe(0);
    expect(texts).toHaveLength(0);
  });
});

describe('asking for a number’s code in Settings', () => {
  it('sends it to the account’s own number, while it isn’t verified', async () => {
    put(account());
    await expect(auth.resendMobileOtp(ID, NUMBER)).resolves.toBeUndefined();
    // Any other number, on an account or not: anyone could ask before 26 Dec 2026
    await expect(auth.resendMobileOtp(ID, '+919800000099')).rejects.toMatchObject({
      statusCode: 400,
      code: 'NOT_YOUR_NUMBER',
    });
    expect(texts).toHaveLength(0);

    row().isMobileVerified = false;
    await expect(auth.resendMobileOtp(ID, NUMBER)).resolves.toBeUndefined();
    expect(texts).toEqual([expect.objectContaining({ to: NUMBER })]);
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

  it('lets a sign-in bring its code and its token (6 Dec 2026)', () => {
    const login = (body: Row) =>
      loginSchema.safeParse({ body: { password: 'x', mobileNumber: NUMBER, ...body } });
    expect(login({ mobileCode: ' 123456 ', signInStep: 'abc.def' })).toMatchObject({
      success: true,
      data: { body: { mobileCode: '123456', signInStep: 'abc.def' } },
    });
    expect(login({ emailCode: '482915' }).success).toBe(true);
    expect(login({ emailCode: '12ab56' }).success).toBe(false);
    expect(login({ mobileCode: '12' }).success).toBe(false);
    expect(login({ signInStep: '' }).success).toBe(false);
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
