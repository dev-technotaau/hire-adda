/**
 * The staff dashboard (24 Dec 2026): GET /admin/dashboard, one answer for
 * super admins and admins alike.
 *
 * It replaces two pages of 1,700 and 1,200 lines that repeated a few totals
 * and knew nothing of most of the staff menu. Each part:
 * - is worked out only for someone who may open its page (a super admin has
 *   everything; an admin what they were granted), and left out for the rest;
 * - is kept in Redis for a minute, one copy for all staff, and asked for once
 *   at a time on a pod;
 * - fails alone: it comes back as null ("couldn't be counted"), never as a 0.
 */
import type { Request } from 'express';
import { Role } from '@prisma/client';
import { prisma } from '../config/prisma';
import { orNull as partOrNull, shared as sharedAs } from '../analytics/parts';
import { realViews } from '../analytics/visits';
import { hasPermission } from '../middleware/require-permission';
import { getUnmatchedSearches, type UnmatchedSearch } from '../services/admin-insights.service';
import { VIEW_MEDIUM, VIEW_SOURCE } from '../tracking/visits/sql';
import { liveNow } from '../tracking/visits/traffic';
import { ACTIVITY, ACTIVITY_KINDS, latestOf, type ActivityItem } from './activity';
import {
  CONSOLE_KEYS,
  SUPER_ADMIN_ONLY,
  consoleOf,
  type ConsoleKey,
  type ConsoleValue,
} from './consoles';
import type { Count } from './counts';
import { FIGURES, FIGURE_KEYS, type FigureKey } from './figures';
import { systemState, type SystemState } from './system';
import { whenOf, type PeriodDays, type When } from './when';

export interface VisitSource {
  source: string;
  medium: string;
  visits: number;
}

export interface OpenedJob {
  /** The job page's address */
  path: string;
  title: string | null;
  company: string | null;
  visits: number;
}

export interface LiveNow {
  /** Visits with a page shown or left in the last 5 minutes */
  visitors?: number;
  /** Candidates and employers signed in and here in the last 15 minutes */
  candidates?: number;
  employers?: number;
}

export interface StaffDashboard {
  days: PeriodDays;
  from: string;
  to: string;
  /** The charts' India days, oldest first */
  chartDays: string[];
  /** Left out: not the viewer's to see. Null: couldn't be counted */
  figures: Partial<Record<FigureKey, Count | null>>;
  sources?: VisitSource[] | null;
  /** The jobs most visits opened */
  jobsOpened?: OpenedJob[] | null;
  /** Typed job searches that matched no open job, most people first */
  searchesNothing?: UnmatchedSearch[] | null;
  live: LiveNow | null;
  system: SystemState | null;
  consoles: Partial<Record<ConsoleKey, Record<string, ConsoleValue> | null>>;
}

export interface LatestActivity {
  items: ActivityItem[];
  /** Some of the latest things couldn't be read */
  incomplete: boolean;
}

// ── Reading once for everyone ─────────────────────────────────────────────

const shared = <T>(key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> =>
  sharedAs(`staff-dashboard:1:${key}`, ttlSeconds, load);
const orNull = <T>(name: string, part: Promise<T>): Promise<T | null> =>
  partOrNull(`Staff dashboard: ${name}`, part);

// ── The parts with no file of their own ───────────────────────────────────

/** Where the visits someone made came from, as Conversions names it */
const topSources = (when: When): Promise<VisitSource[]> =>
  prisma.$queryRaw<VisitSource[]>`
    SELECT ${VIEW_SOURCE} AS "source", ${VIEW_MEDIUM} AS "medium",
           COUNT(DISTINCT v."sessionId")::int AS "visits"
    FROM "PageView" v WHERE ${realViews(when.from, when.to)}
    GROUP BY 1, 2 ORDER BY 3 DESC, 1 LIMIT 8`;

/** The jobs people opened: visits someone made, not the crawlers that open every page */
async function jobsOpened(when: When): Promise<OpenedJob[]> {
  const rows = await prisma.$queryRaw<Array<{ path: string; visits: number }>>`
    SELECT v."path", COUNT(DISTINCT v."sessionId")::int AS "visits"
    FROM "PageView" v
    WHERE ${realViews(when.from, when.to)} AND v."pageType" = 'job' AND v."status" = 200
    GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 6`;
  const slugOf = (path: string) => path.split('/').pop() ?? '';
  const jobs = await prisma.jobPost.findMany({
    where: { slug: { in: rows.map((r) => slugOf(r.path)) } },
    select: { slug: true, title: true, company: { select: { companyName: true } } },
  });
  const bySlug = new Map(jobs.map((j) => [j.slug, j]));
  return rows.map(({ path, visits }) => {
    const job = bySlug.get(slugOf(path));
    return {
      path,
      title: job?.title ?? null,
      company: job?.company?.companyName ?? null,
      visits,
    };
  });
}

const HERE_NOW_MS = 15 * 60_000;
async function signedInNow(now: Date): Promise<{ candidates: number; employers: number }> {
  const rows = await prisma.user.groupBy({
    by: ['role'],
    where: {
      lastActiveAt: { gte: new Date(now.getTime() - HERE_NOW_MS) },
      role: { in: [Role.CANDIDATE, Role.EMPLOYER] },
    },
    _count: { _all: true },
  });
  const of = (role: Role) => rows.find((r) => r.role === role)?._count._all ?? 0;
  return { candidates: of(Role.CANDIDATE), employers: of(Role.EMPLOYER) };
}

// ── The answer ────────────────────────────────────────────────────────────

const pairs = <K extends string, V>(entries: Array<[K, V] | null>) =>
  Object.fromEntries(entries.filter((e): e is [K, V] => e !== null)) as Partial<Record<K, V>>;

export async function staffDashboardFor(
  req: Request,
  days: PeriodDays,
  now = new Date()
): Promise<StaffDashboard> {
  const when = whenOf(days, now);
  /** Kept apart for each day: at midnight in India the charts move on */
  const period = `${days}:${when.chartDays[when.chartDays.length - 1]}`;
  const isSuperAdmin = req.user?.role === Role.SUPER_ADMIN;
  // Loaded once here (hasPermission keeps them on the request), not by every part at once
  await hasPermission(req, 'analytics.overview');
  const can = async (permission: string) =>
    permission === SUPER_ADMIN_ONLY ? isSuperAdmin : hasPermission(req, permission);

  const figures = Promise.all(
    FIGURE_KEYS.map(async (key): Promise<[FigureKey, Count | null] | null> => {
      const figure = FIGURES[key];
      if (!(await can(figure.permission))) return null;
      return [
        key,
        await orNull(
          key,
          shared(`figure:${key}:${period}`, 60, () => figure.count(when))
        ),
      ];
    })
  );

  const consoles = Promise.all(
    CONSOLE_KEYS.map(
      async (key): Promise<[ConsoleKey, Record<string, ConsoleValue> | null] | null> => {
        const { needs, load } = consoleOf(key);
        const allowed: string[] = [];
        for (const [name, permission] of Object.entries(needs)) {
          if (await can(permission)) allowed.push(name);
        }
        if (allowed.length === 0) return null;
        const all = await orNull(
          `the ${key} console`,
          shared(`console:${key}:${period}`, 60, () => load(when))
        );
        return [key, all && Object.fromEntries(allowed.map((name) => [name, all[name] ?? null]))];
      }
    )
  );

  const seesVisits = await can('analytics.conversions');
  const sources = seesVisits
    ? orNull(
        'visit sources',
        shared(`sources:${days}`, 60, () => topSources(when))
      )
    : Promise.resolve(undefined);

  const opened = seesVisits
    ? orNull(
        'jobs opened',
        shared(`jobs-opened:${days}`, 60, () => jobsOpened(when))
      )
    : Promise.resolve(undefined);
  const nothingFound = (await can('analytics.trending'))
    ? orNull(
        'searches that found nothing',
        shared(`searches-nothing:${days}`, 60, () => getUnmatchedSearches(days, 6, now))
      )
    : Promise.resolve(undefined);

  const live = orNull(
    'who is here now',
    (async (): Promise<LiveNow> => ({
      ...(seesVisits
        ? {
            visitors: await shared(
              'visitors-now',
              30,
              async () => (await liveNow('real', now)).activeVisits
            ),
          }
        : {}),
      ...((await can('analytics.live'))
        ? await shared('signed-in-now', 30, () => signedInNow(now))
        : {}),
    }))()
  );

  const [
    figureParts,
    consoleParts,
    sourceRows,
    openedRows,
    nothingFoundRows,
    liveNowParts,
    system,
  ] = await Promise.all([
    figures,
    consoles,
    sources,
    opened,
    nothingFound,
    live,
    orNull('the systems', shared('system', 20, systemState)),
  ]);

  return {
    days,
    from: when.from.toISOString(),
    to: when.to.toISOString(),
    chartDays: when.chartDays,
    figures: pairs(figureParts),
    ...(sourceRows === undefined ? {} : { sources: sourceRows }),
    ...(openedRows === undefined ? {} : { jobsOpened: openedRows }),
    ...(nothingFoundRows === undefined ? {} : { searchesNothing: nothingFoundRows }),
    live: liveNowParts,
    system,
    consoles: pairs(consoleParts),
  };
}

/**
 * The latest things people did. Apart from the numbers because it names
 * people: each time staff look is an audit entry (audit/reads.ts), so the page
 * asks for it once, not every minute.
 */
export async function latestActivityFor(req: Request): Promise<LatestActivity> {
  const parts = await Promise.all(
    ACTIVITY_KINDS.map(async (kind) =>
      (await hasPermission(req, ACTIVITY[kind].permission))
        ? orNull(
            `latest ${kind}`,
            shared(`latest:${kind}`, 30, () => latestOf(kind))
          )
        : []
    )
  );
  return {
    items: parts.flatMap((items) => items ?? []).sort((a, b) => b.at.localeCompare(a.at)),
    incomplete: parts.some((items) => items === null),
  };
}
