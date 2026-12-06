import { Prisma, type CommunityPost } from '@prisma/client';
import { prisma } from '../config/prisma';
import { kebabize, shortId, truncateKebab } from '../lib/slugs';
import { AppError } from '../middleware/error';
import type { Issue } from './check';
import { HIDDEN_TEXT, maskText } from './contact-text';
import { readContent, type CommunityContent, type CommunityPollContent } from './content';
import { derive, type Derived } from './derive';
import { needsNewAddress } from './hidden-company';
import { endOfIndiaDay } from './india-time';
import { claimMedia } from './media';
import { assertMove, type PostMove } from './moves';
import type { CommunitySettings } from './settings';

/**
 * How a post is read and written (PLAN.md 7.2, 7.3). Every change goes
 * through `withPost()`, which locks the post first, so two changes at once
 * happen one after the other, each seeing the last. Content is only written
 * by `writeContent()`, which rebuilds what's worked out from it in the same
 * transaction.
 */

export type Tx = Prisma.TransactionClient;

export const notFound = () =>
  new AppError('This post doesn’t exist any more.', 404, 'COMMUNITY_POST_NOT_FOUND');

/** Someone saved since this copy was opened. */
export const stale = (post: Pick<CommunityPost, 'updatedAt' | 'version'>) => {
  const err = new AppError(
    'Someone else changed this post. Reload to see their changes, then make yours.',
    409,
    'STALE_WRITE'
  ) as AppError & { details?: unknown };
  err.details = { version: post.version, updatedAt: post.updatedAt.toISOString() };
  return err;
};

/** A post didn't pass its checks: the editor goes to each one's field. */
export const checksFailed = (issues: Issue[]) => {
  const err = new AppError(
    issues.length === 1 ? issues[0].message : `${issues[0].message} (${issues.length - 1} more)`,
    400,
    'COMMUNITY_CHECKS'
  ) as AppError & { details?: unknown };
  err.details = issues;
  return err;
};

/** Refuse a save made from an older version (`undefined`: the caller read it itself). */
export function assertVersion(
  post: Pick<CommunityPost, 'updatedAt' | 'version'>,
  version: number | undefined
): void {
  if (version !== undefined && version !== post.version) throw stale(post);
}

/** Lock a post for the rest of the transaction, and read it as it is now. */
export async function lockPost(tx: Tx, id: string): Promise<CommunityPost> {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "CommunityPost" WHERE "id" = ${id} FOR UPDATE`;
  if (rows.length === 0) throw notFound();
  return tx.communityPost.findUniqueOrThrow({ where: { id } });
}

/** Change one post: locked, and only where its status allows the move. */
export function withPost<T>(
  id: string,
  move: PostMove,
  change: (tx: Tx, post: CommunityPost) => Promise<T>
): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      const post = await lockPost(tx, id);
      assertMove(move, post.status);
      return change(tx, post);
    },
    { timeout: 20_000, maxWait: 10_000 }
  );
}

/** Whether it has ever been live, wherever it is now. */
export const wasLive = (post: Pick<CommunityPost, 'publishedAt'>): boolean =>
  post.publishedAt !== null;

/** Its unsaved edits, if it has any that can still be read. */
export function pendingOf(post: Pick<CommunityPost, 'pending'>): CommunityContent | null {
  if (!post.pending) return null;
  try {
    return readContent(post.pending);
  } catch {
    return null;
  }
}

export const NO_PENDING = {
  pending: Prisma.DbNull,
  pendingAt: null,
  pendingById: null,
} as const;

export const NO_SCHEDULE = {
  scheduledAt: null,
  scheduledById: null,
  scheduleProblem: null,
  scheduleNote: null,
} as const;

export const NOT_CLOSED = { closedAt: null, closedReason: null, archiveDueAt: null } as const;

/** A super admin's reason for publishing past the money and ID checks */
export type Override = Pick<CommunityPost, 'overrideReason' | 'overriddenById' | 'overriddenAt'>;

export const NO_OVERRIDE: Override = {
  overrideReason: null,
  overriddenById: null,
  overriddenAt: null,
};

/**
 * The day a post's own dates close it, if they do: its last day, or a
 * requirement's last date to apply, whichever comes first. Nobody can apply
 * after that date, so the post can't stay open past it.
 */
export function ownLastDay(content: CommunityContent): string | null {
  const applyBy = content.type === 'REQUIREMENT' ? (content.requirement?.applyBy ?? null) : null;
  const days = [content.endsOn, applyBy].filter((day): day is string => Boolean(day));
  // Days are written YYYY-MM-DD, so the first in order is the earliest
  return days.sort()[0] ?? null;
}

/** When a post stops being open: its own last day, or a requirement's usual time (D7). */
export function endsAtFor(
  content: CommunityContent,
  settings: CommunitySettings,
  publishedAt: Date
): Date | null {
  const day = ownLastDay(content);
  if (day) return endOfIndiaDay(day);
  if (content.type !== 'REQUIREMENT') return null;
  return new Date(publishedAt.getTime() + settings.endDates.openDays * 24 * 60 * 60_000);
}

/**
 * A post given a new last day (Reopen). A requirement's last date to apply
 * before it moves to it too, or that date would close the post first.
 */
export function withLastDay(content: CommunityContent, endsOn: string): CommunityContent {
  const req = content.requirement;
  const moved = content.type === 'REQUIREMENT' && req?.applyBy && req.applyBy < endsOn;
  return {
    ...content,
    endsOn,
    ...(moved && req ? { requirement: { ...req, applyBy: endsOn } } : {}),
  };
}

/**
 * Closing a post: when, why, and when it moves to Archive. The date is set
 * even while Settings keep closed posts (Never), so the post moves when it's
 * due if that's switched back on (upkeep.ts).
 */
export const closing = (
  reason: 'ENDED' | 'STAFF',
  settings: CommunitySettings,
  now: Date
): { closedAt: Date; closedReason: string; archiveDueAt: Date; pinnedAt: null } => ({
  closedAt: now,
  closedReason: reason,
  archiveDueAt: new Date(now.getTime() + settings.endDates.archiveDays * 24 * 60 * 60_000),
  pinnedAt: null,
});

/** A new address: the headline without contact details, and a short code. */
export async function newSlug(tx: Tx, headline: string, type: string): Promise<string> {
  const words = truncateKebab(kebabize(maskText(headline).split(HIDDEN_TEXT).join(' ')), 70);
  for (;;) {
    const slug = `${words || (type === 'REQUIREMENT' ? 'hiring' : 'post')}-${shortId()}`;
    const taken = await tx.communityPost.findUnique({ where: { slug }, select: { id: true } });
    if (!taken) return slug;
  }
}

export interface WriteOptions {
  /** Its feed rows (roles, contacts, poll) are rewritten too: it's live, or going live */
  live: boolean;
  actorId: string | null;
  now: Date;
  /** Keep the unsaved edits' uploads as well */
  keepPending?: boolean;
  /** The change doesn't touch the words an override was given for (labels, the publisher) */
  keepOverride?: boolean;
  data?: Prisma.CommunityPostUncheckedUpdateInput;
}

/**
 * Save a post's content with everything worked out from it. The post must
 * be locked. A super admin's reason for publishing past a check was given
 * for the content as it was, so it goes unless this save says otherwise.
 * Its address changes only when it names a company that's hidden now.
 */
export async function writeContent(
  tx: Tx,
  post: CommunityPost,
  content: CommunityContent,
  opts: WriteOptions
): Promise<CommunityPost> {
  const derived = derive(content);
  await claimMedia(tx, post.id, [content, opts.keepPending ? pendingOf(post) : null], opts.now);

  // Who confirmed the contact details, from when they were confirmed
  const consent = content.contactConsent
    ? post.contactConsentAt
      ? {}
      : { contactConsentAt: opts.now, contactConsentById: opts.actorId }
    : { contactConsentAt: null, contactConsentById: null };

  const saved = await tx.communityPost.update({
    where: { id: post.id },
    data: {
      ...derived.columns,
      ...consent,
      ...(opts.keepOverride ? {} : NO_OVERRIDE),
      type: content.type,
      content: content as unknown as Prisma.InputJsonValue,
      version: { increment: 1 },
      ...(opts.actorId ? { updatedById: opts.actorId } : {}),
      ...opts.data,
      ...(needsNewAddress(post, content)
        ? { slug: await newSlug(tx, derived.columns.headline, content.type) }
        : {}),
    },
  });
  if (opts.live) await writeRows(tx, post.id, derived, content.poll, opts.now);
  return saved;
}

/** Rewrite a live post's filter rows, contacts and poll. */
async function writeRows(
  tx: Tx,
  postId: string,
  derived: Derived,
  poll: CommunityPollContent | null,
  now: Date
): Promise<void> {
  if (derived.requirement) {
    await tx.communityRequirement.upsert({
      where: { postId },
      create: { postId, ...derived.requirement },
      update: derived.requirement,
    });
  } else {
    await tx.communityRequirement.deleteMany({ where: { postId } });
  }
  await tx.communityRequirementRole.deleteMany({ where: { postId } });
  if (derived.roles.length > 0) {
    await tx.communityRequirementRole.createMany({
      data: derived.roles.map((r) => ({ postId, ...r })),
    });
  }
  await tx.communityPostContact.deleteMany({ where: { postId } });
  if (derived.contacts.length > 0) {
    await tx.communityPostContact.createMany({
      data: derived.contacts.map((c) => ({ postId, ...c })),
    });
  }
  await writePoll(tx, postId, poll, now);
}

/**
 * A live post's poll. Once someone has voted, its question, options and
 * whether several can be chosen stay as they were voted on; its end and
 * when results show can still change. A later end reopens one ended early.
 */
async function writePoll(
  tx: Tx,
  postId: string,
  poll: CommunityPollContent | null,
  now: Date
): Promise<void> {
  // Locked, so a vote can't arrive between reading the count and changing the poll
  await tx.$queryRaw`SELECT "id" FROM "CommunityPoll" WHERE "postId" = ${postId} FOR UPDATE`;
  const current = await tx.communityPoll.findUnique({
    where: { postId },
    include: { options: { orderBy: { position: 'asc' } } },
  });
  const options = (poll?.options ?? []).map((o, position) => ({
    key: o.key,
    position,
    text: o.text,
  }));
  if (!poll) {
    if (current && current.voterCount > 0) throw pollVotedOn();
    if (current) await tx.communityPoll.delete({ where: { id: current.id } });
    return;
  }
  const closesAt = poll.closesAt ? new Date(poll.closesAt) : null;
  if (!current) {
    await tx.communityPoll.create({
      data: {
        postId,
        question: poll.question,
        multiple: poll.multiple,
        results: poll.results,
        closesAt,
        options: { create: options },
      },
    });
    return;
  }

  const same =
    current.question === poll.question &&
    current.multiple === poll.multiple &&
    current.options.length === options.length &&
    current.options.every((o, i) => o.key === options[i].key && o.text === options[i].text);
  if (!same && current.voterCount > 0) throw pollVotedOn();

  const moved = (current.closesAt?.getTime() ?? null) !== (closesAt?.getTime() ?? null);
  const open = closesAt === null || closesAt > now;
  await tx.communityPoll.update({
    where: { id: current.id },
    data: {
      question: poll.question,
      multiple: poll.multiple,
      results: poll.results,
      closesAt,
      ...(moved && open ? { closedAt: null } : {}),
    },
  });
  if (!same) {
    await tx.communityPollOption.deleteMany({ where: { pollId: current.id } });
    await tx.communityPollOption.createMany({
      data: options.map((o) => ({ pollId: current.id, ...o })),
    });
  }
}

const pollVotedOn = () =>
  checksFailed([
    {
      code: 'POLL_VOTED_ON',
      field: 'poll',
      message:
        'People have voted in this poll, so its question and options can’t change. You can end it early or give it more time.',
    },
  ]);

/** Pinning: at most three at once, counted one at a time across every server. */
export const MAX_PINNED = 3;

export async function pinIfRoom(tx: Tx, postId: string, now: Date): Promise<boolean> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('community:pins'))`;
  const pinned = await tx.communityPost.count({
    where: { status: 'PUBLISHED', pinnedAt: { not: null }, id: { not: postId } },
  });
  if (pinned >= MAX_PINNED) return false;
  await tx.communityPost.update({ where: { id: postId }, data: { pinnedAt: now } });
  return true;
}
