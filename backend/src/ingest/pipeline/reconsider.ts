import {
  DuplicateClusterStatus,
  ExternalJobState,
  JobSourceCategory,
  Prisma,
} from '@prisma/client';
import logger from '../../config/logger';
import { prisma } from '../../config/prisma';
import { redis } from '../../config/redis';
import { DEDUPE_RULES_VERSION } from '../dedupe/resolve';
import { DESCRIPTION_RULES_VERSION, noDescriptionHtml } from '../persist/job-data';
import { categoryDefaults } from '../policy/source-policy';
import type { NormalisedJob } from '../types';
import { normalisedOf } from '../warehouse/actions';
import { PLACE_RULES_VERSION } from './infer-place';
import { qualityScore } from './moderate';
import { TITLE_LENGTH_RULES_VERSION } from './validate';

/**
 * Records decided under rules that have since changed
 * ═══════════════════════════════════════════════════════════════════════
 *
 * When a rule set changes (its version moves), every record the engine
 * rejected under it is marked so that the next run that sees it decides it
 * again, as a new item would be; a person's rejection stays. A rule set can
 * also bring what's live in line, once. Each runs once per version. A run's
 * held-change check counts live jobs only, so marking never holds a run.
 *
 *   places        PLACE_RULES_VERSION (pipeline/infer-place): office codes,
 *                 towns, the title and the description read, and a job in
 *                 India with no city kept as "India". LOCATION_UNRESOLVED.
 *   descriptions  DESCRIPTION_RULES_VERSION (persist/job-data): an employer's
 *                 own job published and indexed whatever its description,
 *                 and the note for a job with none. DESCRIPTION_TOO_SHORT
 *                 where the category no longer sets a minimum; then the
 *                 records with none flagged and the note on their live pages.
 *   duplicates    DEDUPE_RULES_VERSION (dedupe/resolve): another requisition
 *                 on an employer's own board is another job unless repeated
 *                 word for word, and a shared description needs the same
 *                 title (1); across boards and sources the requisition
 *                 decides when both records name one (2). The groups no one
 *                 confirmed are dissolved and their hidden copies decided
 *                 again at their next sighting.
 *   titles        TITLE_LENGTH_RULES_VERSION (pipeline/validate): a title of
 *                 any length. TITLE_TOO_SHORT and TITLE_TOO_LONG.
 *   quality       QUALITY_BACKFILL_VERSION: records never scored (rejected
 *                 before the score was kept, then some published by hand)
 *                 get their quality score.
 *
 * A marked record whose board no longer lists it is read again from its own
 * page instead (pipeline/recheck-rejected).
 */

/** Moves to score again the records left with no quality score. 1: 5 Nov 2026. */
export const QUALITY_BACKFILL_VERSION = 1;

interface RuleSet {
  key: string;
  version: number;
  /** The engine's rejections to decide again */
  rejectCodes?: string[];
  /** Only rejections from these categories (every one when absent) */
  categories?: JobSourceCategory[];
  /** Anything else to bring in line, once: the records it changed */
  also?: () => Promise<number>;
}

const LIVE: ExternalJobState[] = [ExternalJobState.ACTIVE, ExternalJobState.HIDDEN_TEMP];
const NO_DESCRIPTION: Prisma.ExternalJobLinkWhereInput = {
  normalised: { path: ['descriptionText'], equals: '' },
};

/**
 * Records whose employer published no description: flagged for the
 * warehouse, and a live one's page says so (unless a person edited it).
 */
async function showMissingDescriptions(): Promise<number> {
  const flagged = await prisma.externalJobLink.updateMany({
    where: { ...NO_DESCRIPTION, NOT: { flags: { has: 'DESCRIPTION_MISSING' } } },
    data: { flags: { push: 'DESCRIPTION_MISSING' } },
  });
  let pages = 0;
  let after: string | null = null;
  for (;;) {
    const rows: Array<{
      id: string;
      companyName: string;
      jobPost: { id: string; description: string } | null;
    }> = await prisma.externalJobLink.findMany({
      where: {
        ...NO_DESCRIPTION,
        state: { in: LIVE },
        jobPostId: { not: null },
        NOT: { lockedFields: { has: 'description' } },
        ...(after ? { id: { gt: after } } : {}),
      },
      orderBy: { id: 'asc' },
      take: 200,
      select: {
        id: true,
        companyName: true,
        jobPost: { select: { id: true, description: true } },
      },
    });
    if (rows.length === 0) break;
    for (const row of rows) {
      const note = noDescriptionHtml(row.companyName);
      if (!row.jobPost || row.jobPost.description === note) continue;
      await prisma.jobPost.update({ where: { id: row.jobPost.id }, data: { description: note } });
      pages += 1;
    }
    after = rows[rows.length - 1].id;
    if (rows.length < 200) break;
  }
  return flagged.count + pages;
}

/**
 * Duplicate groups the engine made that no one confirmed (NEEDS_REVIEW):
 * dissolved, and their hidden copies decided again at their next sighting
 * under the current rules, which group a word-for-word repeat again. Groups a
 * person reviewed or merged, and exact matches, stay. The hidden copies marked.
 */
async function dissolveUnconfirmedClusters(): Promise<number> {
  const ids = (
    await prisma.jobDuplicateCluster.findMany({
      where: { status: DuplicateClusterStatus.NEEDS_REVIEW },
      select: { id: true },
    })
  ).map((c) => c.id);
  let marked = 0;
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    marked += (
      await prisma.externalJobLink.updateMany({
        where: { clusterId: { in: chunk }, state: ExternalJobState.DUPLICATE },
        data: { contentHash: 'reprocess' },
      })
    ).count;
    await prisma.externalJobLink.updateMany({
      where: { clusterId: { in: chunk } },
      data: { clusterId: null },
    });
    await prisma.jobDuplicateCluster.updateMany({
      where: { id: { in: chunk }, status: DuplicateClusterStatus.NEEDS_REVIEW },
      data: { status: DuplicateClusterStatus.DISSOLVED, memberCount: 0 },
    });
  }
  return marked;
}

/** States whose score matters: anything not ended, and a rejection a person may publish. */
const SCORED_STATES: ExternalJobState[] = [
  ExternalJobState.ACTIVE,
  ExternalJobState.HIDDEN_TEMP,
  ExternalJobState.STAGED,
  ExternalJobState.HELD,
  ExternalJobState.QUARANTINED,
  ExternalJobState.DUPLICATE,
  ExternalJobState.SUPPRESSED,
  ExternalJobState.REJECTED,
];

/**
 * Records with no quality score (0) scored from their stored content. A
 * rejection wasn't scored before 5 Nov 2026, so the jobs a person published
 * from Rejected (about 390, most with no description) counted as the weakest:
 * the first to give way to a source's live cap and the last promoted.
 */
async function scoreUnscored(): Promise<number> {
  let scored = 0;
  let after: string | null = null;
  for (;;) {
    const rows: Array<{ id: string; normalised: Prisma.JsonValue }> =
      await prisma.externalJobLink.findMany({
        where: {
          qualityScore: 0,
          state: { in: SCORED_STATES },
          normalised: { not: Prisma.DbNull },
          ...(after ? { id: { gt: after } } : {}),
        },
        orderBy: { id: 'asc' },
        take: 500,
        select: { id: true, normalised: true },
      });
    if (rows.length === 0) break;
    for (const row of rows) {
      const job = normalisedOf(row);
      if (!job) continue;
      // Retention may have dropped the text of an ended record: score what is left.
      const score = qualityScore({
        ...job,
        descriptionText: job.descriptionText ?? '',
        skills: job.skills ?? [],
      } as NormalisedJob);
      if (score <= 0) continue;
      await prisma.externalJobLink.update({
        where: { id: row.id },
        data: { qualityScore: score },
      });
      scored += 1;
    }
    after = rows[rows.length - 1].id;
    if (rows.length < 500) break;
  }
  return scored;
}

const RULE_SETS: RuleSet[] = [
  { key: 'places', version: PLACE_RULES_VERSION, rejectCodes: ['LOCATION_UNRESOLVED'] },
  {
    key: 'descriptions',
    version: DESCRIPTION_RULES_VERSION,
    rejectCodes: ['DESCRIPTION_TOO_SHORT'],
    // Resellers keep a minimum (policy/source-policy): their rejections stand.
    categories: Object.values(JobSourceCategory).filter(
      (c) => categoryDefaults(c).filters.minDescriptionChars === 0
    ),
    also: showMissingDescriptions,
  },
  { key: 'duplicates', version: DEDUPE_RULES_VERSION, also: dissolveUnconfirmedClusters },
  {
    key: 'titles',
    version: TITLE_LENGTH_RULES_VERSION,
    rejectCodes: ['TITLE_TOO_SHORT', 'TITLE_TOO_LONG'],
  },
  { key: 'quality', version: QUALITY_BACKFILL_VERSION, also: scoreUnscored },
];

/** Each rule set whose version moved: its rejections decided again, then its own step. */
export async function reconsiderRules(): Promise<Record<string, { marked: number; also: number }>> {
  const out: Record<string, { marked: number; also: number }> = {};
  for (const set of RULE_SETS) {
    const key = `ingest:reconsider:${set.key}`;
    if ((await redis.get(key)) === String(set.version)) continue;
    // Only a rule set that names codes: an undefined one would match every rejection.
    const count = set.rejectCodes?.length
      ? (
          await prisma.externalJobLink.updateMany({
            where: {
              state: ExternalJobState.REJECTED,
              rejectCode: { in: set.rejectCodes },
              rejectedBy: null,
              ...(set.categories ? { source: { category: { in: set.categories } } } : {}),
            },
            data: { contentHash: 'reprocess' },
          })
        ).count
      : 0;
    const also = set.also ? await set.also() : 0;
    await redis.set(key, String(set.version));
    out[set.key] = { marked: count, also };
    logger.info('Records decided under changed rules brought in line', {
      rules: set.key,
      version: set.version,
      marked: count,
      also,
    });
  }
  return out;
}
