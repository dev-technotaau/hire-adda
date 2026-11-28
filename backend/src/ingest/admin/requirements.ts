import { JobOrigin, JobStatus, type Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { redis } from '../../config/redis';
import { REQUIREMENTS_RULES_VERSION } from '../pipeline/requirements';
import { readWalkState } from '../pipeline/requirements-walk';

/**
 * What the engine has read from live external jobs' descriptions
 * ═══════════════════════════════════════════════════════════════════════
 *
 * docs/candidate-career-stage/STAGE-FEATURES.md §9.2: how many live jobs
 * have each kind of fact, and how far the night walk has got. Counted at
 * most every five minutes: the counts read the whole jobs table.
 */

const CACHE_KEY = 'ingest:requirements-coverage';
const CACHE_SECONDS = 300;

export interface RequirementsCoverage {
  rulesVersion: number;
  /** Live external jobs */
  live: number;
  counts: {
    degrees: number;
    branches: number;
    batches: number;
    notice: number;
    walkIns: number;
    pay: number;
  };
  walk: {
    /** Records with a job, the walk's whole length */
    total: number;
    read: number;
    filled: number;
    done: boolean;
    startedAt: string | null;
    finishedAt: string | null;
  };
  countedAt: string;
}

export async function requirementsCoverage(
  opts: { fresh?: boolean } = {}
): Promise<RequirementsCoverage> {
  if (!opts.fresh) {
    const held = await redis.get(CACHE_KEY).catch(() => null);
    if (held) {
      try {
        return JSON.parse(held) as RequirementsCoverage;
      } catch {
        // counted again below
      }
    }
  }
  const live: Prisma.JobPostWhereInput = { origin: JobOrigin.EXTERNAL, status: JobStatus.OPEN };
  const [total, degrees, branches, batches, notice, walkIns, pay, records, walk] =
    await Promise.all([
      prisma.jobPost.count({ where: live }),
      prisma.jobPost.count({ where: { ...live, specificDegrees: { isEmpty: false } } }),
      prisma.jobPost.count({ where: { ...live, degreeSpecializations: { isEmpty: false } } }),
      prisma.jobPost.count({ where: { ...live, eligibleBatches: { isEmpty: false } } }),
      prisma.jobPost.count({ where: { ...live, noticePeriodPreference: { isEmpty: false } } }),
      prisma.jobPost.count({ where: { ...live, isWalkIn: true } }),
      prisma.jobPost.count({
        where: {
          ...live,
          OR: [{ descriptionPayMin: { not: null } }, { descriptionPayMax: { not: null } }],
        },
      }),
      prisma.externalJobLink.count({ where: { jobPostId: { not: null } } }),
      readWalkState(),
    ]);
  const current = walk?.version === REQUIREMENTS_RULES_VERSION ? walk : null;
  const out: RequirementsCoverage = {
    rulesVersion: REQUIREMENTS_RULES_VERSION,
    live: total,
    counts: { degrees, branches, batches, notice, walkIns, pay },
    walk: {
      total: records,
      read: Math.min(current?.read ?? 0, records),
      filled: current?.filled ?? 0,
      done: current?.done ?? false,
      startedAt: current?.startedAt ?? null,
      finishedAt: current?.finishedAt ?? null,
    },
    countedAt: new Date().toISOString(),
  };
  await redis.set(CACHE_KEY, JSON.stringify(out), 'EX', CACHE_SECONDS).catch(() => undefined);
  return out;
}
