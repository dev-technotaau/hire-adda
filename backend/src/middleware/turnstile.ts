import type { Request, Response, NextFunction } from 'express';
import { BadRequestError } from '../exceptions';
import { env } from '../config/env';
import logger from '../config/logger';

/** Ask Cloudflare whether an answer is right. Throws if it can't be asked. */
async function siteVerify(token: string, secretKey: string, ip?: string): Promise<boolean> {
  const formData = new URLSearchParams();
  formData.append('secret', secretKey);
  formData.append('response', token);
  if (ip) formData.append('remoteip', ip);

  const result = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: formData,
  });

  const outcome = (await result.json()) as { success: boolean };
  return outcome.success;
}

/**
 * Whether Cloudflare accepts a visitor's answer, for code that decides for
 * itself when to ask (the community feed, community/guard.ts). One that
 * can't be checked counts as wrong.
 */
export async function askTurnstile(token: string, ip?: string): Promise<boolean> {
  if (!env.CF_TURNSTILE_SECRET_KEY) {
    logger.error('Turnstile secret key is missing: an answer could not be checked');
    return false;
  }
  try {
    return await siteVerify(token, env.CF_TURNSTILE_SECRET_KEY, ip);
  } catch (error) {
    logger.error('Turnstile verification error:', error);
    return false;
  }
}

/**
 * Middleware to verify Cloudflare Turnstile token
 * Expects 'cf-turnstile-response' in request body or headers
 */
export const verifyTurnstile = async (req: Request, _res: Response, next: NextFunction) => {
  // Skip verification in development/test if not configured
  if (env.NODE_ENV !== 'production' && !env.CF_TURNSTILE_SECRET_KEY) {
    return next();
  }

  const token = req.body['cf-turnstile-response'] || req.headers['cf-turnstile-response'];
  const secretKey = env.CF_TURNSTILE_SECRET_KEY;
  const ip = req.ip;

  if (!token) {
    throw new BadRequestError('Missing Turnstile CAPTCHA token');
  }

  if (!secretKey) {
    // FAIL CLOSED. This used to `return next()`, so a production deployment
    // missing the key silently accepted any string as a CAPTCHA token — every
    // protected endpoint lost its bot defence with only a log line to show for
    // it. Non-production without a key already short-circuited above, so
    // reaching here at all means the key is genuinely missing where it matters.
    logger.error('Turnstile secret key is missing — rejecting CAPTCHA-protected request');
    throw new BadRequestError('CAPTCHA verification is unavailable');
  }

  try {
    if (!(await siteVerify(token as string, secretKey, ip))) {
      throw new BadRequestError('Invalid CAPTCHA challenge');
    }

    next();
  } catch (error) {
    if (error instanceof BadRequestError) throw error;
    logger.error('Turnstile verification error:', error);
    throw new BadRequestError('Failed to verify CAPTCHA');
  }
};
