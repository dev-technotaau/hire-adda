/**
 * Two-factor backup codes and email recovery (mfa.service; 30 Nov 2026):
 * a backup code signs in once, however it's typed, the old ones too (they
 * never worked: hashed with their dash, checked without it), and a recovery
 * code runs out of tries.
 */
type Row = Record<string, any>;
let user: Row;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const prisma = {
  user: {
    findUnique: jest.fn(async ({ where }: { where: Row }) =>
      where.id === user.id ||
      where.email === user.email ||
      (where.mobileNumber !== undefined && where.mobileNumber === user.mobileNumber)
        ? { ...user }
        : null
    ),
    update: jest.fn(async ({ data }: { data: Row }) => ({ ...Object.assign(user, data) })),
    updateMany: jest.fn(async ({ where, data }: { where: Row; data: Row }) => {
      if (where.id !== user.id) return { count: 0 };
      if (!same(where.mfaBackupCodes.equals, user.mfaBackupCodes)) return { count: 0 };
      Object.assign(user, data);
      return { count: 1 };
    }),
  },
  mfaTrustedDevice: { deleteMany: jest.fn(async () => ({ count: 0 })) },
  $transaction: jest.fn(async (work: (tx: unknown) => unknown): Promise<unknown> => work(prisma)),
};
const counts = new Map<string, number>();
const redis = {
  incr: jest.fn(async (key: string) => {
    counts.set(key, (counts.get(key) ?? 0) + 1);
    return counts.get(key) as number;
  }),
  expire: jest.fn(async () => 1),
  del: jest.fn(async (key: string) => Number(counts.delete(key))),
  set: jest.fn(async () => 'OK'),
  get: jest.fn(async () => null),
};
const emails: Array<{ text: string }> = [];
const log = jest.fn(async () => undefined);
const verifyTotp = jest.fn((): boolean => false);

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
    MFA_ISSUER: 'Hire Adda',
    MAX_LOGIN_ATTEMPTS: '5',
    ACCOUNT_LOCK_DURATION_MINUTES: '15',
    FIELD_ENCRYPTION_KEY: 'ab'.repeat(32),
    FIELD_ENCRYPTION_KEY_ID: 'v1',
  },
  getOtpLength: () => 6,
  getOtpExpiryMinutes: () => 10,
}));
jest.mock('speakeasy', () => ({
  __esModule: true,
  default: { totp: { verify: () => verifyTotp() }, generateSecret: jest.fn() },
}));
jest.mock('qrcode', () => ({ __esModule: true, default: { toDataURL: jest.fn() } }));
jest.mock('../../utils/password', () => ({
  PASSWORD_COST: 12,
  hashPassword: async () => 'hash',
  verifyPassword: async () => true,
}));
jest.mock('../audit.service', () => ({ AuditService: { log } }));
jest.mock('../token.service', () => ({ createRefreshToken: async () => 'refresh-token' }));
jest.mock('../session.service', () => ({
  sessionService: { createSession: async () => ({ id: 'session-1' }) },
}));
jest.mock('../notification.service', () => ({
  notificationService: { notifySecurityChange: async () => undefined },
}));
jest.mock('../../utils/jwt', () => ({ signAccessToken: () => 'access-token' }));
jest.mock('../../jobs/email.queue', () => ({
  emailQueue: {
    add: async (_name: string, job: { text: string }) => {
      emails.push(job);
    },
  },
}));

import { generateBackupCodes, hashToken } from '../../utils/crypto';
import { encryptField, isEncrypted } from '../../utils/encryption';
import { CODE_TRIES, sealBackupCode } from '../../utils/one-time-code';
import {
  enableMfa,
  regenerateBackupCodes,
  requestMfaRecovery,
  verifyMfaRecovery,
  verifyMfaToken,
} from '../mfa.service';

const settle = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => {
  counts.clear();
  emails.length = 0;
  jest.clearAllMocks();
  verifyTotp.mockReturnValue(false);
  user = {
    id: 'user-1',
    email: 'asha@example.com',
    password: 'hash',
    role: 'CANDIDATE',
    firstName: 'Asha',
    mfaEnabled: true,
    mfaSecret: encryptField('BASE32SECRET'),
    mfaBackupCodes: [],
    mfaRecoveryToken: null,
    mfaRecoveryExpires: null,
    loginAttempts: 0,
    lockUntil: null,
    passwordResetAt: null,
    isWhatsappVerified: false,
  };
});

describe('a backup code', () => {
  it('signs in once, however it’s typed', async () => {
    const codes = generateBackupCodes(3);
    user.mfaBackupCodes = codes.map(sealBackupCode);
    await expect(verifyMfaToken('user-1', codes[1].toLowerCase())).resolves.toBe(true);
    expect(user.mfaBackupCodes).toHaveLength(2);
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'MFA_BACKUP_CODE_USED', details: { remainingCodes: 2 } })
    );
    await expect(verifyMfaToken('user-1', codes[1])).resolves.toBe(false);
    await expect(verifyMfaToken('user-1', codes[0].replace('-', ''))).resolves.toBe(true);
    await expect(verifyMfaToken('user-1', codes[2])).resolves.toBe(true);
    expect(user.mfaBackupCodes).toEqual([]);
  });

  it('saved before 30 Nov 2026 works now, and the ones left are encrypted', async () => {
    const codes = generateBackupCodes(3);
    user.mfaBackupCodes = codes.map((code) => hashToken(code));
    await expect(verifyMfaToken('user-1', codes[0])).resolves.toBe(true);
    expect(user.mfaBackupCodes).toHaveLength(2);
    expect(user.mfaBackupCodes.every(isEncrypted)).toBe(true);
    await expect(verifyMfaToken('user-1', codes[0])).resolves.toBe(false);
    await expect(verifyMfaToken('user-1', codes[2])).resolves.toBe(true);
  });

  it('sent twice at once signs in once', async () => {
    const [code] = generateBackupCodes(1);
    user.mfaBackupCodes = [sealBackupCode(code), sealBackupCode('AAAA-BBBB')];
    const results = await Promise.all([
      verifyMfaToken('user-1', code),
      verifyMfaToken('user-1', code),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(user.mfaBackupCodes).toHaveLength(1);
  });

  it('that’s wrong signs nobody in', async () => {
    user.mfaBackupCodes = generateBackupCodes(2).map(sealBackupCode);
    for (const typed of ['FFFF-0000', '123456', '']) {
      await expect(verifyMfaToken('user-1', typed)).resolves.toBe(false);
    }
    expect(user.mfaBackupCodes).toHaveLength(2);
  });
});

describe('signing in with the authenticator app', () => {
  it('encrypts any backup codes kept as they were before, once', async () => {
    const codes = generateBackupCodes(2);
    user.mfaBackupCodes = codes.map((code) => hashToken(code));
    verifyTotp.mockReturnValue(true);
    await expect(verifyMfaToken('user-1', '123456')).resolves.toBe(true);
    expect(user.mfaBackupCodes.every(isEncrypted)).toBe(true);
    await verifyMfaToken('user-1', '123456');
    expect(prisma.user.updateMany).toHaveBeenCalledTimes(1);
    verifyTotp.mockReturnValue(false);
    await expect(verifyMfaToken('user-1', codes[0])).resolves.toBe(true);
  });

  it('still works if they can’t be', async () => {
    user.mfaBackupCodes = [hashToken('AAAA-BBBB')];
    verifyTotp.mockReturnValue(true);
    prisma.user.updateMany.mockRejectedValueOnce(new Error('db down'));
    await expect(verifyMfaToken('user-1', '123456')).resolves.toBe(true);
  });
});

describe('new backup codes', () => {
  it.each([
    [
      'when two-factor sign-in is turned on',
      async () => {
        user.mfaEnabled = false;
        return enableMfa('user-1', '123456', 'password');
      },
    ],
    ['when they’re replaced', () => regenerateBackupCodes('user-1', 'password', '123456')],
  ])('are kept encrypted, and work (%s)', async (_when, make) => {
    verifyTotp.mockReturnValue(true);
    const { backupCodes } = await make();
    expect(backupCodes).toHaveLength(10);
    expect(user.mfaBackupCodes).toHaveLength(10);
    expect(user.mfaBackupCodes.every(isEncrypted)).toBe(true);
    verifyTotp.mockReturnValue(false);
    await expect(verifyMfaToken('user-1', (backupCodes as string[])[4])).resolves.toBe(true);
  });
});

describe('recovery by email', () => {
  const ask = async () => {
    await requestMfaRecovery('asha@example.com');
    await settle();
    return /\b\d{6}\b/.exec(emails[0].text)?.[0] as string;
  };

  it('turns two-factor off and signs in with the code', async () => {
    const code = await ask();
    expect(user.mfaRecoveryToken).toMatch(/^c1:[0-9a-f]{64}$/);
    await expect(verifyMfaRecovery('Asha@Example.com', code)).resolves.toMatchObject({
      accessToken: 'access-token',
    });
    expect(user).toMatchObject({ mfaEnabled: false, mfaRecoveryToken: null });
  });

  it('can’t be guessed', async () => {
    const code = await ask();
    const wrong = code === '111111' ? '222222' : '111111';
    for (let i = 0; i < CODE_TRIES; i++) {
      await expect(verifyMfaRecovery('asha@example.com', wrong)).rejects.toMatchObject({
        statusCode: 401,
        code: 'INVALID_RECOVERY_CODE',
      });
    }
    // It kept taking guesses after locking the account: the lock wasn't read here
    await expect(verifyMfaRecovery('asha@example.com', code)).rejects.toMatchObject({
      code: 'INVALID_RECOVERY_CODE',
    });
    expect(user.mfaEnabled).toBe(true);
    expect(user.lockUntil).toBeInstanceOf(Date);
  });

  it('says the same for an email without an account', async () => {
    await expect(verifyMfaRecovery('nobody@example.com', '123456')).rejects.toMatchObject({
      code: 'INVALID_RECOVERY_CODE',
    });
  });

  it('doesn’t say whose email belongs to an admin', async () => {
    user.role = 'ADMIN';
    await expect(verifyMfaRecovery('asha@example.com', '123456')).rejects.toMatchObject({
      code: 'INVALID_RECOVERY_CODE',
    });
  });
});

describe('recovery after signing in by mobile number (5 Dec 2026)', () => {
  const NUMBER = '+919800000001';
  beforeEach(() => Object.assign(user, { mobileNumber: NUMBER, isMobileVerified: true }));

  it('sends the code to the account’s email, and signs in with the number and the code', async () => {
    await requestMfaRecovery({ mobileNumber: NUMBER });
    await settle();
    const code = /\b\d{6}\b/.exec(emails[0].text)?.[0] as string;
    await expect(verifyMfaRecovery({ mobileNumber: NUMBER }, code)).resolves.toMatchObject({
      accessToken: 'access-token',
    });
    expect(user).toMatchObject({ mfaEnabled: false, mfaRecoveryToken: null });
  });

  it('is no account for a number not verified, or a staff member’s, and counts no try', async () => {
    user.isMobileVerified = false;
    await requestMfaRecovery({ mobileNumber: NUMBER });
    await expect(verifyMfaRecovery({ mobileNumber: NUMBER }, '123456')).rejects.toMatchObject({
      code: 'INVALID_RECOVERY_CODE',
    });
    Object.assign(user, { isMobileVerified: true, role: 'SUPER_ADMIN' });
    await requestMfaRecovery({ mobileNumber: NUMBER });
    await expect(verifyMfaRecovery({ mobileNumber: NUMBER }, '123456')).rejects.toMatchObject({
      code: 'INVALID_RECOVERY_CODE',
    });
    await settle();
    expect(emails).toHaveLength(0);
    expect(user).toMatchObject({ loginAttempts: 0, mfaRecoveryToken: null });
  });
});
