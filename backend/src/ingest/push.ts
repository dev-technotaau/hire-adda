import crypto from 'crypto';
import net from 'net';
import {
  ExternalJobState,
  IngestTrigger,
  JobSourceMedium,
  JobSourceStatus,
  type JobSource,
} from '@prisma/client';
import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { processInbound, type InboundResult } from './items';
import { toInboundJob, type pushBatchSchema } from './inbound-schema';
import type { z } from 'zod';

/**
 * The push API (free-routes §6.2, task 1.22)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Partners (staffing firms, employers, multiposting tools) send jobs to
 * POST /api/v1/partner/jobs with their key (shown once in the console,
 * stored as a SHA-256 hash). Optional IP allow-list per partner; a
 * per-partner rate limit; an Idempotency-Key header makes a retried request
 * return the first answer instead of running twice. Items go through the
 * same pipeline as fetched ones, as a PUSH run of the partner's source.
 */

const IDEMPOTENCY_TTL_S = 24 * 3600;
const DEFAULT_RATE_PER_MIN = 60;

function keyHash(key: string): string {
  return crypto.createHash('sha256').update(key).digest('hex');
}

/** The key from "Authorization: Bearer …" or "X-API-Key". */
export function presentedKey(
  headers: Record<string, string | string[] | undefined>
): string | null {
  const auth = headers.authorization;
  if (typeof auth === 'string' && /^Bearer\s+/i.test(auth)) {
    return auth.replace(/^Bearer\s+/i, '').trim();
  }
  const apiKey = headers['x-api-key'];
  return typeof apiKey === 'string' && apiKey.trim() ? apiKey.trim() : null;
}

/** The partner's source for a key; constant-time on the hash comparison. */
export async function authenticatePartner(key: string | null): Promise<JobSource> {
  if (!key || !key.startsWith('ha_push_') || key.length > 200) {
    throw new AppError('Missing or malformed API key', 401, 'PUSH_KEY_INVALID');
  }
  const hash = keyHash(key);
  const source = await prisma.jobSource.findUnique({ where: { pushKeyHash: hash } });
  if (
    !source ||
    !source.pushKeyHash ||
    !crypto.timingSafeEqual(Buffer.from(source.pushKeyHash), Buffer.from(hash))
  ) {
    throw new AppError('Unknown API key', 401, 'PUSH_KEY_INVALID');
  }
  if (source.medium !== JobSourceMedium.PUSH_API) {
    throw new AppError('This key is not a push key', 403, 'PUSH_KEY_INVALID');
  }
  if (source.status !== JobSourceStatus.ACTIVE) {
    throw new AppError(
      `This feed is ${source.status.toLowerCase()} on Hire Adda; contact us to switch it on`,
      403,
      'PUSH_SOURCE_INACTIVE'
    );
  }
  return source;
}

function ipv4ToInt(ip: string): number {
  return ip.split('.').reduce((n, part) => (n << 8) + Number(part), 0) >>> 0;
}

/** Exact addresses, or IPv4 CIDR ranges ("203.0.113.0/24"). */
export function ipAllowed(ip: string | undefined, allowList: string[]): boolean {
  if (allowList.length === 0) return true;
  if (!ip) return false;
  const addr = ip.replace(/^::ffff:/, '');
  for (const entry of allowList) {
    const [range, bits] = entry.trim().split('/');
    if (!bits) {
      if (range === addr) return true;
      continue;
    }
    if (!net.isIPv4(range) || !net.isIPv4(addr)) continue;
    const mask = Number(bits) === 0 ? 0 : (~0 << (32 - Number(bits))) >>> 0;
    if ((ipv4ToInt(range) & mask) === (ipv4ToInt(addr) & mask)) return true;
  }
  return false;
}

export async function enforcePushRate(source: JobSource): Promise<void> {
  const limit = source.pushRateLimitPerMin ?? DEFAULT_RATE_PER_MIN;
  const key = `ingest:push:rl:${source.id}:${Math.floor(Date.now() / 60_000)}`;
  let n = 0;
  try {
    n = await redis.incr(key);
    if (n === 1) await redis.expire(key, 120);
  } catch {
    return;
  }
  if (n > limit) {
    throw new AppError(`Rate limit: ${limit} requests a minute`, 429, 'PUSH_RATE_LIMIT');
  }
}

type PushBatch = z.infer<typeof pushBatchSchema>;
type Stored = { status: 'processing' } | { status: 'done'; code: number; body: unknown };

/**
 * Run a batch once per Idempotency-Key: a retry gets the stored answer, a
 * concurrent duplicate is told to wait.
 */
export async function handlePush(
  source: JobSource,
  batch: PushBatch,
  idempotencyKey: string | null
): Promise<{ code: number; body: unknown; replayed: boolean }> {
  const idemKey = idempotencyKey
    ? `ingest:push:idem:${source.id}:${keyHash(idempotencyKey)}`
    : null;
  if (idemKey) {
    const claimed = await redis
      .set(
        idemKey,
        JSON.stringify({ status: 'processing' } satisfies Stored),
        'EX',
        IDEMPOTENCY_TTL_S,
        'NX'
      )
      .catch(() => 'OK');
    if (claimed !== 'OK') {
      const stored = JSON.parse((await redis.get(idemKey)) ?? '{"status":"processing"}') as Stored;
      if (stored.status === 'processing') {
        throw new AppError(
          'A request with this Idempotency-Key is still being processed',
          409,
          'PUSH_IN_PROGRESS'
        );
      }
      return { code: stored.code, body: stored.body, replayed: true };
    }
  }
  try {
    if (batch.mode === 'full-sync' && !batch.confirmMassClose) {
      const live = await prisma.externalJobLink.count({
        where: {
          sourceId: source.id,
          state: { in: [ExternalJobState.ACTIVE, ExternalJobState.HIDDEN_TEMP] },
        },
      });
      if (live >= 10 && batch.jobs.length < live / 2) {
        throw new AppError(
          `This full sync lists ${batch.jobs.length} jobs and would close more than half of your ${live} live jobs. Send confirmMassClose: true if that is intended.`,
          422,
          'PUSH_MASS_CLOSE'
        );
      }
    }
    const result: InboundResult = await processInbound({
      sourceId: source.id,
      mode: batch.mode,
      jobs: batch.jobs.map(toInboundJob),
      closeIds: batch.close,
      trigger: IngestTrigger.PUSH,
      actorId: null,
    });
    const body = { success: true, data: result };
    if (idemKey) {
      await redis
        .set(
          idemKey,
          JSON.stringify({ status: 'done', code: 200, body } satisfies Stored),
          'EX',
          IDEMPOTENCY_TTL_S
        )
        .catch(() => {});
    }
    logger.info(
      `Push from ${source.key}: ${result.accepted} accepted, ${result.rejected.length} rejected, ${result.closed} closed`
    );
    return { code: 200, body, replayed: false };
  } catch (err) {
    // A failed request may be retried with the same key.
    if (idemKey) await redis.del(idemKey).catch(() => {});
    throw err;
  }
}

/** A push run's outcome, for a partner polling after a large batch. */
export async function pushRunStatus(source: JobSource, runId: string) {
  const run = await prisma.jobIngestRun.findFirst({
    where: { id: runId, sourceId: source.id },
    select: {
      id: true,
      status: true,
      startedAt: true,
      finishedAt: true,
      fetched: true,
      created: true,
      updated: true,
      unchanged: true,
      published: true,
      staged: true,
      rejected: true,
      closed: true,
      // Every reason a job was left out, counted (outside India and too old included)
      rejectCounts: true,
    },
  });
  if (!run) throw new AppError('Run not found', 404, 'NOT_FOUND');
  const issues = await prisma.jobIngestIssue.findMany({
    where: { runId },
    select: { externalId: true, code: true, message: true, severity: true },
    take: 1000,
  });
  return { ...run, issues };
}

/** The partner's jobs and their state on Hire Adda. */
export async function pushJobStates(source: JobSource, ids: string[]) {
  const links = await prisma.externalJobLink.findMany({
    where: { sourceId: source.id, externalId: { in: ids.slice(0, 500) } },
    select: {
      externalId: true,
      state: true,
      rejectCode: true,
      lastSeenAt: true,
      jobPost: { select: { slug: true } },
    },
  });
  return links.map((l) => ({
    id: l.externalId,
    state: l.state,
    rejectCode: l.rejectCode,
    lastSeenAt: l.lastSeenAt,
    url: l.state === ExternalJobState.ACTIVE && l.jobPost?.slug ? `/jobs/${l.jobPost.slug}` : null,
  }));
}
