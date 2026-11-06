import { IngestRunStatus, IngestTrigger } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { redis } from '../../config/redis';
import logger from '../../config/logger';
import { runAllowed } from '../engine';
import { reprocessRecords } from '../warehouse/edit';

/**
 * Descriptions stored as entity-encoded HTML, processed again (6 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Until pipeline/html.ts decoded them, a description a source sent as encoded
 * HTML (careers sites' JSON-LD: `&lt;p&gt;&lt;b&gt;Meet the Team…`) was kept
 * encoded, and its job page showed "<p>", "<ul>" and "<li>" as text: 1,474
 * records on 12 careers-site boards, 1,433 of them live, on 6 Nov. Each is
 * processed again from its stored item under today's rules, with its board's
 * context, as the warehouse's Recheck does. That is an EVENT run, which a mass
 * change never holds, and it saves the new content hash.
 *
 * Quickly, and the board due soonest first: those boards run every 6 hours and
 * re-read every job, and a run that found most of its live jobs changed would
 * be held for a person (the mass-change guard, runner/finalize.ts). 500
 * records every 5 minutes, so about 15 minutes in all. A board mid-run is left
 * to its run's end, which would write the same records. Each record is taken
 * once a version: one that only mentions a tag in its text stays as it is.
 * Once none is left, the walk stops for good (its version is kept in Redis).
 */

/** Bump to walk again, after another change to how descriptions are read. */
export const ENCODED_DESCRIPTIONS_VERSION = 1;

const DONE_KEY = 'ingest:fix-encoded-descriptions:done';
const TRIED_KEY = `ingest:fix-encoded-descriptions:v${ENCODED_DESCRIPTIONS_VERSION}:tried`;
const LOCK_KEY = 'ingest:fix-encoded-descriptions:lock';
/** Long enough for the walk to end; the done key keeps it ended. */
const TRIED_TTL_S = 30 * 24 * 3_600;
/** Longer than a batch takes; a worker that died mid-batch frees it by then. */
const LOCK_TTL_S = 15 * 60;

/** Records processed again per run (every 5 minutes). */
export const ENCODED_DESCRIPTIONS_BATCH = 500;

/** A stored description, requirements or benefits showing an encoded tag (Postgres). */
const ENCODED_PATTERN =
  '&(amp;)?(lt|#0*60|#x0*3c);/?(p|div|span|ul|ol|li|br|strong|b|em|h[1-6]|table)( |&(amp;)?(gt|#0*62|#x0*3e);|/)';

export async function fixEncodedDescriptions(): Promise<{
  found: number;
  reprocessed: number;
  skipped?: string;
}> {
  if ((await redis.get(DONE_KEY)) === String(ENCODED_DESCRIPTIONS_VERSION)) {
    return { found: 0, reprocessed: 0, skipped: 'Done' };
  }
  // It changes live job pages: only while the engine may run.
  const allowed = await runAllowed(IngestTrigger.EVENT, false);
  if (!allowed.ok) return { found: 0, reprocessed: 0, skipped: allowed.reason };
  // One batch at a time: the queue runs four housekeeping jobs at once.
  if ((await redis.set(LOCK_KEY, '1', 'EX', LOCK_TTL_S, 'NX')) !== 'OK') {
    return { found: 0, reprocessed: 0, skipped: 'A batch is still running' };
  }
  try {
    const tried = await redis.smembers(TRIED_KEY);
    const rows = await prisma.$queryRaw<Array<{ id: string; boardId: string | null }>>`
      SELECT e.id, e."boardId" FROM "ExternalJobLink" e
      JOIN "JobSource" s ON s.id = e."sourceId"
      LEFT JOIN "JobSourceBoard" b ON b.id = e."boardId"
      WHERE e.state::text IN ('ACTIVE', 'HIDDEN_TEMP', 'STAGED', 'HELD', 'DUPLICATE', 'QUARANTINED')
        AND s.status::text = 'ACTIVE'
        AND e."rawPayload" IS NOT NULL
        AND concat_ws(' ', e.normalised->>'descriptionHtml', e.normalised->>'requirements',
          e.normalised->>'benefits') ~* ${ENCODED_PATTERN}
        AND NOT (e.id = ANY(${tried}::text[]))
      ORDER BY b."nextRunAt" ASC NULLS LAST, e."updatedAt" ASC
      LIMIT ${ENCODED_DESCRIPTIONS_BATCH}`;
    if (rows.length === 0) {
      await redis.set(DONE_KEY, String(ENCODED_DESCRIPTIONS_VERSION));
      logger.info('Encoded job descriptions: none left to process, the walk is done', {
        taken: tried.length,
      });
      return { found: 0, reprocessed: 0 };
    }

    const running = await prisma.jobIngestRun.findMany({
      where: { status: IngestRunStatus.RUNNING, boardId: { not: null } },
      select: { boardId: true },
    });
    const busy = new Set(running.map((r) => r.boardId));
    const due = rows.filter((r) => !r.boardId || !busy.has(r.boardId)).map((r) => r.id);
    if (due.length === 0) {
      return { found: rows.length, reprocessed: 0, skipped: 'Their boards are mid-run' };
    }

    await reprocessRecords(due, null);
    // Marked only once processed: a batch that failed is taken again next time.
    await redis.sadd(TRIED_KEY, ...due);
    await redis.expire(TRIED_KEY, TRIED_TTL_S);
    logger.info('Encoded job descriptions processed again', {
      found: rows.length,
      reprocessed: due.length,
    });
    return { found: rows.length, reprocessed: due.length };
  } finally {
    await redis.del(LOCK_KEY).catch(() => undefined);
  }
}
