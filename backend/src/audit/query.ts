import { isIP } from 'node:net';
import { Prisma, Role } from '@prisma/client';
import prisma from '../config/prisma';
import {
  checkSeal,
  SEALABLE_SELECT,
  sealKeyConfigured,
  type SealStatus,
} from '../services/audit-seal';
import {
  ACTION_NAME,
  AUDIT_CATEGORIES,
  AUDIT_SEVERITIES,
  CATEGORY_LABELS,
  ENTITY_NAME,
  auditAction,
  listAuditActions,
} from './registry';

/**
 * Reading the audit trail (6 Nov 2026): the audit page's search and filters,
 * an entry and the entries of its request, a record's history, a person's
 * activity, the dashboard and the live view. Nothing here changes an entry
 * except `verifyEntries`, which records the result of a check (upkeep
 * columns the seal doesn't cover).
 *
 * Who sees what:
 * - WhatsApp entries only super admins see (they alone can read WhatsApp);
 * - the data-access entries (staff viewing, downloading or exporting
 *   people's data, and searches of this trail) need
 *   `platform.audit_logs.view_sensitive`.
 */

export interface AuditViewer {
  id: string;
  role: string;
  /** May see the data-access entries */
  sensitive: boolean;
}

/** Entries about staff looking at people's data, and at this trail. */
export const SENSITIVE_ACTIONS = [
  'ADMIN_DATA_VIEWED',
  'ADMIN_FILE_DOWNLOADED',
  'DATA_EXPORTED',
  'AUDIT_LOG_VIEWED',
  'AUDIT_LOG_ENTRY_VIEWED',
  'AUDIT_LOG_HISTORY_VIEWED',
  'AUDIT_LOG_EXPORTED',
  'AUDIT_LOG_EXPORT_DOWNLOADED',
];

export const OUTCOMES = ['SUCCESS', 'FAILED', 'INCOMPLETE'] as const;
export const ACTOR_TYPES = ['USER', 'SYSTEM', 'WEBHOOK', 'API', 'ANONYMOUS'] as const;
export const INTEGRITY_STATUSES: SealStatus[] = [
  'VERIFIED',
  'UNCHANGED_SINCE_SEALED',
  'MATCHES_WITHOUT_KEY',
  'CHANGED',
  'OTHER_KEY',
  'NO_KEY',
  'NOT_SEALED',
];
/** Filter values for an empty column: entries from before it existed */
export const UNKNOWN = 'UNKNOWN';
export const NOT_CHECKED = 'NOT_CHECKED';

export interface AuditFilters {
  /** Free text: the action and its label, record, reason, ids, IP, person, details */
  q?: string;
  actions?: string[];
  entity?: string;
  entityId?: string;
  /** Name or email */
  person?: string;
  actorId?: string;
  ip?: string;
  outcomes?: string[];
  /** The stored result of the last check (and NOT_CHECKED) */
  integrity?: string[];
  categories?: string[];
  actorTypes?: string[];
  roles?: string[];
  severities?: string[];
  requestId?: string;
  sessionId?: string;
  source?: string;
  from?: string;
  to?: string;
}

const userSelect = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  role: true,
} as const;

/** The columns an entry is shown with. */
export const ENTRY_SELECT = {
  ...SEALABLE_SELECT,
  checksum: true,
  isArchived: true,
  integrity: true,
  integrityCheckedAt: true,
  chainSeq: true,
  chainHash: true,
  pseudonymisedAt: true,
  restoredFrom: true,
  subjectId: true,
  user: { select: userSelect },
} satisfies Prisma.AuditLogSelect;

type EntryRow = Prisma.AuditLogGetPayload<{ select: typeof ENTRY_SELECT }>;

/** What a viewer may see at all. */
export function scopeWhere(viewer: AuditViewer): Prisma.AuditLogWhereInput {
  const and: Prisma.AuditLogWhereInput[] = [];
  if (viewer.role !== Role.SUPER_ADMIN) {
    and.push({ NOT: { action: { startsWith: 'WA_' } } }, { NOT: { entity: { startsWith: 'Wa' } } });
  }
  if (!viewer.sensitive) and.push({ action: { notIn: SENSITIVE_ACTIONS } });
  return and.length ? { AND: and } : {};
}

/** `%` and `_` typed into a search are themselves. */
const likeEscape = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Values in a column, with UNKNOWN for the entries without one. */
function inOrUnknown<T extends string>(
  field: 'outcome' | 'actorType' | 'category' | 'integrity' | 'severity',
  values: T[] | undefined,
  unknown = UNKNOWN
): Prisma.AuditLogWhereInput | null {
  if (!values?.length) return null;
  const known = values.filter((v) => v !== unknown);
  const or: Prisma.AuditLogWhereInput[] = [];
  if (known.length) or.push({ [field]: { in: known } });
  if (values.includes(unknown as T)) or.push({ [field]: null });
  return { OR: or };
}

function peopleWhere(text: string): Prisma.UserWhereInput {
  const words = text.trim().split(/\s+/).filter(Boolean).slice(0, 4);
  const one = (w: string): Prisma.UserWhereInput => ({
    OR: [
      { email: { contains: w, mode: 'insensitive' } },
      { firstName: { contains: w, mode: 'insensitive' } },
      { lastName: { contains: w, mode: 'insensitive' } },
    ],
  });
  return words.length > 1 ? { AND: words.map(one) } : one(text.trim());
}

/** The trail's filters as a query, scoped to what the viewer may see. */
export async function buildWhere(
  filters: AuditFilters,
  viewer: AuditViewer
): Promise<Prisma.AuditLogWhereInput> {
  const and: Prisma.AuditLogWhereInput[] = [scopeWhere(viewer)];
  const f = filters;

  const actions = (f.actions ?? []).filter((a) => ACTION_NAME.test(a));
  if (actions.length) and.push({ action: { in: actions } });
  if (f.entity && ENTITY_NAME.test(f.entity)) and.push({ entity: f.entity });
  if (f.entityId) and.push({ entityId: f.entityId.trim() });
  if (f.actorId) and.push({ OR: [{ actorId: f.actorId }, { performedBy: f.actorId }] });
  if (f.person?.trim()) {
    const ids = (
      await prisma.user.findMany({ where: peopleWhere(f.person), select: { id: true }, take: 500 })
    ).map((u) => u.id);
    and.push(
      ids.length
        ? { OR: [{ actorId: { in: ids } }, { performedBy: { in: ids } }] }
        : { id: { in: [] } }
    );
  }
  if (f.ip?.trim()) {
    // A whole address is matched exactly (its index); part of one, as a prefix
    const ip = f.ip.trim();
    and.push({ ipAddress: isIP(ip) ? ip : { startsWith: ip } });
  }
  for (const clause of [
    inOrUnknown('outcome', f.outcomes),
    inOrUnknown('actorType', f.actorTypes),
    inOrUnknown('category', f.categories),
    inOrUnknown('severity', f.severities),
    inOrUnknown('integrity', f.integrity, NOT_CHECKED),
  ]) {
    if (clause) and.push(clause);
  }
  if (f.roles?.length) {
    const roles = f.roles.filter((r): r is Role => (Object.values(Role) as string[]).includes(r));
    if (roles.length) {
      // The role written with the entry, else (older entries) the account's role now
      and.push({
        OR: [
          { actorRole: { in: roles } },
          { actorRole: null, user: { is: { role: { in: roles } } } },
        ],
      });
    }
  }
  if (f.requestId) and.push({ requestId: f.requestId.trim() });
  if (f.sessionId) and.push({ sessionId: f.sessionId.trim() });
  if (f.source?.trim()) {
    // The filter's choices are whole sources (exact, its index); "job:" or
    // "webhook:" is every one of that kind
    const source = f.source.trim();
    and.push({ source: source.endsWith(':') ? { startsWith: source } : source });
  }
  const from = f.from ? new Date(f.from) : null;
  const to = f.to ? new Date(f.to) : null;
  if ((from && !isNaN(+from)) || (to && !isNaN(+to))) {
    and.push({
      createdAt: {
        ...(from && !isNaN(+from) ? { gte: from } : {}),
        ...(to && !isNaN(+to) ? { lte: to } : {}),
      },
    });
  }

  const q = f.q?.trim().slice(0, 200);
  if (q) {
    const asAction = q.toUpperCase().replace(/[\s-]+/g, '_');
    const byLabel = listAuditActions()
      .filter((a) => a.label.toLowerCase().includes(q.toLowerCase()))
      .map((a) => a.action);
    // Details and changes as text, within the dates asked (else the last 180 days)
    const since = from && !isNaN(+from) ? from : new Date(Date.now() - 180 * 86_400_000);
    const pattern = `%${likeEscape(q)}%`;
    const inDetails = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "AuditLog"
      WHERE "createdAt" >= ${since}
        AND (details::text ILIKE ${pattern} OR changes::text ILIKE ${pattern})
      ORDER BY "createdAt" DESC
      LIMIT 2000`;
    and.push({
      OR: [
        { action: { contains: asAction } },
        ...(byLabel.length ? [{ action: { in: byLabel } }] : []),
        { entity: { contains: q, mode: 'insensitive' } },
        { entityId: q },
        { reason: { contains: q, mode: 'insensitive' } },
        { requestId: q },
        { sessionId: q },
        { actorId: q },
        { id: q },
        { ipAddress: { startsWith: q } },
        { source: { contains: q, mode: 'insensitive' } },
        { user: { is: peopleWhere(q) } },
        ...(inDetails.length ? [{ id: { in: inDetails.map((r) => r.id) } }] : []),
      ],
    });
  }
  return { AND: and };
}

/** An entry as the page shows it: its label, category, and how it stands against its seal now. */
export function presentEntry(row: EntryRow) {
  const info = auditAction(row.action);
  const category = (row.category as typeof info.category | null) ?? info.category;
  return {
    ...row,
    label: info.label,
    registered: info.registered,
    category,
    categoryLabel: CATEGORY_LABELS[category] ?? category,
    severity: row.severity ?? info.severity,
    retention: row.retention ?? info.retention,
    // The live check, with the key; `integrity` below is the last stored one
    integrity: checkSeal(row),
    storedIntegrity: row.integrity,
    chainSeq: row.chainSeq === null ? null : row.chainSeq.toString(),
  };
}

export type ListSortKey =
  | 'createdAt'
  | 'action'
  | 'entity'
  | 'entityId'
  | 'user'
  | 'ipAddress'
  | 'outcome'
  | 'category'
  | 'severity';

function orderOf(sort?: {
  key: string;
  dir: 'asc' | 'desc';
}): Prisma.AuditLogOrderByWithRelationInput[] {
  const dir = sort?.dir === 'asc' ? 'asc' : 'desc';
  const nulls = { sort: dir, nulls: 'last' } as const;
  const by: Record<string, Prisma.AuditLogOrderByWithRelationInput> = {
    createdAt: { createdAt: dir },
    action: { action: dir },
    entity: { entity: dir },
    entityId: { entityId: nulls },
    user: { user: { email: dir } },
    ipAddress: { ipAddress: nulls },
    outcome: { outcome: nulls },
    category: { category: nulls },
    severity: { severity: nulls },
  };
  return [by[sort?.key ?? 'createdAt'] ?? by.createdAt, { id: dir }];
}

export async function listEntries(args: {
  filters: AuditFilters;
  viewer: AuditViewer;
  page?: number;
  limit?: number;
  sort?: { key: string; dir: 'asc' | 'desc' };
}) {
  const page = Math.max(1, args.page ?? 1);
  const limit = Math.min(Math.max(1, args.limit ?? 50), 200);
  const where = await buildWhere(args.filters, args.viewer);
  const [rows, total] = await prisma.$transaction([
    prisma.auditLog.findMany({
      where,
      select: ENTRY_SELECT,
      orderBy: orderOf(args.sort),
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.auditLog.count({ where }),
  ]);
  const totalPages = Math.ceil(total / limit) || 1;
  return {
    items: rows.map(presentEntry),
    total,
    page,
    limit,
    totalPages,
    hasMore: page < totalPages,
  };
}

/** An entry, and the others from the same request (its request id links them). */
export async function entryDetail(id: string, viewer: AuditViewer) {
  const row = await prisma.auditLog.findFirst({
    where: { AND: [{ id }, scopeWhere(viewer)] },
    select: ENTRY_SELECT,
  });
  if (!row) return null;
  const related = row.requestId
    ? await prisma.auditLog.findMany({
        where: { AND: [{ requestId: row.requestId }, { id: { not: row.id } }, scopeWhere(viewer)] },
        select: ENTRY_SELECT,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 50,
      })
    : [];
  // Its place in the chain: the entries either side
  const neighbours =
    row.chainSeq !== null
      ? await prisma.auditLog.findMany({
          where: { chainSeq: { in: [row.chainSeq - 1n, row.chainSeq + 1n] } },
          select: { id: true, chainSeq: true, chainHash: true, createdAt: true },
        })
      : [];
  return {
    entry: presentEntry(row),
    related: related.map(presentEntry),
    chain: {
      seq: row.chainSeq === null ? null : row.chainSeq.toString(),
      hash: row.chainHash,
      previous: neighbours.find((n) => n.chainSeq === (row.chainSeq ?? 0n) - 1n)?.id ?? null,
      next: neighbours.find((n) => n.chainSeq === (row.chainSeq ?? 0n) + 1n)?.id ?? null,
    },
  };
}

/** Everything that happened to one record: its entries, by its id, under any entity type. */
export async function recordHistory(args: {
  entityId: string;
  entity?: string;
  viewer: AuditViewer;
  page?: number;
  limit?: number;
  filters?: AuditFilters;
}) {
  const filters = { ...(args.filters ?? {}), entityId: undefined, entity: undefined };
  const base = await buildWhere(filters, args.viewer);
  const where: Prisma.AuditLogWhereInput = { AND: [base, { entityId: args.entityId }] };
  const page = Math.max(1, args.page ?? 1);
  const limit = Math.min(Math.max(1, args.limit ?? 50), 200);
  const [rows, total, entities] = await prisma.$transaction([
    prisma.auditLog.findMany({
      where,
      select: ENTRY_SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.auditLog.count({ where }),
    prisma.auditLog.groupBy({
      by: ['entity'],
      where,
      _count: { _all: true },
      orderBy: { entity: 'asc' },
    }),
  ]);
  return {
    entityId: args.entityId,
    entity: args.entity ?? entities[0]?.entity ?? null,
    entities: entities.map((e) => ({
      entity: e.entity,
      count: (e._count as { _all: number })._all,
    })),
    items: rows.map(presentEntry),
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

/**
 * What one person did, and what was done to their account: entries they
 * wrote (kept after their account is deleted, by `actorId`), entries about
 * their account or changing their records (`subjectId`), and sign-ins tried
 * with their email address.
 */
export async function personActivity(args: {
  userId: string;
  viewer: AuditViewer;
  page?: number;
  limit?: number;
  filters?: AuditFilters;
}) {
  const person = await prisma.user.findUnique({ where: { id: args.userId }, select: userSelect });
  const base = await buildWhere(
    { ...(args.filters ?? {}), actorId: undefined, person: undefined },
    args.viewer
  );
  const mine: Prisma.AuditLogWhereInput[] = [
    { actorId: args.userId },
    { performedBy: args.userId },
    { entityId: args.userId },
    { subjectId: args.userId },
  ];
  if (person?.email) {
    for (const email of new Set([person.email, person.email.toLowerCase()])) {
      mine.push({
        action: { startsWith: 'AUTH_' },
        details: { path: ['body', 'email'], equals: email },
      });
    }
  }
  const where: Prisma.AuditLogWhereInput = { AND: [base, { OR: mine }] };
  const page = Math.max(1, args.page ?? 1);
  const limit = Math.min(Math.max(1, args.limit ?? 50), 200);
  const [rows, total, failed] = await prisma.$transaction([
    prisma.auditLog.findMany({
      where,
      select: ENTRY_SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.auditLog.count({ where }),
    prisma.auditLog.count({ where: { AND: [where, { outcome: 'FAILED' }] } }),
  ]);
  return {
    person,
    userId: args.userId,
    items: rows.map(presentEntry),
    total,
    failed,
    page,
    limit,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

/** Entries newer than the last one the live view has (newest first, at most 100). */
export async function liveEntries(args: {
  after?: { at: Date; id: string } | null;
  viewer: AuditViewer;
  filters?: AuditFilters;
}) {
  const base = await buildWhere(args.filters ?? {}, args.viewer);
  const newer: Prisma.AuditLogWhereInput = args.after
    ? {
        OR: [
          { createdAt: { gt: args.after.at } },
          { createdAt: args.after.at, id: { gt: args.after.id } },
        ],
      }
    : { createdAt: { gte: new Date(Date.now() - 15 * 60_000) } };
  const rows = await prisma.auditLog.findMany({
    where: { AND: [base, newer] },
    select: ENTRY_SELECT,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 100,
  });
  const top = rows[0];
  return {
    items: rows.map(presentEntry),
    cursor: top
      ? { at: top.createdAt.toISOString(), id: top.id }
      : args.after
        ? { at: args.after.at.toISOString(), id: args.after.id }
        : null,
  };
}

/**
 * Check entries against their seals now and record the result (the
 * `integrity` column, which the seal doesn't cover): the ids given, or
 * everything a filter matches (at most 5,000).
 */
export async function verifyEntries(args: {
  ids?: string[];
  filters?: AuditFilters;
  viewer: AuditViewer;
}): Promise<{ checked: number; counts: Record<SealStatus, number>; changed: string[] }> {
  const where = args.ids?.length
    ? { AND: [scopeWhere(args.viewer), { id: { in: args.ids.slice(0, 5000) } }] }
    : await buildWhere(args.filters ?? {}, args.viewer);
  const rows = await prisma.auditLog.findMany({
    where,
    select: SEALABLE_SELECT,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 5000,
  });
  const counts = Object.fromEntries(INTEGRITY_STATUSES.map((s) => [s, 0])) as Record<
    SealStatus,
    number
  >;
  const byStatus = new Map<SealStatus, string[]>();
  for (const row of rows) {
    const { status } = checkSeal(row);
    counts[status]++;
    byStatus.set(status, [...(byStatus.get(status) ?? []), row.id]);
  }
  const now = new Date();
  for (const [status, ids] of byStatus) {
    for (let i = 0; i < ids.length; i += 500) {
      await prisma.auditLog.updateMany({
        where: { id: { in: ids.slice(i, i + 500) } },
        data: { integrity: status, integrityCheckedAt: now },
      });
    }
  }
  return { checked: rows.length, counts, changed: byStatus.get('CHANGED') ?? [] };
}

/** What the page's filters offer: every registered action, and what the trail holds. */
export async function auditMeta(viewer: AuditViewer) {
  const scope = scopeWhere(viewer);
  const [actions, entities, sources, roles] = await prisma.$transaction([
    prisma.auditLog.groupBy({
      by: ['action'],
      where: scope,
      _count: { _all: true },
      orderBy: { action: 'asc' },
    }),
    prisma.auditLog.groupBy({
      by: ['entity'],
      where: scope,
      _count: { _all: true },
      orderBy: { entity: 'asc' },
    }),
    prisma.auditLog.groupBy({
      by: ['source'],
      where: { AND: [scope, { source: { not: null } }] },
      _count: { _all: true },
      orderBy: { source: 'asc' },
    }),
    prisma.auditLog.groupBy({
      by: ['actorRole'],
      where: { AND: [scope, { actorRole: { not: null } }] },
      _count: { _all: true },
      orderBy: { actorRole: 'asc' },
    }),
  ]);
  const count = (c: unknown) => (c as { _all: number })._all;
  const inTrail = new Map(actions.map((a) => [a.action, count(a._count)]));
  const hidden = new Set(viewer.sensitive ? [] : SENSITIVE_ACTIONS);
  const registered = listAuditActions().filter(
    (a) =>
      !hidden.has(a.action) && (viewer.role === Role.SUPER_ADMIN || !a.action.startsWith('WA_'))
  );
  const known = new Set(registered.map((a) => a.action));
  const actionList = [
    ...registered.map((a) => ({ ...a, count: inTrail.get(a.action) ?? 0 })),
    // In the trail but no longer registered (older code): still filterable
    ...actions
      .filter((a) => !known.has(a.action))
      .map((a) => ({ ...auditAction(a.action), count: count(a._count) })),
  ];
  return {
    actions: actionList,
    entities: entities.map((e) => ({ entity: e.entity, count: count(e._count) })),
    sources: sources.map((s) => ({ source: s.source, count: count(s._count) })),
    roles: [...new Set([...Object.values(Role), ...roles.map((r) => r.actorRole as string)])],
    categories: AUDIT_CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABELS[c] })),
    severities: AUDIT_SEVERITIES,
    outcomes: [...OUTCOMES, UNKNOWN],
    actorTypes: [...ACTOR_TYPES, UNKNOWN],
    integrity: [...INTEGRITY_STATUSES, NOT_CHECKED],
    sealKey: sealKeyConfigured(),
  };
}

/** Raw conditions matching scopeWhere, for the dashboard's SQL. */
function scopeSql(viewer: AuditViewer): Prisma.Sql {
  const parts: Prisma.Sql[] = [Prisma.sql`TRUE`];
  if (viewer.role !== Role.SUPER_ADMIN) {
    parts.push(Prisma.sql`action NOT LIKE 'WA\\_%' AND entity NOT LIKE 'Wa%'`);
  }
  if (!viewer.sensitive) parts.push(Prisma.sql`action NOT IN (${Prisma.join(SENSITIVE_ACTIONS)})`);
  return Prisma.join(parts, ' AND ');
}

/** The dashboard: activity and failures by day (IST), the busiest, and integrity. */
export async function auditDashboard(viewer: AuditViewer, days = 30) {
  const span = Math.min(Math.max(1, days), 366);
  const since = new Date(Date.now() - span * 86_400_000);
  const scope = scopeSql(viewer);
  const [byDay, topActions, topActors, outcomes, integrity, unchained, lastRun, lastAnchor, size] =
    await Promise.all([
      prisma.$queryRaw<
        Array<{ day: Date; category: string | null; outcome: string | null; n: bigint }>
      >`
        SELECT ((("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata')::date) AS day,
               category, outcome, count(*) AS n
        FROM "AuditLog"
        WHERE "createdAt" >= ${since} AND ${scope}
        GROUP BY 1, 2, 3 ORDER BY 1`,
      prisma.$queryRaw<Array<{ action: string; n: bigint }>>`
        SELECT action, count(*) AS n FROM "AuditLog"
        WHERE "createdAt" >= ${since} AND ${scope}
        GROUP BY action ORDER BY n DESC LIMIT 10`,
      prisma.$queryRaw<Array<{ actor: string; n: bigint }>>`
        SELECT coalesce("actorId", "performedBy") AS actor, count(*) AS n FROM "AuditLog"
        WHERE "createdAt" >= ${since} AND coalesce("actorId", "performedBy") IS NOT NULL AND ${scope}
        GROUP BY 1 ORDER BY n DESC LIMIT 10`,
      prisma.$queryRaw<Array<{ outcome: string | null; n: bigint }>>`
        SELECT outcome, count(*) AS n FROM "AuditLog"
        WHERE "createdAt" >= ${since} AND ${scope} GROUP BY outcome`,
      prisma.$queryRaw<Array<{ integrity: string | null; sealed: boolean; n: bigint }>>`
        SELECT integrity, seal IS NOT NULL AS sealed, count(*) AS n FROM "AuditLog" GROUP BY 1, 2`,
      prisma.auditLog.count({ where: { chainSeq: null } }),
      prisma.auditIntegrityRun.findFirst({ orderBy: { finishedAt: 'desc' } }),
      prisma.auditChainAnchor.findFirst({ orderBy: { day: 'desc' } }),
      prisma.$queryRaw<Array<{ bytes: bigint; rows: bigint }>>`
        SELECT pg_total_relation_size('"AuditLog"') AS bytes,
               (SELECT count(*) FROM "AuditLog") AS rows`,
    ]);
  const people = await prisma.user.findMany({
    where: { id: { in: topActors.map((a) => a.actor) } },
    select: userSelect,
  });
  const byId = new Map(people.map((p) => [p.id, p]));
  const n = (v: bigint) => Number(v);
  const dayKey = (d: Date) => d.toISOString().slice(0, 10);
  const series = new Map<
    string,
    { day: string; total: number; failed: number; byCategory: Record<string, number> }
  >();
  for (const row of byDay) {
    const key = dayKey(row.day);
    const day = series.get(key) ?? { day: key, total: 0, failed: 0, byCategory: {} };
    const count = n(row.n);
    day.total += count;
    if (row.outcome === 'FAILED') day.failed += count;
    const category = row.category ?? 'UNCATEGORISED';
    day.byCategory[category] = (day.byCategory[category] ?? 0) + count;
    series.set(key, day);
  }
  const { failedWrites } = await import('./metrics');
  return {
    days: span,
    activity: [...series.values()],
    outcomes: Object.fromEntries(outcomes.map((o) => [o.outcome ?? UNKNOWN, n(o.n)])),
    topActions: topActions.map((a) => ({
      action: a.action,
      label: auditAction(a.action).label,
      count: n(a.n),
    })),
    topActors: topActors.map((a) => ({
      actorId: a.actor,
      user: byId.get(a.actor) ?? null,
      count: n(a.n),
    })),
    integrity: {
      sealKey: sealKeyConfigured(),
      notSealed: integrity.filter((r) => !r.sealed).reduce((s, r) => s + n(r.n), 0),
      byStatus: integrity.reduce<Record<string, number>>((acc, r) => {
        const key = r.integrity ?? NOT_CHECKED;
        acc[key] = (acc[key] ?? 0) + n(r.n);
        return acc;
      }, {}),
      lastRun,
      unchained,
      lastAnchor: lastAnchor ? { ...lastAnchor, seq: lastAnchor.seq.toString() } : null,
      failedWritesToday: await failedWrites(),
    },
    table: { bytes: n(size[0]?.bytes ?? 0n), rows: n(size[0]?.rows ?? 0n) },
  };
}
