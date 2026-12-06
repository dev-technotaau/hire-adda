import { redis } from '../config/redis';
import { AppError } from '../middleware/error';
import logger from '../config/logger';

const MAX_OTP_ATTEMPTS = 5;
/** The window checkOtpAttempts counts sends in */
export const OTP_WINDOW_SECONDS = 900; // 15 minutes

/** Resends are counted until this long after the last one; then they start again */
const RESEND_WINDOW_MS = 60 * 60 * 1000;

/**
 * How many times a code was sent again lately. The limit on resends says "try
 * again later", but until 30 Nov 2026 the count only went back to zero once a
 * code was used, so whoever reached it could never get another.
 */
export function recentResends(lastSentAt: Date | null, count: number): number {
  return lastSentAt && Date.now() - lastSentAt.getTime() < RESEND_WINDOW_MS ? count : 0;
}

/** Seconds until the resend count starts again (recentResends): 0 once it has */
export function resendsResumeIn(lastSentAt: Date | null): number {
  if (!lastSentAt) return 0;
  return Math.max(0, Math.ceil((lastSentAt.getTime() + RESEND_WINDOW_MS - Date.now()) / 1000));
}

/**
 * Limit how often a user is sent a code: throws 429 past the maximum within
 * the window. (Wrong guesses at a code are counted by utils/one-time-code.)
 *
 * @param userId - The user ID to rate-limit
 */
export async function checkOtpAttempts(userId: string): Promise<void> {
  const key = `otp:attempts:${userId}`;
  try {
    const attempts = await redis.incr(key);
    // Set expiry only on first attempt (when incr returns 1)
    if (attempts === 1) {
      await redis.expire(key, OTP_WINDOW_SECONDS);
    }

    if (attempts > MAX_OTP_ATTEMPTS) {
      throw new AppError(
        'Too many OTP attempts. Please wait 15 minutes before trying again.',
        429,
        'OTP_RATE_LIMITED'
      );
    }
  } catch (error) {
    // Re-throw AppError (rate limit exceeded)
    if (error instanceof AppError) throw error;
    // Graceful degradation: if Redis is down, skip rate limiting
    logger.error(`OTP rate-limit check failed for ${userId}:`, error);
  }
}

/**
 * Reset OTP attempts after successful verification.
 * @param userId - The user ID to reset
 */
export async function resetOtpAttempts(userId: string): Promise<void> {
  const key = `otp:attempts:${userId}`;
  try {
    await redis.del(key);
  } catch (error) {
    logger.error(`Failed to reset OTP attempts for ${userId}:`, error);
  }
}
