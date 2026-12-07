/**
 * Every message that sends a code says how long that code really lasts.
 * Until 1 Dec 2026 the password reset email said 15 minutes in all four
 * flows that use it. The code lasted an hour in one (code-flows.test.ts
 * covers it) and 10 minutes in the other three.
 */
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const users = new Map<string, Row>();
const prisma = {
  user: {
    findUnique: jest.fn(async ({ where }: { where: { id: string } }) => {
      const row = users.get(where.id);
      return row ? { ...row } : null;
    }),
    update: jest.fn(async ({ where, data }: { where: { id: string }; data: Row }) =>
      Object.assign(users.get(where.id) as Row, data)
    ),
  },
  auditLog: { create: jest.fn(async () => undefined) },
};
/** What's kept, and for how many seconds */
const kept = new Map<string, number>();
const redis = {
  get: jest.fn(async (key: string) => (kept.has(key) ? 'kept' : null)),
  set: jest.fn(async (key: string, _value: string, _ex?: string, seconds = 0) => {
    kept.set(key, seconds);
    return 'OK';
  }),
  expire: jest.fn(async (key: string, seconds: number) => {
    kept.set(key, seconds);
    return 1;
  }),
  del: jest.fn(async () => 1),
};
const emails: Array<{ to: string; html: string; text: string }> = [];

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
    FRONTEND_URL: 'https://hireadda.in',
  },
  getOtpLength: () => 6,
  getOtpExpiryMinutes: () => 10,
  getOtpMaxResendAttempts: () => 5,
  getOtpResendCooldown: () => 60,
}));
jest.mock('../../config/cloudinary', () => ({}));
jest.mock('../audit-seal', () => ({ sealAuditEntry: (entry: unknown) => entry }));
jest.mock('../token.service', () => ({ revokeAllUserTokens: jest.fn() }));
jest.mock('../session.service', () => ({ sessionService: {} }));
jest.mock('../new-employer-company', () => ({}));
jest.mock('../../utils/breach-detection', () => ({
  checkPasswordBreach: async () => ({ isBreached: false }),
  validatePasswordStrength: () => ({ isValid: true, errors: [] }),
}));
jest.mock('../../jobs/email.queue', () => ({
  emailQueue: {
    add: async (_name: string, job: (typeof emails)[number]) => {
      emails.push(job);
    },
  },
}));
jest.mock('../../utils/password', () => ({
  PASSWORD_COST: 12,
  hashPassword: async (password: string) => `hashed:${password}`,
  verifyPassword: async (password: string, hash: string) => hash === `hashed:${password}`,
}));

import { passwordResetOtp } from '../../templates/email/auth';
import { mfaRecoveryOtp } from '../../templates/email/security';
import { minutesText } from '../../utils/minutes-text';
import { superAdminService } from '../super-admin.service';

const ME = 'super-admin';
const ADMIN = 'admin';
const USER = 'user';
const PENDING = `admin:pw:pending:${ADMIN}`;

const lastEmail = () => emails[emails.length - 1];
/** How many minutes an account's code has left */
const minutesLeft = (id: string): number =>
  Math.round(((users.get(id) as Row).emailVerificationExpires.getTime() - Date.now()) / 60_000);

beforeEach(() => {
  users.clear();
  kept.clear();
  emails.length = 0;
  const account = (id: string, role: string): Row => ({
    id,
    role,
    email: `${id}@example.com`,
    password: 'hashed:mine',
    emailOtpLastSentAt: null,
    emailOtpResendCount: 0,
  });
  users.set(ME, account(ME, 'SUPER_ADMIN'));
  users.set(ADMIN, account(ADMIN, 'ADMIN'));
  users.set(USER, account(USER, 'CANDIDATE'));
});

describe('how long a code lasts', () => {
  it.each([
    [0.5, 'less than a minute'],
    [1, '1 minute'],
    [10, '10 minutes'],
    [60, '1 hour'],
    [90, '1 hour 30 minutes'],
    [120, '2 hours'],
  ])('%s minutes reads “%s”', (minutes, text) => {
    expect(minutesText(minutes)).toBe(text);
  });

  it.each([
    ['a password reset', passwordResetOtp],
    ['two-factor recovery', mfaRecoveryOtp],
  ])('is in the email for %s, whatever it is', (_flow, email) => {
    for (const [minutes, text] of [
      [60, '1 hour'],
      [10, '10 minutes'],
    ] as const) {
      const sent = email('123456', minutes);
      expect(sent.html).toContain(`<strong>${text}</strong>`);
      expect(sent.text).toContain(text);
      expect(`${sent.html} ${sent.text}`).not.toContain('15 minutes');
    }
  });

  it('is right when staff send someone a reset code', async () => {
    await superAdminService.sendAdminPasswordResetOtp(USER, ME);
    expect(minutesLeft(USER)).toBe(10);
    expect(lastEmail()).toMatchObject({ to: 'user@example.com' });
    expect(lastEmail().text).toContain('valid for 10 minutes');
  });

  it('is right when a super admin changes an admin’s password, and sends the code again', async () => {
    await superAdminService.initiateAdminPasswordChange(
      ADMIN,
      { password: 'mine', newPassword: 'A-new-one-1' },
      ME
    );
    expect([minutesLeft(ADMIN), kept.get(PENDING)]).toEqual([10, 600]);
    expect(lastEmail().text).toContain('valid for 10 minutes');

    // Nearly out of time: the new password has to last as long as the new code
    kept.set(PENDING, 30);
    (users.get(ADMIN) as Row).emailOtpLastSentAt = new Date(Date.now() - 9 * 60_000);
    await superAdminService.resendAdminPasswordOtp(ADMIN, ME);
    expect(emails).toHaveLength(2);
    expect([minutesLeft(ADMIN), kept.get(PENDING)]).toEqual([10, 600]);
    expect(lastEmail().text).toContain('valid for 10 minutes');
  });
});
