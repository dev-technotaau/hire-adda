import prisma from '../config/prisma';

/**
 * The admin dashboards' "Live Counters", counted from the database on each
 * request.
 *
 * They used to be running totals in a Firestore document, bumped by Kafka
 * events: "Active Users" added one per login and never went down, the "today"
 * totals were never reset, deleted records stayed counted, and local
 * development, which shares the Firebase project, added its own activity. The
 * numbers only grew, past even the real all-time totals.
 */

/** "Active" means seen in the last 15 minutes (lastActiveAt is refreshed at most every 5). */
const ACTIVE_WINDOW_MS = 15 * 60 * 1000;

/** India Standard Time is UTC+5:30 all year (no daylight saving). */
const IST_OFFSET_MS = 330 * 60 * 1000;

/** Midnight at the start of today in India. */
function startOfTodayIst(now: Date): Date {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return new Date(
    Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - IST_OFFSET_MS
  );
}

export interface LiveCounters {
  activeUsers: number;
  newUsersToday: number;
  jobsPostedToday: number;
  applicationsToday: number;
}

export async function getLiveCounters(now = new Date()): Promise<LiveCounters> {
  const today = startOfTodayIst(now);
  const activeSince = new Date(now.getTime() - ACTIVE_WINDOW_MS);
  const [activeUsers, newUsersToday, jobsPostedToday, applicationsToday] = await Promise.all([
    prisma.user.count({ where: { lastActiveAt: { gte: activeSince } } }),
    prisma.user.count({ where: { createdAt: { gte: today } } }),
    // Jobs employers posted here: external listings are counted by the engine.
    prisma.jobPost.count({ where: { createdAt: { gte: today }, origin: 'NATIVE' } }),
    prisma.jobApplication.count({ where: { appliedAt: { gte: today } } }),
  ]);
  return { activeUsers, newUsersToday, jobsPostedToday, applicationsToday };
}
