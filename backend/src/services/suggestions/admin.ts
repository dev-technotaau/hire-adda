import {
  Prisma,
  SuggestionStatus,
  type SuggestionOwnerKind,
  type SuggestionSource,
} from '@prisma/client';
import { z } from 'zod';
import logger from '../../config/logger';
import { prisma } from '../../config/prisma';
import { redis } from '../../config/redis';
import { SUGGESTION_GROUP_SEEDS } from '../../data/suggestion-groups';
import { AppError } from '../../middleware/error';
import { listOrderBy, type ListSort } from '../../utils/list-sort';
import { AuditService } from '../audit.service';
import { SUGGESTIONS_TAG, bumpTags } from '../cache-tags';
import { placeSearchCounts } from '../places/place-index';
import {
  ENTRY_REF,
  LIVE_PEOPLE,
  lastReconcile,
  mergeEntries,
  recount,
  unmergeEntry,
  type ReconcileResult,
} from './catalog';
import { SUGGESTION_FIELDS, fieldSpec, rewriteRecord, type OwnerKind } from './fields';
import {
  SUGGESTION_LISTS,
  SUGGESTION_LIST_KEYS,
  cleanSuggestionText,
  isSuggestionList,
  junkReason,
  suggestionKeyOf,
  type SuggestionList,
} from './text';

/**
 * What admins do to the suggestion lists (/super-admin/suggestions, 11 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every entry of every list, whoever brought it in (the starter lists, an
 * admin, people's profiles and jobs, job feeds), with who uses it and how it
 * stands: review what people added, approve or reject, merge spellings,
 * rename, pin, delete what nothing uses, add entries, edit the contextual
 * lists, and rebuild everything from the records. The catalogue's own rules
 * are in catalog.ts; the routes (super-admin-suggestions.routes.ts) check the
 * permissions and write the audit entries.
 */

const ENTITY = 'SuggestionEntry';

/** The lists, by key, with how admins name them. */
export const SUGGESTION_LIST_LABELS: Record<SuggestionList, string> = Object.fromEntries(
  SUGGESTION_LIST_KEYS.map((k) => [k, SUGGESTION_LISTS[k].label])
) as Record<SuggestionList, string>;

/** The kinds of contextual list, and where the forms show each. */
export const SUGGESTION_GROUP_FAMILIES: Record<string, { label: string; shownWhere: string }> = {
  degree_by_level: {
    label: 'Degrees by education level',
    shownWhere: 'Education → Degree, once the level is chosen (onboarding and profile)',
  },
  branch_by_degree: {
    label: 'Branches by degree',
    shownWhere:
      'Education → Branch / Major once the degree is typed; the job forms’ education fields',
  },
  specialization_by_branch: {
    label: 'Specialisations by branch',
    shownWhere: 'Education → Specialisation, once the branch is typed',
  },
  issuer_by_certification: {
    label: 'Certification issuers',
    shownWhere: 'Certifications → Issuing organisation, once the certification is typed',
  },
  specialties_by_industry: {
    label: 'Company specialties by industry',
    shownWhere: 'Company onboarding and profile → Specialties, once the industry is chosen',
  },
  tech_by_industry: {
    label: 'Tech stack by industry',
    shownWhere: 'Company onboarding and profile → Tech stack, once the industry is chosen',
  },
  products_by_industry: {
    label: 'Products & services by industry',
    shownWhere: 'Company profile → Products & services, once the industry is chosen',
  },
  contact_designations: {
    label: 'Contact designations',
    shownWhere: 'The company’s contact person and the job forms’ contact designation',
  },
};

const GROUPS = new Map(SUGGESTION_GROUP_SEEDS.map((g) => [g.key, g]));

const csv = (value: string | undefined) =>
  (value ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);

const STATUSES = Object.values(SuggestionStatus) as string[];
const SOURCES = ['SEED', 'ADMIN', 'USER', 'JOB_FEED'];

// ── Listing ───────────────────────────────────────────────────────────────

/** The filters the list and the bulk actions share. */
export const entryFilterSchema = z.object({
  list: z.string().max(40).optional(),
  /** Comma list of statuses */
  status: z.string().max(80).optional(),
  /** Comma list of sources */
  source: z.string().max(80).optional(),
  live: z.enum(['yes', 'no']).optional(),
  /** Who uses it: people, open jobs, anyone, no one */
  used: z.enum(['people', 'jobs', 'any', 'none']).optional(),
  pinned: z.enum(['yes', 'no']).optional(),
  /** The review queue: what people added, waiting for review */
  review: z.enum(['people', 'feeds', 'all']).optional(),
  region: z.string().max(10).optional(),
  q: z.string().trim().max(120).optional(),
});
export type EntryFilter = z.infer<typeof entryFilterSchema>;

export const entryListQuerySchema = entryFilterSchema.extend({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  sortBy: z.string().max(40).optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
});
export type EntryListQuery = z.infer<typeof entryListQuerySchema>;

/** The Prisma filter for a list query. */
export function entryWhere(f: EntryFilter): Prisma.SuggestionEntryWhereInput {
  const and: Prisma.SuggestionEntryWhereInput[] = [];
  if (f.list) and.push({ category: f.list });
  const statuses = csv(f.status).filter((s) => STATUSES.includes(s)) as SuggestionStatus[];
  if (statuses.length > 0) and.push({ status: { in: statuses } });
  const sources = csv(f.source).filter((s) => SOURCES.includes(s));
  if (sources.length > 0) and.push({ source: { in: sources as SuggestionSource[] } });
  if (f.live) and.push({ live: f.live === 'yes' });
  if (f.pinned) and.push({ pinned: f.pinned === 'yes' });
  if (f.used === 'people') and.push({ peopleCount: { gt: 0 } });
  if (f.used === 'jobs') and.push({ jobCount: { gt: 0 } });
  if (f.used === 'any') and.push({ useCount: { gt: 0 } });
  if (f.used === 'none') and.push({ useCount: 0 });
  if (f.review) {
    and.push({ status: SuggestionStatus.PENDING });
    if (f.review === 'people') and.push({ source: 'USER' });
    if (f.review === 'feeds') and.push({ source: 'JOB_FEED' });
  }
  if (f.region) and.push({ region: f.region });
  if (f.q) {
    const q = f.q;
    and.push({
      OR: [
        { text: { contains: q, mode: 'insensitive' } },
        { key: { contains: suggestionKeyOf(q) } },
        {
          spellings: {
            some: { status: SuggestionStatus.MERGED, text: { contains: q, mode: 'insensitive' } },
          },
        },
      ],
    });
  }
  return and.length > 0 ? { AND: and } : {};
}

const ENTRY_ROW = {
  id: true,
  category: true,
  text: true,
  status: true,
  source: true,
  live: true,
  pinned: true,
  region: true,
  parent: true,
  candidateCount: true,
  companyCount: true,
  jobCount: true,
  feedCount: true,
  peopleCount: true,
  useCount: true,
  lastUsedAt: true,
  reviewedAt: true,
  reviewedById: true,
  reviewNote: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  mergedInto: { select: { id: true, text: true } },
  _count: {
    select: {
      spellings: { where: { status: SuggestionStatus.MERGED } },
      groupItems: true,
    },
  },
} satisfies Prisma.SuggestionEntrySelect;

type EntryRowData = Prisma.SuggestionEntryGetPayload<{ select: typeof ENTRY_ROW }>;

/** People's names, by user id (reviewers, creators). */
async function namesOf(ids: Array<string | null | undefined>): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (wanted.length === 0) return new Map();
  const users = await prisma.user.findMany({
    where: { id: { in: wanted } },
    select: { id: true, firstName: true, lastName: true, email: true },
  });
  return new Map(
    users.map((u) => [u.id, `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() || u.email])
  );
}

function present(row: EntryRowData, names: Map<string, string>) {
  const { _count, mergedInto, reviewedById, createdById, ...rest } = row;
  return {
    ...rest,
    listLabel: isSuggestionList(row.category) ? SUGGESTION_LIST_LABELS[row.category] : row.category,
    mergedInto,
    spellingCount: _count.spellings,
    groupCount: _count.groupItems,
    reviewedBy: reviewedById ? { id: reviewedById, name: names.get(reviewedById) ?? null } : null,
    createdBy: createdById ? { id: createdById, name: names.get(createdById) ?? null } : null,
  };
}

const SORTS: Record<
  string,
  (o: Prisma.SortOrder) => Prisma.SuggestionEntryOrderByWithRelationInput
> = {
  text: (o) => ({ text: o }),
  list: (o) => ({ category: o }),
  status: (o) => ({ status: o }),
  source: (o) => ({ source: o }),
  people: (o) => ({ peopleCount: o }),
  candidates: (o) => ({ candidateCount: o }),
  companies: (o) => ({ companyCount: o }),
  jobs: (o) => ({ jobCount: o }),
  uses: (o) => ({ useCount: o }),
  createdAt: (o) => ({ createdAt: o }),
  updatedAt: (o) => ({ updatedAt: o }),
  lastUsedAt: (o) => ({ lastUsedAt: { sort: o, nulls: 'last' } }),
  reviewedAt: (o) => ({ reviewedAt: { sort: o, nulls: 'last' } }),
};

export async function listEntries(query: EntryListQuery) {
  const where = entryWhere(query);
  const sort: ListSort | undefined = query.sortBy
    ? { sortBy: query.sortBy, sortOrder: query.sortOrder === 'desc' ? 'desc' : 'asc' }
    : undefined;
  const fallback: Prisma.SuggestionEntryOrderByWithRelationInput[] = query.review
    ? [{ createdAt: 'desc' }]
    : [{ useCount: 'desc' }, { text: 'asc' }];
  const orderBy = listOrderBy(sort, SORTS, fallback, (o) => ({ id: o }));
  const [total, rows] = await Promise.all([
    prisma.suggestionEntry.count({ where }),
    prisma.suggestionEntry.findMany({
      where,
      orderBy,
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      select: ENTRY_ROW,
    }),
  ]);
  const names = await namesOf(rows.flatMap((r) => [r.reviewedById, r.createdById]));
  return {
    items: rows.map((r) => present(r, names)),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

/**
 * Every list with its numbers, the review queue and the last rebuild, and
 * the place search's own numbers: its places come from government data, not
 * these lists (8 Dec 2026).
 */
export async function listsOverview() {
  const rows = await prisma.$queryRaw<
    Array<{ category: string; status: string; source: string; live: boolean; n: number }>
  >`
    SELECT "category", "status"::text AS "status", "source"::text AS "source", "live",
      COUNT(*)::int AS n
    FROM "SuggestionEntry"
    GROUP BY 1, 2, 3, 4`;
  const lists = new Map<
    string,
    {
      list: string;
      label: string;
      total: number;
      live: number;
      approved: number;
      waiting: number;
      waitingFromPeople: number;
      waitingFromFeeds: number;
      rejected: number;
      spellings: number;
      addedByPeople: number;
    }
  >();
  const blank = (list: string) => ({
    list,
    label: isSuggestionList(list) ? SUGGESTION_LIST_LABELS[list] : list,
    total: 0,
    live: 0,
    approved: 0,
    waiting: 0,
    waitingFromPeople: 0,
    waitingFromFeeds: 0,
    rejected: 0,
    spellings: 0,
    addedByPeople: 0,
  });
  for (const key of SUGGESTION_LIST_KEYS) lists.set(key, blank(key));
  for (const r of rows) {
    const l = lists.get(r.category) ?? blank(r.category);
    lists.set(r.category, l);
    if (r.status !== 'MERGED') l.total += r.n;
    if (r.live) l.live += r.n;
    if (r.status === 'APPROVED') l.approved += r.n;
    if (r.status === 'PENDING') {
      l.waiting += r.n;
      if (r.source === 'USER') l.waitingFromPeople += r.n;
      if (r.source === 'JOB_FEED') l.waitingFromFeeds += r.n;
    }
    if (r.status === 'REJECTED') l.rejected += r.n;
    if (r.status === 'MERGED') l.spellings += r.n;
    if (r.source === 'USER' && r.status !== 'MERGED') l.addedByPeople += r.n;
  }
  const all = [...lists.values()];
  const sum = (k: keyof (typeof all)[number]) =>
    all.reduce((n, l) => n + (typeof l[k] === 'number' ? (l[k] as number) : 0), 0);
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const [addedThisWeek, groupItems, placeSearch] = await Promise.all([
    prisma.suggestionEntry.count({
      where: { source: { in: ['USER', 'JOB_FEED'] }, createdAt: { gte: weekAgo } },
    }),
    prisma.suggestionGroupItem.count(),
    placeSearchCounts(),
  ]);
  return {
    lists: all,
    totals: {
      entries: sum('total'),
      live: sum('live'),
      approved: sum('approved'),
      waiting: sum('waiting'),
      waitingFromPeople: sum('waitingFromPeople'),
      waitingFromFeeds: sum('waitingFromFeeds'),
      rejected: sum('rejected'),
      spellings: sum('spellings'),
      addedThisWeek,
      contextualLists: SUGGESTION_GROUP_SEEDS.length,
      contextualItems: groupItems,
    },
    liveRule: { people: LIVE_PEOPLE },
    rebuild: await rebuildStatus(),
    placeSearch,
  };
}

// ── One entry ─────────────────────────────────────────────────────────────

async function entryOr404(id: string) {
  const entry = await prisma.suggestionEntry.findUnique({ where: { id }, select: ENTRY_ROW });
  if (!entry) throw new AppError('No such entry', 404, 'NOT_FOUND');
  return entry;
}

export async function entryDetail(id: string) {
  const entry = await entryOr404(id);
  const [spellings, groups, byField, names] = await Promise.all([
    prisma.suggestionEntry.findMany({
      where: { mergedIntoId: id, status: SuggestionStatus.MERGED },
      orderBy: { text: 'asc' },
      select: { id: true, text: true, source: true, createdAt: true },
    }),
    prisma.suggestionGroupItem.findMany({
      where: { entryId: id },
      select: { groupKey: true, position: true },
    }),
    prisma.$queryRaw<Array<{ ownerKind: string; field: string; fromFeed: boolean; n: number }>>`
      SELECT "ownerKind"::text AS "ownerKind", "field", "fromFeed",
        COUNT(DISTINCT "ownerId")::int AS n
      FROM "SuggestionUse"
      WHERE "entryId" = ${id}
      GROUP BY 1, 2, 3
      ORDER BY n DESC`,
    namesOf([entry.reviewedById, entry.createdById]),
  ]);
  // How many records hold each spelling (its own and the merged ones)
  const spellingUses = await prisma.$queryRaw<Array<{ rawEntryId: string; n: number }>>`
    SELECT "rawEntryId", COUNT(DISTINCT ("ownerKind"::text || ':' || "ownerId"))::int AS n
    FROM "SuggestionUse"
    WHERE "entryId" = ${id}
    GROUP BY 1`;
  const usesBySpelling = new Map(spellingUses.map((s) => [s.rawEntryId, s.n]));
  return {
    entry: present(entry, names),
    ownUses: usesBySpelling.get(id) ?? 0,
    spellings: spellings.map((s) => ({ ...s, uses: usesBySpelling.get(s.id) ?? 0 })),
    groups: groups.map((g) => {
      const seed = GROUPS.get(g.groupKey);
      return {
        key: g.groupKey,
        label: seed?.label ?? g.groupKey,
        family: seed?.family ?? null,
        position: g.position,
      };
    }),
    usage: byField.map((u) => ({
      kind: u.ownerKind,
      field: u.field,
      label: fieldSpec(u.ownerKind as OwnerKind, u.field)?.label ?? u.field,
      fromFeed: u.fromFeed,
      count: u.n,
    })),
  };
}

export const entryUsesQuerySchema = z.object({
  kind: z.enum(['CANDIDATE', 'COMPANY', 'JOB']).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type EntryUsesQuery = z.infer<typeof entryUsesQuerySchema>;

/**
 * The records using an entry (any of its spellings), newest first: their
 * kind, name and fields, and the spelling each wrote. A candidate's name
 * only for staff who may see candidates (`seesCandidates`).
 */
export async function entryUses(id: string, query: EntryUsesQuery, seesCandidates: boolean) {
  await entryOr404(id);
  const kindFilter = query.kind
    ? Prisma.sql`AND u."ownerKind" = ${query.kind}::"SuggestionOwnerKind"`
    : Prisma.empty;
  const offset = (query.page - 1) * query.pageSize;
  const [rows, totals] = await Promise.all([
    prisma.$queryRaw<
      Array<{
        kind: SuggestionOwnerKind;
        ownerId: string;
        fromFeed: boolean;
        fields: string[];
        spellings: string[];
        since: Date;
      }>
    >`
      SELECT u."ownerKind" AS kind, u."ownerId" AS "ownerId", bool_or(u."fromFeed") AS "fromFeed",
        array_agg(DISTINCT u."field") AS fields, array_agg(DISTINCT r."text") AS spellings,
        MIN(u."createdAt") AS since
      FROM "SuggestionUse" u
      JOIN "SuggestionEntry" r ON r.id = u."rawEntryId"
      WHERE u."entryId" = ${id} ${kindFilter}
      GROUP BY u."ownerKind", u."ownerId"
      ORDER BY since DESC, u."ownerId"
      LIMIT ${query.pageSize} OFFSET ${offset}`,
    prisma.$queryRaw<Array<{ n: number }>>`
      SELECT COUNT(*)::int AS n FROM (
        SELECT DISTINCT u."ownerKind", u."ownerId" FROM "SuggestionUse" u
        WHERE u."entryId" = ${id} ${kindFilter}
      ) t`,
  ]);
  const ids = (kind: SuggestionOwnerKind) =>
    rows.filter((r) => r.kind === kind).map((r) => r.ownerId);
  const [candidates, companies, jobs] = await Promise.all([
    ids('CANDIDATE').length
      ? prisma.candidateProfile.findMany({
          where: { id: { in: ids('CANDIDATE') } },
          select: { id: true, userId: true, user: { select: { firstName: true, lastName: true } } },
        })
      : [],
    ids('COMPANY').length
      ? prisma.companyProfile.findMany({
          where: { id: { in: ids('COMPANY') } },
          select: { id: true, userId: true, companyName: true, slug: true, claimStatus: true },
        })
      : [],
    ids('JOB').length
      ? prisma.jobPost.findMany({
          where: { id: { in: ids('JOB') } },
          select: {
            id: true,
            title: true,
            slug: true,
            origin: true,
            isConfidential: true,
            company: { select: { companyName: true } },
          },
        })
      : [],
  ]);
  const candidateBy = new Map(candidates.map((c) => [c.id, c]));
  const companyBy = new Map(companies.map((c) => [c.id, c]));
  const jobBy = new Map(jobs.map((j) => [j.id, j]));
  const fieldLabel = (kind: OwnerKind, field: string) => fieldSpec(kind, field)?.label ?? field;
  return {
    items: rows.map((r) => {
      const base = {
        kind: r.kind,
        id: r.ownerId,
        fromFeed: r.fromFeed,
        fields: r.fields.map((f) => fieldLabel(r.kind, f)),
        spellings: r.spellings,
        since: r.since,
      };
      if (r.kind === 'CANDIDATE') {
        const c = candidateBy.get(r.ownerId);
        return {
          ...base,
          name: seesCandidates
            ? `${c?.user?.firstName ?? ''} ${c?.user?.lastName ?? ''}`.trim() || 'A candidate'
            : 'A candidate',
          userId: seesCandidates ? (c?.userId ?? null) : null,
          detail: null,
        };
      }
      if (r.kind === 'COMPANY') {
        const c = companyBy.get(r.ownerId);
        return {
          ...base,
          name: c?.companyName ?? 'A company',
          userId: c?.userId ?? null,
          slug: c?.slug ?? null,
          detail: c?.claimStatus === 'UNCLAIMED' ? 'Created by a job feed' : null,
        };
      }
      const j = jobBy.get(r.ownerId);
      return {
        ...base,
        name: j?.title ?? 'A job',
        slug: j?.slug ?? null,
        userId: null,
        detail: j
          ? `${j.origin === 'EXTERNAL' ? 'External job' : 'Native job'}${
              j.isConfidential ? '' : j.company?.companyName ? ` · ${j.company.companyName}` : ''
            }`
          : null,
      };
    }),
    total: totals[0]?.n ?? 0,
    page: query.page,
    pageSize: query.pageSize,
  };
}

/** The audit trail of an entry: its own entries, and bulk actions that named it. */
export async function entryHistory(id: string) {
  const rows = await prisma.$queryRaw<
    Array<{
      id: string;
      action: string;
      performedBy: string | null;
      details: Prisma.JsonValue;
      outcome: string | null;
      createdAt: Date;
    }>
  >`
    SELECT "id", "action", "performedBy", "details", "outcome", "createdAt"
    FROM "AuditLog"
    WHERE "entity" = ${ENTITY}
      AND ("entityId" = ${id} OR "details"::text LIKE ${`%${id}%`})
    ORDER BY "createdAt" DESC
    LIMIT 100`;
  const names = await namesOf(rows.map((r) => r.performedBy));
  return rows.map((r) => ({
    id: r.id,
    action: r.action,
    outcome: r.outcome,
    at: r.createdAt,
    by: r.performedBy ? { id: r.performedBy, name: names.get(r.performedBy) ?? null } : null,
    details: r.details,
  }));
}

// ── Adding entries ────────────────────────────────────────────────────────

function listOr400(list: string): SuggestionList {
  if (!isSuggestionList(list)) throw new AppError('No such list', 400, 'UNKNOWN_LIST');
  return list;
}

/** A value an admin types: the same rules as people's, but one letter is allowed ("R"). */
function adminTextOr400(text: string, list: SuggestionList): string {
  const clean = cleanSuggestionText(text);
  if (!clean) throw new AppError('Type the entry', 400, 'EMPTY');
  const reason = clean.length === 1 ? null : junkReason(clean, list);
  if (reason) throw new AppError(`“${clean}” can’t be an entry: ${reason}`, 400, 'NOT_A_VALUE');
  return clean;
}

function existsError(entry: { id: string; text: string; status: SuggestionStatus }) {
  return Object.assign(
    new AppError(`“${entry.text}” is already in this list`, 409, 'ENTRY_EXISTS'),
    { details: { id: entry.id, text: entry.text, status: entry.status } }
  );
}

export const createEntrySchema = z.object({
  list: z.string().min(1).max(40),
  text: z.string().trim().min(1).max(200),
  region: z.string().trim().max(10).nullable().optional(),
  parent: z.string().trim().max(120).nullable().optional(),
  pinned: z.boolean().optional(),
});

/** An admin's new entry: approved and offered to everyone at once. */
export async function createEntry(input: z.infer<typeof createEntrySchema>, actorId: string) {
  const list = listOr400(input.list);
  const text = adminTextOr400(input.text, list);
  const key = suggestionKeyOf(text);
  const existing = await prisma.suggestionEntry.findUnique({
    where: { category_key: { category: list, key } },
    select: { id: true, text: true, status: true },
  });
  if (existing) throw existsError(existing);
  const entry = await prisma.suggestionEntry.create({
    data: {
      category: list,
      key,
      text,
      status: SuggestionStatus.APPROVED,
      source: 'ADMIN',
      live: true,
      pinned: input.pinned ?? false,
      region: input.region || null,
      parent: input.parent || null,
      createdById: actorId,
      reviewedById: actorId,
      reviewedAt: new Date(),
    },
    select: { id: true },
  });
  return entryOr404(entry.id).then(async (row) => present(row, await namesOf([actorId])));
}

export const importEntriesSchema = z.object({
  list: z.string().min(1).max(40),
  /** One entry per line, up to 2,000 */
  texts: z.array(z.string().max(200)).min(1).max(2000),
});

/**
 * Many entries at once (one per line): each new one approved, each already
 * there and waiting for review approved too; what can't be an entry is
 * reported, not added.
 */
export async function importEntries(input: z.infer<typeof importEntriesSchema>, actorId: string) {
  const list = listOr400(input.list);
  const refused: Array<{ text: string; reason: string }> = [];
  const wanted = new Map<string, string>();
  for (const raw of input.texts) {
    const text = cleanSuggestionText(raw);
    if (!text) continue;
    const reason = text.length === 1 ? null : junkReason(text, list);
    if (reason) {
      refused.push({ text, reason });
      continue;
    }
    const key = suggestionKeyOf(text);
    if (!wanted.has(key)) wanted.set(key, text);
  }
  const existing = await prisma.suggestionEntry.findMany({
    where: { category: list, key: { in: [...wanted.keys()] } },
    select: { id: true, key: true, status: true },
  });
  const have = new Map(existing.map((e) => [e.key, e]));
  const fresh = [...wanted.entries()].filter(([key]) => !have.has(key));
  const now = new Date();
  if (fresh.length > 0) {
    await prisma.suggestionEntry.createMany({
      data: fresh.map(([key, text]) => ({
        category: list,
        key,
        text,
        status: SuggestionStatus.APPROVED,
        source: 'ADMIN' as const,
        live: true,
        createdById: actorId,
        reviewedById: actorId,
        reviewedAt: now,
      })),
      skipDuplicates: true,
    });
  }
  const waiting = existing.filter((e) => e.status === SuggestionStatus.PENDING).map((e) => e.id);
  if (waiting.length > 0) {
    await prisma.suggestionEntry.updateMany({
      where: { id: { in: waiting } },
      data: { status: SuggestionStatus.APPROVED, reviewedById: actorId, reviewedAt: now },
    });
    await recount(waiting);
  }
  return {
    added: fresh.length,
    approved: waiting.length,
    alreadyThere: existing.length - waiting.length,
    refused,
  };
}

// ── Editing ───────────────────────────────────────────────────────────────

export const updateEntrySchema = z
  .object({
    text: z.string().trim().min(1).max(200).optional(),
    region: z.string().trim().max(10).nullable().optional(),
    parent: z.string().trim().max(120).nullable().optional(),
    pinned: z.boolean().optional(),
    note: z.string().trim().max(500).nullable().optional(),
    /** Also change the old spelling in the profiles, jobs and companies that use it */
    updateRecords: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).some((k) => k !== 'updateRecords'), {
    message: 'Nothing to change',
  });

/**
 * Change an entry: rename it (the old spelling stays as another spelling of
 * it, so what records hold and what people type still finds it), its place
 * details, its pin or its note. A new name another entry of the list already
 * has is refused with that entry, to merge instead.
 */
export async function updateEntry(
  id: string,
  input: z.infer<typeof updateEntrySchema>,
  actorId: string
) {
  const entry = await entryOr404(id);
  if (entry.status === SuggestionStatus.MERGED && input.text) {
    throw new AppError('Rename the entry this is a spelling of instead', 400, 'IS_SPELLING');
  }
  const data: Prisma.SuggestionEntryUpdateInput = {};
  if (input.region !== undefined) data.region = input.region || null;
  if (input.parent !== undefined) data.parent = input.parent || null;
  if (input.pinned !== undefined) data.pinned = input.pinned;
  if (input.note !== undefined) data.reviewNote = input.note || null;

  let renamedFrom: { text: string; key: string } | null = null;
  if (input.text !== undefined) {
    const list = listOr400(entry.category);
    const text = adminTextOr400(input.text, list);
    const key = suggestionKeyOf(text);
    const current = await prisma.suggestionEntry.findUnique({
      where: { id },
      select: { key: true, text: true },
    });
    if (current && key !== current.key) {
      const clash = await prisma.suggestionEntry.findUnique({
        where: { category_key: { category: entry.category, key } },
        select: { id: true, text: true, status: true },
      });
      if (clash) throw existsError(clash);
      renamedFrom = { text: current.text, key: current.key };
    }
    data.text = text;
    if (renamedFrom) data.key = key;
  }

  await prisma.$transaction(async (tx) => {
    await tx.suggestionEntry.update({ where: { id }, data });
    if (renamedFrom) {
      // The old spelling: another spelling of the renamed entry
      await tx.suggestionEntry.create({
        data: {
          category: entry.category,
          key: renamedFrom.key,
          text: renamedFrom.text,
          status: SuggestionStatus.MERGED,
          source: 'ADMIN',
          mergedIntoId: id,
          createdById: actorId,
          reviewedById: actorId,
          reviewedAt: new Date(),
        },
      });
    }
  });
  let rewrite: { queued: boolean } | null = null;
  if (renamedFrom && input.updateRecords && input.text) {
    rewrite = await queueRecordRewrite(
      {
        list: entry.category,
        sourceIds: [id],
        fromKeys: [renamedFrom.key],
        toText: cleanSuggestionText(input.text),
      },
      actorId
    );
  }
  const row = await entryOr404(id);
  return { entry: present(row, await namesOf([row.reviewedById, row.createdById])), rewrite };
}

// ── Review ────────────────────────────────────────────────────────────────

export const reviewSchema = z.object({ note: z.string().trim().max(500).nullable().optional() });

type ReviewAction = 'approve' | 'reject' | 'review';

const REVIEW_TO: Record<ReviewAction, SuggestionStatus> = {
  approve: SuggestionStatus.APPROVED,
  reject: SuggestionStatus.REJECTED,
  review: SuggestionStatus.PENDING,
};

/**
 * Approve (offered to everyone), reject (to no one) or send back to review
 * (offered once 2 people or an open job use it). Spellings are skipped:
 * undo the merge first.
 */
export async function reviewEntries(
  ids: string[],
  action: ReviewAction,
  actorId: string,
  note?: string | null
): Promise<{ changed: number; skipped: number }> {
  const entries = await prisma.suggestionEntry.findMany({
    where: { id: { in: ids } },
    select: { id: true, status: true },
  });
  const to = REVIEW_TO[action];
  const eligible = entries
    .filter((e) => e.status !== SuggestionStatus.MERGED && e.status !== to)
    .map((e) => e.id);
  if (eligible.length > 0) {
    await prisma.suggestionEntry.updateMany({
      where: { id: { in: eligible } },
      data: {
        status: to,
        reviewedById: action === 'review' ? null : actorId,
        reviewedAt: action === 'review' ? null : new Date(),
        ...(note !== undefined ? { reviewNote: note || null } : {}),
        ...(action === 'reject' ? { pinned: false } : {}),
      },
    });
    await recount(eligible);
  }
  return { changed: eligible.length, skipped: ids.length - eligible.length };
}

export async function reviewEntry(
  id: string,
  action: ReviewAction,
  actorId: string,
  note?: string | null
) {
  const entry = await entryOr404(id);
  if (entry.status === SuggestionStatus.MERGED) {
    throw new AppError('This is another spelling: undo the merge first', 400, 'IS_SPELLING');
  }
  await reviewEntries([id], action, actorId, note);
  const row = await entryOr404(id);
  return present(row, await namesOf([row.reviewedById, row.createdById]));
}

// ── Merging ───────────────────────────────────────────────────────────────

export const mergeSchema = z.object({
  targetId: z.string().uuid(),
  /** Also change the merged spellings in the profiles, jobs and companies that use them */
  updateRecords: z.boolean().optional(),
});

/**
 * Merge these entries into one of the same list: each becomes another
 * spelling of it (its uses count there, typing it saves the target, and its
 * own spellings follow). The target is approved: an admin chose it.
 */
export async function mergeInto(
  ids: string[],
  targetId: string,
  actorId: string,
  opts: { updateRecords?: boolean } = {}
): Promise<{ merged: number; skipped: number; rewrite: { queued: boolean } | null }> {
  let target = await prisma.suggestionEntry.findUnique({
    where: { id: targetId },
    select: ENTRY_REF,
  });
  if (!target) throw new AppError('No such entry to merge into', 404, 'NOT_FOUND');
  if (target.status === SuggestionStatus.MERGED && target.mergedIntoId) {
    target = await prisma.suggestionEntry.findUnique({
      where: { id: target.mergedIntoId },
      select: ENTRY_REF,
    });
    if (!target) throw new AppError('No such entry to merge into', 404, 'NOT_FOUND');
  }
  if (target.status === SuggestionStatus.REJECTED) {
    throw new AppError('Approve the entry before merging into it', 400, 'TARGET_REJECTED');
  }
  const sources = await prisma.suggestionEntry.findMany({
    where: { id: { in: ids }, category: target.category, NOT: { id: target.id } },
    select: { id: true, key: true },
  });
  // Their own spellings follow them, and their records' spellings with them
  const spellingKeys = await prisma.suggestionEntry.findMany({
    where: { mergedIntoId: { in: sources.map((s) => s.id) } },
    select: { id: true, key: true },
  });
  for (const s of sources) await mergeEntries(s.id, target.id);
  if (target.status === SuggestionStatus.PENDING) {
    await prisma.suggestionEntry.update({
      where: { id: target.id },
      data: { status: SuggestionStatus.APPROVED, reviewedById: actorId, reviewedAt: new Date() },
    });
    await recount([target.id]);
  }
  let rewrite: { queued: boolean } | null = null;
  if (opts.updateRecords && sources.length > 0) {
    rewrite = await queueRecordRewrite(
      {
        list: target.category,
        sourceIds: [...sources, ...spellingKeys].map((s) => s.id),
        fromKeys: [...sources, ...spellingKeys].map((s) => s.key),
        toText: target.text,
      },
      actorId
    );
  }
  return { merged: sources.length, skipped: ids.length - sources.length, rewrite };
}

export async function unmerge(id: string) {
  const entry = await entryOr404(id);
  if (entry.status !== SuggestionStatus.MERGED) {
    throw new AppError('This entry isn’t merged into another', 400, 'NOT_MERGED');
  }
  await unmergeEntry(id);
  const row = await entryOr404(id);
  return present(row, await namesOf([row.reviewedById, row.createdById]));
}

// ── Pinning and deleting ──────────────────────────────────────────────────

export async function pinEntries(ids: string[], pinned: boolean) {
  const res = await prisma.suggestionEntry.updateMany({
    where: {
      id: { in: ids },
      ...(pinned ? { status: { in: [SuggestionStatus.APPROVED, SuggestionStatus.PENDING] } } : {}),
    },
    data: { pinned },
  });
  return { changed: res.count, skipped: ids.length - res.count };
}

/**
 * Delete entries nothing uses: no record holds them, no other spelling and
 * no contextual list points at them. A deleted starter value is not brought
 * back; a value someone types later comes back as new, for review. The rest
 * are left, with why: reject those instead.
 */
export async function deleteEntries(ids: string[]) {
  const entries = await prisma.suggestionEntry.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      text: true,
      _count: {
        select: { rawUses: true, uses: true, spellings: true, groupItems: true },
      },
    },
  });
  const deletable: string[] = [];
  const kept: Array<{ id: string; text: string; reason: string }> = [];
  for (const e of entries) {
    if (e._count.rawUses + e._count.uses > 0) {
      kept.push({ id: e.id, text: e.text, reason: 'records use it' });
    } else if (e._count.spellings > 0) {
      kept.push({ id: e.id, text: e.text, reason: 'other spellings are merged into it' });
    } else if (e._count.groupItems > 0) {
      kept.push({ id: e.id, text: e.text, reason: 'a contextual list shows it' });
    } else deletable.push(e.id);
  }
  if (deletable.length > 0) {
    await prisma.suggestionEntry.deleteMany({ where: { id: { in: deletable } } });
  }
  return { deleted: deletable.length, kept };
}

// ── Bulk actions ──────────────────────────────────────────────────────────

/** The most entries one bulk action takes (a whole filter included). */
export const BULK_MAX = 5000;

export const bulkSchema = z
  .object({
    action: z.enum(['approve', 'reject', 'review', 'pin', 'unpin', 'merge', 'delete']),
    ids: z.array(z.string().uuid()).max(BULK_MAX).optional(),
    filter: entryFilterSchema.optional(),
    targetId: z.string().uuid().optional(),
    note: z.string().trim().max(500).nullable().optional(),
    updateRecords: z.boolean().optional(),
  })
  .refine((v) => Boolean(v.ids?.length) !== Boolean(v.filter), {
    message: 'Send either ids or a filter',
  })
  .refine((v) => v.action !== 'merge' || Boolean(v.targetId), {
    message: 'Merging needs the entry to merge into',
  });
export type BulkInput = z.infer<typeof bulkSchema>;

/** The permission each bulk action needs (the routes check it). */
export const BULK_PERMISSION: Record<BulkInput['action'], string> = {
  approve: 'suggestions.review',
  reject: 'suggestions.review',
  review: 'suggestions.review',
  pin: 'suggestions.edit',
  unpin: 'suggestions.edit',
  merge: 'suggestions.edit',
  delete: 'suggestions.delete',
};

/** The entries a bulk action names: its ids, or every entry its filter matches. */
async function bulkIds(input: BulkInput): Promise<string[]> {
  if (input.ids?.length) return input.ids;
  const rows = await prisma.suggestionEntry.findMany({
    where: entryWhere(input.filter ?? {}),
    select: { id: true },
    orderBy: { id: 'asc' },
    take: BULK_MAX + 1,
  });
  if (rows.length > BULK_MAX) {
    throw new AppError(
      `The filter matches more than ${BULK_MAX.toLocaleString('en-IN')} entries: narrow it first`,
      400,
      'TOO_MANY'
    );
  }
  return rows.map((r) => r.id);
}

export async function bulk(input: BulkInput, actorId: string) {
  const ids = await bulkIds(input);
  switch (input.action) {
    case 'approve':
    case 'reject':
    case 'review':
      return {
        action: input.action,
        ...(await reviewEntries(ids, input.action, actorId, input.note)),
      };
    case 'pin':
    case 'unpin':
      return { action: input.action, ...(await pinEntries(ids, input.action === 'pin')) };
    case 'merge': {
      const r = await mergeInto(ids, input.targetId as string, actorId, {
        updateRecords: input.updateRecords,
      });
      return { action: input.action, changed: r.merged, skipped: r.skipped, rewrite: r.rewrite };
    }
    case 'delete': {
      const r = await deleteEntries(ids);
      return { action: input.action, changed: r.deleted, skipped: r.kept.length, kept: r.kept };
    }
  }
}

// ── Contextual lists ──────────────────────────────────────────────────────

/** Every contextual list, by kind, with how many entries each holds and shows. */
export async function groupsOverview() {
  const counts = await prisma.$queryRaw<Array<{ groupKey: string; total: number; shown: number }>>`
    SELECT g."groupKey" AS "groupKey", COUNT(*)::int AS total,
      (COUNT(*) FILTER (WHERE e."live" OR t."live"))::int AS shown
    FROM "SuggestionGroupItem" g
    JOIN "SuggestionEntry" e ON e.id = g."entryId"
    LEFT JOIN "SuggestionEntry" t ON t.id = e."mergedIntoId" AND e."status" = 'MERGED'
    GROUP BY 1`;
  const by = new Map(counts.map((c) => [c.groupKey, c]));
  return Object.entries(SUGGESTION_GROUP_FAMILIES).map(([family, meta]) => ({
    family,
    ...meta,
    groups: SUGGESTION_GROUP_SEEDS.filter((g) => g.family === family).map((g) => ({
      key: g.key,
      label: g.label,
      list: g.list,
      listLabel: SUGGESTION_LIST_LABELS[g.list],
      total: by.get(g.key)?.total ?? 0,
      shown: by.get(g.key)?.shown ?? 0,
    })),
  }));
}

function groupOr404(key: string) {
  const group = GROUPS.get(key);
  if (!group) throw new AppError('No such contextual list', 404, 'NOT_FOUND');
  return group;
}

export async function groupDetail(key: string) {
  const group = groupOr404(key);
  const items = await prisma.suggestionGroupItem.findMany({
    where: { groupKey: key },
    orderBy: { position: 'asc' },
    select: {
      position: true,
      entry: {
        select: {
          id: true,
          text: true,
          status: true,
          live: true,
          mergedInto: { select: { id: true, text: true, live: true } },
        },
      },
    },
  });
  return {
    group: {
      key: group.key,
      label: group.label,
      family: group.family,
      familyLabel: SUGGESTION_GROUP_FAMILIES[group.family]?.label ?? group.family,
      shownWhere: SUGGESTION_GROUP_FAMILIES[group.family]?.shownWhere ?? null,
      list: group.list,
      listLabel: SUGGESTION_LIST_LABELS[group.list],
      shipped: group.items,
    },
    items: items.map((i) => ({
      entryId: i.entry.id,
      text: i.entry.text,
      status: i.entry.status,
      live:
        i.entry.status === SuggestionStatus.MERGED
          ? Boolean(i.entry.mergedInto?.live)
          : i.entry.live,
      mergedInto: i.entry.mergedInto,
      position: i.position,
    })),
  };
}

export const setGroupSchema = z.object({
  /** The list's entries in order: an entry's id, or a text to find or add */
  items: z
    .array(
      z.union([
        z.object({ entryId: z.string().uuid() }),
        z.object({ text: z.string().trim().min(1).max(200) }),
      ])
    )
    .max(300),
});

/**
 * A contextual list's entries, in order. A text no entry of its list has is
 * added (approved); one waiting for review or rejected is approved, since
 * the list will show it.
 */
export async function setGroupItems(
  key: string,
  input: z.infer<typeof setGroupSchema>,
  actorId: string
) {
  const group = groupOr404(key);
  const list = group.list;
  const now = new Date();
  const entryIds: string[] = [];
  for (const item of input.items) {
    if ('entryId' in item) {
      const entry = await prisma.suggestionEntry.findUnique({
        where: { id: item.entryId },
        select: { id: true, category: true, status: true, mergedIntoId: true },
      });
      if (!entry || entry.category !== list) {
        throw new AppError('An entry isn’t in this list’s suggestion list', 400, 'WRONG_LIST');
      }
      entryIds.push(
        entry.status === SuggestionStatus.MERGED && entry.mergedIntoId
          ? entry.mergedIntoId
          : entry.id
      );
      continue;
    }
    const text = adminTextOr400(item.text, list);
    const k = suggestionKeyOf(text);
    const found = await prisma.suggestionEntry.findUnique({
      where: { category_key: { category: list, key: k } },
      select: { id: true, status: true, mergedIntoId: true },
    });
    if (found) {
      entryIds.push(
        found.status === SuggestionStatus.MERGED && found.mergedIntoId
          ? found.mergedIntoId
          : found.id
      );
      continue;
    }
    const made = await prisma.suggestionEntry.create({
      data: {
        category: list,
        key: k,
        text,
        status: SuggestionStatus.APPROVED,
        source: 'ADMIN',
        live: true,
        createdById: actorId,
        reviewedById: actorId,
        reviewedAt: now,
      },
      select: { id: true },
    });
    entryIds.push(made.id);
  }
  const ordered = [...new Set(entryIds)];
  // Shown by the list, so offered: approve what isn't yet
  const unapproved = await prisma.suggestionEntry.findMany({
    where: {
      id: { in: ordered },
      status: { in: [SuggestionStatus.PENDING, SuggestionStatus.REJECTED] },
    },
    select: { id: true },
  });
  if (unapproved.length > 0) {
    await prisma.suggestionEntry.updateMany({
      where: { id: { in: unapproved.map((u) => u.id) } },
      data: { status: SuggestionStatus.APPROVED, reviewedById: actorId, reviewedAt: now },
    });
    await recount(unapproved.map((u) => u.id));
  }
  await prisma.$transaction([
    prisma.suggestionGroupItem.deleteMany({ where: { groupKey: key } }),
    prisma.suggestionGroupItem.createMany({
      data: ordered.map((entryId, position) => ({ groupKey: key, entryId, position })),
    }),
  ]);
  // The forms read these lists through the suggestions cache
  await bumpTags([SUGGESTIONS_TAG]);
  return groupDetail(key);
}

// ── Rebuilding ────────────────────────────────────────────────────────────

const REBUILD_STATE = 'suggestions:rebuild:state';

interface RebuildState {
  state: 'queued' | 'running' | 'done' | 'failed';
  requestedBy: string | null;
  at: string;
  error?: string;
  result?: ReconcileResult;
}

export async function rebuildStatus(): Promise<{
  current: RebuildState | null;
  last: ReconcileResult | null;
}> {
  let current: RebuildState | null = null;
  try {
    const raw = await redis.get(REBUILD_STATE);
    current = raw ? (JSON.parse(raw) as RebuildState) : null;
  } catch {
    current = null;
  }
  return { current, last: await lastReconcile() };
}

async function setRebuildState(state: RebuildState): Promise<void> {
  await redis.set(REBUILD_STATE, JSON.stringify(state), 'EX', 7 * 24 * 60 * 60).catch(() => {});
}

/**
 * Ask for the nightly rebuild now: every record read again, every count
 * redone, the index rebuilt. Once at a time.
 */
export async function requestRebuild(actorId: string): Promise<{ queued: boolean }> {
  const { current } = await rebuildStatus();
  const busy =
    current &&
    (current.state === 'queued' || current.state === 'running') &&
    Date.now() - new Date(current.at).getTime() < 2 * 60 * 60 * 1000;
  if (busy) return { queued: false };
  await setRebuildState({ state: 'queued', requestedBy: actorId, at: new Date().toISOString() });
  const { schedulerQueue } = await import('../../jobs/scheduler.queue');
  await schedulerQueue.add(
    'search-suggestions-rebuild',
    { requestedBy: actorId },
    { attempts: 1, removeOnComplete: true, removeOnFail: 20 }
  );
  return { queued: true };
}

/** The rebuild itself (scheduler job `search-suggestions-rebuild`, nightly or asked for). */
export async function runRebuild(requestedBy: string | null): Promise<void> {
  await setRebuildState({ state: 'running', requestedBy, at: new Date().toISOString() });
  try {
    const { searchService } = await import('../search.service');
    const result = await searchService.backfillSuggestions();
    await setRebuildState({
      state: 'done',
      requestedBy,
      at: new Date().toISOString(),
      result,
    });
    if (requestedBy) {
      await AuditService.log({
        action: 'SUGGESTION_REBUILD_DONE',
        entity: ENTITY,
        performedBy: requestedBy,
        actorType: 'SYSTEM',
        details: { ...result },
      });
    }
  } catch (err) {
    await setRebuildState({
      state: 'failed',
      requestedBy,
      at: new Date().toISOString(),
      error: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }
}

// ── Changing the records that use a spelling ──────────────────────────────

export interface RecordRewrite {
  list: string;
  /** The entries whose spelling records hold (a merged one, a renamed one) */
  sourceIds: string[];
  /** Their spellings' keys */
  fromKeys: string[];
  /** What records will hold instead */
  toText: string;
}

const REWRITE_STATE = (id: string) => `suggestions:rewrite:${id}`;

/** Queue the change of a spelling in the records that hold it (people's, not feeds'). */
async function queueRecordRewrite(
  rewrite: RecordRewrite,
  actorId: string
): Promise<{ queued: boolean }> {
  const { schedulerQueue } = await import('../../jobs/scheduler.queue');
  await schedulerQueue.add(
    'suggestion-records-rewrite',
    { ...rewrite, requestedBy: actorId },
    { attempts: 1, removeOnComplete: true, removeOnFail: 20 }
  );
  for (const id of rewrite.sourceIds) {
    await redis
      .set(
        REWRITE_STATE(id),
        JSON.stringify({ state: 'queued', at: new Date().toISOString() }),
        'EX',
        86_400
      )
      .catch(() => {});
  }
  return { queued: true };
}

/** How the last change of an entry's spelling in records went, if any. */
export async function rewriteStatus(id: string): Promise<Record<string, unknown> | null> {
  try {
    const raw = await redis.get(REWRITE_STATE(id));
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const MODEL: Record<OwnerKind, 'candidateProfile' | 'companyProfile' | 'jobPost'> = {
  CANDIDATE: 'candidateProfile',
  COMPANY: 'companyProfile',
  JOB: 'jobPost',
};

/**
 * Change a spelling to its entry's in the records that hold it (scheduler
 * job `suggestion-records-rewrite`): candidates', and companies' and jobs'
 * their people wrote, never what a job feed brought in (the feed would
 * write it back). Only the fields that are saved in the list's spelling;
 * never a job's title or a company's own name. Each record's change reaches
 * search and the lists through the database triggers.
 */
export async function runRecordRewrite(
  rewrite: RecordRewrite & { requestedBy?: string | null }
): Promise<{ candidates: number; companies: number; jobs: number }> {
  const state = (s: Record<string, unknown>) =>
    Promise.all(
      rewrite.sourceIds.map((id) =>
        redis.set(REWRITE_STATE(id), JSON.stringify(s), 'EX', 86_400).catch(() => {})
      )
    );
  const fromKeys = new Set(rewrite.fromKeys);
  const owners = await prisma.suggestionUse.findMany({
    where: { rawEntryId: { in: rewrite.sourceIds }, fromFeed: false },
    select: { ownerKind: true, ownerId: true },
    distinct: ['ownerKind', 'ownerId'],
  });
  const done = { candidates: 0, companies: 0, jobs: 0 };
  const total = owners.length;
  await state({ state: 'running', at: new Date().toISOString(), total, done: 0 });
  const replace = (list: SuggestionList, text: string) =>
    list === rewrite.list && fromKeys.has(suggestionKeyOf(text)) ? rewrite.toText : null;
  let n = 0;
  for (const kind of ['CANDIDATE', 'COMPANY', 'JOB'] as OwnerKind[]) {
    const ids = owners.filter((o) => o.ownerKind === kind).map((o) => o.ownerId);
    const columns = [
      ...new Set(SUGGESTION_FIELDS[kind].filter((f) => f.canonical).map((f) => f.shape.column)),
    ];
    const select = Object.fromEntries([['id', true], ...columns.map((c) => [c, true])]);
    for (let i = 0; i < ids.length; i += 200) {
      const delegate = prisma[MODEL[kind]] as unknown as {
        findMany: (args: unknown) => Promise<Array<{ id: string } & Record<string, unknown>>>;
        update: (args: unknown) => Promise<unknown>;
      };
      const rows = await delegate.findMany({
        where: { id: { in: ids.slice(i, i + 200) } },
        select,
      });
      for (const row of rows) {
        const changed = rewriteRecord(kind, row, replace);
        if (Object.keys(changed).length === 0) continue;
        try {
          await delegate.update({ where: { id: row.id }, data: changed });
          if (kind === 'CANDIDATE') done.candidates++;
          else if (kind === 'COMPANY') done.companies++;
          else done.jobs++;
        } catch (err) {
          logger.warn('Suggestion lists: a record kept its spelling', {
            kind,
            id: row.id,
            err: err instanceof Error ? err.message : err,
          });
        }
      }
      n += rows.length;
      await state({ state: 'running', at: new Date().toISOString(), total, done: n });
    }
  }
  await state({ state: 'done', at: new Date().toISOString(), total, done: n, changed: done });
  await AuditService.log({
    action: 'SUGGESTION_RECORDS_UPDATED',
    entity: ENTITY,
    entityId: rewrite.sourceIds.length === 1 ? rewrite.sourceIds[0] : null,
    performedBy: rewrite.requestedBy ?? null,
    actorType: 'SYSTEM',
    details: {
      list: rewrite.list,
      ids: rewrite.sourceIds,
      to: rewrite.toText,
      ...done,
    },
  });
  return done;
}
