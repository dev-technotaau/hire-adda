/**
 * How long the visitor analytics keeps its rows (16 Nov 2026), swept with the
 * tracking events (tracking/ingest.ts purgeOldTrackingEvents, from the
 * search-history sweep): page views for the retention the tracking settings
 * give (a job page's go a day before, counted as they do:
 * analytics/job-visits.ts), heatmap clicks for at most 90 days (they only ever
 * feed a recent heatmap), resolved alerts for 180 days.
 */
import { prisma } from '../../config/prisma';

const DAY_MS = 24 * 60 * 60 * 1000;
const BATCH = 5000;
export const CLICK_RETENTION_DAYS = 90;
const RESOLVED_ALERT_DAYS = 180;

async function sliced(remove: () => Promise<number>): Promise<number> {
  let total = 0;
  // In slices, so the sweep never holds a long lock on a large table
  for (let i = 0; i < 100; i++) {
    const deleted = await remove();
    total += deleted;
    if (deleted < BATCH) break;
  }
  return total;
}

export async function purgeOldVisitData(retentionDays: number, now = new Date()): Promise<number> {
  const views = new Date(now.getTime() - retentionDays * DAY_MS);
  const clicks = new Date(now.getTime() - Math.min(retentionDays, CLICK_RETENTION_DAYS) * DAY_MS);
  const alerts = new Date(now.getTime() - RESOLVED_ALERT_DAYS * DAY_MS);
  const pageViews = await sliced(
    () => prisma.$executeRaw`
      DELETE FROM "PageView"
      WHERE "id" IN (SELECT "id" FROM "PageView" WHERE "createdAt" < ${views} LIMIT ${BATCH})`
  );
  const pageClicks = await sliced(
    () => prisma.$executeRaw`
      DELETE FROM "PageClick"
      WHERE "id" IN (SELECT "id" FROM "PageClick" WHERE "createdAt" < ${clicks} LIMIT ${BATCH})`
  );
  const { count: resolved } = await prisma.analyticsAlert.deleteMany({
    where: { status: 'resolved', resolvedAt: { lt: alerts } },
  });
  return pageViews + pageClicks + resolved;
}
