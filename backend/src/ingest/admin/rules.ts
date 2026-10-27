import { z } from 'zod';
import {
  EducationLevel,
  ExperienceLevel,
  ExternalJobAction,
  ExternalJobChangeType,
  ExternalJobState,
  FunctionalArea,
  IngestBlocklistType,
  JobType,
  Prisma,
  WorkMode,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error';
import {
  MAPPING_FIELDS,
  MappingEngine,
  RULE_FIELDS,
  UNMAPPED_KEY,
  compileRule,
  type RuleField,
} from '../pipeline/mapping';
import { normaliseForMatch } from '../pipeline/text';
import { ExternalCloseReason, addVersion, closeRecord } from '../persist/lifecycle';
import { startBulk } from '../warehouse/bulk';
import { csvList, pageArgs, paged, tableSort } from './util';
import { listOrderBy } from '../../utils/list-sort';

/**
 * The Rules page (master §9.5–§9.6; free-routes §3.10): mapping rules with a
 * tester, the top unmapped values (what needs a rule next), and blocklists,
 * which can be applied to the records already in the warehouse.
 */

// ── Mapping rules ──────────────────────────────────────────────────────

export const ruleFilterSchema = z.object({
  field: z.enum(MAPPING_FIELDS).optional(),
  sourceId: z.string().uuid().optional(),
  scope: z.enum(['global', 'source']).optional(),
  enabled: z.enum(['yes', 'no']).optional(),
  q: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export async function listRules(f: z.infer<typeof ruleFilterSchema>) {
  const p = pageArgs(f);
  const where: Prisma.JobMappingRuleWhereInput = {
    ...(f.field ? { field: f.field } : {}),
    ...(f.sourceId ? { sourceId: f.sourceId } : {}),
    ...(f.scope === 'global'
      ? { sourceId: null }
      : f.scope === 'source'
        ? { sourceId: { not: null } }
        : {}),
    ...(f.enabled ? { enabled: f.enabled === 'yes' } : {}),
    ...(f.q
      ? {
          OR: [
            { pattern: { contains: f.q, mode: 'insensitive' } },
            { description: { contains: f.q, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
  const [items, total] = await Promise.all([
    prisma.jobMappingRule.findMany({
      where,
      orderBy: listOrderBy<Prisma.JobMappingRuleOrderByWithRelationInput>(
        tableSort(f),
        {
          field: (o) => [{ field: o }, { priority: 'asc' }],
          match: (o) => [{ matchType: o }, { pattern: o }],
          scope: (o) => ({ source: { displayName: o } }),
          priority: (o) => ({ priority: o }),
          hits: (o) => ({ hits: o }),
          enabled: (o) => ({ enabled: o }),
          createdAt: (o) => ({ createdAt: o }),
        },
        [{ field: 'asc' }, { priority: 'asc' }, { createdAt: 'asc' }],
        (o) => ({ id: o })
      ),
      skip: p.skip,
      take: p.take,
      include: { source: { select: { key: true, displayName: true } } },
    }),
    prisma.jobMappingRule.count({ where }),
  ]);
  return paged(items, total, p);
}

const targetSchema = z.record(
  z.string().max(40),
  z.union([z.string().max(200), z.number(), z.boolean(), z.array(z.string().max(100)).max(50)])
);

export const ruleCreateSchema = z.object({
  sourceId: z.string().uuid().nullable().optional(),
  field: z.enum(RULE_FIELDS),
  matchType: z.enum(['EXACT', 'CONTAINS', 'REGEX']),
  pattern: z.string().trim().min(1).max(500),
  target: targetSchema,
  priority: z.number().int().min(0).max(10_000).default(100),
  enabled: z.boolean().default(true),
  description: z.string().trim().max(500).optional(),
});
export const ruleUpdateSchema = ruleCreateSchema.partial();

/** What a rule on each field must set, and the values the pipeline accepts. */
const TARGET_VALUES: Record<RuleField, { key: string; values: readonly string[] } | null> = {
  functionalArea: { key: 'functionalArea', values: Object.values(FunctionalArea) },
  jobType: { key: 'jobType', values: Object.values(JobType) },
  workMode: { key: 'workMode', values: Object.values(WorkMode) },
  experienceLevel: { key: 'experienceLevel', values: Object.values(ExperienceLevel) },
  education: { key: 'education', values: Object.values(EducationLevel) },
  location: null,
};

/** A rule's target must give its field a value the pipeline understands. */
function assertTarget(field: string, target: Record<string, unknown>): void {
  if (field === 'location') {
    const ok = ['city', 'state'].some(
      (k) => typeof target[k] === 'string' && (target[k] as string).trim()
    );
    if (!ok) {
      throw new AppError('A location rule sets a city or a state', 400, 'RULE_TARGET_INVALID');
    }
    return;
  }
  const spec = TARGET_VALUES[field as RuleField];
  if (!spec) return;
  const value = target[spec.key];
  if (typeof value !== 'string' || !spec.values.includes(value)) {
    throw new AppError(
      `A ${field} rule sets ${spec.key} to one of ${spec.values.join(', ')}`,
      400,
      'RULE_TARGET_INVALID'
    );
  }
}

function assertPattern(matchType: string, pattern: string): void {
  if (matchType !== 'REGEX') return;
  try {
    new RegExp(pattern, 'i');
  } catch (err) {
    throw new AppError(
      `The pattern is not a valid regular expression: ${err instanceof Error ? err.message : err}`,
      400,
      'RULE_PATTERN_INVALID'
    );
  }
  // Catastrophic backtracking guard: nested quantifiers are refused.
  if (/\([^)]*[+*][^)]*\)[+*{]/.test(pattern)) {
    throw new AppError(
      'Nested repetition (like (a+)+) is not allowed in rules',
      400,
      'RULE_PATTERN_UNSAFE'
    );
  }
}

export async function createRule(input: z.infer<typeof ruleCreateSchema>, actorId: string) {
  assertPattern(input.matchType, input.pattern);
  assertTarget(input.field, input.target);
  return prisma.jobMappingRule.create({
    data: {
      sourceId: input.sourceId ?? null,
      field: input.field,
      matchType: input.matchType,
      pattern: input.pattern,
      target: input.target as Prisma.InputJsonValue,
      priority: input.priority,
      enabled: input.enabled,
      description: input.description ?? null,
      createdBy: actorId,
    },
  });
}

export async function updateRule(id: string, input: z.infer<typeof ruleUpdateSchema>) {
  const rule = await prisma.jobMappingRule.findUnique({ where: { id } });
  if (!rule) throw new AppError('Rule not found', 404);
  assertPattern(input.matchType ?? rule.matchType, input.pattern ?? rule.pattern);
  if (input.field !== undefined || input.target !== undefined) {
    assertTarget(
      input.field ?? rule.field,
      (input.target ?? rule.target ?? {}) as Record<string, unknown>
    );
  }
  return prisma.jobMappingRule.update({
    where: { id },
    data: {
      ...(input.sourceId !== undefined ? { sourceId: input.sourceId } : {}),
      ...(input.field !== undefined ? { field: input.field } : {}),
      ...(input.matchType !== undefined ? { matchType: input.matchType } : {}),
      ...(input.pattern !== undefined ? { pattern: input.pattern } : {}),
      ...(input.target !== undefined ? { target: input.target as Prisma.InputJsonValue } : {}),
      ...(input.priority !== undefined ? { priority: input.priority } : {}),
      ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
    },
  });
}

export async function deleteRule(id: string) {
  await prisma.jobMappingRule.delete({ where: { id } });
  return { deleted: true };
}

export const ruleTestSchema = z.object({
  rule: ruleCreateSchema.omit({ priority: true, enabled: true, description: true }),
  values: z.array(z.string().max(500)).max(200).optional(),
});

/**
 * Test a rule before saving: against values typed in, and against the
 * unmapped values in the warehouse (how many records it would map).
 */
export async function testRule(input: z.infer<typeof ruleTestSchema>) {
  assertPattern(input.rule.matchType, input.rule.pattern);
  const compiled = compileRule({
    id: 'test',
    sourceId: input.rule.sourceId ?? null,
    ...input.rule,
    priority: 0,
  });
  if (!compiled) throw new AppError('The rule does not compile', 400);
  const engine = new MappingEngine([{ id: 'test', sourceId: null, ...input.rule, priority: 0 }]);
  const typed = (input.values ?? []).map((v) => ({
    value: v,
    matched: Boolean(engine.match(input.rule.field, v)),
  }));
  // The rule field's misses are recorded under their own key (functional
  // area under "category"); fields whose misses aren't recorded have none.
  const unmappedKey = UNMAPPED_KEY[input.rule.field];
  const unmapped = unmappedKey
    ? await topUnmapped({
        field: unmappedKey,
        sourceId: input.rule.sourceId ?? undefined,
        limit: 500,
      })
    : [];
  const wouldMap = unmapped.filter((u) => engine.match(input.rule.field, u.value));
  return {
    typed,
    wouldMap: wouldMap.slice(0, 100),
    wouldMapRecords: wouldMap.reduce((n, u) => n + u.count, 0),
    target: input.rule.target,
  };
}

// ── Unmapped values ────────────────────────────────────────────────────

/** The values with no rule, most frequent first, from records seen in the last `days` days. */
export async function topUnmapped(f: {
  field?: string;
  sourceId?: string;
  days?: number;
  limit?: number;
}) {
  const since = new Date(Date.now() - (f.days ?? 14) * 86_400_000);
  const rows = await prisma.$queryRaw<
    Array<{ field: string; value: string; count: bigint; sources: string[] }>
  >`
    SELECT u.key AS field, u.value AS value, COUNT(*) AS count, ARRAY_AGG(DISTINCT s.key) AS sources
    FROM "ExternalJobLink" l
    JOIN "JobSource" s ON s.id = l."sourceId"
    CROSS JOIN LATERAL jsonb_each_text(COALESCE(l.normalised -> 'unmapped', '{}'::jsonb)) AS u(key, value)
    WHERE l."lastSeenAt" >= ${since}
      AND l.normalised IS NOT NULL
      AND (${f.field ?? null}::text IS NULL OR u.key = ${f.field ?? null})
      AND (${f.sourceId ?? null}::text IS NULL OR l."sourceId" = ${f.sourceId ?? null})
    GROUP BY u.key, u.value
    ORDER BY COUNT(*) DESC
    LIMIT ${Math.min(1000, f.limit ?? 200)}`;
  return rows.map((r) => ({
    field: r.field,
    value: r.value,
    count: Number(r.count),
    sources: r.sources,
  }));
}

export const reprocessUnmappedSchema = z.object({
  field: z.enum(MAPPING_FIELDS),
  value: z.string().max(500),
});

/** After writing a rule: process the records carrying that unmapped value again. */
export async function reprocessUnmapped(
  input: z.infer<typeof reprocessUnmappedSchema>,
  actorId: string
) {
  const ids = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT l.id FROM "ExternalJobLink" l
    WHERE l.normalised -> 'unmapped' ->> ${input.field} = ${input.value}
      AND l."rawPayload" IS NOT NULL
      AND l.state NOT IN ('PURGED', 'REJECTED')
    LIMIT 5000`;
  if (ids.length === 0) return { total: 0 };
  return startBulk(
    { action: 'remoderate', selection: { ids: ids.map((r) => r.id) }, params: {} },
    actorId
  );
}

// ── Blocklists ─────────────────────────────────────────────────────────

export const blocklistFilterSchema = z.object({
  type: csvList(z.nativeEnum(IngestBlocklistType)).optional(),
  scope: z.string().max(60).optional(),
  q: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export async function listBlocklist(f: z.infer<typeof blocklistFilterSchema>) {
  const p = pageArgs(f);
  const where: Prisma.IngestBlocklistWhereInput = {
    ...(f.type?.length ? { type: { in: f.type } } : {}),
    ...(f.scope ? { scope: f.scope } : {}),
    ...(f.q ? { value: { contains: f.q.toLowerCase() } } : {}),
  };
  const [items, total, byType] = await Promise.all([
    prisma.ingestBlocklist.findMany({
      where,
      orderBy: listOrderBy<Prisma.IngestBlocklistOrderByWithRelationInput>(
        tableSort(f),
        {
          type: (o) => [{ type: o }, { value: 'asc' }],
          value: (o) => ({ value: o }),
          scope: (o) => ({ scope: o }),
          reason: (o) => ({ reason: o }),
          expiresAt: (o) => ({ expiresAt: { sort: o, nulls: 'last' } }),
          createdAt: (o) => ({ createdAt: o }),
        },
        [{ type: 'asc' }, { value: 'asc' }],
        (o) => ({ id: o })
      ),
      skip: p.skip,
      take: p.take,
    }),
    prisma.ingestBlocklist.count({ where }),
    prisma.ingestBlocklist.groupBy({ by: ['type'], _count: { _all: true } }),
  ]);
  return {
    ...paged(items, total, p),
    typeCounts: Object.fromEntries(byType.map((t) => [t.type, t._count._all])),
  };
}

export const blocklistCreateSchema = z.object({
  type: z
    .nativeEnum(IngestBlocklistType)
    .refine((t) => t !== IngestBlocklistType.EMPLOYER_OPT_OUT, {
      message: 'Opt-outs are recorded from Employer notices',
    }),
  value: z.string().trim().min(2).max(300),
  scope: z.string().max(60).default('*'),
  reason: z.string().trim().min(3).max(500),
  expiresAt: z.string().datetime().nullable().optional(),
  /** Close or reject the records already in the warehouse that it matches */
  applyNow: z.boolean().default(true),
});

function normaliseValue(type: IngestBlocklistType, value: string): string {
  const v = value.trim().toLowerCase();
  if (type === IngestBlocklistType.APPLY_HOST || type === IngestBlocklistType.COMPANY_DOMAIN) {
    return v
      .replace(/^[a-z]+:\/\//, '')
      .replace(/^www\./, '')
      .split('/')[0];
  }
  return v;
}

export async function createBlocklistEntry(
  input: z.infer<typeof blocklistCreateSchema>,
  actorId: string
) {
  if (input.scope !== '*') {
    const source = await prisma.jobSource.findUnique({
      where: { id: input.scope },
      select: { id: true },
    });
    if (!source) throw new AppError('The scope must be * or a source id', 400);
  }
  const value = normaliseValue(input.type, input.value);
  let entry;
  try {
    entry = await prisma.ingestBlocklist.create({
      data: {
        type: input.type,
        value,
        scope: input.scope,
        reason: input.reason,
        expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
        createdBy: actorId,
      },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new AppError('This entry already exists', 409);
    }
    throw err;
  }
  const applied = input.applyNow ? await applyBlocklistEntry(entry, actorId) : 0;
  return { entry, applied };
}

export async function deleteBlocklistEntry(id: string) {
  const entry = await prisma.ingestBlocklist.findUnique({ where: { id } });
  if (!entry) throw new AppError('Entry not found', 404);
  if (entry.type === IngestBlocklistType.EMPLOYER_OPT_OUT) {
    throw new AppError(
      "An employer's opt-out is lifted only by recording its consent (Employer notices)",
      409
    );
  }
  await prisma.ingestBlocklist.delete({ where: { id } });
  return { deleted: true };
}

/** Records a blocklist entry matches, among those not already closed out. */
function matchWhere(entry: {
  type: IngestBlocklistType;
  value: string;
  scope: string;
}): Prisma.ExternalJobLinkWhereInput | null {
  const scope = entry.scope === '*' ? {} : { sourceId: entry.scope };
  const v = entry.value;
  switch (entry.type) {
    case IngestBlocklistType.APPLY_HOST:
      if (v.endsWith('.*')) return { ...scope, applyHost: { startsWith: `${v.slice(0, -2)}.` } };
      return { ...scope, OR: [{ applyHost: v }, { applyHost: { endsWith: `.${v}` } }] };
    case IngestBlocklistType.COMPANY_DOMAIN:
    case IngestBlocklistType.EMPLOYER_OPT_OUT:
      return { ...scope, company: { primaryDomain: v } };
    case IngestBlocklistType.COMPANY_NAME:
      return { ...scope, companyName: { equals: v, mode: 'insensitive' } };
    case IngestBlocklistType.EXTERNAL_ID:
      return { ...scope, externalId: v };
    case IngestBlocklistType.BOARD:
      return { ...scope, board: { boardKey: v } };
    case IngestBlocklistType.KEYWORD:
      return { ...scope, title: { contains: v, mode: 'insensitive' } };
    default:
      return null;
  }
}

/** Close live records the entry matches, and reject the ones not yet published. */
export async function applyBlocklistEntry(
  entry: { id: string; type: IngestBlocklistType; value: string; scope: string },
  actorId: string
): Promise<number> {
  const base = matchWhere(entry);
  if (!base) return 0;
  const rows = await prisma.externalJobLink.findMany({
    where: {
      ...base,
      state: {
        in: [
          ExternalJobState.ACTIVE,
          ExternalJobState.HIDDEN_TEMP,
          ExternalJobState.STAGED,
          ExternalJobState.HELD,
          ExternalJobState.QUARANTINED,
          ExternalJobState.DUPLICATE,
        ],
      },
    },
    take: 5000,
  });
  const keyword =
    entry.type === IngestBlocklistType.KEYWORD ? normaliseForMatch(entry.value) : null;
  let n = 0;
  for (const link of rows) {
    if (keyword && !normaliseForMatch(link.title).includes(keyword)) continue;
    if (
      link.jobPostId &&
      (link.state === ExternalJobState.ACTIVE || link.state === ExternalJobState.HIDDEN_TEMP)
    ) {
      await closeRecord({
        link,
        reason: ExternalCloseReason.BLOCKLISTED,
        state: ExternalJobState.SUPPRESSED,
        actorId,
        note: `Blocklist: ${entry.type} ${entry.value}`,
        feed: false,
      });
    } else {
      await prisma.$transaction(async (tx) => {
        const updated = await tx.externalJobLink.update({
          where: { id: link.id },
          data: {
            state: ExternalJobState.REJECTED,
            rejectCode: `BLOCKLIST_${entry.type}`,
            rejectedBy: actorId,
            rejectedAt: new Date(),
          },
          select: { id: true, version: true },
        });
        await addVersion(tx, updated, {
          changeType: ExternalJobChangeType.EDITED,
          action: ExternalJobAction.REJECTED,
          actorId,
          note: `Blocklist: ${entry.type} ${entry.value}`,
        });
      });
    }
    n++;
  }
  return n;
}
