import type { ExternalJobLink, JobSourceBoard, Prisma } from '@prisma/client';
import logger from '../../config/logger';
import { prisma } from '../../config/prisma';
import { redis } from '../../config/redis';
import { getGlobalSettings } from '../policy/global-settings';
import type { FieldPolicy } from '../policy/field-policy';
import { loadSource, policiesFor } from '../runner/context';
import { normalisedOf } from '../warehouse/actions';
import {
  READING_COLUMNS,
  applyEdits,
  contentFor,
  parseOverrides,
  readingChanges,
} from '../persist/job-data';
import { REQUIREMENTS_RULES_VERSION } from './requirements';

/**
 * Stored external jobs, read with the current description rules
 * ═══════════════════════════════════════════════════════════════════════
 *
 * docs/candidate-career-stage/STAGE-FEATURES.md §5. A job's description is
 * read (pipeline/requirements.ts) when it is published or its source changes
 * it. The jobs stored before the reading existed, or before its rules last
 * changed (REQUIREMENTS_RULES_VERSION), are read by this walk: a batch every
 * five minutes between 01:00 and 06:59 India time (housekeeping.ts), until
 * every one is done. Then it does nothing until the rules change again.
 *
 * It reads text the engine already has: no request leaves. Fields a person
 * edited stay theirs; a job whose newer content waits on a held run waits
 * too (that run brings its reading with it when it's applied). Only what
 * changed is written, so the search index follows only those jobs.
 */

/** Records read per run: 12 runs an hour for 7 hours read 33,600 a night. */
const BATCH = 400;
const STATE_KEY = 'ingest:requirements-walk';

export interface RequirementsWalkState {
  version: number;
  /** The last record done; the walk resumes after it */
  cursor: string | null;
  done: boolean;
  /** Since the walk last started over */
  read: number;
  filled: number;
  startedAt: string;
  finishedAt: string | null;
}

const POST_SELECT = {
  id: true,
  specificDegrees: true,
  degreeSpecializations: true,
  eligibleBatches: true,
  noticePeriodPreference: true,
  descriptionPayMin: true,
  descriptionPayMax: true,
  isWalkIn: true,
  walkInStartDate: true,
  walkInEndDate: true,
  walkInTime: true,
  walkInVenue: true,
  // Labelled lines and the benefits part (rules 2, 28 Nov 2026)
  role: true,
  industry: true,
  department: true,
  roleCategory: true,
  type: true,
  jobTypeKnown: true,
  benefitItems: true,
} satisfies Prisma.JobPostSelect;

type WalkRow = Pick<
  ExternalJobLink,
  'id' | 'sourceId' | 'boardId' | 'lockedFields' | 'overrides' | 'pendingRunId' | 'normalised'
> & { jobPost: Prisma.JobPostGetPayload<{ select: typeof POST_SELECT }> | null };

/** Field policies by source and board, loaded once per batch. */
function fieldPolicyCache() {
  const cache = new Map<string, FieldPolicy | null>();
  let settings: Awaited<ReturnType<typeof getGlobalSettings>> | null = null;
  return async (sourceId: string, boardId: string | null): Promise<FieldPolicy | null> => {
    const key = `${sourceId}|${boardId ?? ''}`;
    if (!cache.has(key)) {
      settings ??= await getGlobalSettings({ fresh: true });
      const source = await loadSource(sourceId);
      const board: Pick<JobSourceBoard, 'legalBasis'> | null = boardId
        ? await prisma.jobSourceBoard.findUnique({
            where: { id: boardId },
            select: { legalBasis: true },
          })
        : null;
      cache.set(key, source ? (await policiesFor(source, board, settings)).fields : null);
    }
    return cache.get(key) ?? null;
  };
}

/**
 * The reading's columns a record's job should have now, and what differs
 * from what it has. Null: nothing to read (no job, held content, no text).
 */
async function changesFor(
  row: WalkRow,
  fieldsFor: (sourceId: string, boardId: string | null) => Promise<FieldPolicy | null>
): Promise<Record<string, unknown> | null> {
  const post = row.jobPost;
  if (!post || row.pendingRunId) return null;
  const job = normalisedOf(row);
  if (!job) return null;
  const sourceFields = await fieldsFor(row.sourceId, row.boardId);
  if (!sourceFields) return null;
  const overrides = parseOverrides(row.overrides);
  const fields = { ...sourceFields, ...(overrides.fields ?? {}) } as FieldPolicy;
  const content = applyEdits(contentFor(job, fields), overrides);
  return readingChanges(post as unknown as Record<string, unknown>, content, row.lockedFields);
}

const ROW_SELECT = {
  id: true,
  sourceId: true,
  boardId: true,
  lockedFields: true,
  overrides: true,
  pendingRunId: true,
  normalised: true,
  jobPost: { select: POST_SELECT },
} satisfies Prisma.ExternalJobLinkSelect;

export async function readWalkState(): Promise<RequirementsWalkState | null> {
  const raw = await redis.get(STATE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as RequirementsWalkState;
  } catch {
    return null;
  }
}

/** One batch of the walk; a no-op once every published job is read with the current rules. */
export async function readStoredRequirements(): Promise<{
  read: number;
  filled: number;
  done: boolean;
}> {
  const state = await readWalkState();
  const same = state?.version === REQUIREMENTS_RULES_VERSION;
  if (same && state?.done) return { read: 0, filled: 0, done: true };
  const cursor = same ? (state?.cursor ?? null) : null;

  const rows = await prisma.externalJobLink.findMany({
    where: {
      ...(cursor ? { id: { gt: cursor } } : {}),
      jobPostId: { not: null },
    },
    orderBy: { id: 'asc' },
    take: BATCH,
    select: ROW_SELECT,
  });

  const fieldsFor = fieldPolicyCache();
  let filled = 0;
  for (const row of rows) {
    const data = await changesFor(row, fieldsFor);
    if (!data || Object.keys(data).length === 0 || !row.jobPost) continue;
    await prisma.jobPost.update({
      where: { id: row.jobPost.id },
      data: data as Prisma.JobPostUncheckedUpdateInput,
    });
    filled += 1;
  }

  const now = new Date().toISOString();
  const done = rows.length < BATCH;
  const next: RequirementsWalkState = {
    version: REQUIREMENTS_RULES_VERSION,
    cursor: rows.length > 0 ? rows[rows.length - 1].id : cursor,
    done,
    read: (same ? (state?.read ?? 0) : 0) + rows.length,
    filled: (same ? (state?.filled ?? 0) : 0) + filled,
    startedAt: same && state?.startedAt ? state.startedAt : now,
    finishedAt: done ? now : null,
  };
  await redis.set(STATE_KEY, JSON.stringify(next));
  if (filled > 0 || done) {
    logger.info('Read stored external jobs’ descriptions', { read: rows.length, filled, done });
  }
  return { read: rows.length, filled, done };
}

/**
 * Read one record's job again now (the super-admin's "Read again"): the same
 * as the walk does for it. Returns the columns written.
 */
export async function rereadRecord(linkId: string): Promise<Record<string, unknown>> {
  const row = await prisma.externalJobLink.findUnique({
    where: { id: linkId },
    select: ROW_SELECT,
  });
  if (!row?.jobPost) return {};
  const data = await changesFor(row, fieldPolicyCache());
  if (!data || Object.keys(data).length === 0) return {};
  await prisma.jobPost.update({
    where: { id: row.jobPost.id },
    data: data as Prisma.JobPostUncheckedUpdateInput,
  });
  return data;
}

/** The reading's columns, for the record page beside what the description says. */
export { READING_COLUMNS };
