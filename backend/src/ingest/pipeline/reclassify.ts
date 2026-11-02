import { createHash } from 'crypto';
import { ExternalJobState, type FunctionalArea } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { redis } from '../../config/redis';
import logger from '../../config/logger';
import { functionalAreaOf } from './classify';
import { loadMappingEngine, type MappingEngine } from './mapping';

/**
 * Keep live jobs' functional areas in step with the rules
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Rules are data, and a job is only classified when its source changes it, so
 * a new or corrected rule would otherwise reach new jobs only. A housekeeping
 * job walks the live records a small batch at a time whenever the enabled rules
 * have changed, and rewrites the ones whose answer differs. Search follows by
 * its database trigger.
 *
 * A field staff locked on a record stays as they set it. Raw updates, because
 * `updatedAt` feeds the sitemaps' lastmod, and a re-tag doesn't change the page
 * search engines read.
 */

/** Records read per run. Every five minutes this covers 6,000 an hour. */
const BATCH = 500;
const STATE_KEY = 'ingest:reclassify-areas';

interface WalkState {
  fingerprint: string;
  /** The last record done; the walk resumes after it */
  cursor: string | null;
  done: boolean;
}

interface LinkRow {
  id: string;
  sourceId: string;
  jobPostId: string | null;
  functionalArea: string | null;
  lockedFields: string[];
  title: string;
  category: string | null;
  department: string | null;
}

/** Changes when a rule that decides an area changes; not when its hit count does. */
export async function areaRulesFingerprint(): Promise<string> {
  const rules = await prisma.jobMappingRule.findMany({
    where: { field: 'functionalArea', enabled: true },
    select: {
      id: true,
      sourceId: true,
      matchType: true,
      pattern: true,
      target: true,
      priority: true,
    },
    orderBy: { id: 'asc' },
  });
  return createHash('sha256').update(JSON.stringify(rules)).digest('hex');
}

/** One batch of the walk; a no-op once every record has met the current rules. */
export async function reclassifyAreas(): Promise<{
  read: number;
  changed: number;
  locked: number;
  done: boolean;
}> {
  const fingerprint = await areaRulesFingerprint();
  const raw = await redis.get(STATE_KEY);
  let state: WalkState | null = null;
  try {
    state = raw ? (JSON.parse(raw) as WalkState) : null;
  } catch {
    state = null;
  }
  const same = state?.fingerprint === fingerprint;
  if (same && state?.done) return { read: 0, changed: 0, locked: 0, done: true };
  const cursor = same ? (state?.cursor ?? null) : null;

  // The fields by name: `normalised` holds the whole description, and this runs in the worker.
  const rows = await prisma.$queryRaw<LinkRow[]>`
    SELECT l."id",
           l."sourceId",
           l."jobPostId",
           l."functionalArea",
           l."lockedFields",
           COALESCE(j."title", l."title") AS "title",
           l."normalised"::jsonb ->> 'roleCategory' AS "category",
           l."normalised"::jsonb ->> 'department' AS "department"
    FROM "ExternalJobLink" l
    LEFT JOIN "JobPost" j ON j."id" = l."jobPostId"
    WHERE l."state"::text = ANY(${[ExternalJobState.ACTIVE, ExternalJobState.STAGED] as string[]}::text[])
      AND l."normalised" IS NOT NULL
      AND (${cursor}::text IS NULL OR l."id" > ${cursor}::text)
    ORDER BY l."id" ASC
    LIMIT ${BATCH}`;

  const engines = new Map<string, MappingEngine>();
  let changed = 0;
  let locked = 0;
  for (const row of rows) {
    if (row.lockedFields.includes('functionalArea')) {
      locked += 1;
      continue;
    }
    let engine = engines.get(row.sourceId);
    if (!engine) {
      engine = await loadMappingEngine(row.sourceId);
      engines.set(row.sourceId, engine);
    }
    const area = functionalAreaOf(engine, {
      title: row.title,
      category: row.category,
      department: row.department,
    });
    if (area === row.functionalArea) continue;
    await applyArea(row, area);
    changed += 1;
  }

  const done = rows.length < BATCH;
  const next: WalkState = { fingerprint, cursor: rows.at(-1)?.id ?? cursor, done };
  await redis.set(STATE_KEY, JSON.stringify(next));
  if (changed > 0 || done) {
    logger.info('Reclassified functional areas', { read: rows.length, changed, locked, done });
  }
  return { read: rows.length, changed, locked, done };
}

async function applyArea(row: LinkRow, area: FunctionalArea | null): Promise<void> {
  await prisma.$transaction(async (tx) => {
    // A record found a rule: the Review page's list of unmapped words no longer needs it.
    await tx.$executeRaw`
      UPDATE "ExternalJobLink"
      SET "functionalArea" = ${area}::text,
          "normalised" = CASE WHEN ${area}::text IS NULL
            THEN jsonb_set("normalised"::jsonb, '{functionalArea}', 'null'::jsonb)
            ELSE jsonb_set("normalised"::jsonb, '{functionalArea}', to_jsonb(${area}::text)) #- '{unmapped,category}'
          END
      WHERE "id" = ${row.id}`;
    if (row.jobPostId) {
      await tx.$executeRaw`
        UPDATE "JobPost"
        SET "functionalArea" = ${area}::"FunctionalArea"
        WHERE "id" = ${row.jobPostId} AND "origin" = 'EXTERNAL'`;
    }
  });
}
