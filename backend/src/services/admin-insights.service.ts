import prisma from '../config/prisma';
import { ResumeParseStatus } from '@prisma/client';
import { getResumeParseQuota, monthWindow } from './resume-parse-quota.service';

/**
 * Data for the staff insight cards: "Searches that found nothing" (the
 * dashboard and the Analytics pages) and "AI resume-parse usage this month"
 * (Analytics). A third, "Revenue snapshot", reads the billing financial
 * dashboard, GET /super-admin/billing/dashboard. The queues waiting on staff
 * are the menu's counters (nav-counters.service).
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** A queued parse older than this never finished; the quota stops counting it too. */
const PARSE_STALE_MS = 15 * 60 * 1000;

// ── Searches that found nothing ─────────────────────────────────────────

export interface UnmatchedSearch {
  query: string;
  location: string | null;
  /** Different people (signed-in users or guest sessions) who searched it. */
  people: number;
}

/**
 * Keyword job searches people made in the last `days` days that matched no
 * open jobs, most-searched first. Read from SearchHistory, which records only
 * searches people make, with the match count taken when recorded
 * (`matchCount`; null rows were never counted and are left out).
 */
export async function getUnmatchedSearches(
  days = 7,
  limit = 10,
  now = new Date()
): Promise<UnmatchedSearch[]> {
  const since = new Date(now.getTime() - days * DAY_MS);
  const rows = await prisma.$queryRaw<
    Array<{ query: string; location: string | null; people: bigint }>
  >`
    SELECT lower(trim(query)) AS query,
           initcap(nullif(lower(trim(coalesce(location, ''))), '')) AS location,
           count(DISTINCT coalesce("userId", "sessionId")) AS people
    FROM "SearchHistory"
    WHERE "searchType" = 'JOB'
      AND "matchCount" = 0
      AND query IS NOT NULL
      AND length(trim(query)) >= 2
      AND "lastSeenAt" >= ${since}
    GROUP BY 1, 2
    ORDER BY people DESC, query ASC
    LIMIT ${limit}
  `;
  return rows.map((r) => ({ query: r.query, location: r.location, people: Number(r.people) }));
}

// ── AI resume-parse usage this month ────────────────────────────────────

export interface ResumeParseUsageSummary {
  monthStart: string;
  resetsAt: string;
  /** Parses that completed. */
  succeeded: number;
  /** Parses that failed, or were queued but never finished. */
  failed: number;
  /** Parses queued in the last 15 minutes and still going. */
  running: number;
  /** Candidates who ran at least one parse this month. */
  candidates: number;
  /** Candidates with none of this month's allowance left. */
  atLimit: { free: number; premium: number };
}

export async function getResumeParseUsage(now = new Date()): Promise<ResumeParseUsageSummary> {
  const { start, next } = monthWindow(now);
  const staleBefore = new Date(now.getTime() - PARSE_STALE_MS);
  const thisMonth = { createdAt: { gte: start } };

  const [succeeded, failed, running, stalled, users] = await Promise.all([
    prisma.resumeParseUsage.count({ where: { ...thisMonth, status: ResumeParseStatus.SUCCEEDED } }),
    prisma.resumeParseUsage.count({ where: { ...thisMonth, status: ResumeParseStatus.FAILED } }),
    prisma.resumeParseUsage.count({
      where: { status: ResumeParseStatus.QUEUED, createdAt: { gte: start, gt: staleBefore } },
    }),
    prisma.resumeParseUsage.count({
      where: { status: ResumeParseStatus.QUEUED, createdAt: { gte: start, lte: staleBefore } },
    }),
    prisma.resumeParseUsage.findMany({
      where: thisMonth,
      distinct: ['userId'],
      select: { userId: true },
    }),
  ]);

  // "At their limit" uses the quota's own check, so this card can't disagree
  // with what candidates see. Batched to keep the entitlement lookups light.
  const atLimit = { free: 0, premium: 0 };
  for (let i = 0; i < users.length; i += 20) {
    const quotas = await Promise.all(
      users.slice(i, i + 20).map((u) => getResumeParseQuota(u.userId, now))
    );
    for (const q of quotas) {
      if (q.remaining === 0) atLimit[q.premium ? 'premium' : 'free'] += 1;
    }
  }

  return {
    monthStart: start.toISOString(),
    resetsAt: next.toISOString(),
    succeeded,
    failed: failed + stalled,
    running,
    candidates: users.length,
    atLimit,
  };
}
