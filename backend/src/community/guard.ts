import type { Request } from 'express';
import { env } from '../config/env';
import logger from '../config/logger';
import { redis } from '../config/redis';
import { anonIdFor } from '../ingest/privacy';
import { extractAccessToken } from '../middleware/auth';
import { AppError } from '../middleware/error';
import { askTurnstile } from '../middleware/turnstile';
import { verifyAccessToken } from '../utils/jwt';
import { deviceOf, ipKeyOf, isPerson, visitorKey } from './visitor';

/**
 * Keeping the feed's public actions fair (docs/community-feed/PLAN.md 8).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Nobody signs in, and hundreds of phones on one mobile network can share an
 * address. So each browser has its own limits, and each address much higher
 * ones. After unusual use, a browser is asked to pass a Cloudflare Turnstile
 * check, and isn't asked again for a while. Reports always need one. Past
 * the highest limits, it's refused for the rest of the hour.
 *
 * This makes misuse slow, not impossible: someone can clear their browser
 * and start again. The counts are a guide, not proof.
 */

/** Who a request comes from, without knowing who they are. */
export interface Who {
  /** This browser: from its code, or from its address and what kind of browser it is */
  browser: string;
  /** Its address as a code that changes monthly */
  ipKey: string | null;
  /** A person's browser, not a bot or a link preview */
  person: boolean;
  /** Signed in as staff. Their views, taps, clicks and shares don't count. */
  staff: boolean;
  device: 'mobile' | 'desktop' | null;
}

/** Whether a request is from signed-in staff. Only used to leave them out of the counts. */
function fromStaff(req: Request): boolean {
  const token = extractAccessToken(req);
  if (!token) return false;
  try {
    const { role } = verifyAccessToken(token);
    return role === 'ADMIN' || role === 'SUPER_ADMIN';
  } catch {
    return false;
  }
}

export function whoIs(req: Request, code: string | null = null): Who {
  const from = { ip: req.ip, userAgent: req.get('user-agent') };
  return {
    browser: code ? visitorKey(code, 'browser') : (anonIdFor(from.ip, from.userAgent) ?? 'unknown'),
    ipKey: ipKeyOf(from),
    person: isPerson(from),
    staff: fromStaff(req),
    device: deviceOf(from),
  };
}

export type Act = 'contact' | 'reaction' | 'vote' | 'report';

interface Limit {
  /** Past this many in an hour, the browser is asked to pass a check */
  ask: { browser: number; address: number };
  /** Past this many, it has to wait */
  most: { browser: number; address: number };
}

const LIMITS: Record<Act, Limit> = {
  contact: { ask: { browser: 20, address: 300 }, most: { browser: 80, address: 2_000 } },
  reaction: { ask: { browser: 60, address: 900 }, most: { browser: 240, address: 5_000 } },
  vote: { ask: { browser: 30, address: 900 }, most: { browser: 120, address: 5_000 } },
  // Always asked
  report: { ask: { browser: 0, address: 0 }, most: { browser: 8, address: 150 } },
};

const HOUR = 3600;
/** How long someone who passed isn't asked again */
const PASSED_SECONDS = 1800;
const passedKey = (who: Who) => `community:passed:${who.browser}`;

const checkNeeded = (message = 'Please confirm you’re a person, then try again.') =>
  new AppError(message, 403, 'COMMUNITY_CHECK_NEEDED');

/** How many of these this browser and this address have done in the last hour or so */
async function countUse(act: Act, who: Who): Promise<{ browser: number; address: number }> {
  if (redis.status !== 'ready') return { browser: 0, address: 0 };
  try {
    const run = redis.multi();
    const keys = [`community:use:${act}:b:${who.browser}`];
    if (who.ipKey) keys.push(`community:use:${act}:a:${who.ipKey}`);
    for (const key of keys) {
      run.incr(key);
      // Only from its first use, so the hour isn't started again each time
      run.expire(key, HOUR, 'NX');
    }
    const results = (await run.exec()) ?? [];
    return {
      browser: Number(results[0]?.[1] ?? 0),
      address: who.ipKey ? Number(results[2]?.[1] ?? 0) : 0,
    };
  } catch (err) {
    logger.warn('Community feed: an action was not counted', {
      act,
      err: err instanceof Error ? err.message : err,
    });
    return { browser: 0, address: 0 };
  }
}

/** Let an action through, ask for a check first, or refuse it for now. */
export async function guard(req: Request, act: Act, who: Who): Promise<void> {
  const { ask, most } = LIMITS[act];
  const used = await countUse(act, who);
  if (used.browser > most.browser || used.address > most.address) {
    throw new AppError(
      'That’s a lot in a short time. Please try again in an hour.',
      429,
      'COMMUNITY_TOO_MANY'
    );
  }
  const always = ask.browser === 0;
  if (!always && used.browser <= ask.browser && used.address <= ask.address) return;
  // As on the site's other forms: nothing to check with, away from the live site
  if (env.NODE_ENV !== 'production' && !env.CF_TURNSTILE_SECRET_KEY) return;

  if (!always && redis.status === 'ready') {
    const passed = await redis.exists(passedKey(who)).catch(() => 0);
    if (passed) return;
  }
  const answer = req.get('cf-turnstile-response');
  if (!answer) throw checkNeeded();
  if (!(await askTurnstile(answer, req.ip))) {
    throw checkNeeded('The check didn’t work. Please try it again.');
  }
  if (redis.status === 'ready') {
    await redis.set(passedKey(who), '1', 'EX', PASSED_SECONDS).catch(() => null);
  }
}

/** Once for each browser, for a while: whether this is the first time. */
export async function firstTime(what: string, who: Who, seconds: number): Promise<boolean> {
  if (redis.status !== 'ready') return false;
  const set = await redis
    .set(`community:once:${what}:${who.browser}`, '1', 'EX', seconds, 'NX')
    .catch(() => null);
  return set === 'OK';
}
