import {
  CommunityReportReason,
  type CommunityPostStatus,
  type CommunityReportStatus,
  type Prisma,
} from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import { assertMay, type Actor } from './access';
import { archivePost, closePost, trashPost } from './actions';
import { communityAudit } from './audit';
import { maskText } from './contact-text';
import { typedText } from './content';
import { afterVisibleChange, communityPostUrl, isClosed } from './fresh';
import { namesOf, type Person } from './people';
import { visibleChanges } from './posts';
import { listBlocked, withoutTheirDetails, type BlockedDetail } from './remove-details';
import { getSettings } from './settings';
import { searchable } from './text';

/**
 * Visitors' reports, and requests to remove someone's details (docs/
 * community-feed/PLAN.md 6.9).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Staff decide what happens to each, and say why. Closing, archiving or
 * deleting the post here runs the same code as its own button, and needs
 * the same permission. Reporters' emails are only for staff who can act on
 * reports. Once a post's reports are all handled, it's shown again if
 * they'd hidden it.
 */

const gone = () => new AppError('This report isn’t there any more.', 404, 'COMMUNITY_REPORT_GONE');

// ── The list ──────────────────────────────────────────────────────────

const PAGE_SIZES = [10, 20, 50, 100] as const;

export const reportQuery = z.object({
  status: z.enum(['open', 'handled', 'all']).default('open'),
  reason: z.nativeEnum(CommunityReportReason).optional(),
  /** One post's */
  post: z.string().uuid().optional(),
  /** One report, opened from its notice */
  report: z.string().uuid().optional(),
  /** A post number, or words in its headline or the report */
  q: typedText.pipe(z.string().max(200)).optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce
    .number()
    .refine((n): n is (typeof PAGE_SIZES)[number] => (PAGE_SIZES as readonly number[]).includes(n))
    .default(20),
});

export type ReportQuery = z.infer<typeof reportQuery>;

export interface StaffReport {
  id: string;
  reason: CommunityReportReason;
  details: string | null;
  /** Null without permission to act on reports, or once it has been cleared */
  email: string | null;
  hasEmail: boolean;
  status: CommunityReportStatus;
  outcome: string | null;
  note: string | null;
  handledBy: Person | null;
  handledAt: string | null;
  createdAt: string;
  postNumber: number;
  postHeadline: string;
  /** Null: it was deleted for good */
  post: {
    id: string;
    status: CommunityPostStatus;
    closed: boolean;
    hidden: boolean;
    url: string | null;
    /** Its open reports, this one included */
    open: number;
  } | null;
}

export interface StaffReports {
  rows: StaffReport[];
  total: number;
  page: number;
  pageSize: number;
  /** How many there are of each, for the page's filters */
  counts: { open: number; handled: number };
}

function reportWhere(q: ReportQuery): Prisma.CommunityReportWhereInput {
  const and: Prisma.CommunityReportWhereInput[] = [];
  if (q.report) return { id: q.report };
  if (q.status === 'open') and.push({ status: 'OPEN' });
  if (q.status === 'handled') and.push({ status: { not: 'OPEN' } });
  if (q.reason) and.push({ reason: q.reason });
  if (q.post) and.push({ postId: q.post });
  const text = q.q ?? '';
  const number = /^\s*(?:cf\s*-?|#)?\s*(\d{1,9})\s*$/i.exec(text);
  if (number) and.push({ postNumber: Number(number[1]) });
  else if (searchable(text)) {
    const contains = { contains: text, mode: 'insensitive' as const };
    and.push({ OR: [{ postHeadline: contains }, { details: contains }] });
  }
  return { AND: and };
}

export async function listReports(q: ReportQuery, actor: Actor): Promise<StaffReports> {
  assertMay(actor, 'community.reports.view');
  const where = reportWhere(q);
  const scope = q.post ? { postId: q.post } : {};
  const [total, open, handled] = await Promise.all([
    prisma.communityReport.count({ where }),
    prisma.communityReport.count({ where: { ...scope, status: 'OPEN' } }),
    prisma.communityReport.count({ where: { ...scope, status: { not: 'OPEN' } } }),
  ]);
  const page = Math.min(q.page, Math.max(1, Math.ceil(total / q.pageSize)));
  const rows = await prisma.communityReport.findMany({
    where,
    // The oldest open one first; the latest handled one first
    orderBy:
      q.status === 'open'
        ? [{ createdAt: 'asc' }, { id: 'asc' }]
        : [{ createdAt: 'desc' }, { id: 'asc' }],
    skip: (page - 1) * q.pageSize,
    take: q.pageSize,
  });
  return {
    rows: await staffReports(rows, actor),
    total,
    page,
    pageSize: q.pageSize,
    counts: { open, handled },
  };
}

type Row = Prisma.CommunityReportGetPayload<object>;

async function staffReports(rows: Row[], actor: Actor): Promise<StaffReport[]> {
  const postIds = [...new Set(rows.flatMap((r) => (r.postId ? [r.postId] : [])))];
  const [people, posts, open] = await Promise.all([
    namesOf(rows.map((r) => r.handledById)),
    prisma.communityPost.findMany({
      where: { id: { in: postIds } },
      select: {
        id: true,
        status: true,
        slug: true,
        closedAt: true,
        endsAt: true,
        publishedAt: true,
        hiddenByReportsAt: true,
      },
    }),
    prisma.communityReport.groupBy({
      by: ['postId'],
      where: { postId: { in: postIds }, status: 'OPEN' },
      _count: { _all: true },
    }),
  ]);
  const postOf = new Map(posts.map((p) => [p.id, p]));
  const openOf = new Map(open.map((o) => [o.postId, o._count._all]));
  const canAct = actor.can('community.reports.resolve');
  return rows.map((r) => {
    const post = r.postId ? postOf.get(r.postId) : undefined;
    return {
      id: r.id,
      reason: r.reason,
      details: r.details,
      email: canAct ? r.email : null,
      hasEmail: r.email !== null,
      status: r.status,
      outcome: r.outcome,
      note: r.note,
      handledBy: people(r.handledById),
      handledAt: r.handledAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
      postNumber: r.postNumber,
      // Someone who can see reports may not be able to see posts
      postHeadline: maskText(r.postHeadline),
      post: post
        ? {
            id: post.id,
            status: post.status,
            closed: post.publishedAt !== null && isClosed(post),
            hidden: post.hiddenByReportsAt !== null,
            url: post.slug && post.status === 'PUBLISHED' ? communityPostUrl(post.slug) : null,
            open: openOf.get(post.id) ?? 0,
          }
        : null,
    };
  });
}

// ── Handling them ─────────────────────────────────────────────────────

/** What staff can decide. Only Closed, Archived and Deleted change the post here. */
export const OUTCOMES = [
  'KEPT',
  'EDITED',
  'CLOSED',
  'ARCHIVED',
  'DELETED',
  'DETAILS_REMOVED',
] as const;
export type Outcome = (typeof OUTCOMES)[number];

export const handleInput = z.object({
  outcome: z.enum(OUTCOMES),
  /** Why, for the audit log and anyone who looks later */
  note: typedText.pipe(z.string().min(3, 'Say why, in a few words').max(500)),
  /** The post's other open reports as well */
  all: z.boolean().default(false),
});

export type HandleInput = z.infer<typeof handleInput>;

/** Do what was decided. Nothing, if the post is already that way, or it's gone. */
async function changePost(postId: string, outcome: Outcome, actor: Actor): Promise<void> {
  if (outcome !== 'CLOSED' && outcome !== 'ARCHIVED' && outcome !== 'DELETED') return;
  const post = await prisma.communityPost.findUnique({
    where: { id: postId },
    select: { status: true, closedAt: true, endsAt: true },
  });
  if (!post || post.status === 'TRASHED') return;
  if (outcome === 'DELETED') await trashPost(postId, actor);
  else if (post.status === 'ARCHIVED') return;
  else if (outcome === 'ARCHIVED') await archivePost(postId, actor);
  else if (!isClosed(post)) await closePost(postId, actor);
}

/**
 * Handle a report, and the post's other open ones if that's chosen. The
 * post is changed first: if it can't be, the report stays open.
 */
export async function handleReport(
  id: string,
  input: HandleInput,
  actor: Actor
): Promise<{ handled: number }> {
  assertMay(actor, 'community.reports.resolve');
  const now = new Date();
  const report = await prisma.communityReport.findUnique({ where: { id } });
  if (!report) throw gone();
  if (report.status !== 'OPEN') {
    throw new AppError(
      'Someone has already handled this report. Reload to see what they decided.',
      409,
      'STALE_WRITE'
    );
  }
  if (report.postId) await changePost(report.postId, input.outcome, actor);

  // Someone's details may have been removed from the post since this was sent
  const detailsGone =
    input.outcome === 'DETAILS_REMOVED' ||
    (report.postId !== null &&
      (await prisma.communityPostVersion.findFirst({
        where: { postId: report.postId, action: 'DETAILS_REMOVED' },
        select: { id: true },
      })) !== null);
  const note = maskText(input.note);

  const handled = await prisma.$transaction(async (tx) => {
    const reports = await tx.communityReport.findMany({
      where: {
        status: 'OPEN',
        ...(input.all && report.postId ? { postId: report.postId } : { id }),
      },
      select: { id: true, details: true },
    });
    const ids: string[] = [];
    for (const one of reports) {
      // Only one person's decision counts, if two handle it at once
      const { count } = await tx.communityReport.updateMany({
        where: { id: one.id, status: 'OPEN' },
        data: {
          status: input.outcome === 'KEPT' ? 'DISMISSED' : 'RESOLVED',
          outcome: input.outcome,
          note,
          handledById: actor.id,
          handledAt: now,
          ...(detailsGone ? { details: withoutTheirDetails(one.details) } : {}),
        },
      });
      if (count > 0) ids.push(one.id);
    }
    return ids;
  });
  if (!handled.includes(id)) {
    throw new AppError(
      'Someone has already handled this report. Reload to see what they decided.',
      409,
      'STALE_WRITE'
    );
  }
  for (const one of handled) {
    await communityAudit('COMMUNITY_REPORT_HANDLED', {
      actor,
      entity: 'CommunityReport',
      entityId: one,
      details: {
        post: `CF-${report.postNumber}`,
        reportReason: report.reason,
        outcome: input.outcome,
      },
      reason: note,
    });
  }
  if (report.postId) await showAgain(report.postId, now);
  return { handled: handled.length };
}

/** A post its reports had hidden is shown again once none of them are open. */
async function showAgain(postId: string, now: Date): Promise<void> {
  const before = await prisma.communityPost.findUnique({ where: { id: postId } });
  if (!before?.hiddenByReportsAt) return;
  // In one statement, so a report that arrives now keeps it hidden. Raw, so
  // "last changed" stays when staff last changed it.
  const shown = await prisma.$executeRaw`
    UPDATE "CommunityPost" p SET "hiddenByReportsAt" = NULL
    WHERE p."id" = ${postId} AND NOT EXISTS (
      SELECT 1 FROM "CommunityReport" r WHERE r."postId" = p."id" AND r."status" = 'OPEN'
    )`;
  if (shown === 0) return;
  const settings = await getSettings();
  await afterVisibleChange(
    visibleChanges(before, { ...before, hiddenByReportsAt: null, updatedAt: now }, settings)
  );
}

// ── Blocked numbers and emails ────────────────────────────────────────

export interface BlockedRow extends Omit<BlockedDetail, 'createdById'> {
  by: Person | null;
}

export async function blockedList(
  page: number,
  pageSize: number,
  actor: Actor
): Promise<{ rows: BlockedRow[]; total: number; page: number; pageSize: number }> {
  assertMay(actor, 'community.reports.view');
  const { rows, total } = await listBlocked(page, pageSize);
  const people = await namesOf(rows.map((r) => r.createdById));
  return {
    rows: rows.map(({ createdById, ...row }) => ({ ...row, by: people(createdById) })),
    total,
    page,
    pageSize,
  };
}
