/**
 * One-time codes (utils/one-time-code; 30 Nov 2026): what's stored gives
 * nothing away, a code works for one purpose and one subject only, wrong tries
 * run out, and codes sent before this still work. And two-factor backup codes,
 * including those that never worked.
 */
const store = new Map<string, number>();
const redis = {
  incr: jest.fn(async (key: string) => {
    const next = (store.get(key) ?? 0) + 1;
    store.set(key, next);
    return next;
  }),
  expire: jest.fn(async () => 1),
  del: jest.fn(async (key: string) => Number(store.delete(key))),
  decr: jest.fn(async (key: string) => {
    const next = (store.get(key) ?? 0) - 1;
    store.set(key, next);
    return next;
  }),
};
/** What Twilio Verify answers about a code it holds */
const mockCheckVerification = jest.fn();
/** Read on each use, as encryption.ts reads its keys */
const mockEnv: Record<string, string | undefined> = {
  JWT_SECRET: 'a-test-secret-that-is-long-enough-to-use',
  OTP_LENGTH: '6',
  FIELD_ENCRYPTION_KEY: 'ab'.repeat(32),
  FIELD_ENCRYPTION_KEY_ID: 'v1',
};

jest.mock('../../config/env', () => ({ env: mockEnv, getOtpLength: () => 6 }));
jest.mock('../../config/redis', () => ({ redis }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../services/twilio-verify.service', () => ({
  checkVerification: (...args: unknown[]) => mockCheckVerification(...args),
}));

import crypto from 'crypto';
import { generateBackupCodes, generateSecureToken, hashToken } from '../crypto';
import { encryptField, isEncrypted } from '../encryption';
import {
  backupCodeMatches,
  checkCode,
  CODE_TRIES,
  codeMatches,
  hashCode,
  isHeldCode,
  isLinkToken,
  issueCode,
  issueHeldCode,
  requireCode,
  sealBackupCode,
  sealedBackupCodes,
  subjectOf,
  type CodeCheck,
} from '../one-time-code';

const soon = () => new Date(Date.now() + 60_000);
const ago = () => new Date(Date.now() - 1_000);
const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

beforeEach(() => {
  store.clear();
  jest.clearAllMocks();
  mockEnv.JWT_SECRET = 'a-test-secret-that-is-long-enough-to-use';
  mockEnv.FIELD_ENCRYPTION_KEY = 'ab'.repeat(32);
  mockEnv.FIELD_ENCRYPTION_KEY_ID = 'v1';
  mockEnv.FIELD_ENCRYPTION_KEYS = undefined;
});

describe('what is stored', () => {
  it('can’t be turned back into the code without the secret', async () => {
    const { code, hash } = await issueCode('verify-email', 'a@example.com');
    expect(code).toMatch(/^\d{6}$/);
    expect(hash).toMatch(/^c1:[0-9a-f]{64}$/);
    // What gave codes away before: every 6-digit code has one known plain hash
    expect(hash).not.toContain(sha256(code));
    mockEnv.JWT_SECRET = 'another-secret-someone-guessed-instead';
    expect(codeMatches('verify-email', 'a@example.com', code, hash)).toBe(false);
  });

  it('is different for the same code elsewhere', () => {
    const all = [
      hashCode('verify-email', 'a', '123456'),
      hashCode('change-email', 'a', '123456'),
      hashCode('verify-email', 'b', '123456'),
      // Parts can't run into each other
      hashCode('verify-email', subjectOf('a', 'b'), '123456'),
      hashCode('verify-email', subjectOf('ab'), '123456'),
    ];
    expect(new Set(all).size).toBe(all.length);
  });
});

describe('a code', () => {
  it('works only for its purpose and its subject', async () => {
    const subject = subjectOf('user-1', 'new@example.com');
    const { code, hash } = await issueCode('change-email', subject);
    expect(codeMatches('change-email', subject, code, hash)).toBe(true);
    // The code sent to a new address never confirms an account or signs in
    expect(codeMatches('verify-email', 'new@example.com', code, hash)).toBe(false);
    expect(codeMatches('verify-email', subject, code, hash)).toBe(false);
    // Nor another account, nor another address
    expect(codeMatches('change-email', subjectOf('user-2', 'new@example.com'), code, hash)).toBe(
      false
    );
    expect(codeMatches('change-email', subjectOf('user-1', 'other@example.com'), code, hash)).toBe(
      false
    );
  });

  it('is never right when there’s nothing to check it against', () => {
    for (const stored of [null, undefined, '', 'c1:', 'anything']) {
      expect(codeMatches('verify-email', 'a', '123456', stored)).toBe(false);
    }
    expect(codeMatches('verify-email', 'a', '', hashCode('verify-email', 'a', ''))).toBe(false);
  });

  it('sent by the release before still works until it expires', async () => {
    const check: CodeCheck = {
      purpose: 'reset-password',
      subject: 'user-1',
      code: '482915',
      stored: sha256('482915'),
      expiresAt: soon(),
    };
    await expect(checkCode({ ...check, code: '482916' })).resolves.toBe('wrong');
    await expect(checkCode(check)).resolves.toBe('ok');
    await expect(checkCode({ ...check, expiresAt: ago() })).resolves.toBe('expired');
  });
});

describe('checking a code', () => {
  const issued = async (): Promise<CodeCheck> => {
    const { code, hash } = await issueCode('verify-mobile', 'user-1');
    return {
      purpose: 'verify-mobile',
      subject: 'user-1',
      code,
      stored: hash,
      expiresAt: soon(),
    };
  };
  const wrong = (check: CodeCheck): CodeCheck => ({
    ...check,
    code: check.code === '111111' ? '222222' : '111111',
  });

  it('accepts the right one, and says why it refuses another', async () => {
    const check = await issued();
    await expect(checkCode(wrong(check))).resolves.toBe('wrong');
    await expect(checkCode({ ...check, expiresAt: ago() })).resolves.toBe('expired');
    await expect(checkCode({ ...check, stored: null })).resolves.toBe('wrong');
    await expect(checkCode(check)).resolves.toBe('ok');
  });

  it('refuses even the right one after too many wrong tries, until a new one is sent', async () => {
    const check = await issued();
    for (let i = 0; i < CODE_TRIES; i++) {
      await expect(checkCode(wrong(check))).resolves.toBe('wrong');
    }
    await expect(checkCode(check)).resolves.toBe('spent');
    const next = await issued();
    await expect(checkCode(next)).resolves.toBe('ok');
  });

  it('takes the right one on the last try', async () => {
    const check = await issued();
    for (let i = 1; i < CODE_TRIES; i++) await checkCode(wrong(check));
    await expect(checkCode(check)).resolves.toBe('ok');
  });

  it('counts guesses sent all at once', async () => {
    const check = await issued();
    const results = await Promise.all(Array.from({ length: 40 }, () => checkCode(wrong(check))));
    expect(results.filter((r) => r === 'wrong')).toHaveLength(CODE_TRIES);
    expect(results.filter((r) => r === 'spent')).toHaveLength(40 - CODE_TRIES);
  });

  it('counts each account, and each purpose, by itself', async () => {
    const check = await issued();
    for (let i = 0; i < CODE_TRIES; i++) await checkCode(wrong(check));
    const other = await issueCode('verify-mobile', 'user-2');
    await expect(
      checkCode({ ...check, subject: 'user-2', code: other.code, stored: other.hash })
    ).resolves.toBe('ok');
    const reset = await issueCode('reset-password', 'user-1');
    await expect(
      checkCode({ ...check, purpose: 'reset-password', code: reset.code, stored: reset.hash })
    ).resolves.toBe('ok');
  });

  it('doesn’t count a code that has run out, or none at all', async () => {
    const check = await issued();
    redis.incr.mockClear();
    await checkCode({ ...check, expiresAt: ago() });
    await checkCode({ ...check, stored: null });
    expect(redis.incr).not.toHaveBeenCalled();
  });

  it('keeps no email or number where the tries are counted', async () => {
    const { code, hash } = await issueCode('verify-email', 'someone@example.com');
    await checkCode({
      purpose: 'verify-email',
      subject: 'someone@example.com',
      code,
      stored: hash,
      expiresAt: soon(),
    });
    const keys = [...redis.incr.mock.calls, ...redis.del.mock.calls].map(([key]) => key);
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) expect(key).not.toContain('someone');
  });

  it('still checks the code when the tries can’t be counted', async () => {
    const check = await issued();
    redis.incr.mockRejectedValueOnce(new Error('redis down'));
    await expect(checkCode(wrong(check))).resolves.toBe('wrong');
    redis.incr.mockRejectedValueOnce(new Error('redis down'));
    await expect(checkCode(check)).resolves.toBe('ok');
  });

  it('tells someone signed in which it was', async () => {
    const check = await issued();
    await expect(requireCode(wrong(check))).rejects.toMatchObject({
      statusCode: 400,
      code: 'CODE_WRONG',
    });
    await expect(requireCode({ ...check, expiresAt: ago() })).rejects.toMatchObject({
      code: 'CODE_EXPIRED',
    });
    for (let i = 1; i < CODE_TRIES; i++) await checkCode(wrong(check));
    await expect(requireCode(check)).rejects.toMatchObject({
      statusCode: 400,
      code: 'CODE_TRIES_USED',
    });
    await expect(requireCode(await issued())).resolves.toBeUndefined();
  });
});

describe('a code Twilio Verify holds (5 Dec 2026)', () => {
  const NUMBER = '+919800000001';
  const held = async (): Promise<CodeCheck> => ({
    purpose: 'change-mobile',
    subject: 'user-1',
    code: '123456',
    stored: await issueHeldCode('change-mobile', 'user-1'),
    expiresAt: soon(),
    sentTo: NUMBER,
  });

  beforeEach(() => mockCheckVerification.mockReset());

  it('is stored as a mark that stands for its purpose and subject only', async () => {
    const stored = await issueHeldCode('change-mobile', 'user-1');
    expect(isHeldCode(stored)).toBe(true);
    expect(stored).not.toContain('user-1');
    await expect(issueHeldCode('change-mobile', 'user-2')).resolves.not.toBe(stored);
    await expect(issueHeldCode('verify-mobile', 'user-1')).resolves.not.toBe(stored);
    expect(isHeldCode((await issueCode('change-mobile', 'user-1')).hash)).toBe(false);
    expect(isHeldCode(null)).toBe(false);
  });

  it('is checked by Verify, against the number it went to', async () => {
    mockCheckVerification.mockResolvedValueOnce('approved');
    await expect(checkCode(await held())).resolves.toBe('ok');
    expect(mockCheckVerification).toHaveBeenCalledWith(NUMBER, '123456');
  });

  it('is refused as Verify refuses it', async () => {
    for (const answer of ['wrong', 'expired', 'spent'] as const) {
      mockCheckVerification.mockResolvedValueOnce(answer);
      await expect(checkCode(await held())).resolves.toBe(answer);
    }
  });

  it('isn’t this code without the number, or for another purpose or account: Verify isn’t asked', async () => {
    const check = await held();
    await expect(checkCode({ ...check, sentTo: null })).resolves.toBe('wrong');
    await expect(checkCode({ ...check, subject: 'user-2' })).resolves.toBe('wrong');
    await expect(checkCode({ ...check, purpose: 'verify-mobile' })).resolves.toBe('wrong');
    await expect(checkCode({ ...check, expiresAt: ago() })).resolves.toBe('expired');
    expect(mockCheckVerification).not.toHaveBeenCalled();
  });

  it('runs out of tries here too, and then Verify isn’t asked', async () => {
    const check = await held();
    mockCheckVerification.mockResolvedValue('wrong');
    for (let i = 0; i < CODE_TRIES; i++) await expect(checkCode(check)).resolves.toBe('wrong');
    mockCheckVerification.mockClear();
    await expect(checkCode(check)).resolves.toBe('spent');
    expect(mockCheckVerification).not.toHaveBeenCalled();
  });

  it('doesn’t count a try when Verify can’t be asked', async () => {
    const check = await held();
    mockCheckVerification.mockResolvedValue('unavailable');
    for (let i = 0; i < CODE_TRIES + 2; i++) {
      await expect(checkCode(check)).resolves.toBe('unavailable');
    }
    mockCheckVerification.mockResolvedValue('approved');
    await expect(checkCode(check)).resolves.toBe('ok');
  });

  it('tells someone signed in to try again when Verify can’t be asked', async () => {
    mockCheckVerification.mockResolvedValueOnce('unavailable');
    await expect(requireCode(await held())).rejects.toMatchObject({
      statusCode: 400,
      code: 'CODE_CHECK_UNAVAILABLE',
    });
  });

  it('never stands in for a code the app made: that one is compared here', async () => {
    const { code, hash } = await issueCode('change-mobile', 'user-1');
    await expect(
      checkCode({
        purpose: 'change-mobile',
        subject: 'user-1',
        code,
        stored: hash,
        expiresAt: soon(),
        sentTo: NUMBER,
      })
    ).resolves.toBe('ok');
    expect(mockCheckVerification).not.toHaveBeenCalled();
  });
});

describe('isLinkToken', () => {
  it('tells a link’s token from a code', () => {
    expect(isLinkToken(generateSecureToken(32))).toBe(true);
    for (const code of ['4829', '482915', '48291537', 'ABCD-1234', '', 'x'.repeat(64)]) {
      expect(isLinkToken(code)).toBe(false);
    }
  });
});

describe('backup codes', () => {
  it('work however they’re typed, and only the right one', () => {
    const [code, other] = generateBackupCodes(2);
    const stored = sealBackupCode(code);
    for (const typed of [code, code.toLowerCase(), code.replace('-', ''), code.replace('-', ' ')]) {
      expect(backupCodeMatches(typed, stored)).toBe(true);
    }
    expect(backupCodeMatches(other, stored)).toBe(false);
    for (const typed of ['', '482915', `${code}0`, code.slice(1)]) {
      expect(backupCodeMatches(typed, stored)).toBe(false);
    }
  });

  it('from before this work now: they never had (hashed with their dash)', () => {
    const [code, other] = generateBackupCodes(2);
    const stored = hashToken(code);
    // What the check did: hashed without the dash, so it never matched
    expect(hashToken(code.replace('-', ''))).not.toBe(stored);
    expect(backupCodeMatches(code, stored)).toBe(true);
    expect(backupCodeMatches(code.replace('-', ''), stored)).toBe(true);
    expect(backupCodeMatches(other, stored)).toBe(false);
    // And still do once they've been encrypted
    const [sealed] = sealedBackupCodes([stored]);
    expect(isEncrypted(sealed)).toBe(true);
    expect(backupCodeMatches(code, sealed)).toBe(true);
    expect(backupCodeMatches(other, sealed)).toBe(false);
  });

  it('are encrypted, so a stored one can’t be cracked', () => {
    const [code] = generateBackupCodes(1);
    const stored = sealBackupCode(code);
    expect(isEncrypted(stored)).toBe(true);
    expect(stored).not.toContain(hashToken(code));
    expect(stored).not.toContain(hashToken(code.replace('-', '')));
    mockEnv.FIELD_ENCRYPTION_KEY = 'cd'.repeat(32);
    expect(backupCodeMatches(code, stored)).toBe(false);
  });

  it('survive a new key, as everything encrypted with it does', () => {
    const [code] = generateBackupCodes(1);
    const stored = sealBackupCode(code);
    mockEnv.FIELD_ENCRYPTION_KEYS = JSON.stringify({ v1: 'ab'.repeat(32) });
    mockEnv.FIELD_ENCRYPTION_KEY = 'cd'.repeat(32);
    mockEnv.FIELD_ENCRYPTION_KEY_ID = 'v2';
    expect(backupCodeMatches(code, stored)).toBe(true);
  });

  it('are only encrypted once', () => {
    const stored = [encryptField('one'), encryptField('two')];
    expect(sealedBackupCodes(stored)).toEqual(stored);
  });
});
