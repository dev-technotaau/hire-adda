import { CommunityPostStatus, CommunityPostType, Prisma, type CommunityPost } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import { csvCell } from '../audit/export';
import { cutText } from '../utils/savable';
import { decodeEntities } from '../ingest/pipeline/text';
import { permissionDenied } from '../middleware/require-permission';
import { mayEdit, type Actor } from './access';
import { communityAudit } from './audit';
import { maskText } from './contact-text';
import { isDay, readContent, type CommunityContent } from './content';
import { cleanContact, experienceText, payText } from './derive';
import { communityPostUrl } from './fresh';
import { endOfIndiaDay, startOfIndiaDay } from './india-time';
import { namesOf, type Person } from './people';
import { publicPosts, VIEW_COLUMNS, type PublicPost } from './public-view';
import { getSettings } from './settings';
import { searchable, searchWords, textOf } from './text';

/**
 * The panel's lists: Feed, Drafts, Scheduled, Archive and Trash (PLAN.md
 * 6.5). One set of filters and one kind of row for all five, so they work
 * alike. "Select all that match" and the exports use the same filters as
 * the list on screen.
 */

/** The most posts one bulk action or export covers */
export const MAX_SELECTED = 1_000;

const PAGE_SIZES = [10, 20, 50, 100] as const;

const day = z.string().refine(isDay, 'Use a date like 2026-11-30').optional();

export const LIST_SORTS = [
  'date',
  'created',
  'number',
  'ends',
  'views',
  'visitors',
  'useful',
  'notUseful',
  'shares',
  'shareOpens',
  'contacts',
  'calls',
  'whatsapps',
  'emails',
  'applies',
  'links',
  'votes',
  'reports',
] as const;

const yesNo = z.enum(['yes', 'no']).optional();
// Read back as typed (content.ts): a label can have a < or an & in it
const text = (max: number) =>
  z
    .string()
    .transform((v) => cutText(decodeEntities(v).trim(), max))
    .optional();

export const listFilters = z.object({
  status: z.nativeEnum(CommunityPostStatus),
  q: text(200),
  type: z.nativeEnum(CommunityPostType).optional(),
  /** A publisher's name, or "default" */
  publisher: text(100),
  /** Who wrote it */
  author: z.string().uuid().optional(),
  label: text(60),
  place: text(120),
  source: text(100),
  media: yesNo,
  open: yesNo,
  pinned: yesNo,
  reported: yesNo,
  /** Scheduled: failed or missed */
  problem: yesNo,
  /** A Bulk Post batch */
  batch: z.string().uuid().optional(),
  from: day,
  to: day,
  sort: z.enum(LIST_SORTS).optional(),
  dir: z.enum(['asc', 'desc']).optional(),
});

export const listQuery = listFilters.extend({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce
    .number()
    .refine((n): n is (typeof PAGE_SIZES)[number] => (PAGE_SIZES as readonly number[]).includes(n))
    .default(20),
});

export type ListFilters = z.infer<typeof listFilters>;
export type ListQuery = z.infer<typeof listQuery>;

/** The date each list is about */
const DATE_OF = {
  DRAFT: 'updatedAt',
  SCHEDULED: 'scheduledAt',
  PUBLISHED: 'feedAt',
  ARCHIVED: 'archivedAt',
  TRASHED: 'trashedAt',
} as const satisfies Record<CommunityPostStatus, keyof CommunityPost>;

const COLUMN_OF = {
  created: 'createdAt',
  number: 'number',
  ends: 'endsAt',
  views: 'viewCount',
  visitors: 'visitorCount',
  useful: 'usefulCount',
  notUseful: 'notUsefulCount',
  shares: 'shareCount',
  shareOpens: 'shareOpenCount',
  contacts: 'contactCount',
  calls: 'callCount',
  whatsapps: 'whatsappCount',
  emails: 'emailCount',
  applies: 'applyCount',
  links: 'linkCount',
  votes: 'pollVoterCount',
  reports: 'reportCount',
} as const satisfies Record<Exclude<(typeof LIST_SORTS)[number], 'date'>, keyof CommunityPost>;

const NULLABLE = new Set<string>(['scheduledAt', 'feedAt', 'archivedAt', 'trashedAt', 'endsAt']);

/**
 * What someone may list: every list with `view`. Someone who only writes
 * posts can find their own drafts again, and nothing else.
 */
export function mayList<T extends Pick<ListFilters, 'status' | 'author'>>(
  filters: T,
  actor: Actor
): T {
  if (actor.can('community.posts.view')) return filters;
  if (filters.status !== 'DRAFT' || !actor.can('community.posts.create')) {
    throw permissionDenied(['community.posts.view']);
  }
  return { ...filters, author: actor.id };
}

/** What a search must match: a post number, a phone number however it's typed, or every word. */
export function staffSearch(q: string): Prisma.CommunityPostWhereInput[] {
  const number = /^\s*(?:cf\s*-?|#)\s*(\d{1,9})\s*$/i.exec(q);
  if (number) return [{ number: Number(number[1]) }];
  const digits = q.replace(/\D/g, '');
  if (digits.length >= 7 && /^[\d\s()+.-]+$/.test(q)) {
    return [{ staffSearchText: { contains: digits.slice(-10) } }];
  }
  const words = searchWords(q);
  const matched: Prisma.CommunityPostWhereInput = {
    AND: words.map((word) => ({ staffSearchText: { contains: word } })),
  };
  // A bare number can be a post's
  return /^\s*\d{1,9}\s*$/.test(q) ? [{ OR: [{ number: Number(q.trim()) }, matched] }] : [matched];
}

export function listWhere(f: ListFilters, now: Date = new Date()): Prisma.CommunityPostWhereInput {
  const and: Prisma.CommunityPostWhereInput[] = [];
  if (f.q && searchable(f.q)) and.push(...staffSearch(f.q));
  if (f.type) and.push({ type: f.type });
  if (f.publisher) {
    and.push({ publisherName: f.publisher === 'default' ? null : f.publisher });
  }
  if (f.author) and.push({ createdById: f.author });
  if (f.label) and.push({ labels: { has: f.label } });
  if (f.place) and.push({ places: { has: f.place } });
  if (f.source) and.push({ source: f.source });
  if (f.media) and.push({ hasMedia: f.media === 'yes' });
  if (f.open) {
    const open: Prisma.CommunityPostWhereInput = {
      closedAt: null,
      OR: [{ endsAt: null }, { endsAt: { gt: now } }],
    };
    and.push(f.open === 'yes' ? open : { NOT: open });
  }
  if (f.pinned) and.push({ pinnedAt: f.pinned === 'yes' ? { not: null } : null });
  if (f.reported) {
    and.push({
      reports: f.reported === 'yes' ? { some: { status: 'OPEN' } } : { none: { status: 'OPEN' } },
    });
  }
  if (f.problem) and.push({ scheduleProblem: f.problem === 'yes' ? { not: null } : null });
  if (f.batch) and.push({ importId: f.batch });
  if (f.from || f.to) {
    and.push({
      [DATE_OF[f.status]]: {
        ...(f.from ? { gte: startOfIndiaDay(f.from) } : {}),
        ...(f.to ? { lte: endOfIndiaDay(f.to) } : {}),
      },
    });
  }
  return { status: f.status, AND: and };
}

export function listOrder(f: ListFilters): Prisma.CommunityPostOrderByWithRelationInput[] {
  const sort = f.sort ?? 'date';
  const column = sort === 'date' ? DATE_OF[f.status] : COLUMN_OF[sort];
  // The next scheduled post comes first; everywhere else, the newest
  const dir = f.dir ?? (f.status === 'SCHEDULED' && sort === 'date' ? 'asc' : 'desc');
  return [{ [column]: NULLABLE.has(column) ? { sort: dir, nulls: 'last' } : dir }, { number: dir }];
}

// ── Rows ──────────────────────────────────────────────────────────────

export interface PostCounts {
  views: number;
  visitors: number;
  useful: number;
  notUseful: number;
  /** Not useful, by the reason given */
  reasons: Record<string, number>;
  shares: number;
  shareOpens: number;
  /** Links shared and opened, by channel. The share kit's own links only count opens. */
  channels: Record<string, { shares: number; opens: number }>;
  contacts: number;
  calls: number;
  whatsapps: number;
  emails: number;
  applies: number;
  links: number;
  votes: number;
  reports: number;
  openReports: number;
}

export interface StaffRow {
  id: string;
  number: number;
  type: CommunityPostType;
  status: CommunityPostStatus;
  version: number;
  /** As visitors see it */
  post: PublicPost;
  /** Its public address, once it has one */
  url: string | null;
  source: string | null;
  notes: string;
  createdBy: Person | null;
  updatedBy: Person | null;
  publishedBy: Person | null;
  scheduledBy: Person | null;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  feedAt: string | null;
  repostedAt: string | null;
  editedAt: string | null;
  endsAt: string | null;
  closedAt: string | null;
  closedReason: string | null;
  /** When a closed post moves to Archive. Null while Settings keep closed posts (Never). */
  archiveDueAt: string | null;
  scheduledAt: string | null;
  scheduleProblem: CommunityPost['scheduleProblem'];
  scheduleNote: string | null;
  archivedAt: string | null;
  archivedFrom: CommunityPostStatus | null;
  trashedAt: string | null;
  trashedFrom: CommunityPostStatus | null;
  /** When Trash deletes it for good */
  deletedOn: string | null;
  hiddenByReportsAt: string | null;
  /** Unsaved edits to a post that isn't a draft */
  pending: { at: string; by: Person | null } | null;
  batch: { id: string; name: string } | null;
  /** Whether this person may edit it: theirs, or anyone's with permission */
  canEdit: boolean;
  counts: PostCounts;
}

export const STAFF_COLUMNS = {
  ...VIEW_COLUMNS,
  type: true,
  status: true,
  version: true,
  source: true,
  createdById: true,
  updatedById: true,
  publishedById: true,
  scheduledById: true,
  createdAt: true,
  updatedAt: true,
  closedReason: true,
  archiveDueAt: true,
  scheduledAt: true,
  scheduleProblem: true,
  scheduleNote: true,
  archivedAt: true,
  archivedFrom: true,
  trashedAt: true,
  trashedFrom: true,
  hiddenByReportsAt: true,
  pendingAt: true,
  pendingById: true,
  importId: true,
  viewCount: true,
  visitorCount: true,
  usefulCount: true,
  notUsefulCount: true,
  shareCount: true,
  shareOpenCount: true,
  contactCount: true,
  callCount: true,
  whatsappCount: true,
  emailCount: true,
  applyCount: true,
  linkCount: true,
  pollVoterCount: true,
  reportCount: true,
} as const satisfies Prisma.CommunityPostSelect;

export type StaffColumns = Prisma.CommunityPostGetPayload<{ select: typeof STAFF_COLUMNS }>;

const iso = (at: Date | null): string | null => at?.toISOString() ?? null;

/**
 * Each channel's shares and opens. Staff and visitors can share the same
 * way: staff's shares aren't counted, but the visits their links bring are.
 */
export function channelsOf(
  shares: ReadonlyArray<{
    channel: string;
    byStaff: boolean;
    _count: { _all: number };
    _sum: { openCount: number | null };
  }>
): PostCounts['channels'] {
  const channels: PostCounts['channels'] = {};
  for (const { channel, byStaff, _count, _sum } of shares) {
    const total = (channels[channel] ??= { shares: 0, opens: 0 });
    if (!byStaff) total.shares += _count._all;
    total.opens += _sum.openCount ?? 0;
  }
  return channels;
}

/** Rows as the panel shows them, in the same order. */
export async function staffRows(rows: StaffColumns[], actor: Actor): Promise<StaffRow[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const settings = await getSettings();
  const batchIds = [...new Set(rows.flatMap((r) => (r.importId ? [r.importId] : [])))];
  const [posts, people, batches, reasons, shares, reports] = await Promise.all([
    publicPosts(rows, settings),
    namesOf(
      rows.flatMap((r) => [
        r.createdById,
        r.updatedById,
        r.publishedById,
        r.scheduledById,
        r.pendingById,
      ])
    ),
    batchIds.length > 0
      ? prisma.communityImport.findMany({
          where: { id: { in: batchIds } },
          select: { id: true, name: true },
        })
      : [],
    prisma.communityReaction.groupBy({
      by: ['postId', 'reason'],
      where: { postId: { in: ids }, value: 'NOT_USEFUL' },
      _count: { _all: true },
    }),
    prisma.communityShare.groupBy({
      by: ['postId', 'channel', 'byStaff'],
      where: { postId: { in: ids } },
      _count: { _all: true },
      _sum: { openCount: true },
    }),
    prisma.communityReport.groupBy({
      by: ['postId'],
      where: { postId: { in: ids }, status: 'OPEN' },
      _count: { _all: true },
    }),
  ]);
  const batchOf = new Map(batches.map((b) => [b.id, b]));
  const openReports = new Map(reports.map((r) => [r.postId, r._count._all]));

  return rows.map((r, i): StaffRow => {
    const content = readContent(r.content);
    return {
      id: r.id,
      number: r.number,
      type: r.type,
      status: r.status,
      version: r.version,
      post: posts[i],
      url: r.slug ? communityPostUrl(r.slug) : null,
      source: r.source,
      notes: content.notes,
      createdBy: people(r.createdById),
      updatedBy: people(r.updatedById),
      publishedBy: people(r.publishedById),
      scheduledBy: people(r.scheduledById),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      publishedAt: iso(r.publishedAt),
      feedAt: iso(r.feedAt),
      repostedAt: iso(r.repostedAt),
      editedAt: iso(r.editedAt),
      endsAt: iso(r.endsAt),
      closedAt: iso(r.closedAt),
      closedReason: r.closedReason,
      // Its date is kept, but it won't move while Settings say Never (upkeep.ts)
      archiveDueAt: settings.endDates.autoArchive ? iso(r.archiveDueAt) : null,
      scheduledAt: iso(r.scheduledAt),
      scheduleProblem: r.scheduleProblem,
      scheduleNote: r.scheduleNote,
      archivedAt: iso(r.archivedAt),
      archivedFrom: r.archivedFrom,
      trashedAt: iso(r.trashedAt),
      trashedFrom: r.trashedFrom,
      deletedOn: r.trashedAt
        ? new Date(r.trashedAt.getTime() + settings.trash.days * 86_400_000).toISOString()
        : null,
      hiddenByReportsAt: iso(r.hiddenByReportsAt),
      pending: r.pendingAt ? { at: r.pendingAt.toISOString(), by: people(r.pendingById) } : null,
      batch: r.importId ? (batchOf.get(r.importId) ?? null) : null,
      canEdit: mayEdit(actor, r),
      counts: {
        views: r.viewCount,
        visitors: r.visitorCount,
        useful: r.usefulCount,
        notUseful: r.notUsefulCount,
        reasons: Object.fromEntries(
          reasons.filter((x) => x.postId === r.id).map((x) => [x.reason ?? 'NONE', x._count._all])
        ),
        shares: r.shareCount,
        shareOpens: r.shareOpenCount,
        channels: channelsOf(shares.filter((x) => x.postId === r.id)),
        contacts: r.contactCount,
        calls: r.callCount,
        whatsapps: r.whatsappCount,
        emails: r.emailCount,
        applies: r.applyCount,
        links: r.linkCount,
        votes: r.pollVoterCount,
        reports: r.reportCount,
        openReports: openReports.get(r.id) ?? 0,
      },
    };
  });
}

export interface StaffList {
  rows: StaffRow[];
  total: number;
  page: number;
  pageSize: number;
}

/** One page of a list. Past the last page (its posts were moved, say), the last one. */
export async function listPosts(asked: ListQuery, actor: Actor): Promise<StaffList> {
  const query = mayList(asked, actor);
  const where = listWhere(query);
  const total = await prisma.communityPost.count({ where });
  const pages = Math.max(1, Math.ceil(total / query.pageSize));
  const page = Math.min(query.page, pages);
  const rows = await prisma.communityPost.findMany({
    where,
    orderBy: listOrder(query),
    select: STAFF_COLUMNS,
    skip: (page - 1) * query.pageSize,
    take: query.pageSize,
  });
  return { rows: await staffRows(rows, actor), total, page, pageSize: query.pageSize };
}

/** One post as the panel's lists show it (after an action, say). Null: it's gone. */
export async function staffRow(id: string, actor: Actor): Promise<StaffRow | null> {
  const row = await prisma.communityPost.findUnique({ where: { id }, select: STAFF_COLUMNS });
  return row ? ((await staffRows([row], actor))[0] ?? null) : null;
}

/** The ids of every post that matches, up to the most a bulk action covers. */
export async function matchingIds(
  asked: ListFilters,
  actor: Actor
): Promise<{ ids: string[]; total: number; max: number }> {
  const filters = mayList(asked, actor);
  const where = listWhere(filters);
  const [total, rows] = await Promise.all([
    prisma.communityPost.count({ where }),
    prisma.communityPost.findMany({
      where,
      orderBy: listOrder(filters),
      select: { id: true },
      take: MAX_SELECTED,
    }),
  ]);
  return { ids: rows.map((r) => r.id), total, max: MAX_SELECTED };
}

// ── Filter options ────────────────────────────────────────────────────

export interface ListOption {
  value: string;
  label: string;
  count: number;
}

/** What a list's filters can be set to: only values its posts have, with how many have each. */
export async function listOptions(
  asked: CommunityPostStatus,
  actor: Actor
): Promise<{
  publishers: ListOption[];
  authors: ListOption[];
  labels: ListOption[];
  places: ListOption[];
  sources: ListOption[];
  batches: ListOption[];
}> {
  const { status, author } = mayList<Pick<ListFilters, 'status' | 'author'>>(
    { status: asked },
    actor
  );
  const where = { status, ...(author ? { createdById: author } : {}) };
  const settings = await getSettings();
  const unnested = (column: 'labels' | 'places') =>
    prisma.$queryRaw<Array<{ value: string; count: number }>>`
      SELECT v AS value, COUNT(*)::int AS count
      FROM "CommunityPost" p, UNNEST(p.${Prisma.raw(`"${column}"`)}) AS v
      WHERE p."status" = ${status}::"CommunityPostStatus"
        AND (${author ?? null}::text IS NULL OR p."createdById" = ${author ?? null}::text)
      GROUP BY v
      ORDER BY count DESC, v
      LIMIT 200`;
  const [publishers, authors, sources, batches, labels, places] = await Promise.all([
    prisma.communityPost.groupBy({
      by: ['publisherName'],
      where,
      _count: { _all: true },
      orderBy: { _count: { publisherName: 'desc' } },
      take: 200,
    }),
    prisma.communityPost.groupBy({
      by: ['createdById'],
      where: { status, createdById: author ?? { not: null } },
      _count: { _all: true },
    }),
    prisma.communityPost.groupBy({
      by: ['source'],
      where: { ...where, source: { not: null } },
      _count: { _all: true },
    }),
    prisma.communityPost.groupBy({
      by: ['importId'],
      where: { ...where, importId: { not: null } },
      _count: { _all: true },
    }),
    unnested('labels'),
    unnested('places'),
  ]);
  const batchIds = batches.flatMap((b) => (b.importId ? [b.importId] : []));
  const [names, batchNames] = await Promise.all([
    namesOf(authors.map((a) => a.createdById)),
    prisma.communityImport.findMany({
      where: { id: { in: batchIds } },
      select: { id: true, name: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    }),
  ]);
  const byCount = (a: ListOption, b: ListOption) =>
    b.count - a.count || a.label.localeCompare(b.label);
  const plain = (rows: Array<{ value: string; count: number }>): ListOption[] =>
    rows.map((r) => ({ value: r.value, label: r.value, count: r.count }));
  return {
    publishers: publishers
      .map((p) => ({
        value: p.publisherName ?? 'default',
        label: p.publisherName ?? `${settings.publisher.name} (default)`,
        count: p._count._all,
      }))
      .sort(byCount),
    authors: authors
      .map((a) => ({
        value: a.createdById as string,
        label: names(a.createdById)?.name ?? '',
        count: a._count._all,
      }))
      .sort(byCount),
    labels: plain(labels),
    places: plain(places),
    sources: sources
      .map((s) => ({
        value: s.source as string,
        label: s.source as string,
        count: s._count._all,
      }))
      .sort(byCount),
    batches: batchNames.map((b) => ({
      value: b.id,
      label: b.name,
      count: batches.find((x) => x.importId === b.id)?._count._all ?? 0,
    })),
  };
}

// ── Export ────────────────────────────────────────────────────────────

const IST = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  dateStyle: 'medium',
  timeStyle: 'short',
});
const when = (at: Date | null): string => (at ? IST.format(at) : '');

/** The export's columns, each read from a post. `hide` takes typed contact details out. */
const EXPORT_COLUMNS: Array<
  [
    title: string,
    read: (
      r: StaffColumns,
      c: CommunityContent,
      hide: (text: string) => string,
      name: (id: string | null) => string
    ) => unknown,
  ]
> = [
  ['Number', (r) => `CF-${r.number}`],
  ['Type', (r) => (r.type === 'REQUIREMENT' ? 'Requirement' : 'Social post')],
  ['Status', (r) => `${r.status[0]}${r.status.slice(1).toLowerCase()}`],
  ['Headline', (_r, c, hide) => hide(c.headline)],
  ['Text', (_r, c, hide) => hide(textOf(c.body))],
  ['Publisher', (_r, c, hide) => hide(c.publisher?.name ?? '')],
  ['Company', (_r, c, hide) => hide(c.requirement?.companyName ?? '')],
  ['Company hidden', (_r, c) => (c.requirement?.companyHidden ? 'Yes' : '')],
  ['Roles', (_r, c, hide) => hide(c.requirement?.roles.map((x) => x.title).join('; ') ?? '')],
  [
    'Openings',
    (_r, c) => c.requirement?.roles.reduce((sum, x) => sum + (x.openings ?? 0), 0) || '',
  ],
  [
    'Places',
    (_r, c, hide) =>
      hide(
        [c.place, ...(c.requirement?.roles.flatMap((x) => x.places) ?? [])]
          .filter(Boolean)
          .join('; ')
      ),
  ],
  ['Pay', (_r, c) => c.requirement?.roles.map(payText).filter(Boolean).join('; ') ?? ''],
  [
    'Experience',
    (_r, c) => c.requirement?.roles.map(experienceText).filter(Boolean).join('; ') ?? '',
  ],
  ['Labels', (_r, c, hide) => c.labels.map(hide).join('; ')],
  ['Hashtags', (_r, c, hide) => c.hashtags.map((t) => `#${hide(t)}`).join(' ')],
  ['Source', (_r, c, hide) => hide(c.source)],
  ['Notes', (_r, c, hide) => hide(c.notes)],
  ['Link', (r) => (r.slug ? communityPostUrl(r.slug) : '')],
  ['Written by', (r, _c, _h, name) => name(r.createdById)],
  ['Published by', (r, _c, _h, name) => name(r.publishedById)],
  ['Created (IST)', (r) => when(r.createdAt)],
  ['Published (IST)', (r) => when(r.publishedAt)],
  ['Scheduled for (IST)', (r) => when(r.scheduledAt)],
  ['Ends (IST)', (r) => when(r.endsAt)],
  ['Closed (IST)', (r) => when(r.closedAt)],
  ['Views', (r) => r.viewCount],
  ['Visitors', (r) => r.visitorCount],
  ['Useful', (r) => r.usefulCount],
  ['Not useful', (r) => r.notUsefulCount],
  ['Shares', (r) => r.shareCount],
  ['Shared link opens', (r) => r.shareOpenCount],
  ['Contact taps', (r) => r.contactCount],
  ['Calls', (r) => r.callCount],
  ['WhatsApp', (r) => r.whatsappCount],
  ['Emails', (r) => r.emailCount],
  ['Apply clicks', (r) => r.applyCount],
  ['Link clicks', (r) => r.linkCount],
  ['Poll voters', (r) => r.pollVoterCount],
  ['Reports', (r) => r.reportCount],
];

const contactText = (c: CommunityContent): string =>
  c.contacts
    .map(cleanContact)
    .map((x) =>
      [x.name, x.title, x.phone, x.whatsapp && `WhatsApp ${x.whatsapp}`, x.email, x.bestTime]
        .filter(Boolean)
        .join(', ')
    )
    .join('; ');

/**
 * The chosen posts, or every one that matches, as a CSV. Contact details are
 * in it only when they were asked for: otherwise ones typed anywhere in the
 * post, its notes or its source are hidden too. Recorded, with how many posts and whether
 * their contacts were included.
 */
export async function exportPosts(
  input: { filters: ListFilters; ids: string[] | null; contacts: boolean },
  actor: Actor
): Promise<{ csv: string; rows: number }> {
  const filters = mayList(input.filters, actor);
  const { status } = filters;
  const own = actor.can('community.posts.view') ? {} : { createdById: actor.id };
  const where = input.ids
    ? { status, id: { in: input.ids.slice(0, MAX_SELECTED) }, ...own }
    : listWhere(filters);
  const rows = await prisma.communityPost.findMany({
    where,
    orderBy: listOrder(filters),
    select: STAFF_COLUMNS,
    take: MAX_SELECTED,
  });
  const people = await namesOf(rows.flatMap((r) => [r.createdById, r.publishedById]));
  const name = (id: string | null) => people(id)?.name ?? '';
  const hide = input.contacts ? (value: string) => value : maskText;

  const columns: typeof EXPORT_COLUMNS = input.contacts
    ? [...EXPORT_COLUMNS, ['Contacts', (_r, c) => contactText(c)]]
    : EXPORT_COLUMNS;
  const lines = [
    columns.map(([title]) => csvCell(title)).join(','),
    ...rows.map((row) => {
      const content = readContent(row.content);
      return columns.map(([, read]) => csvCell(read(row, content, hide, name))).join(',');
    }),
  ];
  await communityAudit('COMMUNITY_POSTS_EXPORTED', {
    actor,
    entityId: null,
    // The alert for large exports reads `rows` (audit/alerts.ts)
    details: { list: input.filters.status, rows: rows.length, contacts: input.contacts },
  });
  // Excel needs the mark to read Hindi and other scripts
  return { csv: `${String.fromCharCode(0xfeff)}${lines.join('\r\n')}\r\n`, rows: rows.length };
}
