import { JobStatus } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { noteForSync } from '../services/search-sync';

/**
 * A job's search document carries its source's ranking weight and surfaces
 * and its pin (ingest/search-profile.ts). Those live on JobSource, JobRoute
 * and ExternalJobLink, which the database triggers don't watch, so a change
 * to them asks the search sync (the only index writer) to rewrite the jobs'
 * documents.
 */

const CHUNK = 5000;

export async function resyncJobs(jobPostIds: string[]): Promise<void> {
  for (let i = 0; i < jobPostIds.length; i += CHUNK) {
    await noteForSync('job', jobPostIds.slice(i, i + CHUNK)).catch((err) =>
      logger.warn('Search resync note failed', { err: err instanceof Error ? err.message : err })
    );
  }
}

/** Rewrite the documents of a source's open jobs (or every external job's). */
export async function resyncSourceJobs(sourceId?: string): Promise<number> {
  let cursor: string | undefined;
  let total = 0;
  for (;;) {
    const rows = await prisma.jobPost.findMany({
      where: { origin: 'EXTERNAL', status: JobStatus.OPEN, ...(sourceId ? { sourceId } : {}) },
      select: { id: true },
      orderBy: { id: 'asc' },
      take: CHUNK,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
    });
    if (rows.length === 0) break;
    await resyncJobs(rows.map((r) => r.id));
    total += rows.length;
    cursor = rows[rows.length - 1].id;
    if (rows.length < CHUNK) break;
  }
  return total;
}
