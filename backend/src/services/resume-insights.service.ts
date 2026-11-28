/**
 * Resume insights (9 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * What candidates do with the resume builder and the resume parser, for the
 * super admin's Resume insights page (/super-admin/resume-insights):
 * - the builder: each template preview opened, each resume generated (which
 *   template, how long it took, how big, which sections it had, or why it was
 *   refused or failed) and each generated resume made the profile resume
 *   (ResumeBuilderEvent rows, written here);
 * - the parser: each AI parse (ResumeParseUsage rows, written by the
 *   monthly quota, now with what came out and why one failed).
 *
 * Recording never fails what the candidate asked for: a write that fails is
 * logged and dropped. A preview opened again within ten minutes counts once.
 * Days are India days.
 */
import {
  Prisma,
  ResumeBuilderAction,
  ResumeBuilderOutcome,
  ResumeParseStatus,
} from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import logger from '../config/logger';
import { RESUME_TEMPLATES } from '../config/resume-templates';
import { tableFile } from '../ingest/admin/util';

const PREVIEW_REPEAT_SECONDS = 10 * 60;
/** A parse still QUEUED after this was lost (resume-parse-quota.service) */
const PARSE_STALE_MS = 15 * 60 * 1000;
const EXPORT_MAX_ROWS = 20_000;
const DAY_MS = 24 * 60 * 60 * 1000;

// ═══════════════════════════════════════════════════════════════════════
// Recording
// ═══════════════════════════════════════════════════════════════════════

export interface ResumeEventInput {
  userId: string;
  action: ResumeBuilderAction;
  templateId?: string | null;
  outcome?: ResumeBuilderOutcome;
  premium?: boolean;
  durationMs?: number;
  bytes?: number;
  sections?: string[];
  /** The choices made: { personal, preferences, declaration, design: { ... } } */
  options?: Record<string, unknown>;
  errorCode?: string | null;
}

/** Keep one thing a candidate did with the builder. Never throws. */
export async function recordResumeEvent(e: ResumeEventInput): Promise<void> {
  try {
    await prisma.resumeBuilderEvent.create({
      data: {
        userId: e.userId,
        action: e.action,
        templateId: e.templateId ?? null,
        outcome: e.outcome ?? ResumeBuilderOutcome.SUCCEEDED,
        premium: e.premium ?? false,
        durationMs: e.durationMs !== undefined ? Math.round(e.durationMs) : null,
        bytes: e.bytes ?? null,
        sections: e.sections ?? [],
        options: e.options ? (e.options as Prisma.InputJsonValue) : undefined,
        errorCode: e.errorCode ? e.errorCode.slice(0, 80) : null,
      },
    });
  } catch (err) {
    logger.warn('Resume builder event not recorded', {
      action: e.action,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

/** A template preview opened: counted once per candidate and template every ten minutes. */
export async function recordPreviewOpened(
  userId: string,
  templateId: string,
  premium: boolean
): Promise<void> {
  try {
    const fresh = await redis.set(
      `resume:preview:${userId}:${templateId}`,
      '1',
      'EX',
      PREVIEW_REPEAT_SECONDS,
      'NX'
    );
    if (fresh !== 'OK') return;
  } catch {
    // Redis unavailable: count it anyway (a repeat at worst)
  }
  await recordResumeEvent({ userId, action: ResumeBuilderAction.PREVIEW, templateId, premium });
}

// ═══════════════════════════════════════════════════════════════════════
// The period asked about
// ═══════════════════════════════════════════════════════════════════════

const instant = z.preprocess(
  (v) => (v === '' || v === null ? undefined : v),
  z
    .string()
    .max(40)
    .refine((v) => !Number.isNaN(Date.parse(v)), 'Not a date')
    .optional()
);

export const insightsRangeSchema = z.object({ from: instant, to: instant });

export interface InsightsRange {
  from: Date;
  to: Date;
}

/** The period asked for; the last 30 days when none is given. */
export function rangeOf(q: { from?: string; to?: string }, now = new Date()): InsightsRange {
  const to = q.to ? new Date(q.to) : now;
  const from = q.from ? new Date(q.from) : new Date(to.getTime() - 30 * DAY_MS);
  return from <= to ? { from, to } : { from: to, to: from };
}

const templateName = (id: string | null) =>
  id ? (RESUME_TEMPLATES.find((t) => t.id === id)?.name ?? id) : '—';

// ═══════════════════════════════════════════════════════════════════════
// The summary
// ═══════════════════════════════════════════════════════════════════════

type Count = { n: number };

/** The days of the period, India time, as YYYY-MM-DD. */
function daysOf(range: InsightsRange): string[] {
  const ist = (d: Date) => new Date(d.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);
  const days: string[] = [];
  const last = ist(range.to);
  // At most a year of bars; a longer period is shown by its last year
  let cursor = new Date(Math.max(range.from.getTime(), range.to.getTime() - 366 * DAY_MS));
  while (days.length < 400) {
    const day = ist(cursor);
    if (!days.includes(day)) days.push(day);
    if (day >= last) break;
    cursor = new Date(cursor.getTime() + DAY_MS);
  }
  return days;
}

/**
 * The design choices behind the resumes made in a period (25 Nov 2026): the
 * builder records each PDF's design (options.design, without any free text).
 */
async function designChoices(from: Date, to: Date) {
  const rows = await prisma.$queryRaw<Array<{ kind: string; value: string | null; n: number }>>(
    Prisma.sql`
      WITH d AS (
        SELECT options->'design' AS d
        FROM "ResumeBuilderEvent"
        WHERE "createdAt" >= ${from} AND "createdAt" <= ${to}
          AND action = 'GENERATE' AND outcome = 'SUCCEEDED'
          AND options->'design' IS NOT NULL
      )
      SELECT 'font' AS kind, d->>'font' AS value, COUNT(*)::int AS n FROM d GROUP BY 2
      UNION ALL SELECT 'density', d->>'density', COUNT(*)::int FROM d GROUP BY 2
      UNION ALL SELECT 'accent', d->>'accent', COUNT(*)::int FROM d GROUP BY 2
      UNION ALL SELECT 'pageSize', d->>'pageSize', COUNT(*)::int FROM d GROUP BY 2
      UNION ALL SELECT 'photo', d->>'photo', COUNT(*)::int FROM d GROUP BY 2
      UNION ALL SELECT 'detail', COALESCE(d->>'detail', 'full'), COUNT(*)::int FROM d GROUP BY 2
      UNION ALL SELECT 'premiumFeature', f, COUNT(*)::int
        FROM d, jsonb_array_elements_text(COALESCE(d->'premiumFeatures', '[]'::jsonb)) AS f
        GROUP BY 2
      UNION ALL SELECT 'total', NULL, COUNT(*)::int FROM d`
  );
  const of = (kind: string) =>
    rows
      .filter((r) => r.kind === kind && r.value !== null)
      .map((r) => ({ value: r.value as string, count: r.n }))
      .sort((a, b) => b.count - a.count);
  const total = rows.find((r) => r.kind === 'total')?.n ?? 0;
  return {
    /** Resumes made with a design recorded (from 25 Nov 2026) */
    total,
    fonts: of('font'),
    densities: of('density'),
    /** How much of the profile printed: full, focused, brief or one page (26 Nov 2026) */
    lengths: of('detail'),
    accents: of('accent').slice(0, 8),
    pageSizes: of('pageSize'),
    withPhoto: of('photo').find((r) => r.value === 'true')?.count ?? 0,
    premiumFeatures: of('premiumFeature'),
  };
}

export async function resumeInsightsSummary(range: InsightsRange, now = new Date()) {
  const { from, to } = range;
  const inRange = { createdAt: { gte: from, lte: to } };

  const [
    actionOutcome,
    templateRows,
    uniqueRows,
    builderDays,
    sectionRows,
    optionRows,
    premiumRows,
    generateAgg,
    errorRows,
    parseStatus,
    parseAgg,
    parseDurations,
    parseUnique,
    parseDays,
    parseReasons,
    parseTypes,
    parsesStuck,
  ] = await Promise.all([
    prisma.resumeBuilderEvent.groupBy({
      by: ['action', 'outcome'],
      where: inRange,
      _count: { _all: true },
    }),
    prisma.$queryRaw<
      Array<{
        templateId: string | null;
        previews: number;
        previewers: number;
        generated: number;
        generators: number;
        blocked: number;
        failed: number;
        used: number;
      }>
    >(Prisma.sql`
      SELECT "templateId",
        COUNT(*) FILTER (WHERE action = 'PREVIEW')::int AS previews,
        COUNT(DISTINCT "userId") FILTER (WHERE action = 'PREVIEW')::int AS previewers,
        COUNT(*) FILTER (WHERE action = 'GENERATE' AND outcome = 'SUCCEEDED')::int AS generated,
        COUNT(DISTINCT "userId") FILTER (WHERE action = 'GENERATE' AND outcome = 'SUCCEEDED')::int AS generators,
        COUNT(*) FILTER (WHERE action = 'GENERATE' AND outcome = 'BLOCKED')::int AS blocked,
        COUNT(*) FILTER (WHERE action = 'GENERATE' AND outcome = 'FAILED')::int AS failed,
        COUNT(*) FILTER (WHERE action = 'USE_GENERATED')::int AS used
      FROM "ResumeBuilderEvent"
      WHERE "createdAt" >= ${from} AND "createdAt" <= ${to}
      GROUP BY "templateId"`),
    prisma.$queryRaw<Array<{ action: string; users: number }>>(Prisma.sql`
      SELECT action::text AS action, COUNT(DISTINCT "userId")::int AS users
      FROM "ResumeBuilderEvent"
      WHERE "createdAt" >= ${from} AND "createdAt" <= ${to} AND outcome = 'SUCCEEDED'
      GROUP BY action`),
    prisma.$queryRaw<Array<{ day: string; action: string; outcome: string; n: number }>>(Prisma.sql`
      SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day,
        action::text AS action, outcome::text AS outcome, COUNT(*)::int AS n
      FROM "ResumeBuilderEvent"
      WHERE "createdAt" >= ${from} AND "createdAt" <= ${to}
      GROUP BY 1, 2, 3`),
    prisma.$queryRaw<Array<{ section: string; n: number }>>(Prisma.sql`
      SELECT s AS section, COUNT(*)::int AS n
      FROM "ResumeBuilderEvent", unnest(sections) AS s
      WHERE "createdAt" >= ${from} AND "createdAt" <= ${to}
        AND action = 'GENERATE' AND outcome = 'SUCCEEDED'
      GROUP BY s
      ORDER BY n DESC`),
    prisma.$queryRaw<Array<{ personal: number; preferences: number }>>(Prisma.sql`
      SELECT COUNT(*) FILTER (WHERE options->>'personal' = 'true')::int AS personal,
        COUNT(*) FILTER (WHERE options->>'preferences' = 'true')::int AS preferences
      FROM "ResumeBuilderEvent"
      WHERE "createdAt" >= ${from} AND "createdAt" <= ${to}
        AND action = 'GENERATE' AND outcome = 'SUCCEEDED'`),
    prisma.resumeBuilderEvent.groupBy({
      by: ['premium'],
      where: { ...inRange, action: 'GENERATE', outcome: 'SUCCEEDED' },
      _count: { _all: true },
    }),
    prisma.resumeBuilderEvent.aggregate({
      where: { ...inRange, action: 'GENERATE', outcome: 'SUCCEEDED' },
      _avg: { durationMs: true, bytes: true },
      _max: { durationMs: true },
    }),
    prisma.resumeBuilderEvent.groupBy({
      by: ['errorCode'],
      where: { ...inRange, action: 'GENERATE', outcome: { not: 'SUCCEEDED' } },
      _count: { _all: true },
      orderBy: { _count: { errorCode: 'desc' } },
      take: 8,
    }),
    prisma.resumeParseUsage.groupBy({
      by: ['status'],
      where: inRange,
      _count: { _all: true },
    }),
    prisma.resumeParseUsage.aggregate({
      where: { ...inRange, status: ResumeParseStatus.SUCCEEDED },
      _avg: {
        confidence: true,
        skillCount: true,
        experienceCount: true,
        educationCount: true,
        warningCount: true,
        fileSize: true,
      },
    }),
    // How long candidates waited (asked to done), and how long the parser
    // itself worked (recorded since 9 Nov 2026)
    prisma.$queryRaw<
      Array<{ avg: number | null; p90: number | null; processing: number | null }>
    >(Prisma.sql`
      SELECT AVG(ms)::float AS avg,
        percentile_cont(0.9) WITHIN GROUP (ORDER BY ms)::float AS p90,
        AVG("durationMs")::float AS processing
      FROM (
        SELECT EXTRACT(EPOCH FROM ("completedAt" - "createdAt")) * 1000 AS ms, "durationMs"
        FROM "ResumeParseUsage"
        WHERE "createdAt" >= ${from} AND "createdAt" <= ${to}
          AND status = 'SUCCEEDED' AND "completedAt" IS NOT NULL
      ) t`),
    prisma.$queryRaw<Count[]>(Prisma.sql`
      SELECT COUNT(DISTINCT "userId")::int AS n
      FROM "ResumeParseUsage"
      WHERE "createdAt" >= ${from} AND "createdAt" <= ${to}`),
    prisma.$queryRaw<Array<{ day: string; status: string; n: number }>>(Prisma.sql`
      SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day,
        status::text AS status, COUNT(*)::int AS n
      FROM "ResumeParseUsage"
      WHERE "createdAt" >= ${from} AND "createdAt" <= ${to}
      GROUP BY 1, 2`),
    prisma.$queryRaw<Array<{ reason: string; n: number }>>(Prisma.sql`
      SELECT LEFT(COALESCE(error, 'No reason recorded'), 140) AS reason, COUNT(*)::int AS n
      FROM "ResumeParseUsage"
      WHERE "createdAt" >= ${from} AND "createdAt" <= ${to} AND status = 'FAILED'
      GROUP BY 1
      ORDER BY 2 DESC
      LIMIT 8`),
    prisma.resumeParseUsage.groupBy({
      by: ['mimeType'],
      where: inRange,
      _count: { _all: true },
    }),
    prisma.resumeParseUsage.count({
      where: {
        ...inRange,
        status: ResumeParseStatus.QUEUED,
        createdAt: { gte: from, lte: to, lt: new Date(now.getTime() - PARSE_STALE_MS) },
      },
    }),
  ]);

  const count = (action: ResumeBuilderAction, outcome?: ResumeBuilderOutcome) =>
    actionOutcome
      .filter((r) => r.action === action && (!outcome || r.outcome === outcome))
      .reduce((sum, r) => sum + r._count._all, 0);
  const users = (action: string) => uniqueRows.find((r) => r.action === action)?.users ?? 0;

  // Every day of the period, empty ones included (a chart's gaps are real)
  const days = daysOf(range);
  const builderByDay = days.map((day) => {
    const on = builderDays.filter((r) => r.day === day);
    const n = (action: string, outcome?: string) =>
      on
        .filter((r) => r.action === action && (!outcome || r.outcome === outcome))
        .reduce((s, r) => s + r.n, 0);
    return {
      day,
      previews: n('PREVIEW'),
      generated: n('GENERATE', 'SUCCEEDED'),
      blocked: n('GENERATE', 'BLOCKED'),
      failed: n('GENERATE', 'FAILED'),
    };
  });

  const parseCount = (status: ResumeParseStatus) =>
    parseStatus.find((r) => r.status === status)?._count._all ?? 0;
  const parsesByDay = days.map((day) => {
    const on = parseDays.filter((r) => r.day === day);
    const n = (status: string) =>
      on.filter((r) => r.status === status).reduce((s, r) => s + r.n, 0);
    return { day, succeeded: n('SUCCEEDED'), failed: n('FAILED'), queued: n('QUEUED') };
  });

  const generated = count('GENERATE', 'SUCCEEDED');
  const parsesSucceeded = parseCount(ResumeParseStatus.SUCCEEDED);
  const parsesFailed = parseCount(ResumeParseStatus.FAILED);
  const parsesQueued = parseCount(ResumeParseStatus.QUEUED);
  const finished = parsesSucceeded + parsesFailed + parsesStuck;

  // Templates with nothing in the period still have a row
  const byTemplate = RESUME_TEMPLATES.map((t) => {
    const row = templateRows.find((r) => r.templateId === t.id);
    return {
      templateId: t.id,
      name: t.name,
      premium: t.requiresPremium,
      previews: row?.previews ?? 0,
      previewers: row?.previewers ?? 0,
      generated: row?.generated ?? 0,
      generators: row?.generators ?? 0,
      blocked: row?.blocked ?? 0,
      failed: row?.failed ?? 0,
      used: row?.used ?? 0,
    };
  });

  return {
    range: { from: from.toISOString(), to: to.toISOString() },
    design: await designChoices(from, to),
    builder: {
      generated,
      generators: users('GENERATE'),
      previews: count('PREVIEW'),
      previewers: users('PREVIEW'),
      blocked: count('GENERATE', 'BLOCKED'),
      failed: count('GENERATE', 'FAILED'),
      usedAsProfileResume: count('USE_GENERATED'),
      premiumGenerated: premiumRows.find((r) => r.premium)?._count._all ?? 0,
      freeGenerated: premiumRows.find((r) => !r.premium)?._count._all ?? 0,
      avgDurationMs: generateAgg._avg.durationMs,
      maxDurationMs: generateAgg._max.durationMs,
      avgBytes: generateAgg._avg.bytes,
      withPersonal: optionRows[0]?.personal ?? 0,
      withPreferences: optionRows[0]?.preferences ?? 0,
      sections: sectionRows.map((r) => ({
        section: r.section,
        resumes: r.n,
        share: generated ? r.n / generated : 0,
      })),
      problems: errorRows.map((r) => ({ code: r.errorCode ?? 'UNKNOWN', count: r._count._all })),
      byTemplate,
      byDay: builderByDay,
    },
    parsing: {
      total: parsesSucceeded + parsesFailed + parsesQueued,
      succeeded: parsesSucceeded,
      failed: parsesFailed,
      running: Math.max(0, parsesQueued - parsesStuck),
      stuck: parsesStuck,
      successRate: finished ? parsesSucceeded / finished : null,
      candidates: parseUnique[0]?.n ?? 0,
      avgConfidence: parseAgg._avg.confidence,
      avgSkills: parseAgg._avg.skillCount,
      avgExperience: parseAgg._avg.experienceCount,
      avgEducation: parseAgg._avg.educationCount,
      avgWarnings: parseAgg._avg.warningCount,
      avgFileSize: parseAgg._avg.fileSize,
      avgDurationMs: parseDurations[0]?.avg ?? null,
      p90DurationMs: parseDurations[0]?.p90 ?? null,
      avgProcessingMs: parseDurations[0]?.processing ?? null,
      failureReasons: parseReasons,
      fileTypes: parseTypes.map((r) => ({
        mimeType: r.mimeType ?? 'Not recorded',
        count: r._count._all,
      })),
      byDay: parsesByDay,
    },
  };
}

export type ResumeInsightsSummary = Awaited<ReturnType<typeof resumeInsightsSummary>>;

// ═══════════════════════════════════════════════════════════════════════
// Lists: what each candidate did
// ═══════════════════════════════════════════════════════════════════════

const page = z.coerce.number().int().min(1).max(100_000).optional();
const limit = z.coerce.number().int().min(1).max(200).optional();
const search = z.preprocess(
  (v) => (typeof v === 'string' ? v.trim() || undefined : v),
  z.string().max(120).optional()
);

export const eventFilterSchema = insightsRangeSchema.extend({
  action: z.nativeEnum(ResumeBuilderAction).optional(),
  outcome: z.nativeEnum(ResumeBuilderOutcome).optional(),
  templateId: z.string().max(40).optional(),
  userId: z.string().uuid().optional(),
  q: search,
  page,
  limit,
});
export type EventFilter = z.infer<typeof eventFilterSchema>;

export const parseFilterSchema = insightsRangeSchema.extend({
  status: z.nativeEnum(ResumeParseStatus).optional(),
  userId: z.string().uuid().optional(),
  q: search,
  page,
  limit,
});
export type ParseFilter = z.infer<typeof parseFilterSchema>;

export const candidateFilterSchema = insightsRangeSchema.extend({ q: search, page, limit });
export type CandidateActivityFilter = z.infer<typeof candidateFilterSchema>;

const USER_SELECT = { id: true, firstName: true, lastName: true, email: true } as const;

const personOf = (
  u: { id: string; firstName: string | null; lastName: string | null; email: string } | null
) =>
  u
    ? {
        id: u.id,
        name: [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || u.email,
        email: u.email,
      }
    : null;

/** Name or email matching what was typed. */
function personWhere(q: string): Prisma.UserWhereInput {
  const parts = q.split(/\s+/).filter(Boolean).slice(0, 4);
  return {
    OR: [
      { email: { contains: q, mode: 'insensitive' } },
      {
        AND: parts.map((w) => ({
          OR: [
            { firstName: { contains: w, mode: 'insensitive' as const } },
            { lastName: { contains: w, mode: 'insensitive' as const } },
          ],
        })),
      },
    ],
  };
}

function eventWhere(f: EventFilter): Prisma.ResumeBuilderEventWhereInput {
  const { from, to } = rangeOf(f);
  return {
    createdAt: { gte: from, lte: to },
    ...(f.action ? { action: f.action } : {}),
    ...(f.outcome ? { outcome: f.outcome } : {}),
    ...(f.templateId ? { templateId: f.templateId } : {}),
    ...(f.userId ? { userId: f.userId } : {}),
    ...(f.q ? { user: personWhere(f.q) } : {}),
  };
}

function eventRow(e: {
  id: string;
  action: ResumeBuilderAction;
  outcome: ResumeBuilderOutcome;
  templateId: string | null;
  premium: boolean;
  durationMs: number | null;
  bytes: number | null;
  sections: string[];
  options: Prisma.JsonValue;
  errorCode: string | null;
  createdAt: Date;
  user: { id: string; firstName: string | null; lastName: string | null; email: string } | null;
}) {
  const options = (e.options ?? {}) as Record<string, unknown>;
  return {
    id: e.id,
    at: e.createdAt.toISOString(),
    action: e.action,
    outcome: e.outcome,
    templateId: e.templateId,
    template: templateName(e.templateId),
    premium: e.premium,
    durationMs: e.durationMs,
    bytes: e.bytes,
    sections: e.sections,
    personal: options.personal === true,
    preferences: options.preferences === true,
    errorCode: e.errorCode,
    candidate: personOf(e.user),
  };
}

export async function listResumeEvents(f: EventFilter) {
  const take = f.limit ?? 50;
  const p = f.page ?? 1;
  const where = eventWhere(f);
  const [total, rows] = await Promise.all([
    prisma.resumeBuilderEvent.count({ where }),
    prisma.resumeBuilderEvent.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      skip: (p - 1) * take,
      take,
      include: { user: { select: USER_SELECT } },
    }),
  ]);
  return {
    items: rows.map(eventRow),
    total,
    page: p,
    limit: take,
    pages: Math.max(1, Math.ceil(total / take)),
  };
}

function parseWhere(f: ParseFilter): Prisma.ResumeParseUsageWhereInput {
  const { from, to } = rangeOf(f);
  return {
    createdAt: { gte: from, lte: to },
    ...(f.status ? { status: f.status } : {}),
    ...(f.userId ? { userId: f.userId } : {}),
    ...(f.q ? { user: personWhere(f.q) } : {}),
  };
}

function parseRow(
  r: Prisma.ResumeParseUsageGetPayload<{ include: { user: { select: typeof USER_SELECT } } }>,
  now: Date
) {
  const stuck =
    r.status === ResumeParseStatus.QUEUED && now.getTime() - r.createdAt.getTime() > PARSE_STALE_MS;
  return {
    id: r.id,
    at: r.createdAt.toISOString(),
    completedAt: r.completedAt?.toISOString() ?? null,
    status: stuck ? ('STUCK' as const) : r.status,
    /** Asked to done (queue wait included) */
    durationMs: r.completedAt ? r.completedAt.getTime() - r.createdAt.getTime() : null,
    /** The parser's own work (fetch, OCR, extraction) */
    processingMs: r.durationMs,
    mimeType: r.mimeType,
    fileSize: r.fileSize,
    confidence: r.confidence,
    skills: r.skillCount,
    experience: r.experienceCount,
    education: r.educationCount,
    warnings: r.warningCount,
    attempts: r.attempts,
    error: r.error,
    candidate: personOf(r.user),
  };
}

export async function listResumeParses(f: ParseFilter, now = new Date()) {
  const take = f.limit ?? 50;
  const p = f.page ?? 1;
  const where = parseWhere(f);
  const [total, rows] = await Promise.all([
    prisma.resumeParseUsage.count({ where }),
    prisma.resumeParseUsage.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      skip: (p - 1) * take,
      take,
      include: { user: { select: USER_SELECT } },
    }),
  ]);
  return {
    items: rows.map((r) => parseRow(r, now)),
    total,
    page: p,
    limit: take,
    pages: Math.max(1, Math.ceil(total / take)),
  };
}

interface CandidateAggregate {
  userId: string;
  generated: number;
  previews: number;
  used: number;
  blocked: number;
  templates: string[] | null;
  previewed: string[] | null;
  lastAt: Date;
}

/** Who used which template: one row per candidate, newest activity first. */
export async function listResumeCandidates(f: CandidateActivityFilter) {
  const take = f.limit ?? 50;
  const p = f.page ?? 1;
  const { from, to } = rangeOf(f);
  let ids: string[] | null = null;
  if (f.q) {
    const people = await prisma.user.findMany({
      where: personWhere(f.q),
      select: { id: true },
      take: 500,
    });
    ids = people.map((u) => u.id);
    if (!ids.length) return { items: [], total: 0, page: p, limit: take, pages: 1 };
  }
  const only = ids ? Prisma.sql`AND "userId" IN (${Prisma.join(ids)})` : Prisma.empty;
  const [rows, totals] = await Promise.all([
    prisma.$queryRaw<CandidateAggregate[]>(Prisma.sql`
      SELECT "userId",
        COUNT(*) FILTER (WHERE action = 'GENERATE' AND outcome = 'SUCCEEDED')::int AS generated,
        COUNT(*) FILTER (WHERE action = 'PREVIEW')::int AS previews,
        COUNT(*) FILTER (WHERE action = 'USE_GENERATED')::int AS used,
        COUNT(*) FILTER (WHERE action = 'GENERATE' AND outcome = 'BLOCKED')::int AS blocked,
        ARRAY_AGG(DISTINCT "templateId") FILTER (
          WHERE action = 'GENERATE' AND outcome = 'SUCCEEDED' AND "templateId" IS NOT NULL
        ) AS templates,
        ARRAY_AGG(DISTINCT "templateId") FILTER (
          WHERE action = 'PREVIEW' AND "templateId" IS NOT NULL
        ) AS previewed,
        MAX("createdAt") AS "lastAt"
      FROM "ResumeBuilderEvent"
      WHERE "userId" IS NOT NULL AND "createdAt" >= ${from} AND "createdAt" <= ${to} ${only}
      GROUP BY "userId"
      ORDER BY MAX("createdAt") DESC, "userId"
      LIMIT ${take} OFFSET ${(p - 1) * take}`),
    prisma.$queryRaw<Count[]>(Prisma.sql`
      SELECT COUNT(DISTINCT "userId")::int AS n
      FROM "ResumeBuilderEvent"
      WHERE "userId" IS NOT NULL AND "createdAt" >= ${from} AND "createdAt" <= ${to} ${only}`),
  ]);
  const people = await prisma.user.findMany({
    where: { id: { in: rows.map((r) => r.userId) } },
    select: USER_SELECT,
  });
  const byId = new Map(people.map((u) => [u.id, u]));
  // Their parses in the same period, beside what they did with the builder
  const parses = rows.length
    ? await prisma.resumeParseUsage.groupBy({
        by: ['userId', 'status'],
        where: { userId: { in: rows.map((r) => r.userId) }, createdAt: { gte: from, lte: to } },
        _count: { _all: true },
      })
    : [];
  const total = totals[0]?.n ?? 0;
  return {
    items: rows.map((r) => ({
      candidate: personOf(byId.get(r.userId) ?? null),
      userId: r.userId,
      generated: r.generated,
      previews: r.previews,
      usedAsProfileResume: r.used,
      blocked: r.blocked,
      templates: (r.templates ?? []).map(templateName),
      previewed: (r.previewed ?? []).map(templateName),
      parses: parses.filter((x) => x.userId === r.userId).reduce((s, x) => s + x._count._all, 0),
      parsesFailed: parses
        .filter((x) => x.userId === r.userId && x.status === ResumeParseStatus.FAILED)
        .reduce((s, x) => s + x._count._all, 0),
      lastAt: new Date(r.lastAt).toISOString(),
    })),
    total,
    page: p,
    limit: take,
    pages: Math.max(1, Math.ceil(total / take)),
  };
}

// ═══════════════════════════════════════════════════════════════════════
// One candidate (their page in the console)
// ═══════════════════════════════════════════════════════════════════════

export async function candidateResumeActivity(userId: string) {
  const [counts, recent, parses] = await Promise.all([
    prisma.resumeBuilderEvent.groupBy({
      by: ['action', 'outcome', 'templateId'],
      where: { userId },
      _count: { _all: true },
    }),
    prisma.resumeBuilderEvent.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 15,
      include: { user: { select: USER_SELECT } },
    }),
    prisma.resumeParseUsage.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 10,
      include: { user: { select: USER_SELECT } },
    }),
  ]);
  const sum = (action: ResumeBuilderAction, outcome?: ResumeBuilderOutcome) =>
    counts
      .filter((c) => c.action === action && (!outcome || c.outcome === outcome))
      .reduce((s, c) => s + c._count._all, 0);
  const now = new Date();
  return {
    generated: sum('GENERATE', 'SUCCEEDED'),
    previews: sum('PREVIEW'),
    usedAsProfileResume: sum('USE_GENERATED'),
    blocked: sum('GENERATE', 'BLOCKED'),
    templatesUsed: [
      ...new Set(
        counts
          .filter((c) => c.action === 'GENERATE' && c.outcome === 'SUCCEEDED' && c.templateId)
          .map((c) => templateName(c.templateId))
      ),
    ],
    recent: recent.map(eventRow),
    parses: parses.map((r) => parseRow(r, now)),
  };
}

/** The template of the candidate's last generated resume. */
export async function lastGeneratedTemplate(userId: string): Promise<string | null> {
  const last = await prisma.resumeBuilderEvent.findFirst({
    where: { userId, action: 'GENERATE', outcome: 'SUCCEEDED' },
    orderBy: { createdAt: 'desc' },
    select: { templateId: true },
  });
  return last?.templateId ?? null;
}

// ═══════════════════════════════════════════════════════════════════════
// Exports
// ═══════════════════════════════════════════════════════════════════════

export const exportQuerySchema = insightsRangeSchema.extend({
  kind: z.enum(['events', 'parses', 'candidates']),
  format: z.enum(['csv', 'xlsx']).default('csv'),
  action: z.nativeEnum(ResumeBuilderAction).optional(),
  outcome: z.nativeEnum(ResumeBuilderOutcome).optional(),
  status: z.nativeEnum(ResumeParseStatus).optional(),
  templateId: z.string().max(40).optional(),
  q: search,
});
export type ExportQuery = z.infer<typeof exportQuerySchema>;

const fmtDate = (iso: string | null) => (iso ? iso.replace('T', ' ').slice(0, 16) : '');

export async function exportResumeInsights(q: ExportQuery) {
  if (q.kind === 'events') {
    const rows = await prisma.resumeBuilderEvent.findMany({
      where: eventWhere(q),
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: EXPORT_MAX_ROWS,
      include: { user: { select: USER_SELECT } },
    });
    const columns = [
      'When (UTC)',
      'Candidate',
      'Email',
      'What',
      'Outcome',
      'Template',
      'Premium',
      'Took (s)',
      'Size (KB)',
      'Sections',
      'Personal details',
      'Preferences',
      'Reason',
    ];
    const data = rows.map(eventRow).map((e) => ({
      'When (UTC)': fmtDate(e.at),
      Candidate: e.candidate?.name ?? '(account deleted)',
      Email: e.candidate?.email ?? '',
      What: e.action,
      Outcome: e.outcome,
      Template: e.template,
      Premium: e.premium ? 'Yes' : 'No',
      'Took (s)': e.durationMs !== null ? Math.round(e.durationMs / 100) / 10 : '',
      'Size (KB)': e.bytes !== null ? Math.round(e.bytes / 1024) : '',
      Sections: e.sections.join(', '),
      'Personal details': e.action === 'GENERATE' ? (e.personal ? 'Yes' : 'No') : '',
      Preferences: e.action === 'GENERATE' ? (e.preferences ? 'Yes' : 'No') : '',
      Reason: e.errorCode ?? '',
    }));
    return { file: await tableFile(columns, data, q.format, 'Resume builder'), rows: data.length };
  }

  if (q.kind === 'parses') {
    const now = new Date();
    const rows = await prisma.resumeParseUsage.findMany({
      where: parseWhere(q),
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: EXPORT_MAX_ROWS,
      include: { user: { select: USER_SELECT } },
    });
    const columns = [
      'When (UTC)',
      'Candidate',
      'Email',
      'Status',
      'Took (s)',
      'Processing (s)',
      'File type',
      'File size (KB)',
      'Confidence (%)',
      'Skills',
      'Jobs',
      'Education',
      'Warnings',
      'Attempts',
      'Reason',
    ];
    const data = rows
      .map((r) => parseRow(r, now))
      .map((r) => ({
        'When (UTC)': fmtDate(r.at),
        Candidate: r.candidate?.name ?? '',
        Email: r.candidate?.email ?? '',
        Status: r.status,
        'Took (s)': r.durationMs !== null ? Math.round(r.durationMs / 100) / 10 : '',
        'Processing (s)': r.processingMs !== null ? Math.round(r.processingMs / 100) / 10 : '',
        'File type': r.mimeType ?? '',
        'File size (KB)': r.fileSize !== null ? Math.round(r.fileSize / 1024) : '',
        'Confidence (%)': r.confidence !== null ? Math.round(r.confidence * 100) : '',
        Skills: r.skills ?? '',
        Jobs: r.experience ?? '',
        Education: r.education ?? '',
        Warnings: r.warnings ?? '',
        Attempts: r.attempts ?? '',
        Reason: r.error ?? '',
      }));
    return { file: await tableFile(columns, data, q.format, 'Resume parsing'), rows: data.length };
  }

  // One row per candidate
  const all: Array<Record<string, unknown>> = [];
  for (let p = 1; all.length < EXPORT_MAX_ROWS; p += 1) {
    const chunk = await listResumeCandidates({ ...q, page: p, limit: 200 });
    for (const r of chunk.items) {
      all.push({
        Candidate: r.candidate?.name ?? '',
        Email: r.candidate?.email ?? '',
        'Resumes generated': r.generated,
        'Templates used': r.templates.join(', '),
        'Previews opened': r.previews,
        'Templates previewed': r.previewed.join(', '),
        'Made profile resume': r.usedAsProfileResume,
        'Refused (premium or profile)': r.blocked,
        Parses: r.parses,
        'Parses failed': r.parsesFailed,
        'Last activity (UTC)': fmtDate(r.lastAt),
      });
    }
    if (p >= chunk.pages) break;
  }
  const columns = Object.keys(
    all[0] ?? {
      Candidate: '',
      Email: '',
      'Resumes generated': '',
      'Templates used': '',
      'Previews opened': '',
      'Templates previewed': '',
      'Made profile resume': '',
      'Refused (premium or profile)': '',
      Parses: '',
      'Parses failed': '',
      'Last activity (UTC)': '',
    }
  );
  return { file: await tableFile(columns, all, q.format, 'Candidates'), rows: all.length };
}
