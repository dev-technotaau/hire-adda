import type { Prisma } from '@prisma/client';
import {
  ExternalJobState,
  IngestTrigger,
  JobSourceCategory,
  JobSourceKind,
  LivenessStatus,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import { redis } from '../../config/redis';
import logger from '../../config/logger';
import { AppError } from '../../middleware/error';
import { runAllowed } from '../engine';
import { ingestHttp } from '../http/client';
import { isHeld } from '../http/held';
import { istDay } from '../ist';
import { linkChecksKey } from '../limits';
import { extractJobPostingNodes } from '../extract/jobposting-jsonld';
import { jobFromPageText } from '../extract/job-page-text';
import { roleStillListed } from '../extract/job-roles-inline';
import { getGlobalSettings } from '../policy/global-settings';
import { resolveSourcePolicy, ttlHorizon } from '../policy/source-policy';
import { ingestDeadLinkRate, livenessChecksTotal } from '../metrics';
import { ingestLivenessQueue } from '../queues';
import { ExternalCloseReason, closeRecord } from '../persist/lifecycle';
import { promoteDuplicate } from '../warehouse/actions';
import { notifyAdmins } from '../notify/admin';
import { connectorFor } from '../connectors/registry';

/** Whether a source's apply links are paid tracking links (aggregators, tracked feeds). */
function tracksClicks(source: {
  category: JobSourceCategory;
  kind: Parameters<typeof connectorFor>[0];
  config: Prisma.JsonValue;
}): boolean {
  if (source.category === JobSourceCategory.AGGREGATOR) return true;
  try {
    return connectorFor(source.kind).capabilities((source.config ?? {}) as Record<string, unknown>)
      .clickUrlIsTracking;
  } catch {
    return false;
  }
}

/**
 * Is the job still open at the employer's end? (master §6.4, §10.4; tasks 1.21, 2.6)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A robots-checked GET of the apply link, following up to three redirects,
 * paced per host. GONE on a 404 or 410, a redirect to the careers home page,
 * a JobPosting that has expired, or wording such as "no longer accepting
 * applications". A job read from its own page's JobPosting (Workday, careers
 * sites: readsPostingPages) is checked on that page instead, and its posting
 * decides: there means open, gone means closed. Two GONE results at
 * least an hour apart close the job (LINK_GONE). Paid tracking links are
 * never checked (they would count as clicks). A daily budget caps the checks.
 * A check the engine holds back (a stop, its proxy) leaves the job as it was:
 * its next check finds it due.
 *
 * The daily dead-link sampler measures each source's rate on jobs clicked in
 * the last week; above 5% for two days it alerts and drops the source's
 * ranking weight to 0.1 until the rate recovers (master §10.4).
 */

const GONE_TEXT =
  /(no longer (accepting|available|open)|position (has been|is) (filled|closed)|job (has )?(expired|closed)|this (job|position|vacancy) (is|has been) (closed|filled|removed)|(job|page|posting) (not found|no longer exists)|applications (are )?closed|we('| a)re no longer hiring for this)/i;

/**
 * Whether a source's jobs are read from the JobPosting on their own page
 * (sourceUrl): Workday sites, and careers sites read page by page (JSON-LD
 * `sites` and `sitemap` modes; a JSON feed has no pages). For these the job's
 * own page decides (13 Nov 2026): its posting still there, and not past its
 * end date, means open, whatever else the page says; no posting left means
 * closed. Wording misleads both ways. Workday and some careers sites leave a
 * closed job's address up empty, or send it to their search page, with
 * nothing to catch (NXP, Novartis, Dassault Systèmes, Infineon), while others
 * carry "no longer available" on every open job's page, in a script, a hidden
 * template or the description (Aon, Principal, OpenText, Cisco: 41 open jobs
 * closed and reopened in 30 days). The connectors read a page the same way
 * (readJobPage: no posting, gone).
 */
export function readsPostingPages(
  source: {
    kind: JobSourceKind;
    config: Prisma.JsonValue;
  },
  board?: { config: Prisma.JsonValue } | null
): boolean {
  if (source.kind === JobSourceKind.WORKDAY_SITEMAP) return true;
  if (source.kind !== JobSourceKind.JSONLD) return false;
  if ((source.config as { mode?: unknown } | null)?.mode === 'feed') return false;
  // A careers-site board read from a whole list (its platform's, its feeds, its
  // site's own data): absence closes, as on any list
  const settings = boardSettings(board);
  const feeds = Array.isArray(settings.feedUrls) && settings.feedUrls.length > 0;
  return !settings.platform && !feeds && !settings.dataSource;
}

/** The settings of a job's careers-site board that its checks heed */
function boardSettings(board?: { config: Prisma.JsonValue } | null): {
  platform?: unknown;
  extraction?: unknown;
  feedUrls?: unknown;
  dataSource?: unknown;
} {
  const config = board?.config;
  return config && typeof config === 'object' && !Array.isArray(config)
    ? (config as {
        platform?: unknown;
        extraction?: unknown;
        feedUrls?: unknown;
        dataSource?: unknown;
      })
    : {};
}

/**
 * Check a record's job: on the page its posting was read from, else at its
 * apply link. A careers-site board set to read page content (`extraction:
 * 'page'`) has its jobs checked by that content when their page has no markup.
 */
function probeLink(
  link: { applyUrl: string; sourceUrl: string },
  source: { kind: JobSourceKind; config: Prisma.JsonValue },
  board?: { config: Prisma.JsonValue } | null
): Promise<{ result: LivenessResult; detail: string }> {
  const postingPage = readsPostingPages(source, board);
  return probeUrl(postingPage ? link.sourceUrl : link.applyUrl, {
    postingRequired: postingPage,
    pageText: postingPage && boardSettings(board).extraction === 'page',
  });
}
const RECHECK_AFTER_MS = 60 * 60_000;

/** Take one check from today's budget. */
async function takeBudget(): Promise<boolean> {
  const settings = await getGlobalSettings();
  const key = linkChecksKey(istDay());
  try {
    const used = await redis.incr(key);
    if (used === 1) await redis.expire(key, 2 * 86_400);
    return used <= settings.livenessBudgetPerDay;
  } catch {
    return true;
  }
}

/** The check taken for wasn't made: the engine held it back. */
async function returnBudget(): Promise<void> {
  await redis.decr(linkChecksKey(istDay())).catch(() => 0);
}

export type LivenessResult = 'LIVE' | 'GONE' | 'UNKNOWN';

/**
 * Check one URL. With `postingRequired`, the URL is the page the job was read
 * from and its posting decides (readsPostingPages): there and not expired,
 * LIVE; gone, GONE. The page's wording isn't read then, unless the job was
 * read from the page's content (`pageText`, extract/job-page-text.ts): that
 * content still describing an open role is LIVE; saying the role closed, or
 * describing none, GONE.
 */
export async function probeUrl(
  url: string,
  opts: { postingRequired?: boolean; pageText?: boolean } = {}
): Promise<{ result: LivenessResult; detail: string }> {
  const original = new URL(url);
  const res = await ingestHttp.request(url, {
    accept: 'text/html,application/xhtml+xml',
    maxBytes: 3 * 1024 * 1024,
    timeoutMs: 45_000,
    maxRedirects: 3,
    retries: 1,
  });
  if (res.outcome === 'http_error' && (res.status === 404 || res.status === 410)) {
    return { result: 'GONE', detail: `HTTP ${res.status}` };
  }
  if (res.outcome !== 'ok') return { result: 'UNKNOWN', detail: res.error ?? res.outcome };
  const final = new URL(res.url);
  const originalDepth = original.pathname.split('/').filter(Boolean).length;
  const finalDepth = final.pathname.split('/').filter(Boolean).length;
  if (originalDepth >= 2 && finalDepth <= 1 && final.toString() !== original.toString()) {
    return { result: 'GONE', detail: `Redirected to ${final.pathname || '/'}` };
  }
  const postings = extractJobPostingNodes(res.body, res.url);
  for (const p of postings) {
    const until = typeof p.validThrough === 'string' ? Date.parse(p.validThrough) : NaN;
    if (Number.isFinite(until) && until < Date.now()) {
      return { result: 'GONE', detail: 'validThrough has passed' };
    }
  }
  if (opts.postingRequired) {
    if (postings.length > 0) {
      return { result: 'LIVE', detail: `HTTP ${res.status}: the job is on its page` };
    }
    if (opts.pageText) {
      // A role its page lists among others (`…/careers#account-executive`)
      const listed = roleStillListed(res.body, url);
      if (listed === true) {
        return { result: 'LIVE', detail: `HTTP ${res.status}: its page still lists the role` };
      }
      if (listed === false) return { result: 'GONE', detail: 'Its page no longer lists the role' };
      const read = jobFromPageText(res.body, url);
      if (read.posting) {
        return { result: 'LIVE', detail: `HTTP ${res.status}: its page still describes the job` };
      }
      if (read.closed) return { result: 'GONE', detail: 'The page says the job is closed' };
    }
    return { result: 'GONE', detail: 'The job page no longer carries the job' };
  }
  if (GONE_TEXT.test(res.body.slice(0, 200_000))) {
    return { result: 'GONE', detail: 'The page says the job is closed' };
  }
  return { result: 'LIVE', detail: `HTTP ${res.status}` };
}

/** Check one record and act on the result. */
export async function checkLink(linkId: string): Promise<LivenessResult | null> {
  const link = await prisma.externalJobLink.findUnique({
    where: { id: linkId },
    include: {
      source: { select: { key: true, category: true, kind: true, config: true } },
      board: { select: { config: true } },
    },
  });
  if (
    !link ||
    (link.state !== ExternalJobState.ACTIVE && link.state !== ExternalJobState.HIDDEN_TEMP)
  ) {
    return null;
  }
  // Paid tracking links are never fetched server-side (L21), whatever the category.
  if (tracksClicks(link.source)) return null;
  if (!(await takeBudget())) return null;
  let outcome: { result: LivenessResult; detail: string };
  try {
    outcome = await probeLink(link, link.source, link.board);
  } catch (err) {
    if (isHeld(err)) {
      await returnBudget();
      // Seen gone once: the check that confirms it is asked again, or the job would stay hidden
      if (link.livenessGoneAt) await queueLivenessCheck(link.id, 'confirm', RECHECK_AFTER_MS);
      return null;
    }
    outcome = { result: 'UNKNOWN', detail: err instanceof Error ? err.message : String(err) };
  }
  livenessChecksTotal.inc({ result: outcome.result });
  const now = new Date();
  if (outcome.result === 'GONE') {
    if (link.livenessGoneAt && now.getTime() - link.livenessGoneAt.getTime() >= RECHECK_AFTER_MS) {
      await prisma.externalJobLink.update({
        where: { id: link.id },
        data: { livenessStatus: LivenessStatus.GONE, lastLivenessAt: now },
      });
      await closeRecord({
        link,
        reason: ExternalCloseReason.LINK_GONE,
        sourceKey: link.source.key,
        note: outcome.detail,
      });
      if (link.clusterId) await promoteDuplicate(link.clusterId).catch(() => null);
    } else {
      await prisma.externalJobLink.update({
        where: { id: link.id },
        data: {
          livenessStatus: LivenessStatus.GONE,
          lastLivenessAt: now,
          livenessGoneAt: link.livenessGoneAt ?? now,
        },
      });
      // Candidates reported it closed and the check agrees: hidden now,
      // closed by the confirming check.
      const { hideIfReportedClosed } = await import('../reports');
      await hideIfReportedClosed(link).catch(() => false);
      await queueLivenessCheck(link.id, 'confirm', RECHECK_AFTER_MS + 5 * 60_000);
    }
  } else {
    const data: Prisma.ExternalJobLinkUpdateInput = {
      livenessStatus: outcome.result === 'LIVE' ? LivenessStatus.LIVE : LivenessStatus.ERROR,
      lastLivenessAt: now,
      ...(outcome.result === 'LIVE' ? { livenessGoneAt: null } : {}),
    };
    // The job's own page still carries it: that is a sighting, whatever the
    // site's list says. A Workday sitemap of its newest 100 jobs stops listing
    // open ones, and 567 Workday jobs closed as unseen in the week to 17 Nov 2026.
    if (outcome.result === 'LIVE' && readsPostingPages(link.source, link.board)) {
      const next = await horizonAfterCheck(link, now);
      if (next && (!link.ttlExpiresAt || next.getTime() > link.ttlExpiresAt.getTime())) {
        data.ttlExpiresAt = next;
      }
    }
    await prisma.externalJobLink.update({ where: { id: link.id }, data });
  }
  return outcome.result;
}

/** The time-to-live a check that found the job on its page gives, under the source's policy. */
async function horizonAfterCheck(
  link: {
    sourceId: string;
    sourcePostedAt: Date | null;
    sourceExpiresAt: Date | null;
    firstSeenAt: Date;
  },
  now: Date
): Promise<Date | null> {
  const source = await prisma.jobSource.findUnique({
    where: { id: link.sourceId },
    include: { route: true },
  });
  if (!source) return null;
  const settings = await getGlobalSettings();
  const policy = resolveSourcePolicy({
    category: source.category,
    routeDefaults: source.route.defaults,
    sourcePolicy: source.policy,
    licence: { legalBasis: source.legalBasis, publicApiFullText: settings.publicApiFullText },
    defaultWeight: settings.ranking.defaultExternalWeight,
  });
  return ttlHorizon({
    postedAt: link.sourcePostedAt,
    firstSeenAt: link.firstSeenAt,
    deadline: link.sourceExpiresAt,
    expiry: policy.expiry,
    now,
  });
}

/** Queue one check (deduplicated per record and hour). */
export async function queueLivenessCheck(
  linkId: string,
  reason: string,
  delayMs = 0
): Promise<void> {
  const slot = Math.floor((Date.now() + delayMs) / 3_600_000);
  await ingestLivenessQueue
    .add('check', { linkId, reason }, { jobId: `live-${linkId}-${slot}`, delay: delayMs })
    .catch(() => {});
}

/** A check staff ask for. Refused, with why, while no link can be checked. */
export async function queueStaffCheck(linkId: string): Promise<void> {
  const allowed = await runAllowed(IngestTrigger.SCHEDULE, false);
  if (!allowed.ok) {
    throw new AppError(
      `Links can't be checked now: ${allowed.reason ?? 'the engine is held back'}`,
      409,
      'CHECKS_HELD'
    );
  }
  await queueLivenessCheck(linkId, 'admin');
}

/**
 * Queue the checks a source is due (master §6.4): jobs clicked in the last
 * 7 days not checked for a day, and jobs over 30 days old not checked for
 * `everyHours`.
 */
export async function queueLivenessChecks(args: {
  sourceId: string;
  everyHours: number;
}): Promise<number> {
  const now = Date.now();
  const clicked = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT l."id" FROM "ExternalJobLink" l
    WHERE l."sourceId" = ${args.sourceId}
      AND l."state" = 'ACTIVE'
      AND (l."lastLivenessAt" IS NULL OR l."lastLivenessAt" < ${new Date(now - 24 * 3_600_000)})
      AND EXISTS (
        SELECT 1 FROM "JobOutboundClick" c
        WHERE c."jobPostId" = l."jobPostId" AND c."createdAt" > ${new Date(now - 7 * 86_400_000)}
      )
    LIMIT 2000`;
  const old = await prisma.externalJobLink.findMany({
    where: {
      sourceId: args.sourceId,
      state: ExternalJobState.ACTIVE,
      firstSeenAt: { lt: new Date(now - 30 * 86_400_000) },
      OR: [
        { lastLivenessAt: null },
        { lastLivenessAt: { lt: new Date(now - args.everyHours * 3_600_000) } },
      ],
    },
    select: { id: true },
    take: 2000,
  });
  const ids = [...new Set([...clicked.map((r) => r.id), ...old.map((r) => r.id)])];
  for (const id of ids) await queueLivenessCheck(id, 'scheduled');
  return ids.length;
}

/**
 * The daily dead-link sample (task 1.21): up to 200 live jobs per source,
 * clicked in the last week, checked directly; the rate is recorded on the
 * source's daily stats and reported as a metric. `keepGoing` is asked before
 * each page (the engine switch, 23 Nov 2026): a stop ends the sample there,
 * and the source it cut short isn't recorded.
 */
export async function sampleDeadLinks(
  opts: { keepGoing?: () => Promise<boolean> } = {}
): Promise<Array<{ source: string; sampled: number; dead: number }>> {
  const day = new Date(istDay());
  const sources = await prisma.jobSource.findMany({
    where: { status: 'ACTIVE', category: { not: JobSourceCategory.AGGREGATOR } },
    select: {
      id: true,
      key: true,
      displayName: true,
      policy: true,
      config: true,
      category: true,
      kind: true,
    },
  });
  const out: Array<{ source: string; sampled: number; dead: number }> = [];
  for (const source of sources) {
    // A tracked feed's links are paid clicks: never sampled.
    if (tracksClicks(source)) continue;
    const sample = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT l."id" FROM "ExternalJobLink" l
      WHERE l."sourceId" = ${source.id} AND l."state" = 'ACTIVE'
        AND EXISTS (
          SELECT 1 FROM "JobOutboundClick" c
          WHERE c."jobPostId" = l."jobPostId" AND c."createdAt" > now() - interval '7 days'
        )
      ORDER BY random()
      LIMIT 200`;
    let dead = 0;
    let sampled = 0;
    let stopped = false;
    for (const { id } of sample) {
      if (opts.keepGoing && !(await opts.keepGoing())) {
        stopped = true;
        break;
      }
      const link = await prisma.externalJobLink.findUnique({
        where: { id },
        select: { applyUrl: true, sourceUrl: true },
      });
      if (!link) continue;
      // Checked as the liveness check does, so the rate counts the same jobs dead
      const { result } = await probeLink(link, source).catch((err: unknown) => {
        if (isHeld(err)) stopped = true;
        return { result: 'UNKNOWN' as LivenessResult };
      });
      if (stopped) break;
      if (result === 'UNKNOWN') continue;
      sampled++;
      if (result === 'GONE') {
        dead++;
        await queueLivenessCheck(id, 'sample');
      }
    }
    if (stopped) {
      // A part of a sample would skew the source's rate for the day
      logger.info(`Dead-link sample stopped at ${source.key}: the engine is held back`);
      break;
    }
    if (sampled === 0) continue;
    await prisma.jobSourceDailyStat.upsert({
      where: { sourceId_day: { sourceId: source.id, day } },
      create: { sourceId: source.id, day, deadLinkSamples: sampled, deadLinkHits: dead },
      update: { deadLinkSamples: sampled, deadLinkHits: dead },
    });
    ingestDeadLinkRate.set({ source: source.key }, dead / sampled);
    out.push({ source: source.key, sampled, dead });
    await applyDeadLinkPenalty(source, day);
  }
  return out;
}

/** Above 5% for two days: alert and weight 0.1; restored below 3% for two days. */
async function applyDeadLinkPenalty(
  source: {
    id: string;
    key: string;
    displayName: string;
    policy: Prisma.JsonValue;
    config: Prisma.JsonValue;
  },
  day: Date
): Promise<void> {
  const recent = await prisma.jobSourceDailyStat.findMany({
    where: { sourceId: source.id, day: { lte: day }, deadLinkSamples: { gt: 0 } },
    orderBy: { day: 'desc' },
    take: 2,
  });
  if (recent.length < 2) return;
  const rates = recent.map((r) => r.deadLinkHits / r.deadLinkSamples);
  const config = (source.config ?? {}) as Record<string, unknown>;
  const policy = (source.policy ?? {}) as Record<string, unknown>;
  const penalty = config.deadLinkPenalty as
    | { since: string; previousWeight: number | null }
    | undefined;
  if (!penalty && rates.every((r) => r > 0.05)) {
    const ranking = (policy.ranking ?? {}) as Record<string, unknown>;
    await prisma.jobSource.update({
      where: { id: source.id },
      data: {
        policy: { ...policy, ranking: { ...ranking, weight: 0.1 } } as Prisma.InputJsonValue,
        config: {
          ...config,
          deadLinkPenalty: {
            since: day.toISOString(),
            previousWeight: typeof ranking.weight === 'number' ? ranking.weight : null,
          },
        } as Prisma.InputJsonValue,
      },
    });
    await notifyAdmins({
      kind: 'SOURCE_HEALTH',
      title: `${source.displayName}: dead links above 5% for two days`,
      message: `Sampled dead-link rate ${(rates[0] * 100).toFixed(1)}%. Its ranking weight is down to 0.1 and its jobs won't be promoted to search engines until the rate recovers.`,
      link: `/super-admin/external-jobs/sources/${source.id}`,
      metadata: { sourceId: source.id },
    });
    logger.warn(`Dead-link penalty on ${source.key}`);
  } else if (penalty && rates.every((r) => r < 0.03)) {
    const ranking = { ...((policy.ranking ?? {}) as Record<string, unknown>) };
    if (penalty.previousWeight === null) delete ranking.weight;
    else ranking.weight = penalty.previousWeight;
    const { deadLinkPenalty: _removed, ...rest } = config;
    await prisma.jobSource.update({
      where: { id: source.id },
      data: {
        policy: { ...policy, ranking } as Prisma.InputJsonValue,
        config: rest as Prisma.InputJsonValue,
      },
    });
  }
}
