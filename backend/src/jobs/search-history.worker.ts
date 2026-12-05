/**
 * Search-history maintenance worker. Runs two related sweeps:
 *
 *   1. **Delta refresh** — for every distinct (userId|sessionId, type)
 *      tuple in `SearchHistory`, recomputes the `newCount` delta since
 *      `lastSeenAt` so the chip carousel "+12 new" badge stays accurate
 *      without doing the expensive ES query on every page render.
 *
 *      The actual `newCount` is computed lazily via `deltaSinceForRow`
 *      when the chips API is hit; this worker just ensures the upstream
 *      indexes are warm. We don't materialise a counter — staleness is
 *      OK (chip refresh is best-effort).
 *
 *   2. **Pruner** — keeps the table bounded:
 *        - cap 50 rows per (userId|sessionId, type)
 *        - TTL 90 days (rows older than this are dropped)
 *
 *   3. **Pages** — gives the rows recorded before 4 Dec 2026 (or by a pod
 *      from before then during a rollout) the page their search shows,
 *      which the popular searches sitemap lists (`fillSearchPages`).
 *
 * Wired into `scheduler.queue` as recurring job `search-history-sweep`,
 * runs every 30 minutes.
 */

import type { Job } from 'bullmq';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { fillSearchPages } from '../services/search-history.service';
import { purgeOldSearchEvents } from '../services/search-events.service';
import { purgeOldJobShareData } from '../services/job-share.service';
import { purgeOldTrackingEvents } from '../tracking/ingest';

const SOFT_CAP_PER_OWNER = 50;
const TTL_DAYS = 90;
const TTL_MS = TTL_DAYS * 24 * 60 * 60 * 1000;

interface OwnerKey {
  userId: string | null;
  sessionId: string | null;
  searchType: string;
}

export async function handleSearchHistorySweep(job: Job): Promise<{
  prunedExpired: number;
  prunedOverCap: number;
  ownersScanned: number;
  pagesFilled: number;
  searchEventsPurged: number;
  jobShareEventsPurged: number;
  cancelledSharesPurged: number;
  trackingEventsPurged: number;
}> {
  logger.info(`[search-history-sweep] start (job ${job.id})`);
  const expiredCutoff = new Date(Date.now() - TTL_MS);

  // 1. Drop rows older than 90 days, regardless of cap.
  const expired = await prisma.searchHistory.deleteMany({
    where: { lastSeenAt: { lt: expiredCutoff } },
  });

  // 2. Per-owner soft cap — keep the 50 most-recent entries by
  //    `lastSeenAt`, drop the rest. Single-pass approach using a raw
  //    SQL DELETE with a window function would be cheaper, but the JS
  //    path is portable across Postgres + tests and good enough at
  //    50-rows-per-owner scale.
  const owners = await prisma.searchHistory.findMany({
    distinct: ['userId', 'sessionId', 'searchType'],
    select: { userId: true, sessionId: true, searchType: true },
  });

  let prunedOverCap = 0;
  for (const o of owners as OwnerKey[]) {
    const where = {
      searchType: o.searchType,
      ...(o.userId ? { userId: o.userId } : o.sessionId ? { sessionId: o.sessionId } : {}),
    } as Record<string, unknown>;
    if (!o.userId && !o.sessionId) continue;

    const total = await prisma.searchHistory.count({ where });
    if (total <= SOFT_CAP_PER_OWNER) continue;

    // Find the lastSeenAt threshold below which we drop entries.
    const overflow = total - SOFT_CAP_PER_OWNER;
    const toDrop = await prisma.searchHistory.findMany({
      where,
      orderBy: { lastSeenAt: 'asc' },
      take: overflow,
      select: { id: true },
    });
    if (toDrop.length === 0) continue;

    const result = await prisma.searchHistory.deleteMany({
      where: { id: { in: toDrop.map((r) => r.id) } },
    });
    prunedOverCap += result.count;
  }

  // 2b. The page each search shows, for the popular searches sitemap, on the
  //     rows without one (search-history.service.ts), once the prune is done
  const pagesFilled = await fillSearchPages().catch((err) => {
    logger.warn(`[search-history-sweep] pages not filled: ${(err as Error).message}`);
    return 0;
  });

  // 3. Search insights' reports past their 180 days (search-events.service.ts)
  const searchEventsPurged = await purgeOldSearchEvents().catch((err) => {
    logger.warn(`[search-history-sweep] search events not purged: ${(err as Error).message}`);
    return 0;
  });

  // 4. Job share opens and sign-ins past their 2 years, and share sheets
  //    closed without sharing past 180 days (job-share.service.ts). The
  //    shares themselves and their open counts stay.
  const jobShares = await purgeOldJobShareData().catch((err) => {
    logger.warn(`[search-history-sweep] job share data not purged: ${(err as Error).message}`);
    return { events: 0, cancelled: 0 };
  });

  // 5. Conversion tracking events past the retention its settings give
  //    (180 days unless changed at /super-admin/conversions; src/tracking)
  const trackingPurged = await purgeOldTrackingEvents().catch((err) => {
    logger.warn(`[search-history-sweep] tracking events not purged: ${(err as Error).message}`);
    return 0;
  });

  logger.info(
    `[search-history-sweep] done · expired=${expired.count} · over-cap=${prunedOverCap} · owners=${owners.length} · pages=${pagesFilled} · search-events=${searchEventsPurged} · job-share-events=${jobShares.events} · cancelled-shares=${jobShares.cancelled} · tracking-events=${trackingPurged}`
  );

  return {
    prunedExpired: expired.count,
    prunedOverCap,
    ownersScanned: owners.length,
    pagesFilled,
    searchEventsPurged,
    jobShareEventsPurged: jobShares.events,
    cancelledSharesPurged: jobShares.cancelled,
    trackingEventsPurged: trackingPurged,
  };
}
