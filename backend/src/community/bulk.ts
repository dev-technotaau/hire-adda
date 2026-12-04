import type { CommunityPost } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { assertMay, type Actor } from './access';
import {
  archivePost,
  changeLabels,
  changePublisher,
  closePost,
  deletePost,
  reopenPost,
  restorePost,
  trashPost,
  unarchivePost,
} from './actions';
import { CONTENT_LIMITS, typedText } from './content';
import { publishPost, reschedulePost, schedulePost, unschedulePost } from './posts';
import { publisherInput } from './publishers';
import { planTimes, type SchedulePlan } from './spread';
import { MAX_SELECTED } from './list';

/**
 * Bulk actions (PLAN.md 6.5). Each post goes through the same function as
 * its own button, with the same checks, permissions and audit entry. One
 * that can't be changed is skipped with its reason, and the rest carry on.
 *
 * The page sends a few posts at a time and shows how far it has got, so
 * leaving the page stops it after the current few, and nothing is half done.
 */

/** How many posts one request changes */
export const BULK_CHUNK = 25;

const ids = z.array(z.string().uuid()).min(1).max(BULK_CHUNK);
const timed = z
  .array(z.object({ id: z.string().uuid(), at: z.coerce.date() }))
  .min(1)
  .max(BULK_CHUNK);
/** Labels to add or take off, for one post or several */
export const labelList = z
  .array(typedText.pipe(z.string().min(1).max(CONTENT_LIMITS.label)))
  .max(CONTENT_LIMITS.labels)
  .default([]);

export const bulkInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('publish'), ids }),
  z.object({ action: z.literal('schedule'), items: timed }),
  z.object({ action: z.literal('reschedule'), items: timed }),
  z.object({ action: z.literal('unschedule'), ids }),
  z.object({ action: z.literal('archive'), ids }),
  z.object({ action: z.literal('unarchive'), ids }),
  z.object({ action: z.literal('close'), ids }),
  z.object({ action: z.literal('reopen'), ids, endsOn: z.string().nullable().default(null) }),
  z.object({ action: z.literal('trash'), ids }),
  z.object({ action: z.literal('restore'), ids }),
  // The page asks for DELETE to be typed; so does this
  z.object({ action: z.literal('delete'), ids, confirm: z.literal('DELETE') }),
  z.object({
    action: z.literal('publisher'),
    ids,
    /** Null: the default publisher */
    publisher: publisherInput.nullable(),
  }),
  z.object({ action: z.literal('labels'), ids, add: labelList, remove: labelList }),
]);

export type BulkInput = z.infer<typeof bulkInput>;

export interface BulkResult {
  id: string;
  ok: boolean;
  /** Why it was skipped */
  message?: string;
  code?: string;
  /** Which one it is, when it was skipped (not if it's gone) */
  number?: number;
  headline?: string;
}

function changeOf(input: BulkInput, actor: Actor): (id: string) => Promise<unknown> {
  switch (input.action) {
    case 'publish':
      return (id) => publishPost(id, actor);
    case 'schedule':
    case 'reschedule': {
      const times = new Map(input.items.map((item) => [item.id, item.at]));
      return input.action === 'schedule'
        ? (id) => schedulePost(id, actor, { at: times.get(id) as Date })
        : (id) => reschedulePost(id, times.get(id) as Date, actor);
    }
    case 'unschedule':
      return (id) => unschedulePost(id, actor);
    case 'archive':
      return (id) => archivePost(id, actor);
    case 'unarchive':
      return (id) => unarchivePost(id, actor);
    case 'close':
      return (id) => closePost(id, actor);
    case 'reopen':
      return (id) => reopenPost(id, input.endsOn, actor);
    case 'trash':
      return (id) => trashPost(id, actor);
    case 'restore':
      return (id) => restorePost(id, actor);
    case 'delete':
      return (id) => deletePost(id, actor);
    case 'publisher':
      return (id) => changePublisher(id, input.publisher, actor);
    case 'labels':
      return (id) => changeLabels(id, { add: input.add, remove: input.remove }, actor);
  }
}

/** Change some posts, one at a time, and say how each went. */
export async function runBulk(input: BulkInput, actor: Actor): Promise<BulkResult[]> {
  const change = changeOf(input, actor);
  const wanted = 'items' in input ? input.items.map((item) => item.id) : input.ids;
  const results: BulkResult[] = [];
  for (const id of new Set(wanted)) {
    try {
      await change(id);
      results.push({ id, ok: true });
    } catch (err) {
      if (err instanceof AppError) {
        // Without the permission, none of them would work: say so once
        if (err.statusCode === 403 && results.length === 0 && !dependsOnPost(input)) throw err;
        results.push({ id, ok: false, message: err.message, code: err.code });
        continue;
      }
      logger.error('Community feed: a bulk action failed on a post', {
        action: input.action,
        post: id,
        err: err instanceof Error ? err.message : err,
      });
      results.push({ id, ok: false, message: 'Something went wrong. Try this one again.' });
    }
  }
  const skipped = results.filter((r) => !r.ok);
  if (skipped.length > 0) {
    const posts = await prisma.communityPost.findMany({
      where: { id: { in: skipped.map((r) => r.id) } },
      select: { id: true, number: true, headline: true },
    });
    for (const { id, number, headline } of posts) {
      Object.assign(skipped.find((r) => r.id === id) ?? {}, { number, headline });
    }
  }
  return results;
}

/** Actions whose permission depends on whose post it is, and where it is */
const dependsOnPost = (input: BulkInput): boolean =>
  input.action === 'publisher' || input.action === 'labels';

// ── Times for several posts ───────────────────────────────────────────

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 09:00');

export const planInput = z.object({
  ids: z.array(z.string().uuid()).min(1).max(MAX_SELECTED),
  plan: z.discriminatedUnion('mode', [
    z.object({ mode: z.literal('SAME'), at: z.coerce.date() }),
    z.object({
      mode: z.literal('SHIFT'),
      minutes: z
        .number()
        .int()
        .min(-366 * 24 * 60)
        .max(366 * 24 * 60)
        .refine((n) => n !== 0, 'Choose how much earlier or later'),
    }),
    z.object({
      mode: z.literal('SPREAD'),
      start: z.coerce.date(),
      gapMinutes: z.number().int().min(1).max(720),
      from: clock,
      to: clock,
    }),
  ]),
});

/**
 * When each post would go out, in the order chosen. Nothing is saved: the
 * page shows the times, then schedules them like any other bulk action.
 */
export async function planSchedule(
  input: z.infer<typeof planInput>,
  actor: Actor
): Promise<Array<Pick<CommunityPost, 'id' | 'number' | 'headline'> & { at: string }>> {
  assertMay(actor, 'community.posts.publish');
  const wanted = [...new Set(input.ids)];
  const rows = await prisma.communityPost.findMany({
    where: { id: { in: wanted }, status: { in: ['DRAFT', 'SCHEDULED'] } },
    select: { id: true, number: true, headline: true, scheduledAt: true },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const posts = wanted.flatMap((id) => byId.get(id) ?? []);
  const times = planTimes(
    posts.map((p) => ({ id: p.id, current: p.scheduledAt })),
    input.plan as SchedulePlan
  );
  return times.map(({ id, at }) => {
    const post = byId.get(id) as (typeof rows)[number];
    return { id, number: post.number, headline: post.headline, at: at.toISOString() };
  });
}
