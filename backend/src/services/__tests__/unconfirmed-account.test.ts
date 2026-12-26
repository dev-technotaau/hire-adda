/**
 * A stranger signs up with my address, and I turn up later (26 Dec 2026).
 *
 * They can't confirm my email, but they know the password they set, and they
 * can confirm a mobile number of theirs on the account. Whichever way I then
 * prove the address is mine, nothing of theirs may open my account: this walks
 * both sides through the real sign-in, forgotten password and reset.
 */
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const users = new Map<string, Row>();
const matches = (row: Row, where: Row): boolean =>
  Object.entries(where).every(([key, value]) =>
    value && typeof value === 'object' && 'gt' in value ? row[key] > value.gt : row[key] === value
  );
const find = async ({ where }: { where: Row }) => {
  for (const row of users.values()) if (matches(row, where)) return { ...row };
  return null;
};
/** Rows forgotten, as "table userId" */
const forgotten: string[] = [];
const table = (name: string) => ({
  deleteMany: async ({ where }: { where: { userId: string } }) => {
    forgotten.push(`${name} ${where.userId}`);
    return { count: 1 };
  },
});
const prisma = {
  user: {
    findUnique: jest.fn(find),
    findFirst: jest.fn(find),
    findUniqueOrThrow: jest.fn(async (args: { where: Row }) => {
      const row = await find(args);
      if (!row) throw new Error('no such user');
      return row;
    }),
    update: jest.fn(async ({ where, data }: { where: { id: string }; data: Row }) => {
      const row = users.get(where.id);
      if (!row) throw new Error(`no user ${where.id}`);
      for (const [key, value] of Object.entries(data)) if (value !== undefined) row[key] = value;
      return { ...row };
    }),
    updateMany: jest.fn(async ({ where, data }: { where: Row; data: Row }) => {
      const rows = [...users.values()].filter((row) => matches(row, where));
      for (const row of rows) {
        for (const [key, value] of Object.entries(data)) if (value !== undefined) row[key] = value;
      }
      return { count: rows.length };
    }),
  },
  webAuthnCredential: table('passkeys'),
  mfaTrustedDevice: table('trusted devices'),
  knownDevice: table('known devices'),
  pushSubscription: table('push'),
  deviceToken: table('device tokens'),
  $transaction: jest.fn(async (work: (tx: unknown) => unknown): Promise<unknown> => work(prisma)),
};
const kept = new Map<string, string>();
const redis = {
  get: async (key: string) => kept.get(key) ?? null,
  set: async (key: string, value: string) => {
    kept.set(key, value);
    return 'OK';
  },
  del: async (...keys: string[]) => keys.filter((k) => kept.delete(k)).length,
  incr: async (key: string) => {
    const next = Number(kept.get(key) ?? 0) + 1;
    kept.set(key, String(next));
    return next;
  },
  expire: async () => 1,
};

const texts: Array<{ to: string; body: string }> = [];
const emails: Array<{ to: string; text: string }> = [];
const welcomed = jest.fn(async (_id: string) => undefined);
const audited = jest.fn(async (_entry: Row) => undefined);
const told = jest.fn(async (_id: string, _provider: string | null) => undefined);
const sessionsEnded = jest.fn(async (_id: string) => ['an-old-session']);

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
    MAX_LOGIN_ATTEMPTS: '50',
    ACCOUNT_LOCK_DURATION_MINUTES: '15',
    FRONTEND_URL: 'https://hireadda.in',
  },
  getOtpLength: () => 6,
  getOtpExpiryMinutes: () => 10,
  getOtpMaxResendAttempts: () => 5,
  getOtpResendCooldown: () => 60,
  getPasswordResetExpiryHours: () => 1,
}));
jest.mock('../../config/cloudinary', () => ({}));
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
  revokeAllUserTokens: jest.fn(async () => undefined),
}));
jest.mock('../session.service', () => ({
  sessionService: {
    createSession: async () => ({ id: 'session-1' }),
    revokeAllSessions: (id: string) => sessionsEnded(id),
    announceEnded: jest.fn(async () => undefined),
  },
}));
jest.mock('../audit.service', () => ({ AuditService: { log: (entry: Row) => audited(entry) } }));
jest.mock('../audit-seal', () => ({ sealAuditEntry: (entry: unknown) => entry }));
jest.mock('../new-employer-company', () => ({}));
jest.mock('../mfa.service', () => ({
  verifyMfaToken: jest.fn(),
  verifyTrustedDevice: jest.fn(),
  createTrustedDevice: jest.fn(),
}));
jest.mock('../welcome.service', () => ({
  sendWelcomeEmail: (id: string) => welcomed(id),
  sendWelcomeWhatsapp: async () => undefined,
}));
jest.mock('../notification.service', () => ({
  notificationService: {
    notifyPasswordChanged: async () => undefined,
    notifySecurityChange: async () => undefined,
    notifyOldSignInRemoved: (id: string, provider: string | null) => told(id, provider),
  },
}));
jest.mock('../../kafka/producer', () => ({ publishEvent: jest.fn() }));
jest.mock('../../kafka/topics', () => ({ KafkaTopics: {} }));
jest.mock('../../tracking/ingest', () => ({ trackServerEvent: jest.fn(async () => undefined) }));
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
}));

import { Prisma, type User } from '@prisma/client';
import { hashToken } from '../../utils/crypto';
import * as auth from '../auth.service';
import { superAdminService } from '../super-admin.service';
import { WAYS_IN_CLOSED, takeOverUnconfirmed } from '../unconfirmed-account';

const ID = '11111111-1111-4111-8111-111111111111';
const MINE = 'asha@example.com';
/** The stranger's phone */
const THEIRS = '+919800000001';
const ALL_DEVICES = ['passkeys', 'trusted devices', 'known devices', 'push', 'device tokens'].map(
  (name) => `${name} ${ID}`
);

const row = () => users.get(ID) as Row;
const codeIn = (text: string) => /\b\d{6}\b/.exec(text)?.[0] ?? '';
const signIn = (body: Row) => auth.login(body as Parameters<typeof auth.login>[0]);
const failure = async (work: Promise<unknown>): Promise<Row> =>
  work.then(
    () => ({ went: 'through' }),
    (err: Row) => err
  );
const reset = (body: Row) =>
  auth.resetPassword({
    password: 'my-password',
    confirmPassword: 'my-password',
    ...body,
  } as Parameters<typeof auth.resetPassword>[0]);
const withGoogle = () =>
  takeOverUnconfirmed({ ...row() } as User, {
    provider: 'Google',
    link: { googleId: 'google-1', avatar: undefined },
  });
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

/** The stranger signs in by their number, with their password: it's confirmed, though they get no further */
async function theyConfirmTheirNumber(): Promise<void> {
  const byNumber = { mobileNumber: THEIRS, password: 'their-password' };
  const first = await failure(signIn(byNumber));
  expect(first.code).toBe('MOBILE_NOT_VERIFIED');
  const next = await failure(
    signIn({
      ...byNumber,
      signInStep: first.details.signInStep,
      mobileCode: codeIn(texts[texts.length - 1].body),
    })
  );
  expect(next.code).toBe('EMAIL_NOT_VERIFIED');
  expect(row().isMobileVerified).toBe(true);
  row().emailOtpLastSentAt = null;
}

/** Everything the stranger can try, once the account is mine */
async function nothingOfTheirsOpensIt(): Promise<void> {
  const password = 'their-password';
  expect(await failure(signIn({ email: MINE, password }))).toMatchObject({ statusCode: 401 });
  expect(await failure(signIn({ mobileNumber: THEIRS, password }))).toMatchObject({
    statusCode: 401,
  });
  const before = texts.length;
  await auth.forgotPassword({ mobileNumber: THEIRS });
  expect(texts).toHaveLength(before);
  expect(row()).toMatchObject({ isMobileVerified: false, isWhatsappVerified: false });
}

beforeEach(() => {
  users.clear();
  kept.clear();
  texts.length = 0;
  emails.length = 0;
  forgotten.length = 0;
  jest.clearAllMocks();
  users.set(ID, {
    id: ID,
    email: MINE,
    password: 'hashed:their-password',
    role: 'CANDIDATE',
    firstName: 'Asha',
    lastName: null,
    avatar: null,
    googleId: null,
    linkedinId: null,
    mobileNumber: THEIRS,
    isMobileVerified: false,
    isWhatsappVerified: false,
    whatsappNumber: null,
    isActive: true,
    isSuspended: false,
    isEmailVerified: false,
    mfaEnabled: false,
    loginAttempts: 0,
    lockUntil: null,
    lastLoginAt: null,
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
  });
});

describe('I sign in with Google', () => {
  it('and nothing of theirs opens the account', async () => {
    await theyConfirmTheirNumber();
    // A reset code already on their phone
    await auth.forgotPassword({ mobileNumber: THEIRS });
    const waiting = codeIn(texts[texts.length - 1].body);

    const me = await withGoogle();
    await settle();
    expect(me).toMatchObject({ id: ID, isEmailVerified: true, googleId: 'google-1' });
    expect(row().password).toBeNull();
    await nothingOfTheirsOpensIt();
    for (const named of [{ email: MINE }, { mobileNumber: THEIRS }]) {
      expect(await failure(reset({ token: waiting, ...named }))).toMatchObject({
        code: 'CODE_REFUSED',
      });
    }
    expect(forgotten).toEqual(ALL_DEVICES);
    expect(sessionsEnded).toHaveBeenCalledWith(ID);
  });

  it('and hear about it, with what follows a confirmed email', async () => {
    await theyConfirmTheirNumber();
    await withGoogle();
    await settle();
    expect(welcomed).toHaveBeenCalledWith(ID);
    expect(told).toHaveBeenCalledWith(ID, 'Google');
    expect(audited).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'AUTH_EMAIL_VERIFY',
        entityId: ID,
        details: { via: 'Google', removed: ['password', 'confirmed mobile number'] },
      })
    );
    // What was typed stays, for me to check
    expect(row()).toMatchObject({ mobileNumber: THEIRS, firstName: 'Asha' });
  });

  it('twice at the same moment: it happens once', async () => {
    const both = await Promise.all([withGoogle(), withGoogle()]);
    await settle();
    for (const me of both) expect(me).toMatchObject({ id: ID, googleId: 'google-1' });
    expect(told).toHaveBeenCalledTimes(1);
    expect(welcomed).toHaveBeenCalledTimes(1);
  });

  it('while the code confirms the sign-up: whoever entered it keeps their password', async () => {
    const seenBefore = { ...row() } as User;
    row().isEmailVerified = true;
    await takeOverUnconfirmed(seenBefore, { provider: 'Google', link: { googleId: 'google-1' } });
    await settle();
    expect(row()).toMatchObject({ password: 'hashed:their-password', googleId: 'google-1' });
    expect(forgotten).toEqual([]);
    expect(told).not.toHaveBeenCalled();
  });

  it('and get in even when the welcome or the notice fails', async () => {
    welcomed.mockRejectedValueOnce(new Error('queue away'));
    told.mockRejectedValueOnce(new Error('queue away'));
    sessionsEnded.mockRejectedValueOnce(new Error('Redis away'));
    await expect(withGoogle()).resolves.toMatchObject({ id: ID, isEmailVerified: true });
    expect(row().password).toBeNull();
  });
});

describe('I set a new password', () => {
  it('with the code sent to my address: their number can’t reset it again', async () => {
    await theyConfirmTheirNumber();
    await auth.forgotPassword({ email: MINE });
    await reset({ token: codeIn(emails[emails.length - 1].text), email: MINE });
    expect(row().password).toBe('hashed:my-password');
    await nothingOfTheirsOpensIt();
    expect(forgotten).toEqual(ALL_DEVICES);

    // I still confirm the address at my first sign-in, and I'm in
    const mine = { email: MINE, password: 'my-password' };
    const wait = await failure(signIn(mine));
    expect(wait.code).toBe('EMAIL_NOT_VERIFIED');
    await expect(
      signIn({
        ...mine,
        signInStep: wait.details.signInStep,
        emailCode: codeIn(emails[emails.length - 1].text),
      })
    ).resolves.toMatchObject({ accessToken: 'access-token' });
  });

  it('with a link staff sent me, or staff set one with the code I read to them', async () => {
    await theyConfirmTheirNumber();
    const link = 'a'.repeat(64);
    Object.assign(row(), {
      passwordResetToken: hashToken(link),
      passwordResetExpires: new Date(Date.now() + 60_000),
    });
    await reset({ token: link });
    await nothingOfTheirsOpensIt();

    row().isMobileVerified = true;
    forgotten.length = 0;
    await superAdminService.sendAdminPasswordResetOtp(ID, 'super-admin');
    const code = codeIn(emails[emails.length - 1].text);
    prismaAudit();
    await superAdminService.adminResetPassword(ID, 'my-password', code, 'super-admin');
    await nothingOfTheirsOpensIt();
    expect(forgotten).toEqual(ALL_DEVICES);
  });

  it('by text: the number just proved itself, and stays confirmed', async () => {
    await theyConfirmTheirNumber();
    await auth.forgotPassword({ mobileNumber: THEIRS });
    await reset({ token: codeIn(texts[texts.length - 1].body), mobileNumber: THEIRS });
    expect(row()).toMatchObject({ password: 'hashed:my-password', isMobileVerified: true });
    expect(forgotten).toEqual([]);
  });

  it('on an account whose email is confirmed: its number and devices stay as they are', async () => {
    Object.assign(row(), { isEmailVerified: true, isMobileVerified: true });
    await auth.forgotPassword({ email: MINE });
    await reset({ token: codeIn(emails[emails.length - 1].text), email: MINE });
    expect(row()).toMatchObject({ password: 'hashed:my-password', isMobileVerified: true });
    expect(forgotten).toEqual([]);
  });
});

/** The staff reset also writes its audit entry */
function prismaAudit(): void {
  Object.assign(prisma, { auditLog: { create: async () => undefined } });
}

describe('confirming a mobile number', () => {
  it('takes being signed in to the account it is on', async () => {
    // It's a number on someone's account, but not on mine
    users.set('me', { ...row(), id: 'me', email: 'me@example.com', mobileNumber: '+919800000002' });
    const notMine = { statusCode: 400, code: 'NOT_YOUR_NUMBER' };
    expect(await failure(auth.resendMobileOtp('me', THEIRS))).toMatchObject(notMine);
    expect(await failure(auth.verifyMobile('me', THEIRS, '123456'))).toMatchObject(notMine);
    expect(texts).toHaveLength(0);

    await auth.resendMobileOtp('me', '+919800000002');
    expect(texts[0].to).toBe('+919800000002');
    await auth.verifyMobile('me', '+919800000002', codeIn(texts[0].body));
    expect(users.get('me')?.isMobileVerified).toBe(true);
    expect(row().isMobileVerified).toBe(false);
  });
});

describe('the ways in', () => {
  it('are every column that could sign someone in or reset a password', () => {
    // A new one added to User belongs in WAYS_IN_CLOSED, or here with a reason
    const kept = {
      emailVerificationToken: 'the address is proved: cleared by EMAIL_CONFIRMED',
      emailVerificationExpires: 'the same',
      passwordResetAt: 'when a reset happened, a safeguard',
      mobileOtpLastSentAt: 'how often codes were sent',
      whatsappOtpLastSentAt: 'the same',
    };
    const secret =
      /password|token|secret|expires|mfa|backup|google|linkedin|verified$|pending|lock/i;
    const columns = Object.keys(Prisma.UserScalarFieldEnum).filter((c) => secret.test(c));
    const missing = columns.filter(
      (c) => !(c in WAYS_IN_CLOSED) && !(c in kept) && c !== 'isEmailVerified'
    );
    expect(columns.length).toBeGreaterThan(15);
    expect(missing).toEqual([]);
  });
});
