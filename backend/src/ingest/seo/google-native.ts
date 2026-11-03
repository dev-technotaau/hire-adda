import crypto from 'crypto';
import { JobOrigin, JobStatus, type Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { redis } from '../../config/redis';
import { jobUrl } from '../../services/indexnow.service';
import { indexingAccount, queueGoogleIndexing } from './ramp';

/**
 * Jobs posted here, to Google's Indexing API
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A native job's page carries JobPosting markup (frontend
 * lib/job-posting-markup.ts) while it is open, public and not confidential,
 * under an employer with a name. Google hears when such a page appears or what
 * its posting says changes (URL_UPDATED), and when it goes (URL_DELETED), so
 * it reaches Google's job search within hours, not at the next crawl.
 *
 * Read from the jobs changed since the last run (every 10 minutes), so every
 * way a job changes is covered in one place: posting, editing, scheduled
 * publishing, closing, filling, expiry, an admin's change. A job an admin
 * deletes is announced where it is deleted (nativeJobDeleted). Each page's
 * posting is remembered as a hash, so a change that isn't in the posting (a
 * reminder sent, a counter) spends none of the API's 200 a day.
 */

/** The last `updatedAt` read */
const CURSOR = 'ingest:seo:google-native:since';
/** slug → the hash of what its JobPosting says, for each page Google was told is there */
const LIVE = 'ingest:seo:google-native:live';
const BATCH = 1000;

/** What a job's JobPosting is built from, and whether its page carries one. */
const SELECT = {
  slug: true,
  status: true,
  publicSearchable: true,
  isConfidential: true,
  updatedAt: true,
  title: true,
  description: true,
  location: true,
  additionalLocations: true,
  type: true,
  workMode: true,
  isRemote: true,
  salaryMin: true,
  salaryMax: true,
  salaryType: true,
  salaryDisclosed: true,
  currency: true,
  experienceMin: true,
  experienceMax: true,
  experienceLevel: true,
  educationRequired: true,
  applicationDeadline: true,
  expiresAt: true,
  skillsRequired: true,
  industry: true,
  numberOfOpenings: true,
  applyMethod: true,
  company: { select: { companyName: true } },
} satisfies Prisma.JobPostSelect;

type NativeJob = Prisma.JobPostGetPayload<{ select: typeof SELECT }>;

/** Whether the job's page carries JobPosting markup (the frontend's rule). */
function carriesJobPosting(job: NativeJob): boolean {
  return (
    job.status === JobStatus.OPEN &&
    job.publicSearchable &&
    !job.isConfidential &&
    Boolean(job.company?.companyName)
  );
}

/** What the job's posting says, as a hash: a change in it is worth telling Google. */
function postingHash(job: NativeJob): string {
  const {
    slug: _slug,
    status: _status,
    publicSearchable: _publicSearchable,
    isConfidential: _isConfidential,
    updatedAt: _updatedAt,
    ...posting
  } = job;
  return crypto.createHash('sha1').update(JSON.stringify(posting)).digest('hex');
}

/**
 * Queue an Indexing API notice for every native job whose page gained, changed
 * or lost its JobPosting since the last run. The first run reads every native
 * job, so the ones already live are announced once.
 */
export async function queueNativeJobChanges(): Promise<{ updated: number; deleted: number }> {
  if (!indexingAccount()) return { updated: 0, deleted: 0 };
  const since = await redis.get(CURSOR).catch(() => null);
  let cursor = since ? new Date(since) : new Date(0);
  let updated = 0;
  let deleted = 0;
  for (;;) {
    const jobs = await prisma.jobPost.findMany({
      where: { origin: JobOrigin.NATIVE, slug: { not: null }, updatedAt: { gt: cursor } },
      select: SELECT,
      orderBy: { updatedAt: 'asc' },
      take: BATCH,
    });
    for (const job of jobs) {
      const url = jobUrl(job.slug);
      if (!url || !job.slug) continue;
      const told = await redis.hget(LIVE, job.slug);
      if (carriesJobPosting(job)) {
        const hash = postingHash(job);
        if (told !== hash) {
          await queueGoogleIndexing(url, 'URL_UPDATED');
          await redis.hset(LIVE, job.slug, hash);
          updated++;
        }
      } else if (told) {
        await queueGoogleIndexing(url, 'URL_DELETED');
        await redis.hdel(LIVE, job.slug);
        deleted++;
      }
    }
    if (jobs.length === 0) break;
    // The newest read: never back, whatever order a batch comes in.
    cursor = jobs.reduce((newest, j) => (j.updatedAt > newest ? j.updatedAt : newest), cursor);
    await redis.set(CURSOR, cursor.toISOString());
    if (jobs.length < BATCH) break;
  }
  return { updated, deleted };
}

/** A native job an admin deletes: if Google was told its page is there, tell it the page went. */
export async function nativeJobDeleted(slug: string | null | undefined): Promise<void> {
  if (!slug || !indexingAccount()) return;
  const told = await redis.hdel(LIVE, slug).catch(() => 0);
  if (told) await queueGoogleIndexing(jobUrl(slug), 'URL_DELETED');
}
