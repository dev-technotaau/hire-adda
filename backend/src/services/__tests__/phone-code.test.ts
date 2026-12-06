/**
 * Codes sent to a phone (services/phone-code.service; 5 Dec 2026): Twilio
 * Verify sends them, the app's own code by plain SMS is the backup when Verify
 * can't be reached, and nothing goes to a number Verify refuses.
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
const mockIsVerifyEnabled = jest.fn();
const mockStartVerification = jest.fn();
const mockIsFeatureEnabled = jest.fn();
const mockGetFlag = jest.fn();
const mockAddSMSJob = jest.fn();

jest.mock('../../config/env', () => ({
  env: { NODE_ENV: 'production', JWT_SECRET: 'a-test-secret-that-is-long-enough-to-use' },
  getOtpLength: () => 6,
}));
jest.mock('../../config/redis', () => ({ __esModule: true, default: redis, redis }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../twilio-verify.service', () => ({
  VERIFY_CODE_MINUTES: 10,
  isVerifyEnabled: () => mockIsVerifyEnabled(),
  startVerification: (...args: unknown[]) => mockStartVerification(...args),
}));
jest.mock('../../config/feature-flags', () => ({
  isFeatureEnabled: (key: string) => mockIsFeatureEnabled(key),
  getFlag: (key: string, fallback: unknown) => mockGetFlag(key, fallback),
}));
jest.mock('../../jobs/sms.queue', () => ({
  addSMSJob: (...args: unknown[]) => mockAddSMSJob(...args),
}));

import { checkCode, isHeldCode } from '../../utils/one-time-code';
import { sendPhoneCode, smsCodeText, type PhoneCodeSend } from '../phone-code.service';

const NUMBER = '+919800000001';
const MINUTE = 60 * 1000;

/** What was saved for the code, and when it runs out */
let saved: { stored: string; expiresAt: Date } | null;

const send = (over: Partial<PhoneCodeSend> = {}): PhoneCodeSend => ({
  purpose: 'change-mobile',
  subject: 'user-1',
  to: NUMBER,
  minutes: 10,
  text: smsCodeText.verify,
  smsPurpose: 'otp.mobile_change',
  userId: 'user-1',
  save: async (stored, expiresAt) => {
    saved = { stored, expiresAt };
  },
  ...over,
});

/** Within a few seconds of this many minutes from now */
const inMinutes = (date: Date | undefined, minutes: number) =>
  Math.abs((date?.getTime() ?? 0) - (Date.now() + minutes * MINUTE)) < 5000;

beforeEach(() => {
  store.clear();
  saved = null;
  jest.clearAllMocks();
  mockIsVerifyEnabled.mockReturnValue(true);
  mockIsFeatureEnabled.mockResolvedValue(true);
  mockGetFlag.mockImplementation(async (_key: string, fallback: unknown) => fallback);
  mockStartVerification.mockResolvedValue({ status: 'sent' });
  mockAddSMSJob.mockResolvedValue(undefined);
});

describe('a code sent to a phone', () => {
  it('goes by Twilio Verify, which holds it: only a mark is saved, for Verify’s 10 minutes', async () => {
    await expect(sendPhoneCode(send({ minutes: 60 }))).resolves.toEqual({ via: 'verify' });
    expect(mockStartVerification).toHaveBeenCalledWith(NUMBER, {
      purpose: 'otp.mobile_change',
      userId: 'user-1',
    });
    expect(isHeldCode(saved?.stored)).toBe(true);
    expect(inMinutes(saved?.expiresAt, 10)).toBe(true);
    expect(mockAddSMSJob).not.toHaveBeenCalled();
  });

  it('goes as the app’s own code by plain SMS when Verify can’t be reached', async () => {
    mockStartVerification.mockResolvedValue({ status: 'unavailable' });
    const sent = await sendPhoneCode(send());
    expect(sent.via).toBe('sms');
    const code = sent.via === 'sms' ? sent.code : '';
    expect(code).toMatch(/^\d{6}$/);
    expect(mockAddSMSJob).toHaveBeenCalledWith({
      to: NUMBER,
      body: `Your Hire Adda verification OTP is: ${code}. Valid for 10 minutes.`,
      purpose: 'otp.mobile_change',
      userId: 'user-1',
    });
    expect(inMinutes(saved?.expiresAt, 10)).toBe(true);
    // And what was saved checks that code, here
    await expect(
      checkCode({
        purpose: 'change-mobile',
        subject: 'user-1',
        code,
        stored: saved?.stored,
        expiresAt: saved?.expiresAt,
        sentTo: NUMBER,
      })
    ).resolves.toBe('ok');
  });

  it('isn’t sent at all to a number Verify refuses, and someone signed in is told why', async () => {
    mockStartVerification.mockResolvedValue({ status: 'refused', reason: 'too-many' });
    await expect(sendPhoneCode(send())).rejects.toMatchObject({
      statusCode: 400,
      code: 'PHONE_CODE_REFUSED',
      message: 'Too many codes were sent to this number. Wait 10 minutes, then try again.',
    });
    mockStartVerification.mockResolvedValue({ status: 'refused', reason: 'number' });
    await expect(sendPhoneCode(send())).rejects.toMatchObject({ code: 'PHONE_CODE_REFUSED' });
    expect(saved).toBeNull();
    expect(mockAddSMSJob).not.toHaveBeenCalled();
  });

  it('says nothing about a refused number where anyone can ask', async () => {
    mockStartVerification.mockResolvedValue({ status: 'refused', reason: 'blocked' });
    await expect(sendPhoneCode(send({ quietRefusal: true }))).resolves.toEqual({
      via: 'refused',
    });
    expect(saved).toBeNull();
    expect(mockAddSMSJob).not.toHaveBeenCalled();
  });

  it('goes by plain SMS when Verify isn’t set up, or is turned off in Firebase', async () => {
    mockIsVerifyEnabled.mockReturnValue(false);
    await expect(sendPhoneCode(send())).resolves.toMatchObject({ via: 'sms' });
    expect(mockGetFlag).not.toHaveBeenCalled();

    mockIsVerifyEnabled.mockReturnValue(true);
    mockGetFlag.mockResolvedValue(false);
    await expect(sendPhoneCode(send())).resolves.toMatchObject({ via: 'sms' });
    expect(mockGetFlag).toHaveBeenCalledWith('enableTwilioVerify', true);

    expect(mockStartVerification).not.toHaveBeenCalled();
    expect(mockAddSMSJob).toHaveBeenCalledTimes(2);
  });

  it('isn’t sent by Verify when SMS is off (the plain text is then skipped as before)', async () => {
    mockIsFeatureEnabled.mockImplementation(async (key: string) => key !== 'enableSMS');
    await sendPhoneCode(send());
    expect(mockStartVerification).not.toHaveBeenCalled();
  });

  it('keeps going when the text can’t be queued: the code is saved, and can be sent again', async () => {
    mockStartVerification.mockResolvedValue({ status: 'unavailable' });
    mockAddSMSJob.mockRejectedValue(new Error('redis down'));
    await expect(sendPhoneCode(send())).resolves.toMatchObject({ via: 'sms' });
    expect(saved).not.toBeNull();
  });
});

describe('the backup’s texts', () => {
  it('name Hire Adda, and say how long the code really lasts (their DLT templates match)', () => {
    expect(smsCodeText.verify('123456', 10)).toBe(
      'Your Hire Adda verification OTP is: 123456. Valid for 10 minutes.'
    );
    expect(smsCodeText.passwordReset('123456', 60)).toBe(
      'Your Hire Adda password reset OTP is: 123456. Valid for 1 hour.'
    );
  });
});
