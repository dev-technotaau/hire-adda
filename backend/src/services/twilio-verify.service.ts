import twilio from 'twilio';
import { env } from '../config/env';
import logger from '../config/logger';
import { prisma } from '../config/prisma';
import { toE164 } from '../utils/phone';

/**
 * Twilio Verify: sends and checks the codes that prove a phone number.
 * ═══════════════════════════════════════════════════════════════════════
 *
 * On when `TWILIO_VERIFY_SERVICE_SID` is set. services/phone-code.service.ts
 * decides when it sends (Firebase's `enableTwilioVerify` can stop it), and
 * sends the code by plain SMS instead (sms.service) when Verify can't be
 * reached. Verify makes the code, sends it and checks it: the app stores only
 * a mark that Verify holds it (utils/one-time-code).
 *
 * ── Why Verify (owner, 5 Dec 2026) ──
 * Twilio sells no Indian numbers, and India's operators deliver a text on
 * their own (domestic) route only from a DLT-registered sender ID. Until Hire
 * Adda's is registered, Verify's codes go by the international route, which
 * needs no DLT, and arrive from a random short code (5NNNN). Once the sender
 * ID is registered with Twilio and set on this Verify service for India,
 * Verify sends from it, with no change here.
 *
 * Verify also limits how many codes a number gets and how many guesses each
 * code takes, and blocks SMS pumping (Fraud Guard). A code the app sends
 * itself has none of that beyond the app's own limits.
 */

/** How long a Verify code lasts: Twilio's 10 minutes. Change both together. */
export const VERIFY_CODE_MINUTES = 10;

let verifyClient: twilio.Twilio | null = null;

try {
  const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_API_KEY_SID, TWILIO_API_KEY_SECRET } = env;
  // The SMS client's options (sms.service)
  const opts: twilio.ClientOpts = {
    timeout: Number(env.TWILIO_HTTP_TIMEOUT_MS) || 10_000,
    ...(env.TWILIO_REGION ? { region: env.TWILIO_REGION } : {}),
    ...(env.TWILIO_EDGE ? { edge: env.TWILIO_EDGE } : {}),
  };

  if (env.TWILIO_VERIFY_SERVICE_SID) {
    if (TWILIO_ACCOUNT_SID && TWILIO_API_KEY_SID && TWILIO_API_KEY_SECRET) {
      verifyClient = twilio(TWILIO_API_KEY_SID, TWILIO_API_KEY_SECRET, {
        accountSid: TWILIO_ACCOUNT_SID,
        ...opts,
      });
    } else if (TWILIO_ACCOUNT_SID && TWILIO_AUTH_TOKEN) {
      verifyClient = twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, opts);
    }
    if (verifyClient) {
      logger.info('📱 Twilio Verify enabled: it sends and checks phone codes');
    } else {
      logger.warn('⚠️ TWILIO_VERIFY_SERVICE_SID set but Twilio credentials are missing');
    }
  }
} catch (error) {
  logger.error('❌ Twilio Verify initialization failed:', error);
}

/** True when Verify is set up. Whether it sends now is phone-code.service's call. */
export function isVerifyEnabled(): boolean {
  return !!verifyClient && !!env.TWILIO_VERIFY_SERVICE_SID;
}

function twilioErrorCode(error: unknown): number | null {
  const code = (error as { code?: unknown })?.code;
  return typeof code === 'number' ? code : null;
}

/* ════════════════════════ Sending ════════════════════════ */

/** Why Verify won't send to a number */
export type VerifyRefusal = 'number' | 'blocked' | 'too-many';

/**
 * Errors that mean Verify won't send to this number. Plain SMS mustn't be sent
 * instead: it would fail too, or do what Verify stopped (pumping, a country
 * that isn't allowed, more codes than a number may have).
 * @see https://www.twilio.com/docs/api/errors
 */
const REFUSALS = new Map<number, VerifyRefusal>([
  [21211, 'number'], // Invalid 'To' phone number
  [21614, 'number'], // 'To' number is not a valid mobile number
  [60200, 'number'], // Invalid parameter: here, the number
  [60205, 'number'], // SMS is not supported by landline phone number
  [21408, 'blocked'], // Permission to send to this region is not enabled
  [60410, 'blocked'], // Verification delivery attempt blocked (Fraud Guard)
  [60605, 'blocked'], // Verification delivery attempt blocked (geo permissions)
  [60203, 'too-many'], // Max send attempts reached
  [60207, 'too-many'], // Max rate limits per service reached
  [60212, 'too-many'], // Too many concurrent requests for phone number
]);

export type VerifySend =
  | { status: 'sent' }
  | { status: 'refused'; reason: VerifyRefusal }
  /** Verify couldn't be reached, or isn't set up: the app may send its own code */
  | { status: 'unavailable' };

export interface VerifySendOptions {
  /** What asked for it, for the SmsMessage record: `otp.mobile_change`… */
  purpose?: string;
  userId?: string;
}

/** Ask Verify to text a code to this number */
export async function startVerification(
  to: string,
  options: VerifySendOptions = {}
): Promise<VerifySend> {
  if (!isVerifyEnabled()) return { status: 'unavailable' };

  const normalized = toE164(to);
  if (!normalized) {
    logger.error(`Verify aborted — unresolvable destination: ${JSON.stringify(to)}`);
    await record({
      to: String(to),
      options,
      status: 'REJECTED',
      errorMessage: 'Unresolvable destination',
    });
    return { status: 'refused', reason: 'number' };
  }

  try {
    const verification = await verifyClient!.verify.v2
      .services(env.TWILIO_VERIFY_SERVICE_SID!)
      .verifications.create({ to: normalized, channel: 'sms' });
    logger.info(`Verify code sent to ${normalized} (status=${verification.status})`);
    await record({ to: normalized, options, status: 'SENT', providerSid: verification.sid });
    return { status: 'sent' };
  } catch (error) {
    const code = twilioErrorCode(error);
    const message = (error as Error)?.message ?? 'unknown';
    await record({
      to: normalized,
      options,
      status: 'FAILED',
      errorCode: code ?? undefined,
      errorMessage: `Twilio Verify: ${message}`.slice(0, 500),
    });
    const reason = code === null ? undefined : REFUSALS.get(code);
    if (code === 60605) {
      // The Verify service's own setting, not the number: until it's fixed, every
      // code to that country is refused
      logger.error(
        `Verify refused ${normalized}: its geo permissions don't allow this country. ` +
          'Allow it on the Verify service in the Twilio console.'
      );
    } else if (reason) {
      logger.warn(`Verify refused ${normalized} (code=${code}, ${reason}): ${message}`);
    }
    if (reason) return { status: 'refused', reason };
    logger.error(`Verify send failed for ${normalized} (code=${code ?? 'n/a'}): ${message}`);
    return { status: 'unavailable' };
  }
}

/* ════════════════════════ Checking ════════════════════════ */

export type VerifyCheck =
  | 'approved'
  /** Not the code */
  | 'wrong'
  /** No code waiting for this number: it ran out, was used or was cancelled */
  | 'expired'
  /** Verify's own limit of guesses is used up */
  | 'spent'
  /** Verify couldn't be asked. Never a "no": an outage mustn't count as a wrong code */
  | 'unavailable';

/** Ask Verify whether this is the code it sent to this number */
export async function checkVerification(to: string, code: string): Promise<VerifyCheck> {
  if (!isVerifyEnabled()) return 'unavailable';

  const normalized = toE164(to);
  if (!normalized) return 'wrong';

  try {
    const check = await verifyClient!.verify.v2
      .services(env.TWILIO_VERIFY_SERVICE_SID!)
      .verificationChecks.create({ to: normalized, code });
    if (check.status === 'approved') return 'approved';
    if (check.status === 'pending') return 'wrong';
    if (check.status === 'max_attempts_reached') return 'spent';
    return 'expired';
  } catch (error) {
    const status = (error as { status?: number })?.status;
    const twilioCode = twilioErrorCode(error);
    // 20404: nothing waiting for this number. A definite "no", not an outage
    if (status === 404 || twilioCode === 20404) return 'expired';
    // Max check attempts reached
    if (twilioCode === 60202) return 'spent';
    // Invalid parameter: something that can't be a code
    if (twilioCode === 60200) return 'wrong';
    logger.error(`Verify check failed for ${normalized} (code=${twilioCode ?? 'n/a'}):`, error);
    return 'unavailable';
  }
}

/* ════════════════════════ Tracking ════════════════════════ */

/**
 * An SmsMessage row for each send, as sms.service writes for its own texts, so
 * "was a code sent?" has one answer. Verify writes the text, so its length
 * isn't known (0), and no delivery report comes back. Asking again within
 * Verify's 10 minutes resends the same verification (same id, same code), so
 * it updates that row.
 */
async function record(args: {
  to: string;
  options: VerifySendOptions;
  status: 'SENT' | 'FAILED' | 'REJECTED';
  providerSid?: string;
  errorCode?: number;
  errorMessage?: string;
}): Promise<void> {
  const purpose = args.options.purpose ?? null;
  const userId = args.options.userId ?? null;
  try {
    if (args.providerSid) {
      await prisma.smsMessage.upsert({
        where: { providerSid: args.providerSid },
        create: {
          providerSid: args.providerSid,
          to: args.to,
          bodyLength: 0,
          purpose,
          userId,
          status: args.status,
        },
        update: { status: args.status, purpose, ...(userId ? { userId } : {}) },
      });
      return;
    }
    await prisma.smsMessage.create({
      data: {
        providerSid: null,
        to: args.to,
        bodyLength: 0,
        purpose,
        userId,
        status: args.status,
        errorCode: args.errorCode ?? null,
        errorMessage: args.errorMessage ?? null,
      },
    });
  } catch (err) {
    // Tracking must never break sending
    logger.error('Failed to record a Twilio Verify send', err);
  }
}

export const twilioVerify = { isVerifyEnabled, startVerification, checkVerification };
