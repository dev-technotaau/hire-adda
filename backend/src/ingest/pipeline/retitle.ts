import { ExternalJobState, JobSeoMode, type Prisma } from '@prisma/client';
import logger from '../../config/logger';
import { prisma } from '../../config/prisma';
import { redis } from '../../config/redis';
import { getGlobalSettings } from '../policy/global-settings';
import type { FieldPolicy } from '../policy/field-policy';
import { loadSource, policiesFor } from '../runner/context';
import { normalisedOf } from '../warehouse/actions';
import { parseOverrides, titleFills } from '../persist/job-data';
import { jobUrl } from '../../services/indexnow.service';
import { TITLE_RULES_VERSION, readTitle } from './title';

/**
 * Stored external jobs, shown with the current title rules
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A job's title is read (pipeline/title.ts) when it is published or its
 * source changes it. Every job published before a change of the rules, in
 * any state its record is in (live, soft-hidden, held, suppressed, closed,
 * a duplicate), is brought in line by this walk when TITLE_RULES_VERSION
 * moves, a batch at a time: its title as shown, and what the title says
 * filled into the fields the source left empty. A title or field a person
 * edited stays theirs; a job whose newer content waits on a held run is read
 * from its live title, so nothing held shows early. Records never published
 * (staged, rejected) have no public job: the admin lists show their titles
 * read the same way, and they're read again when published.
 *
 * The search index follows the database (search-sync); a live page whose
 * title changed is sent to IndexNow, and to Google's Indexing API when it
 * carries JobPosting markup.
 */

/** Records read per run. Every five minutes this covers 3,600 an hour. */
const BATCH = 300;
const STATE_KEY = 'ingest:retitle';
const INDEXABLE: JobSeoMode[] = [JobSeoMode.INDEX_MARKUP, JobSeoMode.INDEX_NO_MARKUP];

interface WalkState {
  version: number;
  /** The last record done; the walk resumes after it */
  cursor: string | null;
  done: boolean;
}

const POST_SELECT = {
  id: true,
  slug: true,
  status: true,
  seoMode: true,
  title: true,
  location: true,
  additionalLocations: true,
  latitude: true,
  longitude: true,
  workMode: true,
  isRemote: true,
  type: true,
  jobTypeKnown: true,
  experienceMin: true,
  experienceMax: true,
  experienceKnown: true,
  experienceLevel: true,
  department: true,
} satisfies Prisma.JobPostSelect;

/** One batch of the walk; a no-op once every published job meets the current rules. */
export async function retitleJobs(): Promise<{
  read: number;
  retitled: number;
  filled: number;
  done: boolean;
}> {
  const raw = await redis.get(STATE_KEY);
  let state: WalkState | null = null;
  try {
    state = raw ? (JSON.parse(raw) as WalkState) : null;
  } catch {
    state = null;
  }
  const same = state?.version === TITLE_RULES_VERSION;
  if (same && state?.done) return { read: 0, retitled: 0, filled: 0, done: true };
  const cursor = same ? (state?.cursor ?? null) : null;

  const rows = await prisma.externalJobLink.findMany({
    where: {
      ...(cursor ? { id: { gt: cursor } } : {}),
      jobPostId: { not: null },
    },
    orderBy: { id: 'asc' },
    take: BATCH,
    select: {
      id: true,
      sourceId: true,
      boardId: true,
      state: true,
      companyName: true,
      lockedFields: true,
      overrides: true,
      pendingRunId: true,
      normalised: true,
      jobPost: { select: POST_SELECT },
    },
  });

  const settings = await getGlobalSettings({ fresh: true });
  const fieldPolicies = new Map<string, FieldPolicy | null>();
  const fieldsFor = async (sourceId: string, boardId: string | null) => {
    const key = `${sourceId}|${boardId ?? ''}`;
    if (!fieldPolicies.has(key)) {
      const source = await loadSource(sourceId);
      const board = boardId
        ? await prisma.jobSourceBoard.findUnique({
            where: { id: boardId },
            select: { legalBasis: true },
          })
        : null;
      fieldPolicies.set(key, source ? (await policiesFor(source, board, settings)).fields : null);
    }
    return fieldPolicies.get(key) ?? null;
  };

  let retitled = 0;
  let filled = 0;
  const announce: string[] = [];
  const google: string[] = [];
  for (const row of rows) {
    const post = row.jobPost;
    if (!post) continue;
    const locked = new Set(row.lockedFields);
    const job = normalisedOf(row);
    // The source's title; the live one while a held run's newer content waits.
    const sourceTitle = row.pendingRunId ? post.title : (job?.title ?? post.title);
    const reading = readTitle(sourceTitle, { companyName: job?.companyName ?? row.companyName });

    const data: Prisma.JobPostUpdateInput = {};
    if (!locked.has('title') && reading.title && reading.title !== post.title) {
      data.title = reading.title;
    }
    const sourceFields = await fieldsFor(row.sourceId, row.boardId);
    const recordFields = parseOverrides(row.overrides).fields ?? {};
    const experience = (recordFields.experience ?? sourceFields?.experience) === true;
    const fills = titleFills(reading, post, { experience, locked });
    Object.assign(data, fills);
    if (Object.keys(data).length === 0) continue;

    await prisma.jobPost.update({ where: { id: post.id }, data });
    if (data.title) retitled += 1;
    if (Object.keys(fills).length > 0) filled += 1;
    // Search engines see a live page's new title sooner.
    if (data.title && row.state === ExternalJobState.ACTIVE && INDEXABLE.includes(post.seoMode)) {
      announce.push(jobUrl(post.slug) ?? '');
      if (post.seoMode === JobSeoMode.INDEX_MARKUP) google.push(jobUrl(post.slug) ?? '');
    }
  }
  if (announce.length > 0 || google.length > 0) {
    const { queueIndexNow, queueGoogleIndexing } = await import('../seo/ramp');
    await queueIndexNow(announce.filter(Boolean));
    for (const url of google.filter(Boolean)) await queueGoogleIndexing(url, 'URL_UPDATED');
  }

  const next: WalkState = {
    version: TITLE_RULES_VERSION,
    cursor: rows.length > 0 ? rows[rows.length - 1].id : cursor,
    done: rows.length < BATCH,
  };
  await redis.set(STATE_KEY, JSON.stringify(next));
  if (retitled > 0 || filled > 0 || next.done) {
    logger.info('Retitled external jobs', {
      read: rows.length,
      retitled,
      filled,
      done: next.done,
    });
  }
  return { read: rows.length, retitled, filled, done: next.done };
}
