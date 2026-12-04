import type { CommunityPost, CommunityPostStatus } from '@prisma/client';
import { prisma } from '../config/prisma';
import { auditAction } from '../audit/registry';
import { AppError } from '../middleware/error';
import { assertMaySee, type Actor } from './access';
import { mediaIdsOf, readContent, type CommunityContent } from './content';
import { communityPostUrl } from './fresh';
import { staffRows, STAFF_COLUMNS, type StaffRow } from './list';
import { mediaView, type MediaView } from './media';
import { namesOf, type Person } from './people';
import { previewPost, type PublicPost } from './public-view';
import { getSettings } from './settings';
import { notFound, pendingOf } from './store';
import { changedParts } from './versions';

/** One post, for its editor and details pages (PLAN.md 6.1, 6.2, 7.3). */

/** Where a post is after a save, for the editor to carry on from. */
export interface SavedState {
  id: string;
  number: number;
  status: CommunityPostStatus;
  version: number;
  url: string | null;
  updatedAt: string;
  scheduledAt: string | null;
  /** When its unsaved edits were kept; null: there are none */
  pendingAt: string | null;
}

export const savedState = (post: CommunityPost): SavedState => ({
  id: post.id,
  number: post.number,
  status: post.status,
  version: post.version,
  url: post.slug ? communityPostUrl(post.slug) : null,
  updatedAt: post.updatedAt.toISOString(),
  scheduledAt: post.scheduledAt?.toISOString() ?? null,
  pendingAt: post.pendingAt?.toISOString() ?? null,
});

export interface StaffPoll {
  voters: number;
  options: Array<{ key: string; text: string; votes: number }>;
  closesAt: string | null;
  endedAt: string | null;
}

export interface StaffPost extends StaffRow {
  content: CommunityContent;
  /** The unsaved edits to a post that isn't a draft */
  edits: CommunityContent | null;
  /** What differs in them */
  editedParts: string[];
  /** Every upload it uses, by id */
  media: Record<string, MediaView>;
  contactConsent: { by: Person | null; at: string } | null;
  override: { reason: string; by: Person | null; at: string } | null;
  poll: StaffPoll | null;
}

/** Every upload in some versions of a post, by id. */
export async function mediaOf(
  contents: Array<CommunityContent | null>
): Promise<Record<string, MediaView>> {
  const ids = [...new Set(contents.flatMap(mediaIdsOf))];
  if (ids.length === 0) return {};
  const rows = await prisma.communityMedia.findMany({
    where: { id: { in: ids }, deleteAfter: null },
  });
  return Object.fromEntries(rows.map((m) => [m.id, mediaView(m)]));
}

export async function staffPost(id: string, actor: Actor): Promise<StaffPost> {
  const row = await prisma.communityPost.findUnique({
    where: { id },
    select: {
      ...STAFF_COLUMNS,
      pending: true,
      contactConsentById: true,
      contactConsentAt: true,
      overrideReason: true,
      overriddenById: true,
      overriddenAt: true,
      poll: { include: { options: { orderBy: { position: 'asc' } } } },
    },
  });
  if (!row) throw notFound();
  assertMaySee(actor, row);
  const content = readContent(row.content);
  const edits = pendingOf(row);
  const [[base], people, media] = await Promise.all([
    staffRows([row], actor),
    namesOf([row.contactConsentById, row.overriddenById]),
    mediaOf([content, edits]),
  ]);
  return {
    ...base,
    content,
    edits,
    editedParts: edits ? changedParts(content, edits) : [],
    media,
    contactConsent: row.contactConsentAt
      ? { by: people(row.contactConsentById), at: row.contactConsentAt.toISOString() }
      : null,
    override:
      row.overrideReason && row.overriddenAt
        ? {
            reason: row.overrideReason,
            by: people(row.overriddenById),
            at: row.overriddenAt.toISOString(),
          }
        : null,
    poll: row.poll && {
      voters: row.poll.voterCount,
      options: row.poll.options.map((o) => ({ key: o.key, text: o.text, votes: o.voteCount })),
      closesAt: row.poll.closesAt?.toISOString() ?? null,
      endedAt: row.poll.closedAt?.toISOString() ?? null,
    },
  };
}

// ── History ───────────────────────────────────────────────────────────

export interface PostEvent {
  action: string;
  label: string;
  at: string;
  /** Null: Hire Adda itself (the schedule, an end date, Trash) */
  by: Person | null;
  reason: string | null;
  /** Where it went from and to, the time it was set for, and so on */
  details: Record<string, unknown>;
}

export interface PostVersion {
  number: number;
  action: string;
  changed: string[];
  at: string;
  by: Person | null;
}

/** The details an entry keeps that its line in the history shows */
const SHOWN = ['from', 'to', 'at', 'for', 'endsOn', 'version', 'problem', 'outcome', 'changed'];

/** What happened to a post (its audit entries), and its saved versions; the newest first. */
export async function postHistory(
  id: string
): Promise<{ events: PostEvent[]; versions: PostVersion[] }> {
  const post = await prisma.communityPost.findUnique({ where: { id }, select: { id: true } });
  if (!post) throw notFound();
  const [entries, versions] = await Promise.all([
    prisma.auditLog.findMany({
      // Only what happened to it: staff views are in the audit log too (audit/reads.ts)
      where: { entity: 'CommunityPost', entityId: id, action: { startsWith: 'COMMUNITY_' } },
      select: {
        action: true,
        createdAt: true,
        performedBy: true,
        actorId: true,
        outcome: true,
        reason: true,
        details: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 300,
    }),
    prisma.communityPostVersion.findMany({
      where: { postId: id },
      select: { number: true, action: true, changed: true, createdAt: true, createdById: true },
      orderBy: { number: 'desc' },
    }),
  ]);
  // Refused attempts are for the audit log; a scheduled post that was held is what happened
  const happened = entries.filter(
    (e) => e.outcome === 'SUCCESS' || e.action === 'COMMUNITY_POST_SCHEDULE_HELD'
  );
  const people = await namesOf([
    ...happened.map((e) => e.performedBy ?? e.actorId),
    ...versions.map((v) => v.createdById),
  ]);
  return {
    events: happened.map((e) => {
      const details = (e.details ?? {}) as Record<string, unknown>;
      return {
        action: e.action,
        label: auditAction(e.action).label,
        at: e.createdAt.toISOString(),
        by: people(e.performedBy ?? e.actorId),
        reason: e.reason,
        details: Object.fromEntries(
          SHOWN.filter((key) => details[key] !== undefined).map((key) => [key, details[key]])
        ),
      };
    }),
    versions: versions.map((v) => ({
      number: v.number,
      action: v.action,
      changed: v.changed,
      at: v.createdAt.toISOString(),
      by: people(v.createdById),
    })),
  };
}

/** An earlier version: how it looked, and what's different in it now. */
export async function postVersion(
  id: string,
  number: number
): Promise<{ version: PostVersion; post: PublicPost; different: string[] }> {
  const [row, current] = await Promise.all([
    prisma.communityPostVersion.findUnique({
      where: { postId_number: { postId: id, number } },
    }),
    prisma.communityPost.findUnique({ where: { id }, select: { content: true } }),
  ]);
  if (!current) throw notFound();
  if (!row) {
    throw new AppError('That version isn’t kept any more.', 404, 'COMMUNITY_VERSION_NOT_FOUND');
  }
  const content = readContent(row.content);
  const [settings, people] = await Promise.all([getSettings(), namesOf([row.createdById])]);
  return {
    version: {
      number: row.number,
      action: row.action,
      changed: row.changed,
      at: row.createdAt.toISOString(),
      by: people(row.createdById),
    },
    post: await previewPost(content, settings, null),
    different: changedParts(content, readContent(current.content)),
  };
}
