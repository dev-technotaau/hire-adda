import {
  ExternalJobAction,
  ExternalJobChangeType,
  ExternalJobState,
  JobStatus,
  Prisma,
  type ExternalJobLink,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { buildJobSlug, shortId } from '../../lib/slugs';
import { isUniqueViolation } from '../../utils/prisma-errors';
import type { NormalisedJob } from '../types';
import type { FieldPolicy } from '../policy/field-policy';
import { ingestListLag, ingestRemoveLag } from '../metrics';
import {
  NOTABLE_KINDS,
  applyEdits,
  changeKinds,
  contentFor,
  diffContent,
  jobCreateData,
  parseOverrides,
  stableShortId,
  type FieldDiff,
} from './job-data';

/**
 * The persist path for external jobs (free-routes §3.6, master §6.7)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Writes JobPost and ExternalJobLink directly — never through
 * jobService.createJob — so external jobs trigger none of a native posting's
 * side effects: no JOB_POSTED event, no per-job matching or WhatsApp, no
 * employer emails, no credits, no GA4 event, no Cloud Talent. Search follows
 * by itself: every JobPost write leaves a database note the live search sync
 * applies within seconds. Every change to a live job is an IngestChangeEvent,
 * which drives the change feed and the super-admin's notifications.
 */

/** Close reasons recorded on JobPost.closedReason for external jobs (master §7.3). */
export const ExternalCloseReason = {
  SOURCE_CLOSED: 'SOURCE_CLOSED',
  LINK_GONE: 'LINK_GONE',
  REPORTED_CLOSED: 'REPORTED_CLOSED',
  DEADLINE: 'DEADLINE',
  MAX_AGE: 'MAX_AGE',
  TTL: 'TTL',
  DUPLICATE: 'DUPLICATE',
  ADMIN_HIDDEN: 'ADMIN_HIDDEN',
  BLOCKLISTED: 'BLOCKLISTED',
  NATIVE_EMPLOYER: 'NATIVE_EMPLOYER',
  OPTED_OUT: 'OPTED_OUT',
  PURGED: 'PURGED',
  CAP_REDUCED: 'CAP_REDUCED',
  SOURCE_REMOVED: 'SOURCE_REMOVED',
} as const;
export type ExternalCloseReason = (typeof ExternalCloseReason)[keyof typeof ExternalCloseReason];

/** Soft-hide reasons (JobStatus PAUSED, master §6.4). */
export const SoftHideReason = {
  /**
   * The source went silent. No longer applied (18 Nov 2026): a source we
   * can't read leaves its jobs up. Records hidden for it before come back
   * (reconcile/silent-sources.ts).
   */
  STALE_SOURCE: 'STALE_SOURCE',
  SOURCE_PAUSED: 'SOURCE_PAUSED',
  SOURCE_HIDDEN: 'SOURCE_HIDDEN',
  GLOBAL_HIDE: 'GLOBAL_HIDE',
  REPORTED: 'REPORTED',
} as const;
export type SoftHideReason = (typeof SoftHideReason)[keyof typeof SoftHideReason];

/** Closures that are the engine's own and may be undone when the job comes back. */
const REOPENABLE_REASONS = new Set<string>([
  ExternalCloseReason.SOURCE_CLOSED,
  ExternalCloseReason.TTL,
  ExternalCloseReason.LINK_GONE,
  ExternalCloseReason.DUPLICATE,
]);

/** How long after closing a job may still come back. */
const REOPEN_WITHIN_MS = 30 * 86_400_000;

/** What a fresh sighting of a closed job says about the rules it was closed under. */
export interface ReopenSighting {
  /** The time-to-live the sighting gives (the earliest of posted + hard maximum, now + TTL, deadline + a day) */
  ttlExpiresAt: Date;
  /** The deadline the sighting carries, or null when it carries none */
  sourceExpiresAt: Date | null;
}

/**
 * Whether a closed record comes back when its job is seen again: the engine's
 * own closures for 30 days, and, given the sighting, closures by a rule the job
 * no longer meets. Its age, when the hard maximum was raised: on 17 Nov 2026
 * "Admit jobs posted within 240 days" over a 120-day maximum published 1,630
 * jobs and closed them within the hour. Its deadline, when the employer moved
 * it later or took it off: closed on the old date, such jobs stayed closed
 * though still listed (51 seen again with a later one).
 */
export function isReopenable(
  link: Pick<ExternalJobLink, 'state' | 'closedReason' | 'closedAt'>,
  sighting?: ReopenSighting
): boolean {
  if (link.state !== ExternalJobState.CLOSED) return false;
  if (!link.closedReason || !link.closedAt) return false;
  const now = Date.now();
  if (now - link.closedAt.getTime() > REOPEN_WITHIN_MS) return false;
  if (REOPENABLE_REASONS.has(link.closedReason)) return true;
  if (!sighting || sighting.ttlExpiresAt.getTime() <= now) return false;
  if (link.closedReason === ExternalCloseReason.MAX_AGE) return true;
  if (link.closedReason === ExternalCloseReason.DEADLINE) {
    return sighting.sourceExpiresAt === null || sighting.sourceExpiresAt.getTime() > now;
  }
  return false;
}

type Tx = Prisma.TransactionClient;

/** Add a version row and bump the record's version counter. */
export async function addVersion(
  tx: Tx,
  link: { id: string; version: number },
  args: {
    changeType: ExternalJobChangeType;
    action: ExternalJobAction;
    runId?: string | null;
    diff?: unknown;
    contentHash?: string | null;
    actorId?: string | null;
    note?: string | null;
  }
): Promise<number> {
  const version = link.version + 1;
  await tx.externalJobLinkVersion.create({
    data: {
      linkId: link.id,
      version,
      runId: args.runId ?? null,
      changeType: args.changeType,
      action: args.action,
      diff: (args.diff ?? undefined) as Prisma.InputJsonValue | undefined,
      contentHash: args.contentHash ?? null,
      actorId: args.actorId ?? null,
      note: args.note ?? null,
    },
  });
  await tx.externalJobLink.update({ where: { id: link.id }, data: { version } });
  return version;
}

/** Record an applied change on a live job in the change feed. */
export async function recordChange(
  tx: Tx,
  args: {
    jobPostId: string;
    linkId: string;
    sourceId: string;
    runId?: string | null;
    kinds: string[];
    changes: FieldDiff | Record<string, unknown>;
  }
): Promise<void> {
  if (args.kinds.length === 0) return;
  await tx.ingestChangeEvent.create({
    data: {
      jobPostId: args.jobPostId,
      linkId: args.linkId,
      sourceId: args.sourceId,
      runId: args.runId ?? null,
      kinds: args.kinds,
      changes: args.changes as Prisma.InputJsonValue,
      notable: args.kinds.some((k) => NOTABLE_KINDS.has(k)),
    },
  });
}

/**
 * Publish a warehouse record: create its JobPost (a stable slug) and mark the
 * record ACTIVE, in one transaction. An indexable page is announced to
 * search engines (IndexNow where `indexNow`, Google's Indexing API with markup).
 */
export async function publishRecord(args: {
  link: ExternalJobLink;
  job: NormalisedJob;
  companyId: string;
  sourceKey: string;
  fields: FieldPolicy;
  seoMode: Prisma.JobPostUncheckedCreateInput['seoMode'];
  /** The source policy's `fanout.indexNow` */
  indexNow?: boolean;
  runId?: string | null;
  actorId?: string | null;
}): Promise<string> {
  const now = new Date();
  const overrides = parseOverrides(args.link.overrides);
  const fields = { ...args.fields, ...(overrides.fields ?? {}) } as FieldPolicy;
  const content = applyEdits(contentFor(args.job, fields), overrides);
  const stable = stableShortId(args.sourceKey, args.job.externalId);
  // The city the job shows when it isn't the source's: one its title named
  // where the source said only "India" or a state, or a person's edit.
  const shownCity =
    content.location !== args.job.location ? content.location.split(',')[0].trim() || null : null;

  for (let attempt = 0; attempt < 3; attempt++) {
    const slug = buildJobSlug({
      title: content.title,
      companyName: args.job.companyName,
      city: args.job.city ?? shownCity ?? args.job.region ?? args.job.location,
      // A collision on the stable suffix falls back to a random one.
      shortIdOverride: attempt === 0 ? stable : shortId(),
    });
    try {
      const postId = await prisma.$transaction(async (tx) => {
        const post = await tx.jobPost.create({
          data: jobCreateData({
            content,
            companyId: args.companyId,
            sourceId: args.link.sourceId,
            slug,
            seoMode: args.seoMode ?? 'NOINDEX',
            now,
          }),
          select: { id: true },
        });
        const updated = await tx.externalJobLink.update({
          where: { id: args.link.id },
          data: {
            state: ExternalJobState.ACTIVE,
            jobPostId: post.id,
            companyId: args.companyId,
            publishedAt: args.link.publishedAt ?? now,
            publishedBy: args.actorId ?? null,
            closedAt: null,
            closedReason: null,
            hiddenReason: null,
            pendingPatch: Prisma.DbNull,
            pendingRunId: null,
          },
          select: { id: true, version: true },
        });
        await addVersion(tx, updated, {
          changeType: ExternalJobChangeType.EDITED,
          action: ExternalJobAction.PUBLISHED,
          runId: args.runId,
          actorId: args.actorId,
          note: args.actorId ? 'Published by hand' : 'Published automatically',
        });
        return post.id;
      });
      void import('../events').then(({ announceExternal }) =>
        announceExternal('posted', { jobPostId: postId, sourceId: args.link.sourceId })
      );
      const seoMode = args.seoMode ?? 'NOINDEX';
      if (seoMode === 'INDEX_MARKUP' || seoMode === 'INDEX_NO_MARKUP') {
        void import('../seo/ramp')
          .then(({ announceIndexable }) => announceIndexable(slug, seoMode, args.indexNow ?? false))
          .catch(() => {});
      }
      return postId;
    } catch (err) {
      if (!isUniqueViolation(err, 'slug') || attempt === 2) throw err;
    }
  }
  throw new Error('unreachable');
}

/**
 * Publish a record that had a page before (hidden as a duplicate, suppressed,
 * or closed and decided again): its own JobPost opens again at the same
 * address, so what a search engine knew of the page carries on, with today's
 * content and SEO mode. A new JobPost would take the same stable slug and be
 * refused: on 4 Nov 2026 that kept 165 jobs from going live. Null when the
 * record has no JobPost, or it's gone: publish it anew.
 */
export async function republishRecord(args: {
  link: ExternalJobLink;
  job: NormalisedJob;
  companyId: string;
  fields: FieldPolicy;
  seoMode: Prisma.JobPostUncheckedCreateInput['seoMode'];
  indexNow?: boolean;
  runId?: string | null;
  actorId?: string | null;
}): Promise<string | null> {
  if (!args.link.jobPostId) return null;
  const post = await prisma.jobPost.findUnique({
    where: { id: args.link.jobPostId },
    select: { id: true, slug: true },
  });
  if (!post) return null;
  const seoMode = args.seoMode ?? 'NOINDEX';
  await prisma.$transaction(async (tx) => {
    await tx.jobPost.update({
      where: { id: post.id },
      data: {
        status: JobStatus.OPEN,
        closedAt: null,
        closedReason: null,
        companyId: args.companyId,
        seoMode,
      },
    });
    const updated = await tx.externalJobLink.update({
      where: { id: args.link.id },
      data: {
        state: ExternalJobState.ACTIVE,
        companyId: args.companyId,
        publishedAt: args.link.publishedAt ?? new Date(),
        ...(args.actorId ? { publishedBy: args.actorId } : {}),
        closedAt: null,
        closedReason: null,
        hiddenReason: null,
        pendingPatch: Prisma.DbNull,
        pendingRunId: null,
      },
      select: { id: true, version: true },
    });
    await addVersion(tx, updated, {
      changeType: ExternalJobChangeType.EDITED,
      action: ExternalJobAction.PUBLISHED,
      runId: args.runId,
      actorId: args.actorId,
      note: args.actorId ? 'Published again by hand' : 'Published again',
    });
  });
  // The page shows what the source says now, not what it said when it closed;
  // unless retention dropped the record's text, when the page keeps its own.
  if (!args.link.rawDroppedAt) {
    await applyToLiveJob({
      link: { ...args.link, state: ExternalJobState.ACTIVE, companyId: args.companyId },
      job: args.job,
      fields: args.fields,
      companyId: args.companyId,
      runId: args.runId,
      actorId: args.actorId,
    });
  }
  void import('../events').then(({ announceExternal }) =>
    announceExternal('posted', { jobPostId: post.id, sourceId: args.link.sourceId })
  );
  if (seoMode === 'INDEX_MARKUP' || seoMode === 'INDEX_NO_MARKUP') {
    void import('../seo/ramp')
      .then(({ announceIndexable }) =>
        announceIndexable(post.slug, seoMode, args.indexNow ?? false)
      )
      .catch(() => {});
  }
  return post.id;
}

/** Observe list lag for a job going live (posting time at the source → live here). */
export function observeListLag(sourceKey: string, job: NormalisedJob): void {
  if (!job.sourcePostedAt) return;
  const posted = new Date(job.sourcePostedAt).getTime();
  // Day-granular dates (no time part) would overstate the lag; skip them.
  if (!/T\d{2}:\d{2}/.test(job.sourcePostedAt) || /T00:00:00(\.000)?Z$/.test(job.sourcePostedAt)) {
    return;
  }
  const lag = (Date.now() - posted) / 1000;
  if (lag >= 0 && lag < 30 * 86_400) ingestListLag.observe({ source: sourceKey }, lag);
}

/**
 * Apply a new version to a live job: content per the field policy, locked
 * fields untouched; the change goes to the change feed. Returns the diff.
 */
export async function applyToLiveJob(args: {
  link: ExternalJobLink;
  job: NormalisedJob;
  fields: FieldPolicy;
  companyId?: string | null;
  runId?: string | null;
  actorId?: string | null;
}): Promise<FieldDiff> {
  if (!args.link.jobPostId) return {};
  const current = await prisma.jobPost.findUnique({ where: { id: args.link.jobPostId } });
  if (!current) return {};
  const overrides = parseOverrides(args.link.overrides);
  const fields = { ...args.fields, ...(overrides.fields ?? {}) } as FieldPolicy;
  const content = applyEdits(contentFor(args.job, fields), overrides);
  const { data, diff } = diffContent(
    current as unknown as Record<string, unknown>,
    content,
    args.link.lockedFields,
    { companyName: args.job.companyName }
  );
  if (
    args.companyId &&
    args.companyId !== current.companyId &&
    !args.link.lockedFields.includes('companyId')
  ) {
    data.companyId = args.companyId;
    diff.companyId = { before: current.companyId, after: args.companyId };
  }
  if (Object.keys(data).length === 0) return {};
  await prisma.$transaction(async (tx) => {
    await tx.jobPost.update({
      where: { id: current.id },
      data: data as Prisma.JobPostUncheckedUpdateInput,
    });
    await recordChange(tx, {
      jobPostId: current.id,
      linkId: args.link.id,
      sourceId: args.link.sourceId,
      runId: args.runId,
      kinds: changeKinds(diff),
      changes: diff,
    });
  });
  return diff;
}

/**
 * End a record. A published job closes (CLOSED, or EXPIRED for deadline,
 * TTL and age), so its page 404s, it leaves the sitemap and saved-jobs lists
 * show it closed. `state` is what the record becomes.
 */
export async function closeRecord(args: {
  link: Pick<ExternalJobLink, 'id' | 'sourceId' | 'jobPostId' | 'version' | 'lastSeenAt'> & {
    state?: ExternalJobState;
  };
  reason: ExternalCloseReason;
  state?: ExternalJobState;
  runId?: string | null;
  actorId?: string | null;
  sourceKey?: string;
  note?: string;
  /** Record the closure in the change feed (automatic closures) */
  feed?: boolean;
}): Promise<boolean> {
  const now = new Date();
  const state = args.state ?? ExternalJobState.CLOSED;
  const expired =
    args.reason === ExternalCloseReason.DEADLINE ||
    args.reason === ExternalCloseReason.TTL ||
    args.reason === ExternalCloseReason.MAX_AGE;
  let closedJob = false;
  await prisma.$transaction(async (tx) => {
    if (args.link.jobPostId) {
      const res = await tx.jobPost.updateMany({
        where: {
          id: args.link.jobPostId,
          status: { in: [JobStatus.OPEN, JobStatus.PAUSED] },
        },
        data: {
          status: expired ? JobStatus.EXPIRED : JobStatus.CLOSED,
          closedAt: now,
          closedReason: args.reason,
        },
      });
      closedJob = res.count > 0;
      if (closedJob && args.feed !== false) {
        await recordChange(tx, {
          jobPostId: args.link.jobPostId,
          linkId: args.link.id,
          sourceId: args.link.sourceId,
          runId: args.runId,
          kinds: ['CLOSED'],
          changes: {
            status: { before: 'OPEN', after: expired ? 'EXPIRED' : 'CLOSED' },
            reason: args.reason,
          },
        });
      }
    }
    const updated = await tx.externalJobLink.update({
      where: { id: args.link.id },
      data: {
        state,
        closedAt: now,
        closedReason: args.reason,
        hiddenReason: state === ExternalJobState.SUPPRESSED ? args.reason : undefined,
        hiddenBy: args.actorId ?? undefined,
        pendingPatch: Prisma.DbNull,
        pendingRunId: null,
      },
      select: { id: true, version: true },
    });
    await addVersion(tx, updated, {
      changeType: ExternalJobChangeType.REMOVED,
      action:
        state === ExternalJobState.SUPPRESSED
          ? ExternalJobAction.SUPPRESSED
          : state === ExternalJobState.DUPLICATE
            ? ExternalJobAction.DUPLICATE
            : ExternalJobAction.CLOSED,
      runId: args.runId,
      actorId: args.actorId,
      note: args.note ?? args.reason,
    });
  });
  if (closedJob && args.link.jobPostId) {
    const jobPostId = args.link.jobPostId;
    void import('../events').then(({ announceExternal }) =>
      announceExternal('closed', { jobPostId, sourceId: args.link.sourceId, reason: args.reason })
    );
    // An indexable page that closed: search engines hear in the next batch.
    void import('../seo/ramp')
      .then(({ afterJobRemoved }) => afterJobRemoved(jobPostId))
      .catch(() => {});
  }
  if (closedJob && args.sourceKey && args.reason === ExternalCloseReason.SOURCE_CLOSED) {
    const lag = (now.getTime() - new Date(args.link.lastSeenAt).getTime()) / 1000;
    if (lag >= 0) ingestRemoveLag.observe({ source: args.sourceKey }, lag);
  }
  return closedJob;
}

/** Reopen a record that came back: the same row and slug (master §6.4). */
export async function reopenRecord(args: {
  link: ExternalJobLink;
  runId?: string | null;
}): Promise<boolean> {
  if (!args.link.jobPostId) return false;
  let reopened = false;
  await prisma.$transaction(async (tx) => {
    const res = await tx.jobPost.updateMany({
      where: { id: args.link.jobPostId!, status: { in: [JobStatus.CLOSED, JobStatus.EXPIRED] } },
      data: { status: JobStatus.OPEN, closedAt: null, closedReason: null },
    });
    reopened = res.count > 0;
    const updated = await tx.externalJobLink.update({
      where: { id: args.link.id },
      data: {
        state: ExternalJobState.ACTIVE,
        closedAt: null,
        closedReason: null,
        missingRuns: 0,
        reopenCount: { increment: 1 },
        lastReopenedAt: new Date(),
        livenessStatus: 'UNKNOWN',
        livenessGoneAt: null,
      },
      select: { id: true, version: true },
    });
    await addVersion(tx, updated, {
      changeType: ExternalJobChangeType.REAPPEARED,
      action: ExternalJobAction.REOPENED,
      runId: args.runId,
    });
    if (reopened) {
      await recordChange(tx, {
        jobPostId: args.link.jobPostId!,
        linkId: args.link.id,
        sourceId: args.link.sourceId,
        runId: args.runId,
        kinds: ['REOPENED'],
        changes: { status: { before: 'CLOSED', after: 'OPEN' } },
      });
    }
  });
  if (reopened) {
    const jobPostId = args.link.jobPostId;
    void import('../events').then(({ announceExternal }) =>
      announceExternal('posted', { jobPostId, sourceId: args.link.sourceId })
    );
  }
  return reopened;
}

/**
 * Soft-hide every live job in a scope (PAUSED with a reason): out of search
 * and listings, page still up, no deletion signals (master §6.4).
 */
export async function softHide(
  where: Prisma.ExternalJobLinkWhereInput,
  reason: SoftHideReason,
  actorId?: string | null
): Promise<number> {
  let total = 0;
  for (;;) {
    const batch = await prisma.externalJobLink.findMany({
      where: { ...where, state: ExternalJobState.ACTIVE, jobPostId: { not: null } },
      select: { id: true, jobPostId: true },
      take: 500,
    });
    if (batch.length === 0) break;
    const ids = batch.map((b) => b.id);
    const jobIds = batch.map((b) => b.jobPostId!);
    await prisma.$transaction([
      prisma.jobPost.updateMany({
        where: { id: { in: jobIds }, status: JobStatus.OPEN },
        data: { status: JobStatus.PAUSED, closedReason: reason },
      }),
      prisma.externalJobLink.updateMany({
        where: { id: { in: ids } },
        data: {
          state: ExternalJobState.HIDDEN_TEMP,
          hiddenReason: reason,
          hiddenBy: actorId ?? null,
        },
      }),
    ]);
    total += batch.length;
    if (batch.length < 500) break;
  }
  if (total > 0) logger.info(`External jobs soft-hidden (${reason}): ${total}`);
  return total;
}

/** Restore soft-hidden jobs in a scope whose hide reason is one of `reasons`. */
export async function restoreSoftHidden(
  where: Prisma.ExternalJobLinkWhereInput,
  reasons: SoftHideReason[]
): Promise<number> {
  let total = 0;
  for (;;) {
    const batch = await prisma.externalJobLink.findMany({
      where: {
        ...where,
        state: ExternalJobState.HIDDEN_TEMP,
        hiddenReason: { in: reasons },
        jobPostId: { not: null },
      },
      select: { id: true, jobPostId: true },
      take: 500,
    });
    if (batch.length === 0) break;
    const ids = batch.map((b) => b.id);
    const jobIds = batch.map((b) => b.jobPostId!);
    await prisma.$transaction([
      prisma.jobPost.updateMany({
        where: { id: { in: jobIds }, status: JobStatus.PAUSED },
        data: { status: JobStatus.OPEN, closedReason: null },
      }),
      prisma.externalJobLink.updateMany({
        where: { id: { in: ids } },
        data: { state: ExternalJobState.ACTIVE, hiddenReason: null, hiddenBy: null },
      }),
    ]);
    total += batch.length;
    if (batch.length < 500) break;
  }
  if (total > 0) {
    logger.info(`External jobs restored from soft-hide (${reasons.join(', ')}): ${total}`);
  }
  return total;
}

/**
 * Purge records: close what's live, drop raw items and descriptions, keep the
 * record and its versions (for the blocklist and analytics). Opt-outs and
 * source purges use it (master §9.14; free-routes §3.7).
 */
export async function purgeRecords(
  where: Prisma.ExternalJobLinkWhereInput,
  reason: ExternalCloseReason,
  actorId?: string | null
): Promise<number> {
  let total = 0;
  for (;;) {
    const batch = await prisma.externalJobLink.findMany({
      where: { ...where, state: { not: ExternalJobState.PURGED } },
      select: {
        id: true,
        sourceId: true,
        jobPostId: true,
        version: true,
        lastSeenAt: true,
        state: true,
      },
      take: 200,
    });
    if (batch.length === 0) break;
    for (const link of batch) {
      if (link.jobPostId && link.state !== ExternalJobState.CLOSED) {
        await closeRecord({
          link,
          reason,
          state: ExternalJobState.CLOSED,
          actorId,
          feed: false,
        }).catch(() => {});
      }
      await prisma.$transaction(async (tx) => {
        if (link.jobPostId) {
          await tx.jobPost.updateMany({
            where: { id: link.jobPostId },
            data: {
              description: 'This job is no longer available.',
              requirements: null,
              benefits: null,
              externalApplyUrl: null,
            },
          });
        }
        const updated = await tx.externalJobLink.update({
          where: { id: link.id },
          data: {
            state: ExternalJobState.PURGED,
            rawPayload: Prisma.DbNull,
            normalised: Prisma.DbNull,
            pendingPatch: Prisma.DbNull,
            rawDroppedAt: new Date(),
            closedReason: reason,
            closedAt: new Date(),
          },
          select: { id: true, version: true },
        });
        await addVersion(tx, updated, {
          changeType: ExternalJobChangeType.REMOVED,
          action: ExternalJobAction.PURGED,
          actorId,
          note: reason,
        });
      });
      total++;
    }
    if (batch.length < 200) break;
  }
  return total;
}
