import { JobOrigin, JobStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { searchPublicJobs } from '../../services/public-jobs.service';
import { notifyAdmins } from '../notify/admin';

/**
 * The weekly page-one audit (free-routes §3.8, §11, §12): with external jobs
 * in the results, an employer's own job must still be on the first page of a
 * search for its title in its city, at least 95% of the time. A sample of open,
 * public native jobs is searched the way a visitor searches; the share found in
 * the first ten is kept for the console's overview, and below the target the
 * super-admins are told, with the jobs that missed.
 */

export const PAGE_ONE_KEY = 'ingest.pageOneAudit';
export const PAGE_ONE_TARGET_PCT = 95;
const SAMPLE = 200;

export interface PageOneAudit {
  at: string;
  sampled: number;
  onPageOne: number;
  /** Null when there was nothing to sample */
  sharePct: number | null;
  targetPct: number;
  /** Jobs not on the first page of their own search (at most 25) */
  misses: Array<{ id: string; title: string; city: string }>;
}

export async function runPageOneAudit(): Promise<PageOneAudit> {
  const jobs = await prisma.jobPost.findMany({
    where: {
      origin: JobOrigin.NATIVE,
      status: JobStatus.OPEN,
      publicSearchable: true,
      isConfidential: false,
      postingVisibility: { in: ['PUBLIC', 'BOTH'] },
    },
    select: { id: true, title: true, location: true },
    orderBy: { publishedAt: { sort: 'desc', nulls: 'last' } },
    take: SAMPLE,
  });
  let sampled = 0;
  let onPageOne = 0;
  const misses: PageOneAudit['misses'] = [];
  for (const job of jobs) {
    const city = job.location.split(',')[0].trim();
    const result = await searchPublicJobs({
      query: job.title,
      cities: city,
      page: 1,
      limit: 10,
      serverRender: true,
      // Our own audit, not a person's search
      track: false,
    }).catch(() => null);
    // A failed search says nothing about ranking: leave the job out.
    if (!result) continue;
    sampled++;
    if (result.items.some((item: { id?: string }) => item.id === job.id)) onPageOne++;
    else if (misses.length < 25) misses.push({ id: job.id, title: job.title, city });
  }
  const audit: PageOneAudit = {
    at: new Date().toISOString(),
    sampled,
    onPageOne,
    sharePct: sampled ? Math.round((onPageOne / sampled) * 1000) / 10 : null,
    targetPct: PAGE_ONE_TARGET_PCT,
    misses,
  };
  await prisma.systemConfig.upsert({
    where: { key: PAGE_ONE_KEY },
    create: { key: PAGE_ONE_KEY, value: audit as unknown as object, updatedBy: 'system' },
    update: { value: audit as unknown as object, updatedBy: 'system' },
  });
  if (audit.sharePct !== null && audit.sharePct < PAGE_ONE_TARGET_PCT) {
    await notifyAdmins({
      kind: 'SOURCE_HEALTH',
      title: `Native jobs on page one: ${audit.sharePct}% (target ${PAGE_ONE_TARGET_PCT}%)`,
      message: `${sampled - onPageOne} of ${sampled} employers' jobs weren't on the first page of a search for their own title and city. Lower the external weight or the first-page share in Settings → ranking.`,
      link: '/super-admin/external-jobs',
      metadata: { misses: misses.slice(0, 10) },
    });
  }
  logger.info('Page-one audit', { sampled, onPageOne, sharePct: audit.sharePct });
  return audit;
}

/** The last audit, for the overview. */
export async function lastPageOneAudit(): Promise<PageOneAudit | null> {
  const row = await prisma.systemConfig.findUnique({ where: { key: PAGE_ONE_KEY } });
  return (row?.value as unknown as PageOneAudit | undefined) ?? null;
}
