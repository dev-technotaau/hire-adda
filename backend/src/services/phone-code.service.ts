import { env } from '../config/env';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { minutesText } from '../utils/minutes-text';
import { issueCode, issueHeldCode, type CodePurpose } from '../utils/one-time-code';
import {
  isVerifyEnabled,
  startVerification,
  VERIFY_CODE_MINUTES,
  type VerifyRefusal,
} from './twilio-verify.service';

/**
 * Codes sent to a phone by SMS (5 Dec 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Confirming a number, changing it (by its owner, or by staff for an admin) and
 * resetting a password by text all send their code here.
 *
 *  1. Twilio Verify sends it, when it's set up (`TWILIO_VERIFY_SERVICE_SID`)
 *     and Firebase's `enableTwilioVerify` isn't turned off. The app stores
 *     only a mark that Verify holds the code, and Verify checks it
 *     (utils/one-time-code, `sentTo`).
 *  2. When Verify can't be reached, the app makes its own code and sends it by
 *     plain SMS through the Messaging Service (sms.service): the backup.
 *  3. When Verify refuses the number itself (not a mobile, blocked as fraud or
 *     by country, too many codes), nothing is sent: plain SMS would fail too,
 *     or do what Verify stopped.
 *
 * Until Hire Adda's DLT sender ID is registered, both go by the international
 * route into India and arrive from a random short code (Twilio's India
 * guidelines: that route needs no DLT). `enableSMS` off stops every phone
 * code, as it stops every text.
 */

/**
 * The backup's texts. They name Hire Adda (owner, 5 Dec 2026): until the DLT
 * sender ID is registered they come from a random short code, which doesn't say
 * who sent them. Once it is registered, register these words as its templates,
 * with the code and the time as variables: India's operators drop a text that
 * matches no template, so change them only together with the templates.
 */
export const smsCodeText = {
  verify: (code: string, minutes: number) =>
    `Your Hire Adda verification OTP is: ${code}. Valid for ${minutesText(minutes)}.`,
  passwordReset: (code: string, minutes: number) =>
    `Your Hire Adda password reset OTP is: ${code}. Valid for ${minutesText(minutes)}.`,
};

export interface PhoneCodeSend {
  purpose: Extract<CodePurpose, 'verify-mobile' | 'change-mobile' | 'reset-password'>;
  subject: string;
  /** The number it goes to */
  to: string;
  /** How long the app's own code lasts (the backup). Verify's last VERIFY_CODE_MINUTES */
  minutes: number;
  /** The backup's text: one of smsCodeText */
  text: (code: string, minutes: number) => string;
  /** What sent it, for the SmsMessage record: `otp.mobile_change`… */
  smsPurpose: string;
  userId?: string;
  /** Store what the code is checked against, and when it runs out */
  save: (stored: string, expiresAt: Date) => Promise<unknown>;
  /**
   * For a step anyone can use: a number Verify refuses gets the same silence
   * as a number with no account, so nobody learns who has one
   */
  quietRefusal?: boolean;
}

export type PhoneCodeSent =
  | { via: 'verify' }
  /** The backup: the app's own code, for a copy sent any other way */
  | { via: 'sms'; code: string }
  /** Verify refused the number and `quietRefusal` was asked for: nothing was sent or stored */
  | { via: 'refused' };

const REFUSAL_TEXT: Record<VerifyRefusal, string> = {
  number: 'We can’t send a code to this number. Check it’s a mobile number and try again.',
  blocked: 'We can’t send a code to this number. If it’s right, contact support.',
  'too-many': `Too many codes were sent to this number. Wait ${VERIFY_CODE_MINUTES} minutes, then try again.`,
};

const minutesFromNow = (minutes: number): Date => new Date(Date.now() + minutes * 60 * 1000);

/** Whether Verify sends codes now: set up, and not turned off in Firebase */
async function verifySendsCodes(): Promise<boolean> {
  if (!isVerifyEnabled()) return false;
  const { getFlag, isFeatureEnabled } = await import('../config/feature-flags');
  // SMS off: the backup's text is skipped too (sms.service), so no code goes, as before
  if (!(await isFeatureEnabled('enableSMS'))) return false;
  // Not in Firebase (or in an older cache): on
  return getFlag('enableTwilioVerify', true);
}

/** Send a code by SMS: Twilio Verify first, the app's own code by plain SMS as the backup */
export async function sendPhoneCode(send: PhoneCodeSend): Promise<PhoneCodeSent> {
  if (await verifySendsCodes()) {
    const sent = await startVerification(send.to, {
      purpose: send.smsPurpose,
      userId: send.userId,
    });
    if (sent.status === 'sent') {
      await send.save(
        await issueHeldCode(send.purpose, send.subject),
        minutesFromNow(VERIFY_CODE_MINUTES)
      );
      return { via: 'verify' };
    }
    if (sent.status === 'refused') {
      if (send.quietRefusal) return { via: 'refused' };
      throw new AppError(REFUSAL_TEXT[sent.reason], 400, 'PHONE_CODE_REFUSED');
    }
    logger.warn(`Twilio Verify couldn't send the ${send.smsPurpose} code: sending it by plain SMS`);
  }

  const { code, hash } = await issueCode(send.purpose, send.subject);
  await send.save(hash, minutesFromNow(send.minutes));

  if (env.NODE_ENV !== 'production') {
    logger.info(`DEV: ${send.smsPurpose} code for ${send.to}: ${code}`);
  }

  try {
    const { addSMSJob } = await import('../jobs/sms.queue');
    await addSMSJob({
      to: send.to,
      body: send.text(code, send.minutes),
      purpose: send.smsPurpose,
      ...(send.userId ? { userId: send.userId } : {}),
    });
  } catch (error) {
    logger.error(`Failed to queue the ${send.smsPurpose} text`, error);
  }
  return { via: 'sms', code };
}
