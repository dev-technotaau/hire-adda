import type { Request } from 'express';
import rateLimit, { ipKeyGenerator, type Store } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { env } from '../config/env';
import logger from '../config/logger';
import { redis } from '../config/redis';
import { verifyAccessToken } from '../utils/jwt';
import { waWebhookRejectedTotal } from '../utils/whatsapp-metrics';
import { ResilientLimiterStore } from '../utils/resilient-limiter-store';
import { isServerRender } from '../utils/server-render';
import { extractAccessToken } from './auth';

const FALLBACK_WARNING_EVERY_MS = 60_000;
let lastFallbackWarning = 0;

/** A request can fall back many times a second: one line a minute says enough. */
function warnOfFallback(error: unknown): void {
  const now = Date.now();
  if (now - lastFallbackWarning < FALLBACK_WARNING_EVERY_MS) return;
  lastFallbackWarning = now;
  logger.warn(
    `Rate limits: Redis isn't answering, counting in this pod's memory (${error instanceof Error ? error.message : error})`
  );
}

/**
 * Create a fresh store for each limiter: Redis, falling back to this process's
 * memory when Redis refuses or doesn't answer, so a full Redis can't fail requests.
 * Each must have a unique prefix to avoid ERR_ERL_STORE_REUSE.
 */
export function createRedisStore(prefix: string): Store {
  const shared = new RedisStore({
    prefix: `rl:${prefix}:`,
    sendCommand: (...args: string[]) => redis.call(args[0], ...args.slice(1)) as Promise<number>,
  });
  return new ResilientLimiterStore(shared, `rl:${prefix}:`, warnOfFallback);
}

/**
 * Who a request counts against: the signed-in account, else its IP. People
 * sharing a connection (an office, a campus, a carrier's NAT) each get their
 * own budget once signed in. The general limiters run before `protect`, so
 * the access token is verified here; one that doesn't verify (made up,
 * expired) counts against the IP like a guest's request.
 */
function accountOrIp(req: Request): string {
  let userId = req.user?.id;
  if (!userId) {
    const token = extractAccessToken(req);
    if (token) {
      try {
        userId = verifyAccessToken(token).userId;
      } catch {
        // Not a valid access token
      }
    }
  }
  return userId ?? ipKeyGenerator(req.ip ?? '');
}

/**
 * Strict Rate Limiter for Authentication Routes
 * Usage: Apply to /login, /register, /forgot-password
 */
export const authLimiter = rateLimit({
  windowMs: parseInt(env.AUTH_RATE_LIMIT_WINDOW_MS, 10), // Default: 5 minutes
  max: parseInt(env.AUTH_RATE_LIMIT_MAX_ATTEMPTS, 10), // Default: 10 attempts
  standardHeaders: true,
  legacyHeaders: false,
  store: createRedisStore('auth'),
  message: {
    status: 'fail',
    message: 'Too many login attempts, please try again later.',
  },
  skipSuccessfulRequests: false, // Count successful logins too to prevent enumeration
});

/**
 * The pages' reports, each counted by its own limiter alone: the search
 * pages' (searchEventsLimiter), the share buttons' and shared pages'
 * (jobShareLimiter) and the conversion tracking events (trackingLimiter).
 */
const REPORT_PATHS = new Set([
  '/api/v1/public/search-events',
  '/api/v1/public/job-shares',
  '/api/v1/public/track',
]);
const isPageReport = (req: Request) =>
  req.method === 'POST' && REPORT_PATHS.has(req.originalUrl.split('?')[0]);

/**
 * The community feed (30 Nov 2026), counted by its own limiters alone:
 * - its public routes (routes/public-community.routes.ts). Nobody signs in
 *   there, many phones share one address, and an open page checks for new
 *   posts every 20 seconds, so counting those would use up what the same
 *   address needs for the rest of the site;
 * - what the post editor sends while someone types: saving, the preview and
 *   the checks (communityEditorLimiter, which runs before sign-in is checked).
 */
const COMMUNITY_PUBLIC = '/api/v1/public/community/';
const COMMUNITY_EDITOR =
  /^\/api\/v1\/super-admin\/community\/posts\/(?:preview|check|[0-9a-f-]{36}\/autosave)\/?$/i;
export const isCommunityEditor = (req: Request): boolean =>
  COMMUNITY_EDITOR.test(req.originalUrl.split('?')[0]);
const isCommunityFeed = (req: Request) =>
  req.originalUrl.startsWith(COMMUNITY_PUBLIC) || isCommunityEditor(req);

/**
 * Standard Rate Limiter for General API Routes
 * Usage: Apply to /api
 * Counts per account when signed in, per IP otherwise (`accountOrIp`).
 */
export const apiLimiter = rateLimit({
  windowMs: parseInt(env.RATE_LIMIT_WINDOW_MS, 10), // Default: 15 minutes
  max: parseInt(env.RATE_LIMIT_MAX_REQUESTS, 10), // Default: 100 requests
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: accountOrIp,
  store: createRedisStore('api'),
  // The frontend's server-side renders share a pod's address, not the
  // visitor's; the pages' reports (REPORT_PATHS) and the community feed
  // have their own budgets
  skip: (req) => isServerRender(req) || isPageReport(req) || isCommunityFeed(req),
  message: {
    status: 'fail',
    message: 'Too many requests, please try again later.',
  },
});

/**
 * Public/Open Route Limiter (e.g. valid for landing page data)
 * Usage: Apply to public read-only endpoints if needed
 * Counts per account when signed in, per IP otherwise.
 */
export const publicLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 60, // 60 requests per minute
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: accountOrIp,
  store: createRedisStore('pub'),
  // Listing pages, sitemaps and feeds render through here; a 429 left them
  // showing no jobs (and cached that way)
  skip: (req) => isServerRender(req),
});

/**
 * Search insights reports (POST /public/search-events): one per page of
 * results shown and one per result opened. Their own budget, outside the
 * general and public ones, so reporting never uses up what a person's real
 * requests may make (an office sharing one address included). Someone past
 * it just isn't counted for the rest of the minute; the page never knows.
 */
export const searchEventsLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 60, // a person makes a few a minute
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: accountOrIp,
  store: createRedisStore('search-events'),
});

/**
 * Job share reports (POST /public/job-shares): a link shared, a shared link
 * opened, a sign-in after one. Their own budget, outside the general and
 * public ones, for the same reason as the search reports. The service also
 * keeps one person to 20 links per job an hour.
 */
export const jobShareLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 30, // a person shares or opens a few links a minute at most
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: accountOrIp,
  store: createRedisStore('job-shares'),
});

/**
 * Conversion tracking events (POST /public/track): a page's funnel steps,
 * form events, clicks and conversions, sent in batches of up to 30. Their own
 * budget, outside the general and public ones, for the same reason as the
 * search reports. Someone past it just isn't counted for the rest of the minute.
 */
export const trackingLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 120, // a busy page sends a batch every few seconds
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: accountOrIp,
  store: createRedisStore('tracking'),
});

/**
 * MFA Route Limiter
 * Usage: Apply to /auth/mfa/* endpoints to prevent brute-force
 */
export const mfaLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // 10 attempts per window
  standardHeaders: true,
  legacyHeaders: false,
  store: createRedisStore('mfa'),
  message: {
    status: 'fail',
    message: 'Too many MFA attempts. Please try again later.',
  },
});

/**
 * Ceiling for the public Meta webhooks (WhatsApp events, Flows data exchange).
 *
 * The webhook is mounted ahead of `apiLimiter` on purpose — Meta bursts status
 * callbacks during a campaign and a 429 makes it retry, back off, and
 * eventually disable the subscription. That left the one unauthenticated,
 * write-capable endpoint in the system completely unmetered, with only
 * ddosProtection's 100 req/s per-IP floor above it.
 *
 * So: a limit high enough that real Meta traffic will never reach it (a 50k
 * campaign generates ~150k callbacks spread over minutes, and Meta batches up
 * to 100 entries per POST), but finite. Sized per minute so a burst is absorbed
 * rather than smoothed.
 */
export const webhookLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 3000,
  standardHeaders: true,
  legacyHeaders: false,
  store: createRedisStore('wh'),
  // Shed the request, but answer 200 rather than the default 429.
  //
  // Every consumer of this limiter is a Meta-facing endpoint, and 429 is a
  // retryable failure: Meta redelivers the same callback, which arrives inside
  // the same flood that tripped the ceiling, trips it again, and the resulting
  // run of failures is what gets the subscription disabled — trading a minute of
  // shed load for an inbound outage that needs a human to re-subscribe.
  //
  // The trade is explicit: a genuine Meta callback rejected here is gone for
  // good, because a 2xx tells Meta it landed. That is acceptable only because
  // the ceiling is set far above real traffic (see above), so reaching it means
  // a flood rather than a busy campaign — and `wa_webhook_rejected_total` is
  // there to prove which one it was.
  handler: (req, res) => {
    waWebhookRejectedTotal.inc({ reason: 'rate_limited' });
    logger.warn('Webhook rate limit exceeded — request dropped, answered 200', {
      method: req.method,
      path: req.path,
    });
    res.status(200).json({ ok: false, dropped: 'rate limited' });
  },
});

/**
 * Export Route Limiter
 * Usage: Apply to bulk export endpoints (CSV/XLSX, resume ZIP)
 * Prevents abuse of resource-intensive export operations.
 */
export const exportLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 10, // 10 export requests per hour per user
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: accountOrIp,
  store: createRedisStore('export'),
  message: {
    status: 'fail',
    message: 'Too many export requests. Please try again later.',
  },
});

/**
 * Search Route Limiter
 * Usage: Apply to /search routes (autocomplete, suggestions, etc.)
 * More permissive than auth but stricter than general API to prevent abuse.
 * Counts per account when signed in, per IP otherwise.
 */
export const searchLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 60, // 60 requests per minute
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: accountOrIp,
  store: createRedisStore('search'),
  message: {
    status: 'fail',
    message: 'Too many search requests, please slow down.',
  },
});

/**
 * Questions one address may ask the agent search a minute. The website says
 * the same number (frontend lib/agent/search/request.ts QUESTIONS_PER_MINUTE,
 * whose test reads this one). 30 until 11 Dec 2026 (owner: "too low"): an AI
 * service's users can share a few addresses. Two a second, still under the
 * website's own 3 page renders a second per address (frontend request-guard.cjs).
 */
export const AGENT_SEARCH_PER_MINUTE = 120;

/**
 * The agent search (GET /public/agent-search, 8 Dec 2026): what the website's
 * /.well-known/search answers from. Each question searches jobs, companies,
 * the community feed and the landing pages at once, so it has a budget of its
 * own, and since 11 Dec 2026 that budget alone: counted by the public one too,
 * its 60 a minute would be the real limit. The website passes on the agent's
 * address and never marks these as its own renders, so every agent counts for
 * itself; and a server render is not let off here either.
 */
export const agentSearchLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: AGENT_SEARCH_PER_MINUTE,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: accountOrIp,
  store: createRedisStore('agent-search'),
  message: {
    status: 'fail',
    code: 'AGENT_SEARCH_RATE_LIMITED',
    message: `Too many searches from this address: at most ${AGENT_SEARCH_PER_MINUTE} a minute.`,
  },
});

/**
 * Review-submission limiter — caps the same IP at 1 review submission
 * per company per 24h. The unique-index dedup is the hard guarantee;
 * this limiter just degrades the abuse signal earlier so the DB
 * doesn't take the load.
 */
export const reviewSubmitLimiter = rateLimit({
  windowMs: 24 * 60 * 60 * 1000, // 24 hours
  max: 5, // 5 submissions per IP per 24h across the platform
  standardHeaders: true,
  legacyHeaders: false,
  store: createRedisStore('review-submit'),
  message: {
    status: 'fail',
    message: 'You have submitted too many reviews recently. Please try again tomorrow.',
  },
});

/**
 * Review-vote limiter — 30 helpful/not-helpful votes per IP per hour.
 */
export const reviewVoteLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  store: createRedisStore('review-vote'),
  message: { status: 'fail', message: 'Too many votes. Please slow down.' },
});

/**
 * Review-report limiter — 5 reports per IP per hour.
 */
export const reviewReportLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  store: createRedisStore('review-report'),
  message: { status: 'fail', message: 'Too many reports. Please slow down.' },
});

/**
 * Vendor contact-reveal limiter — anti-scraping burst guard on the
 * vendor job board's "reveal employer contact" and the employer
 * marketplace's "connect" actions (one shared bucket). The employer
 * connects (VENDOR_LEAD, 30 a cycle) and the one-connect-per-employer
 * record are the real controls; this just caps rapid enumeration.
 * 60 reveals per IP per minute.
 */
export const vendorRevealLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  store: createRedisStore('vendor-reveal'),
  message: { status: 'fail', message: 'Too many contact reveals. Please slow down.' },
});

/**
 * "Call HR / WhatsApp HR" number-reveal limiter — a burst guard keyed on the
 * candidate (the route runs after `protect`), so one shared office or campus
 * IP does not throttle everyone behind it. The real control is the daily
 * distinct-job cap in recruiter-contact.service; this blunts rapid
 * enumeration. 10 reveals per candidate per minute.
 */
export const hrContactRevealLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id ?? ipKeyGenerator(req.ip ?? ''),
  store: createRedisStore('hr-contact-reveal'),
  message: { status: 'fail', message: 'Too many HR contact requests. Please slow down.' },
});

/**
 * Verification submissions and resubmissions (each carries a document
 * upload): 10 per account per hour is far above any honest use.
 */
export const verificationSubmitLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id ?? ipKeyGenerator(req.ip ?? ''),
  store: createRedisStore('verification-submit'),
  message: {
    status: 'fail',
    message: 'Too many verification requests. Please try again in an hour.',
  },
});

/**
 * Help desk: new tickets from the public forms (guests). 8 per IP per 15
 * minutes covers a family on one connection; a script hits it at once.
 */
export const supportGuestTicketLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 8,
  standardHeaders: true,
  legacyHeaders: false,
  store: createRedisStore('support-guest-ticket'),
  message: {
    status: 'fail',
    message: 'Too many messages from this connection. Please try again in a few minutes.',
  },
});

/**
 * Help desk: tickets and replies from signed-in people (each can carry
 * files). 30 per account per 15 minutes.
 */
export const supportWriteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.user?.role === 'ADMIN' || req.user?.role === 'SUPER_ADMIN',
  keyGenerator: (req) => req.user?.id ?? ipKeyGenerator(req.ip ?? ''),
  store: createRedisStore('support-write'),
  message: {
    status: 'fail',
    message: 'Too many messages in a short time. Please wait a few minutes.',
  },
});

/**
 * Help desk: the emailed ticket link and the survey page (public, token in
 * the URL). 60 requests per IP per 15 minutes.
 */
export const supportPublicLinkLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  store: createRedisStore('support-public-link'),
  message: { status: 'fail', message: 'Too many requests, please try again later.' },
});

/**
 * Quote requests (CV Enterprise and Assisted Hiring, 27 Nov 2026): 6 per IP
 * (or account) per hour. Each one emails every super-admin and the address
 * typed on the form, so a script behind a solved CAPTCHA stops here.
 */
export const quoteSubmitLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 6,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id ?? ipKeyGenerator(req.ip ?? ''),
  store: createRedisStore('quote-submit'),
  message: {
    status: 'fail',
    message: 'Too many quote requests in a short time. Please try again later, or call us.',
  },
});

/** Hiring enquiries from the public forms: 5 per IP (or account) per hour. */
export const hiringEnquiryLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id ?? ipKeyGenerator(req.ip ?? ''),
  store: createRedisStore('hiring-enquiry'),
  message: {
    status: 'fail',
    message: 'Too many enquiries in a short time. Please try again later, or call us.',
  },
});

/**
 * The company card's website read: 120 per agent per 15 minutes (it fetches
 * third-party sites, though results are cached for a week).
 */
export const supportInsightLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id ?? ipKeyGenerator(req.ip ?? ''),
  store: createRedisStore('support-insight'),
  message: { status: 'fail', message: 'Too many lookups. Please wait a moment.' },
});

/**
 * The previous employer's confirm/deny link (public): 20 answers per IP
 * per 15 minutes. The token is 256 bits, so this only blunts noise.
 */
export const employmentResponseLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  store: createRedisStore('employment-response'),
  message: { status: 'fail', message: 'Too many requests, please try again later.' },
});

/**
 * Partner push API (/api/v1/partner): per-IP cap on failed requests, so a
 * guessed or revoked key can't be hammered. Successful calls are limited per
 * partner instead (JobSource.pushRateLimitPerMin).
 */
export const partnerFailureLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  store: createRedisStore('partner-fail'),
  message: {
    success: false,
    error: {
      // Not PUSH_RATE_LIMIT (a key's requests a minute): a partner tells the two apart.
      code: 'PUSH_TOO_MANY_FAILURES',
      message: 'Too many failed requests from this address, try again later.',
    },
  },
});

/**
 * The integrations API (/api/v1/integrations, 11 Nov 2026): failed requests
 * per address (a missing, wrong or revoked key), so keys can't be guessed.
 * Successful calls are limited per key (webhooks settings).
 */
export const integrationsFailureLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  store: createRedisStore('integrations-fail'),
  message: {
    success: false,
    error: {
      code: 'API_TOO_MANY_FAILURES',
      message: 'Too many failed requests from this address, try again later.',
    },
  },
});

/**
 * The CV links in webhook messages (/api/v1/integrations/cv/:token): a few a
 * minute per address is what a receiver downloading new applicants needs.
 */
export const cvLinkLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  store: createRedisStore('cv-link'),
  message: {
    success: false,
    error: { code: 'RATE_LIMITED', message: 'Too many downloads, try again in a minute.' },
  },
});

/**
 * Company integrity: "is this company already on Hire Adda?" while someone
 * registers or edits a company. 40 per connection per 15 minutes is ample
 * for typing a name a few times, and too few to walk the company list.
 */
export const companyCheckLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id ?? ipKeyGenerator(req.ip ?? ''),
  store: createRedisStore('company-check'),
  message: {
    status: 'fail',
    message: 'Too many checks. Please wait a few minutes and try again.',
  },
});

/** Reports about a company: 10 per person or connection per hour. */
export const companyReportLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id ?? ipKeyGenerator(req.ip ?? ''),
  store: createRedisStore('company-report'),
  message: {
    status: 'fail',
    message: 'Too many reports. Please try again in an hour.',
  },
});

/** Requests to join a company's team and their answers: 30 per account per hour. */
export const joinRequestLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id ?? ipKeyGenerator(req.ip ?? ''),
  store: createRedisStore('company-join'),
  message: {
    status: 'fail',
    message: 'Too many requests. Please try again later.',
  },
});

/** Team changes (invitations, access, suspensions): 60 per person per 15 minutes. */
export const teamActionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id ?? ipKeyGenerator(req.ip ?? ''),
  store: createRedisStore('team-action'),
  message: {
    status: 'fail',
    message: 'Too many team changes at once. Please wait a few minutes and try again.',
  },
});

/** Assisted Hiring changes (brief, messages, feedback; the team's actions): 90 per person per 15 minutes. */
export const assistedHiringActionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 90,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id ?? ipKeyGenerator(req.ip ?? ''),
  store: createRedisStore('assisted-hiring-action'),
  message: {
    status: 'fail',
    message: 'Too many changes at once. Please wait a few minutes and try again.',
  },
});

/**
 * Assisted Hiring CV downloads: 60 per person per 15 minutes. Each one is
 * read from storage and stamped (Word converted to PDF) on the server.
 */
export const assistedHiringCvLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id ?? ipKeyGenerator(req.ip ?? ''),
  store: createRedisStore('assisted-hiring-cv'),
  message: {
    status: 'fail',
    message: 'Too many CV downloads at once. Please wait a few minutes and try again.',
  },
});

/**
 * The delivered CVs as a ZIP (27 Nov 2026): 10 an hour per account. One ZIP
 * reads and stamps up to 100 CVs (a Word one through the shared Chromium),
 * so it counts for more than one CV download.
 */
export const assistedHiringZipLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id ?? ipKeyGenerator(req.ip ?? ''),
  store: createRedisStore('assisted-hiring-zip'),
  message: {
    status: 'fail',
    message: 'That is a lot of CV downloads in an hour. Please try again a little later.',
  },
});

/** Opening or answering an invitation link: 60 per connection per 15 minutes. */
export const teamInvitationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id ?? ipKeyGenerator(req.ip ?? ''),
  store: createRedisStore('team-invitation'),
  message: {
    status: 'fail',
    message: 'Too many attempts. Please wait a few minutes and try again.',
  },
});

/**
 * The candidate data desk's data files (CSV, Excel, JSON, PDF): 60 per person
 * an hour. Exporting is the desk's job, so the shared export limiter's 10 an
 * hour is too few; each file still reads up to 20,000 profiles.
 */
export const candidateDataExportLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: accountOrIp,
  store: createRedisStore('candidate-data-export'),
  message: {
    status: 'fail',
    message: 'Too many exports in an hour. Please wait a little and try again.',
  },
});

/**
 * The candidate data desk's CV bundles: 20 per person an hour. Each one reads
 * up to 200 CVs from storage (and may watermark them) into one ZIP.
 */
export const candidateDataCvLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: accountOrIp,
  store: createRedisStore('candidate-data-cvs'),
  message: {
    status: 'fail',
    message: 'Too many CV bundles in an hour. Please wait a little and try again.',
  },
});

/**
 * The resume builder's live preview and gallery (25 Nov 2026): each change
 * in the design panel renders the resume as HTML (no browser, a template
 * filled in). The panel waits for a pause in typing before it asks, so a
 * candidate stays well under 120 a minute; a script doesn't.
 */
export const resumePreviewLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: accountOrIp,
  store: createRedisStore('resume-preview'),
  message: {
    status: 'fail',
    message: 'The preview is updating too often. Pause for a moment and it will catch up.',
  },
});

/**
 * Saving resume designs: the builder saves each change a moment after it
 * is made (and creating, renaming or deleting a version), well under 90 a
 * minute for a person.
 */
export const resumeDesignWriteLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 90,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: accountOrIp,
  store: createRedisStore('resume-design-write'),
  message: {
    status: 'fail',
    message: 'Your design is being saved too often. Wait a moment and try again.',
  },
});

/**
 * Making the resume PDF: each one runs a Chromium page on the server, so
 * 20 per candidate in 10 minutes (plenty to try designs) keeps a script
 * from loading the server.
 */
export const resumeGenerateLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: accountOrIp,
  store: createRedisStore('resume-generate'),
  message: {
    status: 'fail',
    message: 'You have made a lot of resumes in the last few minutes. Please try again shortly.',
  },
});

/**
 * The community post editor, while someone types: it saves, previews and
 * checks the post each time they pause. Counted here instead of in the
 * general limit, so an hour of writing can't lock someone out of the panel.
 */
export const communityEditorLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 240,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: accountOrIp,
  store: createRedisStore('community-editor'),
  message: {
    status: 'fail',
    message: 'Your post is being saved too often. Pause for a moment and it will catch up.',
  },
});

/** Community uploads: each photo is resized on the server. Enough for a batch of 100. */
export const communityUploadLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: accountOrIp,
  store: createRedisStore('community-upload'),
  message: {
    status: 'fail',
    message: 'That’s a lot of uploads at once. Please wait a few minutes and try again.',
  },
});

/**
 * Community link previews: each one opens another website from our server,
 * one at a time and only when staff add a link (PLAN.md D13).
 */
export const communityLinkLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: accountOrIp,
  store: createRedisStore('community-link'),
  message: {
    status: 'fail',
    message: 'Too many link previews in a few minutes. Add the title yourself, or try again soon.',
  },
});

/** Bulk Post files and smart fill: each is read on the server. */
export const communityReadFileLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: accountOrIp,
  store: createRedisStore('community-read-file'),
  message: {
    status: 'fail',
    message: 'Too many files in a few minutes. Please wait a little and try again.',
  },
});

/** Community list and Insights exports. */
export const communityExportLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: accountOrIp,
  store: createRedisStore('community-export'),
  message: {
    status: 'fail',
    message: 'Too many exports in an hour. Please wait a little and try again.',
  },
});

/**
 * The public community feed. Nobody signs in, so each limit is for an
 * address that hundreds of phones on one mobile network may share: high
 * enough for them, low enough to stop a script. The actions also have
 * limits for each browser (community/guard.ts).
 */
const communityPublicLimiter = (name: string, max: number) =>
  rateLimit({
    windowMs: 60 * 1000,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: accountOrIp,
    store: createRedisStore(`community-${name}`),
    skip: (req) => isServerRender(req),
    message: {
      status: 'fail',
      message: 'Too many requests from your network right now. Please try again in a minute.',
    },
  });

/** Every public community route. An open page checks for new posts, counts and views often. */
export const communityPublicRouteLimiter = communityPublicLimiter('all', 3000);
/** Posts and filters, which read the most from the database */
export const communityReadLimiter = communityPublicLimiter('read', 900);
/** Reactions, votes, shares, reports and answers */
export const communityActionLimiter = communityPublicLimiter('action', 180);
/** Show contact (with its own limits for each browser and address, community/guard.ts) */
export const communityContactLimiter = communityPublicLimiter('contact', 90);

/**
 * The resume builder's gallery: each request renders the candidate's
 * resume in all 15 templates, many times a preview's work. The builder asks
 * only when the Template tab is open and the design has paused changing, so
 * 20 a minute is plenty for a person.
 */
export const resumeGalleryLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: accountOrIp,
  store: createRedisStore('resume-gallery'),
  message: {
    status: 'fail',
    message: 'The gallery is refreshing too often. Pause for a moment and it will catch up.',
  },
});
