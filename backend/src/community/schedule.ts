import type { CommunityPost, CommunityScheduleProblem } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { changed, recordSystemChanges } from '../audit/system-changes';
import { AppError } from '../middleware/error';
import { workItem } from '../services/staff-work-items';
import { postLabel } from './audit';
import type { Issue } from './check';
import { maskText } from './contact-text';
import { tellPerson } from './notify';
import { publishPost } from './posts';
import { getSettings } from './settings';
import { withPost } from './store';

/**
 * Publishing scheduled posts (PLAN.md 6.6): every minute, each post whose
 * time has come, oldest first, through the same code as the Post button.
 *
 * One that can't be published stays on the Scheduled page, marked with the
 * reason, and whoever scheduled it is told. After the server has been down
 * for a long time, posts are held instead: an old walk-in notice must not go
 * out hours late.
 */

const MAX_PER_RUN = 100;
/** How long an upload that's still being checked can hold up its post */
const UPLOAD_GRACE_MS = 10 * 60_000;

type Due = Pick<
  CommunityPost,
  'id' | 'number' | 'type' | 'headline' | 'scheduledAt' | 'scheduledById'
>;

export async function publishDuePosts(
  now: Date = new Date()
): Promise<{ published: number; held: number }> {
  const due: Due[] = await prisma.communityPost.findMany({
    where: { status: 'SCHEDULED', scheduleProblem: null, scheduledAt: { lte: now } },
    select: {
      id: true,
      number: true,
      type: true,
      headline: true,
      scheduledAt: true,
      scheduledById: true,
    },
    orderBy: [{ scheduledAt: 'asc' }, { number: 'asc' }],
    take: MAX_PER_RUN,
  });
  if (due.length === 0) return { published: 0, held: 0 };

  const { scheduling } = await getSettings();
  let published = 0;
  let held = 0;
  for (const post of due) {
    const late = now.getTime() - (post.scheduledAt as Date).getTime();
    if (late > scheduling.lateHours * 60 * 60_000) {
      const hours = `${scheduling.lateHours} ${scheduling.lateHours === 1 ? 'hour' : 'hours'}`;
      if (await hold(post, 'MISSED', `It was more than ${hours} late, so it was held.`)) held += 1;
      continue;
    }
    const outcome = await publishOne(post, now, late);
    if (outcome === 'published') published += 1;
    else if (outcome === 'held') held += 1;
  }
  return { published, held };
}

async function publishOne(
  post: Due,
  now: Date,
  late: number
): Promise<'published' | 'held' | 'later'> {
  try {
    // Its own moment, so posts due together keep their order in the feed
    const result = await publishPost(post.id, null, {}, { now: new Date(), dueBy: now });
    await recordSystemChanges('COMMUNITY_POST_PUBLISHED_ON_SCHEDULE', 'CommunityPost', [
      {
        entityId: post.id,
        changes: changed('status', 'SCHEDULED', 'PUBLISHED'),
        details: {
          ...postLabel(post),
          for: (post.scheduledAt as Date).toISOString(),
          scheduledBy: post.scheduledById,
          ...(result.pinFull ? { pinned: false } : {}),
        },
      },
    ]);
    return 'published';
  } catch (err) {
    if (err instanceof AppError && err.code === 'COMMUNITY_CHECKS') {
      const issues = ((err as AppError & { details?: unknown }).details ?? []) as Issue[];
      const waiting = issues.length > 0 && issues.every((i) => i.code === 'MEDIA_BUSY');
      if (waiting && late < UPLOAD_GRACE_MS) return 'later';
      // A check's message can quote the post
      const note = maskText(issues.map((i) => i.message).join(' ') || err.message);
      return (await hold(post, 'FAILED', note)) ? 'held' : 'later';
    }
    // Someone changed, moved or published it just now: the next run sees how it is then
    if (err instanceof AppError && (err.statusCode === 409 || err.statusCode === 404)) {
      return 'later';
    }
    // Anything else (the database, say) is tried again every minute, until it's too late
    logger.error(`Community feed: CF-${post.number} was not published on schedule`, {
      err: err instanceof Error ? err.message : err,
    });
    return 'later';
  }
}

/** Hold a post on the Scheduled page, and tell whoever scheduled it. */
async function hold(post: Due, problem: CommunityScheduleProblem, note: string): Promise<boolean> {
  try {
    const done = await withPost(post.id, 'reschedule', async (tx, current) => {
      const same = current.scheduledAt?.getTime() === post.scheduledAt?.getTime();
      if (!same || current.scheduleProblem) return false;
      await tx.communityPost.update({
        where: { id: post.id },
        data: { scheduleProblem: problem, scheduleNote: note.slice(0, 500) },
      });
      return true;
    });
    if (!done) return false;
  } catch (err) {
    // Unscheduled, published or deleted meanwhile: there's nothing left to hold
    if (err instanceof AppError) return false;
    throw err;
  }

  await recordSystemChanges('COMMUNITY_POST_SCHEDULE_HELD', 'CommunityPost', [
    {
      entityId: post.id,
      outcome: 'FAILED',
      details: {
        ...postLabel(post),
        problem,
        for: (post.scheduledAt as Date).toISOString(),
        scheduledBy: post.scheduledById,
      },
    },
  ]);
  await tellPerson(post.scheduledById, 'community.posts.publish', {
    title:
      problem === 'MISSED'
        ? `CF-${post.number} missed its time`
        : `CF-${post.number} couldn’t be published`,
    message: `“${maskText(post.headline)}” is still on the Scheduled page. ${note}`.slice(0, 500),
    type: 'WARNING',
    link: '/super-admin/community/scheduled?problem=yes',
    metadata: workItem('community-schedule', post.id),
  });
  return true;
}
