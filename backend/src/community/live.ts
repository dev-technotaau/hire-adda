import type {
  CommunityNotUsefulReason,
  CommunityPoll,
  CommunityPollOption,
  CommunityReactionValue,
  CommunityReportReason,
} from '@prisma/client';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import { workItem } from '../services/staff-work-items';
import { maskText } from './contact-text';
import { addCounts, countNow, spend } from './counts';
import { afterVisibleChange, isClosed, listedBySearch } from './fresh';
import { firstTime, type Who } from './guard';
import { indiaDay } from './india-time';
import { tellStaffWith } from './notify';
import { publicPosts, VIEW_COLUMNS, type PublicPost } from './public-view';
import { getSettings, type CommunitySettings } from './settings';
import type { Tx } from './store';
import { shorten } from './text';
import { noSuchPost, switchedOff, visibleWhere } from './visible';
import { visitorKey } from './visitor';

/**
 * What visitors do on a post, and the numbers they see (docs/
 * community-feed/PLAN.md 5.6, 5.7, 7.6).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Nobody signs in. Each browser has one reaction and one vote for each
 * post, saved under a scrambled code that's different for every post
 * (visitor.ts), and never against an account. Each one changes its totals
 * in the same transaction. Two from the same browser at once wait for each
 * other, so a double tap counts once.
 */

/** One browser's choices on one post, one at a time */
const oneAtATime = (tx: Tx, postId: string, key: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`community:${postId}:${key}`}))`;

/** Until when a post is open */
type Ends = Parameters<typeof isClosed>[0];

/** A post visitors can see now. Anything else is "no longer available". */
async function visiblePost(tx: Tx, postId: string): Promise<Ends> {
  const post = await tx.communityPost.findFirst({
    where: { id: postId, ...visibleWhere },
    select: { closedAt: true, endsAt: true },
  });
  if (!post) throw noSuchPost();
  return post;
}

// ── Numbers ───────────────────────────────────────────────────────────

export interface PostLive {
  /** Null: not shown to visitors (Settings, D6) */
  useful: number | null;
  notUseful: number | null;
  shares: number | null;
  reaction: CommunityReactionValue | null;
  reason: CommunityNotUsefulReason | null;
  poll: {
    closed: boolean;
    /** The options this browser chose; null: it hasn't voted */
    mine: string[] | null;
    results: { voters: number; votes: Record<string, number> } | null;
  } | null;
}

/** A poll ends when its time comes, when staff end it, or when its post closes. */
const pollEnded = (
  poll: Pick<CommunityPoll, 'closesAt' | 'closedAt'>,
  post: Ends,
  now: Date
): boolean =>
  poll.closedAt !== null || (poll.closesAt !== null && poll.closesAt <= now) || isClosed(post, now);

/** A poll's results, when staff chose to show them: always, after voting, or once it ends */
function pollResults(
  poll: CommunityPoll & { options: CommunityPollOption[] },
  voted: boolean,
  ended: boolean
) {
  const shown = ended || poll.results === 'ALWAYS' || (poll.results === 'AFTER_VOTE' && voted);
  return shown
    ? {
        voters: poll.voterCount,
        votes: Object.fromEntries(poll.options.map((o) => [o.key, o.voteCount])),
      }
    : null;
}

/** Some posts' numbers, and what one browser has done. Posts visitors can't see are left out. */
export async function livePosts(
  ids: string[],
  code: string | null,
  now: Date = new Date()
): Promise<Record<string, PostLive>> {
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) return {};
  const { reactions } = await getSettings();
  const mine = code ? wanted.map((id) => ({ id, key: visitorKey(code, id) })) : [];
  const [posts, reacted, polls] = await Promise.all([
    prisma.communityPost.findMany({
      where: { id: { in: wanted }, ...visibleWhere },
      select: {
        id: true,
        usefulCount: true,
        notUsefulCount: true,
        shareCount: true,
        closedAt: true,
        endsAt: true,
      },
    }),
    mine.length > 0
      ? prisma.communityReaction.findMany({
          where: { OR: mine.map(({ id, key }) => ({ postId: id, visitorKey: key })) },
          select: { postId: true, value: true, reason: true },
        })
      : [],
    prisma.communityPoll.findMany({
      where: { postId: { in: wanted } },
      include: { options: true },
    }),
  ]);
  const myVotes =
    mine.length > 0 && polls.length > 0
      ? await prisma.communityPollVote.findMany({
          where: {
            OR: polls.map((poll) => ({
              pollId: poll.id,
              visitorKey: visitorKey(code as string, poll.postId),
            })),
          },
          select: { pollId: true, options: true },
        })
      : [];

  const answer: Record<string, PostLive> = {};
  for (const post of posts) {
    const reaction = reacted.find((r) => r.postId === post.id);
    const poll = polls.find((p) => p.postId === post.id);
    const vote = poll && myVotes.find((v) => v.pollId === poll.id);
    const ended = poll ? pollEnded(poll, post, now) : false;
    answer[post.id] = {
      useful: reactions.useful && reactions.showUseful ? post.usefulCount : null,
      notUseful: reactions.notUseful && reactions.showNotUseful ? post.notUsefulCount : null,
      shares: reactions.share && reactions.showShares ? post.shareCount : null,
      reaction: reaction?.value ?? null,
      reason: reaction?.reason ?? null,
      poll: poll
        ? {
            closed: ended,
            mine: vote?.options ?? null,
            results: pollResults(poll, Boolean(vote), ended),
          }
        : null,
    };
  }
  return answer;
}

async function liveOf(postId: string, code: string): Promise<PostLive> {
  const live = (await livePosts([postId], code))[postId];
  if (!live) throw noSuchPost();
  return live;
}

// ── Useful and Not useful ─────────────────────────────────────────────

const COUNT_OF = { USEFUL: 'useful', NOT_USEFUL: 'notUseful' } as const satisfies Record<
  CommunityReactionValue,
  string
>;

/**
 * Mark a post Useful or Not useful, change it, or take it back (null). A
 * change is counted on the day the browser first reacted, so no day's
 * counts go below zero.
 */
export async function react(
  postId: string,
  input: {
    visitor: string;
    value: CommunityReactionValue | null;
    reason: CommunityNotUsefulReason | null;
  },
  who: Who,
  now: Date = new Date()
): Promise<PostLive> {
  const { value } = input;
  const { reactions } = await getSettings();
  if (value === 'USEFUL' && !reactions.useful) throw switchedOff('Useful is switched off.');
  if (value === 'NOT_USEFUL' && !reactions.notUseful) {
    throw switchedOff('Not useful is switched off.');
  }
  const reason = value === 'NOT_USEFUL' ? input.reason : null;
  const key = visitorKey(input.visitor, postId);
  const unique = { postId_visitorKey: { postId, visitorKey: key } };

  await prisma.$transaction(async (tx) => {
    await oneAtATime(tx, postId, key);
    await visiblePost(tx, postId);
    const before = await tx.communityReaction.findUnique({ where: unique });
    if (before?.value === value) {
      if (before.reason !== reason) {
        await tx.communityReaction.update({ where: unique, data: { reason } });
      }
      return;
    }
    if (!before && value === null) return;
    if (value === null) await tx.communityReaction.delete({ where: unique });
    else {
      await tx.communityReaction.upsert({
        where: unique,
        // The day it's counted on, so taking it back changes the same one
        create: { postId, visitorKey: key, value, reason, ipKey: who.ipKey, createdAt: now },
        update: { value, reason, ipKey: who.ipKey },
      });
    }
    const counts = {
      ...(before ? { [COUNT_OF[before.value]]: -1 } : {}),
      ...(value ? { [COUNT_OF[value]]: 1 } : {}),
    };
    await addCounts(tx, indiaDay(before?.createdAt ?? now), [{ id: postId, counts }]);
  });
  return liveOf(postId, input.visitor);
}

// ── Polls ─────────────────────────────────────────────────────────────

/** Vote in a post's poll, or change a vote, until it ends. */
export async function vote(
  postId: string,
  input: { visitor: string; options: string[] },
  who: Who,
  now: Date = new Date()
): Promise<PostLive> {
  const { reactions } = await getSettings();
  if (!reactions.polls) throw switchedOff('Voting is switched off.');
  const key = visitorKey(input.visitor, postId);
  const chosen = [...new Set(input.options)];

  await prisma.$transaction(async (tx) => {
    // Votes on a poll go one at a time, and never while staff end or edit it.
    // The post is locked before its poll, as everywhere, so two of them at
    // once wait for each other instead of blocking each other.
    await tx.$queryRaw`SELECT "id" FROM "CommunityPost" WHERE "id" = ${postId} FOR UPDATE`;
    const post = await visiblePost(tx, postId);
    await tx.$queryRaw`SELECT "id" FROM "CommunityPoll" WHERE "postId" = ${postId} FOR UPDATE`;
    const poll = await tx.communityPoll.findUnique({
      where: { postId },
      include: { options: true },
    });
    if (!poll) {
      throw new AppError('This post’s poll was removed.', 404, 'COMMUNITY_POLL_GONE');
    }
    if (pollEnded(poll, post, now)) {
      throw new AppError('This poll has ended.', 409, 'COMMUNITY_POLL_ENDED');
    }
    const options = new Set(poll.options.map((o) => o.key));
    if (chosen.length === 0 || chosen.some((o) => !options.has(o))) {
      throw new AppError(
        'This poll has changed. Reload the page, then vote again.',
        409,
        'COMMUNITY_POLL_CHANGED'
      );
    }
    if (!poll.multiple && chosen.length > 1) {
      throw new AppError('Choose one answer.', 400, 'COMMUNITY_POLL_ONE');
    }

    const unique = { pollId_visitorKey: { pollId: poll.id, visitorKey: key } };
    const before = await tx.communityPollVote.findUnique({ where: unique });
    const was = new Set(before?.options ?? []);
    const added = chosen.filter((o) => !was.has(o));
    const removed = [...was].filter((o) => !chosen.includes(o));
    if (before && added.length === 0 && removed.length === 0) return;

    await tx.communityPollVote.upsert({
      where: unique,
      create: { pollId: poll.id, visitorKey: key, options: chosen, ipKey: who.ipKey },
      update: { options: chosen, ipKey: who.ipKey },
    });
    if (added.length > 0) {
      await tx.communityPollOption.updateMany({
        where: { pollId: poll.id, key: { in: added } },
        data: { voteCount: { increment: 1 } },
      });
    }
    if (removed.length > 0) {
      await tx.communityPollOption.updateMany({
        where: { pollId: poll.id, key: { in: removed }, voteCount: { gt: 0 } },
        data: { voteCount: { decrement: 1 } },
      });
    }
    if (!before) {
      await tx.communityPoll.update({
        where: { id: poll.id },
        data: { voterCount: { increment: 1 } },
      });
      await countNow(tx, postId, { votes: 1 }, now);
    }
  });
  return liveOf(postId, input.visitor);
}

// ── Contact ───────────────────────────────────────────────────────────

/** A post with its contact details, after the tap. A closed post never has them. */
export async function showContact(
  postId: string,
  who: Who,
  now: Date = new Date()
): Promise<PublicPost> {
  const settings = await getSettings();
  const row = await prisma.communityPost.findFirst({
    where: { id: postId, ...visibleWhere },
    select: VIEW_COLUMNS,
  });
  if (!row) throw noSuchPost();
  const [post] = await publicPosts([row], settings, { reveal: true, now });
  if (post.contact && who.person && !who.staff) {
    await prisma.$transaction((tx) => countNow(tx, postId, { contacts: 1 }, now));
  }
  return post;
}

// ── Sharing ───────────────────────────────────────────────────────────

/** The ways visitors can share */
export const SHARE_CHANNELS = [
  'WHATSAPP',
  'LINKEDIN',
  'X',
  'FACEBOOK',
  'TELEGRAM',
  'EMAIL',
  'COPY_LINK',
  'NATIVE',
] as const;
export type ShareChannel = (typeof SHARE_CHANNELS)[number];

/**
 * A link someone shared. Its code was made in their browser, and counts
 * once. Past an hour's limit, the link still works but isn't counted.
 */
export async function recordShare(
  postId: string,
  input: { code: string; channel: ShareChannel },
  who: Who,
  now: Date = new Date()
): Promise<{ recorded: boolean }> {
  const { reactions } = await getSettings();
  if (!reactions.share) throw switchedOff('Sharing is switched off.');
  if (!who.person || !(await spend('shares', who, 1))) return { recorded: false };
  const recorded = await prisma.$transaction(async (tx) => {
    await visiblePost(tx, postId);
    // Nothing is added if the code is already there
    const { count } = await tx.communityShare.createMany({
      data: [{ postId, code: input.code, channel: input.channel, byStaff: who.staff }],
      skipDuplicates: true,
    });
    if (count === 0 || who.staff) return false;
    await countNow(tx, postId, { shares: 1 }, now);
    return true;
  });
  return { recorded };
}

/** Someone opened a shared link: counted once a day for each browser. */
export async function recordOpen(
  code: string,
  who: Who,
  now: Date = new Date()
): Promise<{ recorded: boolean }> {
  if (!who.person || who.staff) return { recorded: false };
  const share = await prisma.communityShare.findUnique({
    where: { code },
    select: { id: true, postId: true },
  });
  if (!share || !(await spend('opens', who, 1))) return { recorded: false };
  if (!(await firstTime(`open:${code}`, who, 24 * 3600))) return { recorded: false };
  await prisma.$transaction(async (tx) => {
    await visiblePost(tx, share.postId);
    await tx.communityShare.update({
      where: { id: share.id },
      data: { openCount: { increment: 1 }, lastOpenedAt: now },
    });
    await countNow(tx, share.postId, { shareOpens: 1 }, now);
  });
  return { recorded: true };
}

// ── Reports ───────────────────────────────────────────────────────────

const REASON_TEXT: Record<CommunityReportReason, string> = {
  ASKS_FOR_MONEY: 'It asks for money',
  LOOKS_FAKE: 'It looks fake',
  WRONG_DETAILS: 'The details are wrong',
  ALREADY_FILLED: 'The job is already filled',
  OFFENSIVE: 'It’s offensive',
  REMOVE_DETAILS: 'Someone wants their details removed',
  OTHER: 'Something else',
};

/**
 * Report a post, or ask for details to be removed. The same browser's open
 * report for the same reason is updated, not repeated. By default, reports
 * never hide a post: staff decide.
 */
export async function report(
  postId: string,
  input: {
    visitor: string;
    reason: CommunityReportReason;
    details: string;
    email: string;
  },
  who: Who,
  now: Date = new Date()
): Promise<{ received: true }> {
  const settings = await getSettings();
  const key = visitorKey(input.visitor, postId);
  const said = { details: input.details || null, email: input.email.toLowerCase() || null };

  const done = await prisma.$transaction(async (tx) => {
    await oneAtATime(tx, postId, `report:${key}`);
    const post = await tx.communityPost.findFirst({
      where: { id: postId, ...visibleWhere },
      select: { id: true, number: true, headline: true },
    });
    if (!post) throw noSuchPost();
    const same = await tx.communityReport.findFirst({
      where: { postId, visitorKey: key, reason: input.reason, status: 'OPEN' },
      select: { id: true },
    });
    if (same) {
      await tx.communityReport.update({ where: { id: same.id }, data: said });
      return null;
    }
    const saved = await tx.communityReport.create({
      data: {
        postId,
        postNumber: post.number,
        postHeadline: post.headline,
        reason: input.reason,
        ...said,
        visitorKey: key,
        ipKey: who.ipKey,
      },
      select: { id: true },
    });
    await countNow(tx, postId, { reports: 1 }, now);
    return { id: saved.id, post };
  });
  if (!done) return { received: true };

  await hideIfReportedEnough(postId, settings, now);
  const removal = input.reason === 'REMOVE_DETAILS';
  await tellStaffWith('community.reports.resolve', {
    title: removal
      ? `CF-${done.post.number}: a request to remove details`
      : `CF-${done.post.number} was reported`,
    message: shorten(`${REASON_TEXT[input.reason]}. “${maskText(done.post.headline)}”`, 300),
    type: 'WARNING',
    link: `/super-admin/community/reports?report=${done.id}`,
    metadata: workItem('community-report', done.id),
  });
  return { received: true };
}

/**
 * Hide a post once enough separate people have reported it, if Settings
 * says to (it doesn't, by default). People on one address count as one, and
 * so do several browsers there: clearing a browser isn't another person.
 */
async function hideIfReportedEnough(
  postId: string,
  settings: CommunitySettings,
  now: Date
): Promise<void> {
  const enough = settings.safety.hideAfterReports;
  if (enough === 0) return;
  const reports = await prisma.communityReport.findMany({
    where: { postId, status: 'OPEN' },
    select: { visitorKey: true, ipKey: true },
    take: 500,
  });
  const people = new Set(reports.map((r) => r.ipKey ?? r.visitorKey));
  if (people.size < enough) return;
  const before = await prisma.communityPost.findFirst({
    where: { id: postId, ...visibleWhere },
    select: {
      slug: true,
      type: true,
      status: true,
      wordCount: true,
      closedAt: true,
      endsAt: true,
      hiddenByReportsAt: true,
    },
  });
  if (!before) return;
  // Raw, so "last changed" stays when staff last changed it
  const hidden = await prisma.$executeRaw`
    UPDATE "CommunityPost" SET "hiddenByReportsAt" = ${now}
    WHERE "id" = ${postId} AND "hiddenByReportsAt" IS NULL AND "status" = 'PUBLISHED'`;
  if (hidden > 0) {
    await afterVisibleChange([
      { slug: before.slug, listedBefore: listedBySearch(before, settings, now) },
    ]);
  }
}

// ── "How useful is this feed?" ────────────────────────────────────────

/** An answer to the feed's own question: once a day for each browser, with nothing about them. */
export async function saveFeedback(
  input: { rating: number; filtered: boolean },
  who: Who
): Promise<{ received: true }> {
  if (who.person && !who.staff && (await firstTime('feedback', who, 24 * 3600))) {
    await prisma.communityFeedback.create({
      data: { rating: input.rating, filtered: input.filtered, device: who.device },
    });
  }
  return { received: true };
}
