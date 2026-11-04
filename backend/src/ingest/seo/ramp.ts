import crypto from 'crypto';
import {
  CompanyClaimStatus,
  ExternalJobState,
  JobSeoMode,
  JobSourceCategory,
  JobSourceStatus,
  JobStatus,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import { redis } from '../../config/redis';
import { env } from '../../config/env';
import logger from '../../config/logger';
import {
  INDEXNOW_SHARED_ENDPOINT,
  companyUrl,
  jobUrl,
  pingIndexNow,
} from '../../services/indexnow.service';
import { getGlobalSettings, type GlobalSettings } from '../policy/global-settings';
import type { SourcePolicy } from '../policy/source-policy';
import { admissionSeoMode, indexableSeoMode, type IndexGateInput } from '../pipeline/moderate';
import { normalisedOf } from '../warehouse/actions';
import { loadSource, policiesFor } from '../runner/context';

/**
 * Indexing external jobs, and the SEO ramp (free-routes §3.8, task 2.9)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Employers are listed until they opt out (owner decision, 23 Oct 2026). An
 * external job that passes the quality gate is indexed when it is published,
 * like an employer's own, within each source's and the global daily quota
 * of new indexable pages, while indexing is on (Settings → SEO), Search
 * Console is healthy and the sampled dead-link rate, once there are enough
 * samples, is under 3%. Once a day the ramp promotes the jobs that waited
 * for a place. New and removed URLs go to IndexNow in batches; job pages
 * with JobPosting markup also go to Google's Indexing API, within its daily
 * quota (jobs posted here too: seo/google-native.ts). Unclaimed company pages
 * are indexed from the start and leave search engines when the employer opts
 * out.
 */

const INDEXNOW_QUEUE = 'ingest:seo:indexnow';
const GOOGLE_QUEUE = 'ingest:seo:google';
const INDEXABLE: JobSeoMode[] = [JobSeoMode.INDEX_MARKUP, JobSeoMode.INDEX_NO_MARKUP];
const DEAD_LINK_CEILING = 0.03;
const MIN_DEAD_LINK_SAMPLES = 100;
const HEALTH_TTL_MS = 5 * 60_000;

function istDay(): string {
  return new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
}

const promotedKey = (sourceId?: string) =>
  sourceId ? `ingest:seo:promoted:${istDay()}:${sourceId}` : `ingest:seo:promoted:${istDay()}`;

/** Queue URLs for the next IndexNow batch (an add, a change or a removal). */
export async function queueIndexNow(urls: Array<string | null | undefined>): Promise<void> {
  const list = urls.filter((u): u is string => Boolean(u));
  if (list.length) await redis.sadd(INDEXNOW_QUEUE, ...list).catch(() => 0);
}

/**
 * The service account the Indexing API is called as: its own when one is set,
 * else the Firebase one (the same Google project; BigQuery and Document AI use
 * it too). Either must be an owner of the site in Search Console, and the
 * Indexing API on in its project.
 */
export function indexingAccount(): string | undefined {
  return env.INGEST_INDEXING_SERVICE_ACCOUNT || env.FIREBASE_SERVICE_ACCOUNT || undefined;
}

/** The account's address, for a log line that says whom to make an owner. */
function indexingAccountEmail(): string {
  try {
    return (JSON.parse(indexingAccount() ?? '{}') as { client_email?: string }).client_email ?? '?';
  } catch {
    return '?';
  }
}

/** Queue a Google Indexing API notification for a job page. */
export async function queueGoogleIndexing(
  url: string | null,
  type: 'URL_UPDATED' | 'URL_DELETED'
): Promise<void> {
  if (!url || !indexingAccount()) return;
  await redis.sadd(GOOGLE_QUEUE, `${type}|${url}`).catch(() => 0);
}

/** A closed or purged external job: tell search engines if it was indexable. */
export async function afterJobRemoved(jobPostId: string): Promise<void> {
  const job = await prisma.jobPost.findUnique({
    where: { id: jobPostId },
    select: { slug: true, seoMode: true },
  });
  if (!job || !INDEXABLE.includes(job.seoMode)) return;
  await queueIndexNow([jobUrl(job.slug)]);
  if (job.seoMode === JobSeoMode.INDEX_MARKUP) {
    await queueGoogleIndexing(jobUrl(job.slug), 'URL_DELETED');
  }
}

/** Send the queued IndexNow batch (every 10 minutes). */
export async function flushIndexNow(): Promise<number> {
  const urls = ((await redis.spop(INDEXNOW_QUEUE, 10_000).catch(() => [])) ?? []) as string[];
  // One endpoint: IndexNow shares each submission with every engine (master §8 row 38).
  if (urls.length) await pingIndexNow(urls, { endpoints: [INDEXNOW_SHARED_ENDPOINT] });
  return urls.length;
}

// ── Google Indexing API (job pages only) ───────────────────────────────

let token: { value: string; expiresAt: number } | null = null;

async function accessToken(): Promise<string | null> {
  if (token && token.expiresAt > Date.now() + 60_000) return token.value;
  const account = indexingAccount();
  if (!account) return null;
  const sa = JSON.parse(account) as {
    client_email: string;
    private_key: string;
  };
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/indexing',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  })}`;
  const signature = crypto
    .createSign('RSA-SHA256')
    .update(unsigned)
    .sign(sa.private_key, 'base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${signature}`,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    const reason = reasonFrom(await res.text().catch(() => ''));
    throw new Error(`Google token request failed (${res.status}: ${reason})`);
  }
  const body = (await res.json()) as { access_token: string; expires_in: number };
  token = { value: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 };
  return token.value;
}

/** What one hourly send did: its log line and the scheduler job's result. */
export interface GoogleIndexingRun {
  /** Notices Google accepted */
  sent: number;
  /** Notices Google refused for good (a 4xx other than 401, 403 and 429): dropped */
  rejected: number;
  /** Notices still queued, for the next hour */
  left: number;
}

/** Google's reason for an answer, from its error body, else the body itself. */
function reasonFrom(text: string): string {
  try {
    const body = JSON.parse(text) as {
      error?: string | { message?: string };
      error_description?: string;
    };
    if (typeof body.error === 'object' && body.error?.message) return body.error.message;
    if (typeof body.error === 'string') {
      return body.error_description ? `${body.error}: ${body.error_description}` : body.error;
    }
  } catch {
    /* not JSON: the text itself */
  }
  return text.replace(/\s+/g, ' ').trim().slice(0, 300) || 'no reason given';
}

/** Accepted notices named in one run's log line, at most. */
const LOGGED_NOTICES = 20;

/**
 * Send queued Indexing API notifications within today's quota (hourly), and
 * log what happened every hour, sent or not. Only a notice Google accepts
 * counts as sent. One it refuses for good (a malformed address) is dropped
 * and logged with Google's reason. When Google can't take more (429), fails
 * (5xx), refuses the account (401, 403) or can't be reached, that notice
 * and the rest stay queued for the next hour. Today's quota counts every
 * notice Google answered.
 */
export async function flushGoogleIndexing(): Promise<GoogleIndexingRun> {
  if (!indexingAccount() || env.NODE_ENV !== 'production') {
    return { sent: 0, rejected: 0, left: 0 };
  }
  const queued = () => redis.scard(GOOGLE_QUEUE).catch(() => 0);
  const quotaKey = `ingest:seo:google-quota:${istDay()}`;
  const used = Number((await redis.get(quotaKey).catch(() => '0')) ?? 0);
  const room = Math.max(0, env.INGEST_INDEXING_DAILY_QUOTA - used);
  if (room === 0) {
    const left = await queued();
    logger.info(
      `Google Indexing API: today's ${env.INGEST_INDEXING_DAILY_QUOTA} notices are used; ${left} waiting`,
      { sent: 0, rejected: 0, left }
    );
    return { sent: 0, rejected: 0, left };
  }
  const items = ((await redis.spop(GOOGLE_QUEUE, room).catch(() => [])) ?? []) as string[];
  // Whatever was taken off the queue and not answered goes back on it: nothing is lost.
  const keep = async (rest: string[]) => {
    if (rest.length) await redis.sadd(GOOGLE_QUEUE, ...rest).catch(() => 0);
  };
  const accepted: string[] = [];
  const rejected: string[] = [];
  /** Why the run stopped before the end of its batch */
  let stopped: string | null = null;
  /** Notices answered so far: the next one to send */
  let done = 0;
  try {
    // Nothing to send: no token asked for either.
    const bearer = items.length > 0 ? await accessToken() : null;
    if (items.length > 0 && !bearer) {
      await keep(items);
      stopped = 'no service account';
    }
    for (; bearer && done < items.length; done++) {
      const [type, url] = items[done].split('|');
      const res = await fetch('https://indexing.googleapis.com/v3/urlNotifications:publish', {
        method: 'POST',
        headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, type }),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) {
        accepted.push(`${type} ${url}`);
        continue;
      }
      const reason = reasonFrom(await res.text().catch(() => ''));
      if (res.status === 429 || res.status >= 500) {
        // Google's own limit, or Google failing: this one and the rest wait for the next hour.
        await keep(items.slice(done));
        stopped = `Google answered ${res.status}: ${reason}`;
        break;
      }
      if (res.status === 401 || res.status === 403) {
        // Not allowed yet: the rest wait until it is.
        await keep(items.slice(done));
        logger.error(
          `Google Indexing API refused (${res.status}: ${reason}): make ${indexingAccountEmail()} an owner of the site in Search Console, and turn the Indexing API on in its Google Cloud project`
        );
        stopped = `refused (${res.status})`;
        break;
      }
      // Wrong for good (a malformed address, say): dropped, and said why.
      rejected.push(`${type} ${url} (${res.status}: ${reason})`);
    }
  } catch (err) {
    await keep(items.slice(done));
    stopped = `failed: ${err instanceof Error ? err.message : String(err)}`;
  }
  const answered = accepted.length + rejected.length;
  if (answered) {
    await redis.incrby(quotaKey, answered).catch(() => 0);
    await redis.expire(quotaKey, 2 * 86_400).catch(() => 0);
  }
  const run: GoogleIndexingRun = {
    sent: accepted.length,
    rejected: rejected.length,
    left: await queued(),
  };
  const details = {
    ...run,
    ...(accepted.length > 0 ? { accepted: accepted.slice(0, LOGGED_NOTICES) } : {}),
    ...(rejected.length > 0 ? { rejected } : {}),
    ...(stopped ? { stopped } : {}),
  };
  const line = `Google Indexing API: ${run.sent} sent, ${run.rejected} rejected, ${run.left} waiting`;
  if (rejected.length > 0 || stopped) logger.warn(line, details);
  else logger.info(line, details);
  return run;
}

// ── Indexing at publish ────────────────────────────────────────────────

/** Two weeks of the sampled dead-link rate across the sources. */
async function deadLinkRate(): Promise<{ rate: number | null; samples: number }> {
  const since = new Date(Date.now() - 14 * 86_400_000);
  const agg = await prisma.jobSourceDailyStat.aggregate({
    where: { day: { gte: since } },
    _sum: { deadLinkSamples: true, deadLinkHits: true },
  });
  const samples = agg._sum.deadLinkSamples ?? 0;
  return { rate: samples > 0 ? (agg._sum.deadLinkHits ?? 0) / samples : null, samples };
}

let deadLinkCheck: { at: number; blocked: string | null } | null = null;

/**
 * Whether new external pages may go to search engines now: indexing is on,
 * Search Console is healthy, and the sampled dead-link rate is under 3%
 * once there are enough samples to tell (that check is cached for 5 minutes).
 */
export async function indexingOpen(
  settings: GlobalSettings
): Promise<{ open: boolean; reason?: string }> {
  if (!settings.seo.rampEnabled) return { open: false, reason: 'indexing is off' };
  if (!settings.seo.searchConsoleHealthy) {
    return { open: false, reason: 'Search Console not healthy' };
  }
  if (!deadLinkCheck || Date.now() - deadLinkCheck.at > HEALTH_TTL_MS) {
    const dead = await deadLinkRate();
    const high =
      dead.samples >= MIN_DEAD_LINK_SAMPLES && dead.rate !== null && dead.rate >= DEAD_LINK_CEILING;
    deadLinkCheck = {
      at: Date.now(),
      blocked: high
        ? `dead-link rate ${((dead.rate ?? 0) * 100).toFixed(1)}% over ${dead.samples} samples`
        : null,
    };
  }
  return deadLinkCheck.blocked ? { open: false, reason: deadLinkCheck.blocked } : { open: true };
}

/** One of today's places for a new indexable page, within the source's and the global quota. */
async function takeIndexablePlace(
  sourceId: string,
  perSource: number,
  global: number
): Promise<boolean> {
  const globalKey = promotedKey();
  const sourceKey = promotedKey(sourceId);
  try {
    const [g, s] = await Promise.all([redis.incr(globalKey), redis.incr(sourceKey)]);
    await Promise.all([redis.expire(globalKey, 2 * 86_400), redis.expire(sourceKey, 2 * 86_400)]);
    if (g <= global && s <= perSource) return true;
    await Promise.all([redis.decr(globalKey), redis.decr(sourceKey)]);
    return false;
  } catch {
    // Without Redis the quotas can't be kept: the job waits for the daily promotion.
    return false;
  }
}

/**
 * The SEO mode a job is published with: `admissionSeoMode`, while indexing
 * is open and within today's quotas. A job without a place starts NOINDEX
 * and the daily promotion picks it up.
 */
export async function admitSeoMode(args: {
  policy: SourcePolicy;
  sourceId: string;
  settings: GlobalSettings;
  job: IndexGateInput;
  official?: boolean;
}): Promise<JobSeoMode> {
  const mode = admissionSeoMode(args.policy, args.job, { official: args.official });
  if (!INDEXABLE.includes(mode)) return mode;
  if (!(await indexingOpen(args.settings)).open) return JobSeoMode.NOINDEX;
  const placed = await takeIndexablePlace(
    args.sourceId,
    args.policy.seo.maxNewIndexablePerDay,
    args.settings.seo.maxNewIndexablePerDayGlobal
  );
  return placed ? mode : JobSeoMode.NOINDEX;
}

/**
 * A job page that just became indexable: IndexNow where the source's policy
 * says so (removals always go, afterJobRemoved), and Google's Indexing API
 * for a page with JobPosting markup.
 */
export async function announceIndexable(
  slug: string | null | undefined,
  mode: JobSeoMode,
  indexNow: boolean
): Promise<void> {
  if (!INDEXABLE.includes(mode)) return;
  if (indexNow) await queueIndexNow([jobUrl(slug)]);
  if (mode === JobSeoMode.INDEX_MARKUP) await queueGoogleIndexing(jobUrl(slug), 'URL_UPDATED');
}

/**
 * A live job whose policy now allows more (the employer consented): its SEO
 * mode moves up to what the quality gate allows, never down. A job outside
 * search engines takes one of today's places; a page gaining its markup
 * doesn't need one.
 */
export async function reconsiderSeoMode(args: {
  jobPostId: string;
  policy: SourcePolicy;
  sourceId: string;
  settings: GlobalSettings;
  job: IndexGateInput;
  official?: boolean;
}): Promise<JobSeoMode | null> {
  const post = await prisma.jobPost.findUnique({
    where: { id: args.jobPostId },
    select: { slug: true, seoMode: true },
  });
  if (!post) return null;
  const target = indexableSeoMode(args.policy, args.job, { official: args.official });
  if (!INDEXABLE.includes(target) || target === post.seoMode) return null;
  let mode: JobSeoMode;
  if (post.seoMode === JobSeoMode.INDEX_NO_MARKUP && target === JobSeoMode.INDEX_MARKUP) {
    mode = target;
  } else if (post.seoMode === JobSeoMode.NOINDEX) {
    mode = await admitSeoMode(args);
    if (!INDEXABLE.includes(mode)) return null;
  } else {
    return null;
  }
  await prisma.jobPost.update({ where: { id: args.jobPostId }, data: { seoMode: mode } });
  await announceIndexable(post.slug, mode, args.policy.fanout.indexNow);
  return mode;
}

// ── The daily promotion ────────────────────────────────────────────────

export async function promoteIndexable(): Promise<{
  promoted: number;
  skipped?: string;
  companies: number;
}> {
  const settings = await getGlobalSettings({ fresh: true });
  // Company pages don't wait on job indexing: they are listed like any company's.
  const companies = await updateCompanyIndexability();
  const gate = await indexingOpen(settings);
  if (!gate.open) return { promoted: 0, skipped: gate.reason, companies };
  const dayKey = promotedKey();
  let globalLeft =
    settings.seo.maxNewIndexablePerDayGlobal -
    Number((await redis.get(dayKey).catch(() => '0')) ?? 0);
  let promoted = 0;
  const sources = await prisma.jobSource.findMany({
    where: { status: JobSourceStatus.ACTIVE },
    select: { id: true },
  });
  for (const { id } of sources) {
    if (globalLeft <= 0) break;
    const source = await loadSource(id);
    if (!source) continue;
    // Per board: consent on a board lifts the public-API restrictions.
    const groups = await prisma.externalJobLink.groupBy({
      by: ['boardId'],
      where: {
        sourceId: id,
        state: ExternalJobState.ACTIVE,
        jobPost: { seoMode: JobSeoMode.NOINDEX, status: JobStatus.OPEN },
      },
      _count: { _all: true },
    });
    const sourceKey = promotedKey(id);
    let sourceLeft = Infinity;
    let sourcePromoted = 0;
    for (const group of groups) {
      if (globalLeft <= 0) break;
      const board = group.boardId
        ? await prisma.jobSourceBoard.findUnique({
            where: { id: group.boardId },
            select: { legalBasis: true },
          })
        : null;
      const { policy } = await policiesFor(source, board, settings);
      if (!INDEXABLE.includes(policy.seo.mode)) continue;
      if (sourceLeft === Infinity) {
        sourceLeft =
          policy.seo.maxNewIndexablePerDay -
          Number((await redis.get(sourceKey).catch(() => '0')) ?? 0);
      }
      if (sourceLeft <= 0) break;
      const candidates = await prisma.externalJobLink.findMany({
        where: {
          sourceId: id,
          boardId: group.boardId,
          state: ExternalJobState.ACTIVE,
          jobPost: { seoMode: JobSeoMode.NOINDEX, status: JobStatus.OPEN },
        },
        orderBy: [{ qualityScore: 'desc' }, { sourcePostedAt: { sort: 'desc', nulls: 'last' } }],
        take: Math.min(sourceLeft, globalLeft, 2000),
        select: {
          id: true,
          jobPostId: true,
          normalised: true,
          flags: true,
          companyId: true,
          qualityScore: true,
          scamScore: true,
          jobPost: { select: { slug: true } },
        },
      });
      for (const c of candidates) {
        const job = normalisedOf(c);
        if (!job || !c.jobPostId) continue;
        const mode = indexableSeoMode(
          policy,
          {
            descriptionText: job.descriptionText,
            flags: c.flags,
            companyResolved: Boolean(c.companyId),
            qualityScore: c.qualityScore,
            scamScore: c.scamScore,
          },
          // A live government notice is always on an allow-listed official domain.
          { official: source.category === JobSourceCategory.GOVERNMENT }
        );
        if (!INDEXABLE.includes(mode)) continue;
        await prisma.jobPost.update({ where: { id: c.jobPostId }, data: { seoMode: mode } });
        await announceIndexable(c.jobPost?.slug, mode, policy.fanout.indexNow);
        promoted++;
        sourcePromoted++;
        sourceLeft--;
        globalLeft--;
        if (sourceLeft <= 0 || globalLeft <= 0) break;
      }
    }
    if (sourcePromoted) {
      await redis.incrby(sourceKey, sourcePromoted).catch(() => 0);
      await redis.expire(sourceKey, 2 * 86_400).catch(() => 0);
    }
  }
  if (promoted) {
    await redis.incrby(dayKey, promoted).catch(() => 0);
    await redis.expire(dayKey, 2 * 86_400).catch(() => 0);
  }
  logger.info(
    `SEO ramp: ${promoted} external job(s) promoted; ${companies} company page(s) indexed`
  );
  return { promoted, companies };
}

/**
 * Unclaimed company pages are indexed from the start (createUnclaimedCompany)
 * and leave search engines when the employer opts out (the profile is
 * hidden). This indexes any shown profile that isn't yet: one created before
 * the opt-out model, or one a super-admin showed again.
 */
async function updateCompanyIndexability(): Promise<number> {
  const rows = await prisma.companyProfile.findMany({
    where: {
      claimStatus: CompanyClaimStatus.UNCLAIMED,
      seoIndexable: false,
      publicSearchable: true,
      mergedIntoId: null,
    },
    select: { id: true, slug: true },
    take: 5000,
  });
  if (!rows.length) return 0;
  await prisma.companyProfile.updateMany({
    where: { id: { in: rows.map((r) => r.id) } },
    data: { seoIndexable: true },
  });
  await queueIndexNow(rows.map((r) => companyUrl(r.slug)));
  return rows.length;
}
