/**
 * The steps that use a one-time code (auth.service), as people go through
 * them: each code is read from the email, text or WhatsApp message it went out
 * in, then used, misused and guessed (30 Nov 2026; utils/one-time-code).
 *
 * Until then a code was looked up by itself, so it worked for any account and
 * for any purpose that shared its column. The button in the email to an
 * account's new address signed whoever opened it in to that account.
 */
type Row = Record<string, any>;

const users = new Map<string, Row>();
const matches = (row: Row, where: Row): boolean =>
  Object.entries(where).every(([key, value]) => {
    if (value && typeof value === 'object' && 'gt' in value) return row[key] > value.gt;
    if (value && typeof value === 'object' && 'not' in value) return row[key] !== value.not;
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

/** What went out, newest last */
const emails: Array<{ to: string; subject: string; html: string; text: string }> = [];
const texts: Array<{ to: string; body: string }> = [];
const whatsapps: Array<{ to: string; code: string }> = [];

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
  validatePasswordStrength: (password: string) =>
    password === 'weak' ? { isValid: false, errors: ['Too weak'] } : { isValid: true, errors: [] },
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
  verifyMfaToken: jest.fn(),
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
jest.mock('../../tracking/ingest', () => ({ trackServerEvent: jest.fn() }));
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
jest.mock('../../jobs/whatsapp.queue', () => ({
  whatsappQueue: {
    add: async (_name: string, job: { to: string; components: string }) => {
      whatsapps.push({ to: job.to, code: job.components });
    },
  },
}));
jest.mock('../../templates/whatsapp', () => ({
  otpWhatsapp: (code: string) => ({ templateName: 'otp', components: code }),
  passwordResetWhatsapp: (code: string) => ({ templateName: 'reset', components: code }),
  emailChangedWhatsapp: () => ({ templateName: 'email_changed', components: '' }),
}));

import { hashToken } from '../../utils/crypto';
import { CODE_TRIES, hashCode } from '../../utils/one-time-code';
import * as auth from '../auth.service';

const ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';

/** An account that has signed in before, its email confirmed */
const account = (over: Row = {}): Row => ({
  id: ID,
  email: 'asha@example.com',
  password: 'hashed:old-password',
  role: 'CANDIDATE',
  firstName: 'Asha',
  lastName: 'Rao',
  avatar: null,
  mobileNumber: '+919800000001',
  isMobileVerified: false,
  isWhatsappVerified: false,
  whatsappNumber: null,
  isActive: true,
  isSuspended: false,
  isEmailVerified: true,
  mfaEnabled: false,
  lastLoginAt: new Date('2026-11-01T00:00:00Z'),
  createdAt: new Date('2026-10-01T00:00:00Z'),
  updatedAt: new Date('2026-10-01T00:00:00Z'),
  pendingEmail: null,
  pendingMobileNumber: null,
  emailVerificationToken: null,
  emailVerificationExpires: null,
  mobileVerificationToken: null,
  mobileVerificationExpires: null,
  whatsappVerificationToken: null,
  whatsappVerificationExpires: null,
  passwordResetToken: null,
  passwordResetExpires: null,
  emailOtpResendCount: 0,
  emailOtpLastSentAt: null,
  mobileOtpResendCount: 0,
  mobileOtpLastSentAt: null,
  whatsappOtpResendCount: 0,
  whatsappOtpLastSentAt: null,
  ...over,
});
/** Just signed up: nothing confirmed, never signed in */
const newAccount = (over: Row = {}) =>
  account({ isEmailVerified: false, lastLoginAt: null, ...over });

const put = (...rows: Row[]) => rows.forEach((row) => users.set(row.id, row));
const row = (id = ID) => users.get(id) as Row;
const lastEmail = () => emails[emails.length - 1];
const codeIn = (text: string) => /\b\d{6}\b/.exec(text)?.[0] ?? '';
const lastCode = () => codeIn(lastEmail().text);
const another = (code: string) => (code === '111111' ? '222222' : '111111');
/** The address the email's button opens */
const buttonOf = (html: string) =>
  new URL(/href="(https:\/\/[^"]*\/auth\/verify-email[^"]*)"/.exec(html)?.[1] ?? 'about:blank');

beforeEach(() => {
  users.clear();
  kept.clear();
  emails.length = 0;
  texts.length = 0;
  whatsapps.length = 0;
  jest.clearAllMocks();
});

describe('a new account’s email', () => {
  beforeEach(async () => {
    put(newAccount(), newAccount({ id: OTHER_ID, email: 'ravi@example.com', mobileNumber: null }));
    await auth.resendEmailVerification('asha@example.com');
  });

  it('is confirmed, and signs the new account in, with its email or its email’s button', async () => {
    const result = await auth.verifyEmail({ token: lastCode(), email: 'Asha@Example.com' });
    expect(result.session).toMatchObject({
      user: { id: ID, isEmailVerified: true },
      accessToken: 'access-token',
    });
    expect(row()).toMatchObject({ isEmailVerified: true, emailVerificationToken: null });

    await auth.resendEmailVerification('ravi@example.com');
    const link = buttonOf(lastEmail().html).searchParams;
    expect(link.get('account')).toBe(OTHER_ID);
    // And whose sign-in it is, for the page's way back to sign in (5 Dec 2026)
    expect(link.get('role')).toBe('candidate');
    const viaButton = await auth.verifyEmail({
      token: link.get('token') as string,
      account: link.get('account') as string,
    });
    expect(viaButton.session?.user.id).toBe(OTHER_ID);
  });

  it('needs whose code it is: a code alone finds nobody', async () => {
    await expect(auth.verifyEmail({ token: lastCode() })).rejects.toMatchObject({
      statusCode: 400,
      code: 'EMAIL_REQUIRED',
    });
    expect(row().isEmailVerified).toBe(false);
  });

  it('isn’t confirmed by another account’s code', async () => {
    const code = lastCode();
    await expect(
      auth.verifyEmail({ token: code, email: 'ravi@example.com' })
    ).rejects.toMatchObject({ code: 'CODE_REFUSED' });
    await expect(auth.verifyEmail({ token: code, account: OTHER_ID })).rejects.toMatchObject({
      code: 'CODE_REFUSED',
    });
  });

  it('refuses every way with the same answer, so nobody learns who has an account', async () => {
    const code = lastCode();
    put(account({ id: 'confirmed', email: 'done@example.com', mobileNumber: null }));
    const answers = await Promise.all(
      [
        { token: another(code), email: 'asha@example.com' },
        { token: code, email: 'nobody@example.com' },
        { token: code, email: 'done@example.com' },
        { token: code, email: 'ravi@example.com' },
      ].map((input) =>
        auth.verifyEmail(input).then(
          () => 'accepted',
          (e: { message: string; statusCode: number; code: string }) =>
            `${e.statusCode} ${e.code} ${e.message}`
        )
      )
    );
    expect(new Set(answers).size).toBe(1);
    expect(answers[0]).toMatch(/^400 CODE_REFUSED/);
  });

  it('stops taking guesses, and a new code works', async () => {
    const code = lastCode();
    for (let i = 0; i < CODE_TRIES; i++) {
      await expect(
        auth.verifyEmail({ token: another(code), email: 'asha@example.com' })
      ).rejects.toMatchObject({ code: 'CODE_REFUSED' });
    }
    await expect(
      auth.verifyEmail({ token: code, email: 'asha@example.com' })
    ).rejects.toMatchObject({ code: 'CODE_REFUSED' });

    row().emailOtpLastSentAt = new Date(Date.now() - 5 * 60_000);
    await auth.resendEmailVerification('asha@example.com');
    const result = await auth.verifyEmail({ token: lastCode(), email: 'asha@example.com' });
    expect(result.session).not.toBeNull();
  });

  it('is confirmed with a code from just before the update', async () => {
    Object.assign(row(), {
      emailVerificationToken: hashToken('482915'),
      emailVerificationExpires: new Date(Date.now() + 60_000),
    });
    const result = await auth.verifyEmail({ token: '482915', email: 'asha@example.com' });
    expect(result.session?.user.id).toBe(ID);
  });
});

describe('confirming an email is never a way round signing in', () => {
  /** Staff gave the account a new address, so it has to be confirmed again */
  it.each([
    ['has signed in before', {}],
    ['has two-factor sign-in', { lastLoginAt: null, mfaEnabled: true }],
    ['is suspended', { lastLoginAt: null, isSuspended: true }],
    ['is deactivated', { lastLoginAt: null, isActive: false }],
  ])('confirms one that %s without signing it in', async (_what, over) => {
    put(account({ isEmailVerified: false, ...over }));
    const before = row().lastLoginAt;
    await auth.resendEmailVerification('asha@example.com');
    await expect(
      auth.verifyEmail({ token: lastCode(), email: 'asha@example.com' })
    ).resolves.toEqual({ account: { id: ID, role: 'CANDIDATE' }, session: null });
    expect(row()).toMatchObject({ isEmailVerified: true, lastLoginAt: before });
  });
});

describe('changing an account’s email', () => {
  const start = async () => {
    await auth.initiateChangeEmail(ID, { newEmail: 'New@Example.com', password: 'old-password' });
    return lastCode();
  };
  beforeEach(() => put(account()));

  it('sends the new address a code and nothing to click', async () => {
    await start();
    expect(lastEmail().subject).toContain('Confirm Your New Email');
    expect(lastEmail().html).not.toMatch(/verify-email|token=|account=/);
    expect(lastEmail().text).not.toMatch(/https?:/);
  });

  it('never lets whoever reads it, at a mistyped address, sign in', async () => {
    const code = await start();
    for (const whose of [
      { account: ID },
      { email: 'asha@example.com' },
      { email: 'new@example.com' },
    ]) {
      await expect(auth.verifyEmail({ token: code, ...whose })).rejects.toMatchObject({
        code: 'CODE_REFUSED',
      });
    }
    // Nor with a code from before the update, which any purpose accepted
    row().emailVerificationToken = hashToken('482915');
    await expect(auth.verifyEmail({ token: '482915', account: ID })).rejects.toMatchObject({
      code: 'CODE_REFUSED',
    });
    expect(row().email).toBe('asha@example.com');
  });

  it('changes it with the code', async () => {
    const code = await start();
    await auth.confirmChangeEmail(ID, code);
    expect(row()).toMatchObject({ email: 'new@example.com', pendingEmail: null });
  });

  it('needs the code sent to the address it’s changing to', async () => {
    const code = await start();
    row().pendingEmail = 'someone-else@example.com';
    await expect(auth.confirmChangeEmail(ID, code)).rejects.toMatchObject({ code: 'CODE_WRONG' });
    expect(row().email).toBe('asha@example.com');
  });

  it('runs out of tries', async () => {
    const code = await start();
    for (let i = 0; i < CODE_TRIES; i++) {
      await expect(auth.confirmChangeEmail(ID, another(code))).rejects.toMatchObject({
        code: 'CODE_WRONG',
      });
    }
    await expect(auth.confirmChangeEmail(ID, code)).rejects.toMatchObject({
      code: 'CODE_TRIES_USED',
    });
  });
});

describe('a forgotten password', () => {
  const reset = (over: Row) =>
    auth.resetPassword({
      password: 'new-password',
      confirmPassword: 'new-password',
      ...over,
    } as Parameters<typeof auth.resetPassword>[0]);

  beforeEach(async () => {
    put(account(), account({ id: OTHER_ID, email: 'ravi@example.com', mobileNumber: null }));
    await auth.forgotPassword({ email: 'asha@example.com' });
  });

  it('is reset with the code and its email', async () => {
    await reset({ token: lastCode(), email: 'Asha@Example.com' });
    expect(row()).toMatchObject({ password: 'hashed:new-password', passwordResetToken: null });
    expect(row(OTHER_ID).password).toBe('hashed:old-password');
  });

  it('isn’t by the code alone, or for another account', async () => {
    const code = lastCode();
    await expect(reset({ token: code })).rejects.toMatchObject({ code: 'EMAIL_REQUIRED' });
    await expect(reset({ token: code, email: 'ravi@example.com' })).rejects.toMatchObject({
      code: 'CODE_REFUSED',
    });
    await expect(reset({ token: code, email: 'nobody@example.com' })).rejects.toMatchObject({
      code: 'CODE_REFUSED',
    });
    expect(row().password).toBe('hashed:old-password');
    expect(row(OTHER_ID).password).toBe('hashed:old-password');
  });

  it('can’t be guessed', async () => {
    const code = lastCode();
    for (let i = 0; i < CODE_TRIES; i++) {
      await expect(
        reset({ token: another(code), email: 'asha@example.com' })
      ).rejects.toMatchObject({ code: 'CODE_REFUSED' });
    }
    await expect(reset({ token: code, email: 'asha@example.com' })).rejects.toMatchObject({
      code: 'CODE_REFUSED',
    });
    expect(row().password).toBe('hashed:old-password');
  });

  it('doesn’t use up a try on a password that won’t do', async () => {
    const code = lastCode();
    for (let i = 0; i < CODE_TRIES + 2; i++) {
      await expect(
        reset({ token: code, email: 'asha@example.com', password: 'weak', confirmPassword: 'weak' })
      ).rejects.toMatchObject({ message: 'Too weak' });
    }
    await reset({ token: code, email: 'asha@example.com' });
    expect(row().password).toBe('hashed:new-password');
  });

  it('works after asking for as many codes as it allows', async () => {
    // Sending counted towards the same limit as using one, so the last refused itself
    for (let i = 0; i < 4; i++) await auth.forgotPassword({ email: 'asha@example.com' });
    await reset({ token: lastCode(), email: 'asha@example.com' });
    expect(row().password).toBe('hashed:new-password');
  });

  it('says how long its code really lasts, by email and by text', async () => {
    const minutes = (row().passwordResetExpires.getTime() - Date.now()) / 60_000;
    expect(Math.round(minutes)).toBe(60);
    expect(lastEmail().html).toContain('<strong>1 hour</strong>');
    expect(lastEmail().text).toContain('valid for 1 hour.');
    row().isMobileVerified = true;
    await auth.forgotPassword({ mobileNumber: '+919800000001' });
    expect(texts[0].body).toContain('Valid for 1 hour.');
  });

  it('is reset with a link staff sent, which names the account itself', async () => {
    const token = 'ab'.repeat(32);
    Object.assign(row(), {
      passwordResetToken: hashToken(token),
      passwordResetExpires: new Date(Date.now() + 60_000),
    });
    await reset({ token });
    expect(row().password).toBe('hashed:new-password');
    await expect(reset({ token })).rejects.toMatchObject({ code: 'LINK_EXPIRED' });
  });

  it('is sent by text only to a confirmed number', async () => {
    await auth.forgotPassword({ mobileNumber: '+919800000001' });
    expect(texts).toHaveLength(0);
    row().isMobileVerified = true;
    await auth.forgotPassword({ mobileNumber: '+919800000001' });
    expect(texts).toHaveLength(1);
    await reset({ token: codeIn(texts[0].body), mobileNumber: '+919800000001' });
    expect(row().password).toBe('hashed:new-password');
  });

  it('and a changed password each need their own code', async () => {
    const resetCode = lastCode();
    await expect(
      auth.confirmChangePassword(ID, {
        otp: resetCode,
        newPassword: 'new-password',
        confirmPassword: 'new-password',
      })
    ).rejects.toMatchObject({ code: 'CODE_WRONG' });

    await auth.initiateChangePassword(ID, { currentPassword: 'old-password' });
    const changeCode = lastCode();
    await expect(reset({ token: changeCode, email: 'asha@example.com' })).rejects.toMatchObject({
      code: 'CODE_REFUSED',
    });
    await auth.confirmChangePassword(ID, {
      otp: changeCode,
      newPassword: 'changed-password',
      confirmPassword: 'changed-password',
    });
    expect(row().password).toBe('hashed:changed-password');
  });
});

describe('a phone number', () => {
  beforeEach(() => put(account()));

  it('is confirmed only with the code sent to it', async () => {
    await auth.resendMobileOtp(ID, '+919800000001');
    const code = codeIn(texts[0].body);
    await expect(auth.verifyMobile(ID, '+919800000001', another(code))).rejects.toMatchObject({
      code: 'CODE_WRONG',
    });
    await expect(auth.verifyMobile(ID, '+919800000002', code)).rejects.toMatchObject({
      code: 'NOT_YOUR_NUMBER',
    });
    // Changed meanwhile: the code proved the old one
    row().mobileNumber = '+919800000003';
    await expect(auth.verifyMobile(ID, '+919800000003', code)).rejects.toMatchObject({
      code: 'CODE_WRONG',
    });
    row().mobileNumber = '+919800000001';
    await auth.verifyMobile(ID, '+919800000001', code);
    expect(row().isMobileVerified).toBe(true);
  });

  it('changes only with the code sent to the new one', async () => {
    await auth.initiateChangeMobile(ID, {
      newMobileNumber: '+919800000009',
      password: 'old-password',
    });
    const code = codeIn(texts[0].body);
    // It isn't proof of the number they have now
    await expect(auth.verifyMobile(ID, '+919800000001', code)).rejects.toMatchObject({
      code: 'CODE_WRONG',
    });
    await auth.confirmChangeMobile(ID, code);
    expect(row()).toMatchObject({ mobileNumber: '+919800000009', isMobileVerified: true });
  });

  it('on WhatsApp is confirmed only as the number the code went to', async () => {
    await auth.verifyWhatsapp(ID, '+919800000001', '+919800000007');
    const sent = whatsapps[0];
    expect(sent.to).toBe('+919800000007');
    const pendingKey = `whatsapp:pending:${ID}`;
    const pending = kept.get(pendingKey) as string;

    // Nothing says which number it proves any more: it proves none
    kept.delete(pendingKey);
    await expect(auth.confirmWhatsappOtp(ID, '', sent.code)).rejects.toMatchObject({
      code: 'CODE_EXPIRED',
    });
    kept.set(pendingKey, JSON.stringify({ number: null, targetNumber: '+919800000001' }));
    await expect(auth.confirmWhatsappOtp(ID, '', sent.code)).rejects.toMatchObject({
      code: 'CODE_WRONG',
    });
    expect(row().isWhatsappVerified).toBe(false);

    kept.set(pendingKey, pending);
    await auth.confirmWhatsappOtp(ID, '', sent.code);
    expect(row()).toMatchObject({ isWhatsappVerified: true, whatsappNumber: '+919800000007' });
  });
});

describe('asking for a code again', () => {
  beforeEach(() =>
    put(
      newAccount({
        emailOtpResendCount: 5,
        emailOtpLastSentAt: new Date(Date.now() - 10 * 60_000),
      })
    )
  );

  it('stops after five, for an hour', async () => {
    await expect(auth.resendEmailVerification('asha@example.com')).rejects.toMatchObject({
      code: 'OTP_MAX_RESEND',
    });
  });

  it('works again after that: the count never went back to zero before', async () => {
    row().emailOtpLastSentAt = new Date(Date.now() - 61 * 60_000);
    await auth.resendEmailVerification('asha@example.com');
    expect(emails).toHaveLength(1);
    expect(row().emailOtpResendCount).toBe(1);
  });
});

describe('what is stored', () => {
  it('is never a code’s plain hash', async () => {
    put(account(), newAccount({ id: OTHER_ID, email: 'ravi@example.com', mobileNumber: null }));
    await auth.resendEmailVerification('ravi@example.com');
    await auth.forgotPassword({ email: 'asha@example.com' });
    await auth.initiateChangeEmail(ID, { newEmail: 'new@example.com', password: 'old-password' });
    await auth.resendMobileOtp(ID, '+919800000001');
    await auth.verifyWhatsapp(ID, '+919800000001');
    const stored = [
      row(OTHER_ID).emailVerificationToken,
      row().passwordResetToken,
      row().emailVerificationToken,
      row().mobileVerificationToken,
      row().whatsappVerificationToken,
    ];
    const codes = [
      ...emails.map((e) => codeIn(e.text)),
      ...texts.map((t) => codeIn(t.body)),
      ...whatsapps.map((w) => w.code),
    ];
    expect(codes).toHaveLength(stored.length);
    for (const value of stored) expect(value).toMatch(/^c1:[0-9a-f]{64}$/);
    for (const code of codes) expect(stored.join(' ')).not.toContain(hashToken(code));
    // The email's own code is stored for that email, and nothing else
    expect(row(OTHER_ID).emailVerificationToken).toBe(
      hashCode('verify-email', 'ravi@example.com', codes[0])
    );
  });
});
