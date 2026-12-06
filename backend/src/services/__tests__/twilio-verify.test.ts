/**
 * Twilio Verify (services/twilio-verify.service; 5 Dec 2026): what each answer
 * from Twilio means for the app. A refusal stops the code; anything else that
 * fails lets the app send its own; a check never takes an outage for a "no".
 */
const mockEnv: Record<string, string | undefined> = {
  TWILIO_ACCOUNT_SID: 'AC-test',
  TWILIO_API_KEY_SID: 'SK-test',
  TWILIO_API_KEY_SECRET: 'secret',
  TWILIO_VERIFY_SERVICE_SID: 'VA-test',
  TWILIO_HTTP_TIMEOUT_MS: '10000',
};
const mockCreateVerification = jest.fn();
const mockCreateCheck = jest.fn();
const mockServices = jest.fn((_sid: string) => ({
  verifications: { create: mockCreateVerification },
  verificationChecks: { create: mockCreateCheck },
}));
const mockTwilio = jest.fn((..._args: unknown[]) => ({
  verify: { v2: { services: mockServices } },
}));
const mockUpsert = jest.fn();
const mockCreateRow = jest.fn();

jest.mock('twilio', () => ({
  __esModule: true,
  default: (...args: unknown[]) => mockTwilio(...args),
}));
jest.mock('../../config/env', () => ({ env: mockEnv }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../config/prisma', () => ({
  prisma: { smsMessage: { upsert: mockUpsert, create: mockCreateRow } },
}));

import {
  checkVerification,
  isVerifyEnabled,
  startVerification,
  VERIFY_CODE_MINUTES,
} from '../twilio-verify.service';

const NUMBER = '+919800000001';
const twilioError = (code: number | undefined, status = 400) =>
  Object.assign(new Error(`Twilio error ${code}`), { code, status });

beforeEach(() => {
  mockCreateVerification.mockReset();
  mockCreateCheck.mockReset();
  mockUpsert.mockReset();
  mockCreateRow.mockReset();
});

describe('Twilio Verify', () => {
  it('signs in with the API key, and is on when its service is set', () => {
    expect(isVerifyEnabled()).toBe(true);
    expect(mockTwilio).toHaveBeenCalledWith(
      'SK-test',
      'secret',
      expect.objectContaining({ accountSid: 'AC-test', timeout: 10000 })
    );
    expect(VERIFY_CODE_MINUTES).toBe(10);
  });

  it('texts a code, and records the send once however often it’s resent', async () => {
    mockCreateVerification.mockResolvedValue({ sid: 'VE1', status: 'pending' });
    await expect(
      startVerification(NUMBER, { purpose: 'otp.mobile_change', userId: 'user-1' })
    ).resolves.toEqual({ status: 'sent' });
    expect(mockServices).toHaveBeenCalledWith('VA-test');
    expect(mockCreateVerification).toHaveBeenCalledWith({ to: NUMBER, channel: 'sms' });
    expect(mockUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { providerSid: 'VE1' },
        create: expect.objectContaining({
          providerSid: 'VE1',
          to: NUMBER,
          bodyLength: 0,
          purpose: 'otp.mobile_change',
          userId: 'user-1',
          status: 'SENT',
        }),
      })
    );
  });

  it('turns numbers people type into the form Twilio takes', async () => {
    mockCreateVerification.mockResolvedValue({ sid: 'VE2', status: 'pending' });
    await startVerification('98000 00001');
    expect(mockCreateVerification).toHaveBeenCalledWith({ to: NUMBER, channel: 'sms' });
  });

  it('is refused for a number it won’t text, which plain SMS mustn’t try either', async () => {
    const cases: Array<[number, string]> = [
      [21211, 'number'],
      [60205, 'number'],
      [60410, 'blocked'],
      [60605, 'blocked'],
      [60203, 'too-many'],
      [60212, 'too-many'],
    ];
    for (const [code, reason] of cases) {
      mockCreateVerification.mockRejectedValueOnce(twilioError(code));
      await expect(startVerification(NUMBER)).resolves.toEqual({ status: 'refused', reason });
    }
    expect(mockCreateRow).toHaveBeenCalledWith({
      data: expect.objectContaining({ status: 'FAILED', errorCode: 60410, to: NUMBER }),
    });
  });

  it('refuses what isn’t a number without asking Twilio', async () => {
    await expect(startVerification('not a number')).resolves.toEqual({
      status: 'refused',
      reason: 'number',
    });
    expect(mockCreateVerification).not.toHaveBeenCalled();
    expect(mockCreateRow).toHaveBeenCalledWith({
      data: expect.objectContaining({ status: 'REJECTED' }),
    });
  });

  it('lets the app send its own code when Twilio fails or can’t be reached', async () => {
    mockCreateVerification.mockRejectedValueOnce(twilioError(20500, 500));
    await expect(startVerification(NUMBER)).resolves.toEqual({ status: 'unavailable' });
    mockCreateVerification.mockRejectedValueOnce(new Error('socket hang up'));
    await expect(startVerification(NUMBER)).resolves.toEqual({ status: 'unavailable' });
    mockCreateVerification.mockRejectedValueOnce(twilioError(20429, 429));
    await expect(startVerification(NUMBER)).resolves.toEqual({ status: 'unavailable' });
  });

  it('never lets a failed record stop a code', async () => {
    mockCreateVerification.mockResolvedValue({ sid: 'VE3', status: 'pending' });
    mockUpsert.mockRejectedValue(new Error('database down'));
    await expect(startVerification(NUMBER)).resolves.toEqual({ status: 'sent' });
  });

  it('checks a code, and says what Twilio’s answer means', async () => {
    const answers: Array<[unknown, string]> = [
      [{ status: 'approved' }, 'approved'],
      [{ status: 'pending' }, 'wrong'],
      [{ status: 'max_attempts_reached' }, 'spent'],
      [{ status: 'canceled' }, 'expired'],
    ];
    for (const [answer, result] of answers) {
      mockCreateCheck.mockResolvedValueOnce(answer);
      await expect(checkVerification(NUMBER, '123456')).resolves.toBe(result);
    }
    expect(mockCreateCheck).toHaveBeenCalledWith({ to: NUMBER, code: '123456' });
  });

  it('takes "nothing waiting" for a definite no, and an outage for no answer', async () => {
    mockCreateCheck.mockRejectedValueOnce(twilioError(20404, 404));
    await expect(checkVerification(NUMBER, '123456')).resolves.toBe('expired');
    mockCreateCheck.mockRejectedValueOnce(twilioError(60202, 429));
    await expect(checkVerification(NUMBER, '123456')).resolves.toBe('spent');
    mockCreateCheck.mockRejectedValueOnce(twilioError(60200));
    await expect(checkVerification(NUMBER, 'abc')).resolves.toBe('wrong');
    mockCreateCheck.mockRejectedValueOnce(twilioError(20500, 500));
    await expect(checkVerification(NUMBER, '123456')).resolves.toBe('unavailable');
    mockCreateCheck.mockRejectedValueOnce(new Error('timeout'));
    await expect(checkVerification(NUMBER, '123456')).resolves.toBe('unavailable');
  });
});

describe('Twilio Verify without its service set', () => {
  it('is off: nothing is sent, and a code it holds can’t be checked', async () => {
    await jest.isolateModulesAsync(async () => {
      mockEnv.TWILIO_VERIFY_SERVICE_SID = undefined;
      const verify = await import('../twilio-verify.service');
      expect(verify.isVerifyEnabled()).toBe(false);
      await expect(verify.startVerification(NUMBER)).resolves.toEqual({ status: 'unavailable' });
      await expect(verify.checkVerification(NUMBER, '123456')).resolves.toBe('unavailable');
      mockEnv.TWILIO_VERIFY_SERVICE_SID = 'VA-test';
    });
    expect(mockCreateVerification).not.toHaveBeenCalled();
  });
});
